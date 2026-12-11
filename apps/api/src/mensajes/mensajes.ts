import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Db, Queryable } from '../db/db';
import { Admin, auditar, DB, UsuarioActual, Zod } from '../common/nest';
import { Sesion } from '../common/tokens';

const CATEGORIAS = ['consulta', 'remuneraciones', 'vacaciones', 'documentos', 'asistencia', 'otro'] as const;

const NuevoHiloDto = z.object({
  asunto: z.string().trim().min(3, 'Escribe un asunto').max(120),
  categoria: z.enum(CATEGORIAS).default('consulta'),
  texto: z.string().trim().min(1, 'Escribe tu mensaje').max(4000, 'El mensaje es muy largo'),
});
const MensajeDto = z.object({ texto: z.string().trim().min(1, 'Escribe tu mensaje').max(4000, 'El mensaje es muy largo') });

/** Columnas de la lista de conversaciones, con el último mensaje. */
const SELECT_HILO = `
  SELECT h.id, h.asunto, h.categoria, h.estado, h.sin_leer_rrhh, h.sin_leer_empleado, h.creado_en, h.actualizado_en,
         e.id empleado_id, e.nombres, e.apellidos, e.rut, c.nombre cargo,
         u.texto ultimo_texto, u.de_rrhh ultimo_de_rrhh, u.creado_en ultimo_en,
         (SELECT count(*)::int FROM mensaje m WHERE m.hilo_id = h.id) cantidad
    FROM mensaje_hilo h JOIN empleado e ON e.id = h.empleado_id LEFT JOIN cargo c ON c.id = e.cargo_id
    LEFT JOIN LATERAL (SELECT texto, de_rrhh, creado_en FROM mensaje m WHERE m.hilo_id = h.id ORDER BY creado_en DESC LIMIT 1) u ON true`;

async function conversacion(q: Queryable, id: string, empleadoId?: string) {
  const hilo = (await q.query(`${SELECT_HILO} WHERE h.id = $1 ${empleadoId ? 'AND h.empleado_id = $2' : ''}`, empleadoId ? [id, empleadoId] : [id]))[0];
  if (!hilo) throw new NotFoundException('Conversación no encontrada.');
  const mensajes = await q.query(
    `SELECT m.id, m.texto, m.de_rrhh, m.creado_en, a.nombres || ' ' || a.apellidos autor
       FROM mensaje m JOIN usuario us ON us.id = m.autor_id JOIN empleado a ON a.id = us.empleado_id
      WHERE m.hilo_id = $1 ORDER BY m.creado_en`, [id]);
  return { ...hilo, mensajes };
}

// =====================================================================
// Celular: el trabajador escribe a RRHH y ve las respuestas
// =====================================================================
@Controller('mensajes')
export class MensajesController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async mios(@UsuarioActual() s: Sesion) {
    return this.db.query(`${SELECT_HILO} WHERE h.empleado_id = $1 ORDER BY h.actualizado_en DESC`, [s.eid]);
  }

  @Post()
  async nuevo(@UsuarioActual() s: Sesion, @Body(new Zod(NuevoHiloDto)) dto: z.infer<typeof NuevoHiloDto>) {
    return this.db.tx(async (q) => {
      const h = (await q.query<{ id: string }>(
        `INSERT INTO mensaje_hilo (empleado_id, asunto, categoria) VALUES ($1, $2, $3) RETURNING id`, [s.eid, dto.asunto, dto.categoria]))[0];
      await q.query(`INSERT INTO mensaje (hilo_id, autor_id, de_rrhh, texto) VALUES ($1, $2, false, $3)`, [h.id, s.sub, dto.texto]);
      await auditar(q, { usuarioId: s.sub, accion: 'ENVIAR_MENSAJE', entidad: 'mensaje_hilo', registroId: h.id, despues: { asunto: dto.asunto, categoria: dto.categoria } });
      return conversacion(q, h.id, s.eid);
    });
  }

  /** Abrir una conversación la marca como leída para el trabajador. */
  @Get(':id')
  async ver(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    await this.db.query(`UPDATE mensaje_hilo SET sin_leer_empleado = false WHERE id = $1 AND empleado_id = $2`, [id, s.eid]);
    return conversacion(this.db, id, s.eid);
  }

  @Post(':id')
  async responder(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(MensajeDto)) dto: z.infer<typeof MensajeDto>) {
    return this.db.tx(async (q) => {
      const h = (await q.query<{ estado: string }>(`SELECT estado FROM mensaje_hilo WHERE id = $1 AND empleado_id = $2 FOR UPDATE`, [id, s.eid]))[0];
      if (!h) throw new NotFoundException('Conversación no encontrada.');
      if (h.estado === 'cerrado') throw new BadRequestException('Esta conversación está cerrada. Escribe un mensaje nuevo si necesitas algo más.');
      await q.query(`INSERT INTO mensaje (hilo_id, autor_id, de_rrhh, texto) VALUES ($1, $2, false, $3)`, [id, s.sub, dto.texto]);
      await q.query(`UPDATE mensaje_hilo SET estado = 'abierto', sin_leer_rrhh = true, actualizado_en = now() WHERE id = $1`, [id]);
      return conversacion(q, id, s.eid);
    });
  }
}

// =====================================================================
// Panel: bandeja de mensajes de RRHH
// =====================================================================
@Controller('admin/mensajes')
@Admin()
export class AdminMensajesController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Bandeja: por estado ("sin_leer" muestra solo las que tienen mensajes nuevos) y búsqueda por nombre, RUT o asunto. */
  @Get()
  async bandeja(@Query('estado') estado?: string, @Query('q') texto?: string) {
    const filtros: string[] = [];
    const params: unknown[] = [];
    if (estado === 'sin_leer') filtros.push('h.sin_leer_rrhh');
    else if (estado && ['abierto', 'respondido', 'cerrado'].includes(estado)) {
      params.push(estado);
      filtros.push(`h.estado = $${params.length}`);
    }
    if (texto?.trim()) {
      const plano = texto.trim().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      params.push(`%${plano}%`);
      filtros.push(`translate(lower(e.nombres || ' ' || e.apellidos || ' ' || h.asunto || ' ' || replace(e.rut, '.', '')), 'áéíóúüñ', 'aeiouun') LIKE $${params.length}`);
    }
    return this.db.query(
      `${SELECT_HILO} ${filtros.length ? `WHERE ${filtros.join(' AND ')}` : ''}
        ORDER BY h.sin_leer_rrhh DESC, h.actualizado_en DESC LIMIT 300`, params);
  }

  /** Contadores para el menú y los filtros. */
  @Get('resumen/contadores')
  async contadores() {
    return this.db.one(
      `SELECT count(*) FILTER (WHERE sin_leer_rrhh)::int sin_leer, count(*) FILTER (WHERE estado = 'abierto')::int abiertos,
              count(*) FILTER (WHERE estado = 'respondido')::int respondidos, count(*) FILTER (WHERE estado = 'cerrado')::int cerrados,
              count(*)::int todos
         FROM mensaje_hilo`);
  }

  /** Abrir una conversación la marca como leída para RRHH. */
  @Get(':id')
  async ver(@Param('id', ParseUUIDPipe) id: string) {
    await this.db.query(`UPDATE mensaje_hilo SET sin_leer_rrhh = false WHERE id = $1`, [id]);
    return conversacion(this.db, id);
  }

  @Post(':id')
  async responder(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(MensajeDto)) dto: z.infer<typeof MensajeDto>) {
    return this.db.tx(async (q) => {
      const h = (await q.query(`SELECT id FROM mensaje_hilo WHERE id = $1 FOR UPDATE`, [id]))[0];
      if (!h) throw new NotFoundException('Conversación no encontrada.');
      await q.query(`INSERT INTO mensaje (hilo_id, autor_id, de_rrhh, texto) VALUES ($1, $2, true, $3)`, [id, s.sub, dto.texto]);
      await q.query(
        `UPDATE mensaje_hilo SET estado = 'respondido', sin_leer_rrhh = false, sin_leer_empleado = true, actualizado_en = now(),
                cerrado_por = NULL, cerrado_en = NULL WHERE id = $1`, [id]);
      await auditar(q, { usuarioId: s.sub, accion: 'RESPONDER_MENSAJE', entidad: 'mensaje_hilo', registroId: id });
      return conversacion(q, id);
    });
  }

  @Post(':id/cerrar')
  async cerrar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.db.one(
      `UPDATE mensaje_hilo SET estado = 'cerrado', sin_leer_rrhh = false, cerrado_por = $2, cerrado_en = now()
        WHERE id = $1 AND estado <> 'cerrado' RETURNING id, estado`, [id, s.sub]);
    if (!r) throw new NotFoundException('La conversación no existe o ya está cerrada.');
    await auditar(this.db, { usuarioId: s.sub, accion: 'CERRAR_MENSAJE', entidad: 'mensaje_hilo', registroId: id });
    return r;
  }

  @Post(':id/reabrir')
  async reabrir(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.db.one(
      `UPDATE mensaje_hilo SET estado = 'abierto', cerrado_por = NULL, cerrado_en = NULL WHERE id = $1 AND estado = 'cerrado' RETURNING id, estado`, [id]);
    if (!r) throw new NotFoundException('La conversación no está cerrada.');
    await auditar(this.db, { usuarioId: s.sub, accion: 'REABRIR_MENSAJE', entidad: 'mensaje_hilo', registroId: id });
    return r;
  }
}
