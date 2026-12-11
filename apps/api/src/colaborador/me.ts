import { BadRequestException, Body, Controller, Get, Inject, Put } from '@nestjs/common';
import { z } from 'zod';
import { Db } from '../db/db';
import { auditar, DB, UsuarioActual, Zod } from '../common/nest';
import { Sesion } from '../common/tokens';
import { contrasteConBlanco, diaSemanaChile, hoyChile } from '../common/util';
import { calcularSaldos } from './saldos';

/**
 * Foto de perfil: la app la recorta y reduce a un cuadrado pequeño (JPEG/WebP/PNG) y la envía como data URL.
 * Se guarda tal cual en la configuración de la cuenta (unos 20–40 KB), así no depende de un almacén de archivos.
 */
const FOTO = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const MAX_FOTO = 400_000;

const ConfigDto = z.object({
  colorTema: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Usa un color en formato #RRGGBB').optional(),
  /** Color del panel de escritorio (null = azul AVENIX). */
  colorPanel: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Usa un color en formato #RRGGBB').nullable().optional(),
  urlFoto: z.string().max(MAX_FOTO, 'La foto es muy pesada. Prueba con otra.').regex(FOTO, 'La foto debe ser una imagen JPG, PNG o WebP.').nullable().optional(),
  notificaciones: z.boolean().optional(),
});

/** En la auditoría no se guarda la imagen completa, solo si había foto. */
const sinFoto = (c: any) => (c ? { ...c, url_foto: c.url_foto ? '[foto]' : null } : c);

@Controller('me')
export class MeController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Perfil (solo lectura) y preferencias de la cuenta. */
  @Get()
  async perfil(@UsuarioActual() s: Sesion) {
    const p = await this.db.one(
      `SELECT e.codigo, e.rut, e.nombres, e.apellidos, e.email, e.telefono, e.fecha_nacimiento, e.direccion,
              e.tipo_contrato, e.fecha_ingreso, e.fecha_termino, e.situacion, e.horas_semanales,
              c.nombre cargo, a.nombre area, su.nombre sucursal, af.nombre afp, sa.nombre salud,
              u.codigo usuario_codigo, u.rol, u.acceso_escritorio,
              COALESCE(cf.color_tema, '#1F3E6D') color_tema, cf.color_panel, cf.url_foto, COALESCE(cf.notificaciones, true) notificaciones
         FROM empleado e JOIN usuario u ON u.empleado_id = e.id
         LEFT JOIN cargo c ON c.id = e.cargo_id LEFT JOIN area a ON a.id = e.area_id
         LEFT JOIN sucursal su ON su.id = e.sucursal_id LEFT JOIN afp af ON af.codigo = e.afp_codigo
         LEFT JOIN institucion_salud sa ON sa.codigo = e.salud_codigo
         LEFT JOIN configuracion_usuario cf ON cf.usuario_id = u.id
        WHERE u.id = $1`, [s.sub]);
    return p;
  }

  /** Pantalla de inicio de la app móvil. */
  @Get('inicio')
  async inicio(@UsuarioActual() s: Sesion) {
    const hoy = hoyChile();
    const [mes, dia] = [Number(hoy.slice(5, 7)), Number(hoy.slice(8, 10))];
    const cumpleanios = await this.db.query(
      `SELECT e.nombres, e.apellidos, c.nombre cargo, extract(day FROM e.fecha_nacimiento)::int dia, cf.url_foto foto
         FROM empleado e LEFT JOIN cargo c ON c.id = e.cargo_id
         LEFT JOIN usuario u ON u.empleado_id = e.id LEFT JOIN configuracion_usuario cf ON cf.usuario_id = u.id
        WHERE e.estado = 'activo' AND extract(month FROM e.fecha_nacimiento) = $1 AND extract(day FROM e.fecha_nacimiento) >= $2
        ORDER BY dia, e.nombres`, [mes, dia]);
    const docs = await this.db.one<{ n: number }>(
      `SELECT count(*)::int n FROM documento_destinatario dd JOIN documento d ON d.id = dd.documento_id
        WHERE dd.empleado_id = $1 AND d.requiere_firma AND dd.estado <> 'firmado' AND d.eliminado_en IS NULL`, [s.eid]);
    const jornada = await this.db.one(
      `SELECT to_char(hora_entrada, 'HH24:MI') entrada, to_char(hora_salida, 'HH24:MI') salida, minutos_colacion
         FROM jornada WHERE empleado_id = $1 AND dia_semana = $2 AND vigente_desde <= $3 AND (vigente_hasta IS NULL OR vigente_hasta >= $3)
        ORDER BY vigente_desde DESC LIMIT 1`, [s.eid, diaSemanaChile(), hoy]);
    const feriado = await this.db.one(`SELECT nombre FROM feriado WHERE fecha = $1`, [hoy]);
    const msj = await this.db.one<{ n: number }>(`SELECT count(*)::int n FROM mensaje_hilo WHERE empleado_id = $1 AND sin_leer_empleado`, [s.eid]);
    const liq = await this.db.one<{ n: number }>(
      `SELECT count(*)::int n FROM liquidacion WHERE empleado_id = $1 AND publicada_en IS NOT NULL AND recibida_en IS NULL`, [s.eid]);
    return {
      hoy,
      saldos: await calcularSaldos(this.db, s.eid, hoy),
      documentosPorFirmar: docs?.n ?? 0,
      liquidacionesPorFirmar: liq?.n ?? 0,
      mensajesSinLeer: msj?.n ?? 0,
      jornadaHoy: feriado ? null : jornada,
      feriadoHoy: feriado?.nombre ?? null,
      cumpleanios: cumpleanios.map((c: any) => ({ nombre: `${c.nombres.split(' ')[0]} ${c.apellidos.split(' ')[0]}`, cargo: c.cargo, dia: c.dia, esHoy: c.dia === dia, foto: c.foto ?? null })),
    };
  }

  /** Preferencias de la cuenta: solo afectan a esta persona. */
  @Put('configuracion')
  async configurar(@UsuarioActual() s: Sesion, @Body(new Zod(ConfigDto)) dto: z.infer<typeof ConfigDto>) {
    for (const c of [dto.colorTema, dto.colorPanel]) {
      if (c && contrasteConBlanco(c) < 4.5) {
        throw new BadRequestException('Ese color es muy claro: el texto blanco no se leería. Elige uno más oscuro.');
      }
    }
    const antes = await this.db.one(`SELECT color_tema, color_panel, url_foto, notificaciones FROM configuracion_usuario WHERE usuario_id = $1`, [s.sub]);
    const r = await this.db.one(
      `INSERT INTO configuracion_usuario (usuario_id, color_tema, url_foto, notificaciones, color_panel)
       VALUES ($1, COALESCE($2, '#1F3E6D'), $3, COALESCE($4, true), $6)
       ON CONFLICT (usuario_id) DO UPDATE SET
         color_tema = COALESCE($2, configuracion_usuario.color_tema),
         url_foto = CASE WHEN $5 THEN $3 ELSE configuracion_usuario.url_foto END,
         notificaciones = COALESCE($4, configuracion_usuario.notificaciones),
         color_panel = CASE WHEN $7 THEN $6 ELSE configuracion_usuario.color_panel END
       RETURNING color_tema, color_panel, url_foto, notificaciones`,
      [s.sub, dto.colorTema?.toUpperCase() ?? null, dto.urlFoto ?? null, dto.notificaciones ?? null, dto.urlFoto !== undefined,
        dto.colorPanel?.toUpperCase() ?? null, dto.colorPanel !== undefined]);
    await auditar(this.db, { usuarioId: s.sub, accion: 'ACTUALIZAR_CONFIGURACION', entidad: 'configuracion_usuario', registroId: s.sub, antes: sinFoto(antes), despues: sinFoto(r) });
    return r;
  }
}
