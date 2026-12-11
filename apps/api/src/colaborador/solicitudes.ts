import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { diasHabiles } from '@avenix/payroll-cl';
import { z } from 'zod';
import { Db, Queryable } from '../db/db';
import { auditar, DB, UsuarioActual, Zod } from '../common/nest';
import { Sesion } from '../common/tokens';
import { calcularSaldos } from './saldos';

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa el formato AAAA-MM-DD');
const SolicitudDto = z.object({
  tipo: z.enum(['vacaciones', 'administrativo', 'permiso_con_goce', 'permiso_sin_goce', 'llegada_tarde']),
  fechaInicio: fecha,
  fechaFin: fecha,
  comentario: z.string().max(500).optional(),
}).refine((d) => d.fechaFin >= d.fechaInicio, { message: 'La fecha de término debe ser igual o posterior a la de inicio', path: ['fechaFin'] });

export async function feriadosEntre(q: Queryable, desde: string, hasta: string): Promise<string[]> {
  return (await q.query<{ fecha: string }>(`SELECT fecha FROM feriado WHERE fecha BETWEEN $1 AND $2`, [desde, hasta])).map((f) => f.fecha);
}

export const SELECT_SOLICITUD = `
  SELECT s.id, s.tipo, t.nombre tipo_nombre, s.fecha_inicio, s.fecha_fin, s.dias_habiles, s.dias_corridos, s.comentario,
         s.estado, s.motivo_rechazo, s.resuelto_en, s.creado_en,
         e.id empleado_id, e.codigo empleado_codigo, e.nombres, e.apellidos, e.fecha_ingreso, c.nombre cargo
    FROM solicitud s JOIN tipo_solicitud t ON t.codigo = s.tipo
    JOIN empleado e ON e.id = s.empleado_id LEFT JOIN cargo c ON c.id = e.cargo_id`;

@Controller('solicitudes')
export class SolicitudesController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async mias(@UsuarioActual() s: Sesion) {
    return this.db.query(`${SELECT_SOLICITUD} WHERE s.empleado_id = $1 ORDER BY s.fecha_inicio DESC`, [s.eid]);
  }

  /** Calcula días hábiles sin guardar nada (para mostrar el resumen antes de enviar). */
  @Post('simular')
  async simular(@UsuarioActual() s: Sesion, @Body(new Zod(SolicitudDto)) dto: z.infer<typeof SolicitudDto>) {
    const { habiles, corridos } = diasHabiles(dto.fechaInicio, dto.fechaFin, await feriadosEntre(this.db, dto.fechaInicio, dto.fechaFin));
    return { diasHabiles: habiles, diasCorridos: corridos, saldos: await calcularSaldos(this.db, s.eid) };
  }

  @Post()
  async crear(@UsuarioActual() s: Sesion, @Body(new Zod(SolicitudDto)) dto: z.infer<typeof SolicitudDto>) {
    return this.db.tx(async (q) => {
      const { habiles, corridos } = diasHabiles(dto.fechaInicio, dto.fechaFin, await feriadosEntre(q, dto.fechaInicio, dto.fechaFin));
      if (dto.tipo !== 'llegada_tarde' && habiles === 0) throw new BadRequestException('El rango elegido no tiene días hábiles.');

      const choque = await q.query(
        `SELECT 1 FROM solicitud WHERE empleado_id = $1 AND estado IN ('pendiente', 'aprobada') AND tipo <> 'llegada_tarde'
            AND daterange(fecha_inicio, fecha_fin, '[]') && daterange($2::date, $3::date, '[]')`,
        [s.eid, dto.fechaInicio, dto.fechaFin]);
      if (dto.tipo !== 'llegada_tarde' && choque.length) throw new BadRequestException('Ya tienes una solicitud en esas fechas.');

      const saldos = await calcularSaldos(q, s.eid);
      if (dto.tipo === 'vacaciones' && habiles > saldos.vacaciones.disponibles) {
        throw new BadRequestException(`Pides ${habiles} días hábiles y tu saldo disponible es ${saldos.vacaciones.disponibles}.`);
      }
      if (dto.tipo === 'administrativo' && habiles > saldos.administrativos.disponibles) {
        throw new BadRequestException(`Te quedan ${saldos.administrativos.disponibles} días administrativos este año.`);
      }

      const automatica = dto.tipo === 'llegada_tarde';
      const r = (await q.query(
        `INSERT INTO solicitud (empleado_id, tipo, fecha_inicio, fecha_fin, dias_habiles, dias_corridos, comentario, estado, resuelto_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, estado, dias_habiles, dias_corridos`,
        [s.eid, dto.tipo, dto.fechaInicio, dto.fechaFin, dto.tipo === 'llegada_tarde' ? 0 : habiles, corridos,
          dto.comentario ?? null, automatica ? 'aprobada' : 'pendiente', automatica ? new Date() : null]))[0];
      await auditar(q, { usuarioId: s.sub, accion: 'CREAR_SOLICITUD', entidad: 'solicitud', registroId: r.id, despues: { ...dto, diasHabiles: habiles } });
      return r;
    });
  }

  @Post(':id/anular')
  async anular(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.db.one(
      `UPDATE solicitud SET estado = 'anulada', resuelto_en = now() WHERE id = $1 AND empleado_id = $2 AND estado = 'pendiente' RETURNING id, estado`,
      [id, s.eid]);
    if (!r) throw new NotFoundException('No encontramos una solicitud pendiente tuya con ese ID.');
    await auditar(this.db, { usuarioId: s.sub, accion: 'ANULAR_SOLICITUD', entidad: 'solicitud', registroId: id });
    return r;
  }
}
