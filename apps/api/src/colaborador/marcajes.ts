import { Body, Controller, Get, Inject, Ip, Post, Headers } from '@nestjs/common';
import { distanciaMetros } from '@avenix/payroll-cl';
import { z } from 'zod';
import { Db, Queryable } from '../db/db';
import { auditar, DB, UsuarioActual, Zod } from '../common/nest';
import { Sesion } from '../common/tokens';
import { diaSemanaChile, hoyChile, offsetChile, sha256 } from '../common/util';

const MarcajeDto = z.object({
  latitud: z.number().min(-90).max(90),
  longitud: z.number().min(-180).max(180),
  precisionM: z.number().nonnegative().max(10000).optional(),
  direccion: z.string().max(300).optional(),
  dispositivo: z.string().max(200).optional(),
});

/** Inserta un marcaje encadenando su hash con el anterior del mismo trabajador (evidencia ante la DT). */
export async function registrarMarcaje(q: Queryable, empleadoId: string, datos: {
  tipo: 'entrada' | 'salida'; registradoEn: Date; latitud: number; longitud: number; precisionM?: number | null;
  direccion?: string | null; dispositivo?: string | null; ip?: string | null;
}) {
  const emp = (await q.query<{ sucursal_id: string | null; latitud: number | null; longitud: number | null; radio_m: number | null }>(
    `SELECT e.sucursal_id, s.latitud, s.longitud, s.radio_m FROM empleado e LEFT JOIN sucursal s ON s.id = e.sucursal_id WHERE e.id = $1`,
    [empleadoId]))[0];
  const distancia = emp.latitud !== null ? Math.round(distanciaMetros(datos.latitud, datos.longitud, emp.latitud, emp.longitud!)) : null;
  const dentro = distancia !== null && distancia <= (emp.radio_m ?? 150);
  const anterior = (await q.query<{ hash: string }>(
    `SELECT hash FROM marcaje WHERE empleado_id = $1 ORDER BY registrado_en DESC LIMIT 1`, [empleadoId]))[0]?.hash ?? null;
  const hash = sha256([anterior ?? '', empleadoId, datos.tipo, datos.registradoEn.toISOString(), datos.latitud, datos.longitud].join('|'));
  return (await q.query(
    `INSERT INTO marcaje (empleado_id, tipo, registrado_en, latitud, longitud, precision_m, direccion, sucursal_id,
                          distancia_m, dentro_geocerca, dispositivo, ip, hash_anterior, hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     RETURNING id, tipo, registrado_en, distancia_m, dentro_geocerca`,
    [empleadoId, datos.tipo, datos.registradoEn, datos.latitud, datos.longitud, datos.precisionM ?? null, datos.direccion ?? null,
      emp.sucursal_id, distancia, dentro, datos.dispositivo ?? null, datos.ip ?? null, anterior, hash]))[0];
}

@Controller('marcajes')
export class MarcajesController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Estado del día: jornada esperada, sede y marcajes ya hechos. */
  @Get('hoy')
  async hoy(@UsuarioActual() s: Sesion) {
    const hoy = hoyChile();
    const desde = new Date(`${hoy}T00:00:00${offsetChile(new Date())}`);
    const registros = await this.db.query(
      `SELECT id, tipo, registrado_en, distancia_m, dentro_geocerca FROM marcaje
        WHERE empleado_id = $1 AND registrado_en >= $2 AND registrado_en < $2::timestamptz + interval '1 day'
        ORDER BY registrado_en`, [s.eid, desde]);
    const sede = await this.db.one(
      `SELECT s.nombre, s.direccion, s.latitud, s.longitud, s.radio_m FROM empleado e JOIN sucursal s ON s.id = e.sucursal_id WHERE e.id = $1`, [s.eid]);
    const jornada = await this.db.one(
      `SELECT to_char(hora_entrada, 'HH24:MI') entrada, to_char(hora_salida, 'HH24:MI') salida, minutos_colacion FROM jornada
        WHERE empleado_id = $1 AND dia_semana = $2 AND vigente_desde <= $3 AND (vigente_hasta IS NULL OR vigente_hasta >= $3)
        ORDER BY vigente_desde DESC LIMIT 1`, [s.eid, diaSemanaChile(), hoy]);
    const ultimo = registros[registros.length - 1];
    return { hoy, sede, jornada, registros, siguiente: !ultimo || ultimo.tipo === 'salida' ? 'entrada' : 'salida' };
  }

  /** Registra entrada o salida (se alterna sola). La hora la pone el servidor, no el teléfono. */
  @Post()
  async marcar(@UsuarioActual() s: Sesion, @Body(new Zod(MarcajeDto)) dto: z.infer<typeof MarcajeDto>, @Ip() ip: string, @Headers('user-agent') ua?: string) {
    return this.db.tx(async (q) => {
      const ultimo = (await q.query<{ tipo: string; registrado_en: Date }>(
        `SELECT tipo, registrado_en FROM marcaje WHERE empleado_id = $1 ORDER BY registrado_en DESC LIMIT 1`, [s.eid]))[0];
      const mismoDia = ultimo && hoyChile(new Date(ultimo.registrado_en)) === hoyChile();
      const tipo = mismoDia && ultimo.tipo === 'entrada' ? 'salida' : 'entrada';
      const m = await registrarMarcaje(q, s.eid, { tipo, registradoEn: new Date(), ...dto, dispositivo: dto.dispositivo ?? ua ?? null, ip });
      await auditar(q, { usuarioId: s.sub, accion: tipo === 'entrada' ? 'REGISTRO_ENTRADA' : 'REGISTRO_SALIDA', entidad: 'marcaje', registroId: m.id, ip });
      return {
        ...m,
        aviso: m.dentro_geocerca ? null : `Marcaste a ${m.distancia_m} m de tu sede. Quedará registrado como fuera del radio permitido.`,
        comprobante: 'Te enviaremos el comprobante a tu correo.',
      };
    });
  }
}
