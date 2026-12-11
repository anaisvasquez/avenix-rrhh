import { BadRequestException, Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { Db, Queryable } from '../db/db';
import { Admin, auditar, DB, UsuarioActual, Zod } from '../common/nest';
import { Sesion } from '../common/tokens';
import { Alcance, destinatarios, fecha, NOMBRE_ALCANCE } from './alcance';
import { EliminarDto } from '../admin/admin';

const CapacitacionDto = z.object({
  titulo: z.string().trim().min(3, 'Escribe un título').max(150),
  descripcion: z.string().trim().max(2000).optional(),
  categoria: z.string().trim().max(60).optional(),
  modalidad: z.enum(['online', 'presencial']),
  enlace: z.string().trim().url('Escribe un enlace válido (https://…)').optional(),
  lugar: z.string().trim().max(200).optional(),
  fecha: fecha.optional(),
  duracionHoras: z.number().positive('Debe ser mayor que cero').max(999).optional(),
  obligatoria: z.boolean().default(false),
  /** Solo cursos voluntarios: cantidad máxima de inscritos (vacío = sin límite). */
  cupos: z.number().int('Usa un número entero').positive('Debe ser mayor que cero').max(10000).optional(),
  seleccion: z.enum(['orden_llegada', 'rrhh']).default('orden_llegada'),
  alcance: Alcance,
  valorAlcance: z.string().uuid().optional(),
  fechaLimite: fecha.optional(),
})
  .refine((d) => d.alcance === 'todos' || d.valorAlcance, { message: 'Elige a quién va dirigida', path: ['valorAlcance'] })
  .refine((d) => d.modalidad !== 'online' || d.enlace, { message: 'Agrega el enlace al curso', path: ['enlace'] })
  .refine((d) => d.modalidad !== 'presencial' || d.lugar, { message: 'Indica dónde se realizará', path: ['lugar'] });

/** Nota de un curso en escala chilena, con un decimal. */
const NotaDto = z.object({
  nota: z.number().min(1, 'La nota va de 1,0 a 7,0').max(7, 'La nota va de 1,0 a 7,0')
    .refine((n) => Math.round(n * 10) === n * 10, 'Usa un solo decimal (ej.: 6,5)').nullable(),
});

/** Cupos ocupados: inscritos y quienes ya completaron. */
const OCUPADOS = `(SELECT count(*) FROM capacitacion_participante x WHERE x.capacitacion_id = c.id AND x.estado IN ('inscrito', 'completada'))::int`;

const SELECT_MIA = `
  SELECT c.id, c.titulo, c.descripcion, c.categoria, c.modalidad, c.enlace, c.lugar, c.fecha, c.duracion_horas, c.obligatoria, c.fecha_limite,
         c.cupos, c.seleccion, ${OCUPADOS} ocupados, c.creada_en, p.estado, p.inscrito_en, p.completada_en, p.postulado_en, p.nota::float nota,
         CASE WHEN p.estado = 'lista_espera' THEN (SELECT count(*) FROM capacitacion_participante w
           WHERE w.capacitacion_id = c.id AND w.estado = 'lista_espera' AND w.postulado_en <= p.postulado_en)::int END lugar_espera
    FROM capacitacion_participante p JOIN capacitacion c ON c.id = p.capacitacion_id`;

/** Bloquea la capacitación (para contar cupos sin carreras) y devuelve sus datos. */
async function bloquear(q: Queryable, id: string) {
  const c = (await q.query<{ id: string; obligatoria: boolean; cupos: number | null; seleccion: string }>(
    `SELECT id, obligatoria, cupos, seleccion FROM capacitacion WHERE id = $1 AND eliminado_en IS NULL FOR UPDATE`, [id]))[0];
  if (!c) throw new NotFoundException('Capacitación no encontrada.');
  const ocupados = (await q.query<{ n: number }>(
    `SELECT count(*)::int n FROM capacitacion_participante WHERE capacitacion_id = $1 AND estado IN ('inscrito', 'completada')`, [id]))[0].n;
  return { ...c, ocupados, hayCupo: c.cupos == null || ocupados < c.cupos };
}

/** Si se libera un cupo en un curso por orden de llegada, entra el primero de la lista de espera. */
async function correrLista(q: Queryable, id: string) {
  const c = await bloquear(q, id);
  if (c.seleccion !== 'orden_llegada' || !c.hayCupo) return null;
  return (await q.query<{ empleado_id: string }>(
    `UPDATE capacitacion_participante SET estado = 'inscrito', inscrito_en = now()
      WHERE capacitacion_id = $1 AND empleado_id = (
        SELECT empleado_id FROM capacitacion_participante WHERE capacitacion_id = $1 AND estado = 'lista_espera' ORDER BY postulado_en LIMIT 1)
      RETURNING empleado_id`, [id]))[0]?.empleado_id ?? null;
}

// =====================================================================
// Panel: crear capacitaciones y seguir el avance
// =====================================================================
@Controller('admin/capacitaciones')
@Admin()
export class AdminCapacitacionesController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async listar() {
    return this.db.query(
      `SELECT c.id, c.titulo, c.descripcion, c.categoria, c.modalidad, c.enlace, c.lugar, c.fecha, c.duracion_horas, c.obligatoria,
              c.cupos, c.seleccion, c.alcance, ${NOMBRE_ALCANCE('c')} nombre_alcance, c.fecha_limite, c.creada_en,
              count(p.empleado_id)::int total,
              count(*) FILTER (WHERE p.estado = 'inscrito')::int inscritos,
              count(*) FILTER (WHERE p.estado = 'completada')::int completadas,
              count(*) FILTER (WHERE p.estado = 'postulado')::int postulados,
              count(*) FILTER (WHERE p.estado = 'lista_espera')::int en_espera
         FROM capacitacion c LEFT JOIN capacitacion_participante p ON p.capacitacion_id = c.id
        WHERE c.eliminado_en IS NULL
        GROUP BY c.id ORDER BY c.creada_en DESC`);
  }

  /** Elimina una capacitación creada por error: deja de verse en el panel y en el celular (el historial se conserva). */
  @Post(':id/eliminar')
  async eliminar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(EliminarDto)) dto: z.infer<typeof EliminarDto>) {
    const r = await this.db.one(
      `UPDATE capacitacion SET eliminado_en = now(), eliminado_por = $2, motivo_eliminacion = $3
        WHERE id = $1 AND eliminado_en IS NULL RETURNING titulo`, [id, s.sub, dto.motivo ?? null]);
    if (!r) throw new NotFoundException('La capacitación no existe o ya fue eliminada.');
    await auditar(this.db, { usuarioId: s.sub, accion: 'ELIMINAR_CAPACITACION', entidad: 'capacitacion', registroId: id, motivo: dto.motivo, despues: r });
    return r;
  }

  @Post()
  async crear(@UsuarioActual() s: Sesion, @Body(new Zod(CapacitacionDto)) dto: z.infer<typeof CapacitacionDto>) {
    return this.db.tx(async (q) => {
      const c = (await q.query<{ id: string }>(
        `INSERT INTO capacitacion (titulo, descripcion, categoria, modalidad, enlace, lugar, fecha, duracion_horas, obligatoria, cupos, seleccion,
           alcance, valor_alcance, fecha_limite, creada_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [dto.titulo, dto.descripcion || null, dto.categoria || null, dto.modalidad, dto.enlace || null, dto.lugar || null, dto.fecha ?? null,
          dto.duracionHoras ?? null, dto.obligatoria, dto.obligatoria ? null : dto.cupos ?? null, dto.seleccion,
          dto.alcance, dto.alcance === 'todos' ? null : dto.valorAlcance, dto.fechaLimite ?? null, s.sub]))[0];
      const dest = await destinatarios(q, dto.alcance, dto.valorAlcance);
      // Las obligatorias quedan inscritas de inmediato; en las voluntarias cada persona decide si postula.
      // Una sola consulta para todos: con la base remota, una por persona tarda minutos.
      await q.query(
        `INSERT INTO capacitacion_participante (capacitacion_id, empleado_id, estado, inscrito_en)
         SELECT $1, unnest($2::uuid[]), $3, $4`,
        [c.id, dest, dto.obligatoria ? 'inscrito' : 'pendiente', dto.obligatoria ? new Date() : null]);
      await auditar(q, { usuarioId: s.sub, accion: 'CREAR_CAPACITACION', entidad: 'capacitacion', registroId: c.id, despues: { ...dto, participantes: dest.length } });
      return { id: c.id, participantes: dest.length };
    });
  }

  @Get(':id/participantes')
  async participantes(@Param('id', ParseUUIDPipe) id: string) {
    return this.db.query(
      `SELECT e.id, e.nombres, e.apellidos, e.email, e.rut, ca.nombre cargo, s.nombre sucursal, p.estado, p.postulado_en, p.inscrito_en, p.completada_en, p.nota::float nota
         FROM capacitacion_participante p JOIN empleado e ON e.id = p.empleado_id
         LEFT JOIN sucursal s ON s.id = e.sucursal_id LEFT JOIN cargo ca ON ca.id = e.cargo_id
        WHERE p.capacitacion_id = $1
        ORDER BY CASE p.estado WHEN 'postulado' THEN 0 WHEN 'lista_espera' THEN 1 WHEN 'inscrito' THEN 2 WHEN 'completada' THEN 3
                 WHEN 'pendiente' THEN 4 ELSE 5 END, p.postulado_en NULLS LAST, e.apellidos`, [id]);
  }

  /** RRHH acepta una postulación (o saca a alguien de la lista de espera) si quedan cupos. */
  @Post(':id/participantes/:empleadoId/aceptar')
  async aceptar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Param('empleadoId', ParseUUIDPipe) empleadoId: string) {
    return this.db.tx(async (q) => {
      const c = await bloquear(q, id);
      if (!c.hayCupo) throw new ConflictException(`No quedan cupos (${c.cupos} de ${c.cupos} ocupados).`);
      const r = (await q.query(
        `UPDATE capacitacion_participante SET estado = 'inscrito', inscrito_en = now()
          WHERE capacitacion_id = $1 AND empleado_id = $2 AND estado IN ('postulado', 'lista_espera', 'rechazado') RETURNING estado`, [id, empleadoId]))[0];
      if (!r) throw new NotFoundException('Esa persona no tiene una postulación pendiente.');
      await auditar(q, { usuarioId: s.sub, accion: 'ACEPTAR_POSTULACION', entidad: 'capacitacion', registroId: id, despues: { empleadoId } });
      return r;
    });
  }

  @Post(':id/participantes/:empleadoId/rechazar')
  async rechazar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Param('empleadoId', ParseUUIDPipe) empleadoId: string) {
    return this.db.tx(async (q) => {
      const r = (await q.query<{ antes: string }>(
        `UPDATE capacitacion_participante p SET estado = 'rechazado', inscrito_en = NULL
           FROM capacitacion_participante a WHERE a.capacitacion_id = p.capacitacion_id AND a.empleado_id = p.empleado_id
            AND p.capacitacion_id = $1 AND p.empleado_id = $2 AND p.estado IN ('postulado', 'lista_espera', 'inscrito')
          RETURNING a.estado antes`, [id, empleadoId]))[0];
      if (!r) throw new NotFoundException('Esa persona no tiene una postulación o inscripción que rechazar.');
      const entra = r.antes === 'inscrito' ? await correrLista(q, id) : null;
      await auditar(q, { usuarioId: s.sub, accion: 'RECHAZAR_POSTULACION', entidad: 'capacitacion', registroId: id, despues: { empleadoId, entraDesdeEspera: entra } });
      return { estado: 'rechazado' };
    });
  }

  /** RRHH registra que la persona aprobó o asistió (típico en las presenciales), con su nota si la hay. */
  @Post(':id/participantes/:empleadoId/completar')
  async completar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Param('empleadoId', ParseUUIDPipe) empleadoId: string,
    @Body(new Zod(NotaDto.partial())) dto: { nota?: number | null }) {
    const r = await this.db.one(
      `UPDATE capacitacion_participante SET estado = 'completada', completada_en = now(), inscrito_en = coalesce(inscrito_en, now()), nota = $3
        WHERE capacitacion_id = $1 AND empleado_id = $2 AND estado = 'inscrito' RETURNING estado, completada_en, nota`, [id, empleadoId, dto.nota ?? null]);
    if (!r) throw new NotFoundException('Solo se puede marcar como completada a una persona inscrita.');
    await auditar(this.db, { usuarioId: s.sub, accion: 'COMPLETAR_CAPACITACION', entidad: 'capacitacion', registroId: id, despues: { empleadoId, nota: dto.nota ?? null, por: 'rrhh' } });
    return r;
  }

  /** Registrar o corregir la nota (1,0 a 7,0) de quien ya completó el curso. null = sin nota. */
  @Post(':id/participantes/:empleadoId/nota')
  async nota(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Param('empleadoId', ParseUUIDPipe) empleadoId: string,
    @Body(new Zod(NotaDto)) dto: z.infer<typeof NotaDto>) {
    const r = await this.db.one(
      `UPDATE capacitacion_participante SET nota = $3 WHERE capacitacion_id = $1 AND empleado_id = $2 AND estado = 'completada' RETURNING nota`,
      [id, empleadoId, dto.nota]);
    if (!r) throw new NotFoundException('Solo se puede poner nota a quien ya completó el curso.');
    await auditar(this.db, { usuarioId: s.sub, accion: 'NOTA_CAPACITACION', entidad: 'capacitacion', registroId: id, despues: { empleadoId, nota: dto.nota } });
    return r;
  }
}

// =====================================================================
// Celular: mis capacitaciones
// =====================================================================
@Controller('capacitaciones')
export class CapacitacionesController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async mias(@UsuarioActual() s: Sesion) {
    return this.db.query(
      `${SELECT_MIA} WHERE p.empleado_id = $1 AND c.eliminado_en IS NULL
        ORDER BY CASE p.estado WHEN 'completada' THEN 1 ELSE 0 END, c.obligatoria DESC, coalesce(c.fecha_limite, c.fecha) NULLS LAST, c.creada_en DESC`, [s.eid]);
  }

  /**
   * Postular a un curso voluntario. Por orden de llegada: queda inscrito si hay cupo, si no, en lista de espera.
   * Con selección de RRHH: queda postulado hasta que RRHH responda.
   */
  @Post(':id/postular')
  async postular(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.tx(async (q) => {
      const c = await bloquear(q, id);
      if (c.obligatoria) throw new BadRequestException('Esta capacitación es obligatoria: ya estás inscrito/a.');
      const estado = c.seleccion === 'rrhh' ? 'postulado' : c.hayCupo ? 'inscrito' : 'lista_espera';
      const r = (await q.query(
        `UPDATE capacitacion_participante SET estado = $3, postulado_en = now(), inscrito_en = CASE WHEN $3 = 'inscrito' THEN now() END
          WHERE capacitacion_id = $1 AND empleado_id = $2 AND estado = 'pendiente' RETURNING estado`, [id, s.eid, estado]))[0];
      if (!r) throw new NotFoundException('No tienes una invitación disponible para postular a esta capacitación.');
      await auditar(q, { usuarioId: s.sub, accion: 'POSTULAR_CAPACITACION', entidad: 'capacitacion', registroId: id, despues: { estado } });
      return r;
    });
  }

  /** Retirar la postulación o la inscripción de un curso voluntario (libera el cupo para la lista de espera). */
  @Post(':id/retirar')
  async retirar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.tx(async (q) => {
      const c = await bloquear(q, id);
      if (c.obligatoria) throw new BadRequestException('No puedes retirarte de una capacitación obligatoria.');
      const r = (await q.query<{ antes: string }>(
        `UPDATE capacitacion_participante p SET estado = 'pendiente', postulado_en = NULL, inscrito_en = NULL
           FROM capacitacion_participante a WHERE a.capacitacion_id = p.capacitacion_id AND a.empleado_id = p.empleado_id
            AND p.capacitacion_id = $1 AND p.empleado_id = $2 AND p.estado IN ('postulado', 'lista_espera', 'inscrito')
          RETURNING a.estado antes`, [id, s.eid]))[0];
      if (!r) throw new NotFoundException('No tienes una postulación o inscripción activa en esta capacitación.');
      const entra = r.antes === 'inscrito' ? await correrLista(q, id) : null;
      await auditar(q, { usuarioId: s.sub, accion: 'RETIRAR_CAPACITACION', entidad: 'capacitacion', registroId: id, despues: { entraDesdeEspera: entra } });
      return { estado: 'pendiente' };
    });
  }

  /** Solo las online: la persona declara que terminó el curso. Las presenciales las completa RRHH. */
  @Post(':id/completar')
  async completar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.db.one<{ modalidad: string; estado: string }>(
      `SELECT c.modalidad, p.estado FROM capacitacion c JOIN capacitacion_participante p ON p.capacitacion_id = c.id AND p.empleado_id = $2
        WHERE c.id = $1 AND c.eliminado_en IS NULL`, [id, s.eid]);
    if (!c) throw new NotFoundException('Esta capacitación no está asignada a ti.');
    if (c.modalidad !== 'online') throw new BadRequestException('Las capacitaciones presenciales las marca RRHH después de tu asistencia.');
    if (c.estado === 'completada') throw new BadRequestException('Ya marcaste esta capacitación como completada.');
    if (c.estado !== 'inscrito') throw new BadRequestException('Primero debes estar inscrito/a en la capacitación.');
    const r = await this.db.one(
      `UPDATE capacitacion_participante SET estado = 'completada', completada_en = now()
        WHERE capacitacion_id = $1 AND empleado_id = $2 RETURNING estado, completada_en`, [id, s.eid]);
    await auditar(this.db, { usuarioId: s.sub, accion: 'COMPLETAR_CAPACITACION', entidad: 'capacitacion', registroId: id, despues: { por: 'colaborador' } });
    return r;
  }
}
