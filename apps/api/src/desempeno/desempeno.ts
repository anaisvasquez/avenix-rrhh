import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put,
} from '@nestjs/common';
import { z } from 'zod';
import { Db, Queryable } from '../db/db';
import { Admin, auditar, DB, UsuarioActual, Zod } from '../common/nest';
import { Sesion } from '../common/tokens';
import { hoyChile } from '../common/util';
import { Alcance, destinatarios, fecha, NOMBRE_ALCANCE } from '../encuestas/alcance';
import { EliminarDto } from '../admin/admin';
import { AUTOMATICOS, calcularResultados, Categoria, congelar, indicadoresDe, promedio } from './resultado';

// =====================================================================
// Validaciones
// =====================================================================
export const IndicadorDto = z.object({
  tipo: z.enum(['ventas', 'capacitaciones', 'notas_cursos', 'asistencia', 'puntualidad', 'personalizado']),
  nombre: z.string().trim().min(2, 'Escribe el nombre del indicador').max(80),
  unidad: z.string().trim().max(40).optional(),
  peso: z.number().int('Usa un número entero').min(1, 'El peso mínimo es 1 %').max(100, 'El peso máximo es 100 %'),
  metaCursos: z.number().int('Usa un número entero').min(1, 'Debe ser al menos 1').max(50).optional(),
  /** Solo notas_cursos: nota promedio esperada (1,0 a 7,0). */
  metaNota: z.number().min(1, 'La nota va de 1,0 a 7,0').max(7, 'La nota va de 1,0 a 7,0').optional(),
  /** Solo asistencia y puntualidad: porcentaje esperado. */
  metaPct: z.number().gt(0, 'Debe ser mayor que 0 %').max(100, 'Máximo 100 %').optional(),
})
  .refine((i) => i.tipo !== 'capacitaciones' || i.metaCursos, { message: 'Indica cuántos cursos debe completar', path: ['metaCursos'] })
  .refine((i) => i.tipo !== 'notas_cursos' || i.metaNota, { message: 'Indica la nota promedio esperada', path: ['metaNota'] })
  .refine((i) => !['asistencia', 'puntualidad'].includes(i.tipo) || i.metaPct, { message: 'Indica el % esperado', path: ['metaPct'] });

/** Usa Capacitaciones (cursos completados o sus notas), así que necesita el rango de fechas del ciclo. */
const usaCursos = (indicadores: { tipo: string }[]) => indicadores.some((i) => AUTOMATICOS.includes(i.tipo as never));

export async function guardarIndicadores(q: Queryable, cicloId: string, indicadores: z.infer<typeof IndicadorDto>[]) {
  for (const [i, ind] of indicadores.entries()) {
    await q.query(
      `INSERT INTO evaluacion_indicador (ciclo_id, orden, tipo, nombre, unidad, peso, meta_cursos, meta_nota, meta_pct) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [cicloId, i + 1, ind.tipo, ind.nombre, ind.tipo === 'personalizado' ? ind.unidad || null : null, ind.peso,
        ind.tipo === 'capacitaciones' ? ind.metaCursos : null, ind.tipo === 'notas_cursos' ? ind.metaNota : null,
        ['asistencia', 'puntualidad'].includes(ind.tipo) ? ind.metaPct : null]);
  }
}

/** Cambiar los indicadores de un ciclo ya creado (por ejemplo, uno creado antes de que existieran). */
const IndicadoresCicloDto = z.object({
  fechaDesde: fecha.optional(),
  fechaHasta: fecha.optional(),
  indicadores: z.array(IndicadorDto).max(6, 'Máximo 6 indicadores'),
})
  .refine((d) => !d.fechaDesde || !d.fechaHasta || d.fechaDesde <= d.fechaHasta, { message: 'La fecha de inicio debe ser anterior al término', path: ['fechaHasta'] })
  .refine((d) => !usaCursos(d.indicadores) || (d.fechaDesde && d.fechaHasta),
    { message: 'Indica el rango de fechas: define qué capacitaciones cuentan', path: ['fechaDesde'] })
  .refine((d) => d.indicadores.reduce((a, i) => a + i.peso, 0) <= 100, { message: 'Los pesos de los indicadores suman más de 100 %', path: ['indicadores'] });

const CicloDto = z.object({
  titulo: z.string().trim().min(3, 'Escribe un título').max(150),
  descripcion: z.string().trim().max(2000).optional(),
  periodo: z.string().trim().max(80).optional(),
  fechaDesde: fecha.optional(),
  fechaHasta: fecha.optional(),
  alcance: Alcance,
  valorAlcance: z.string().uuid().optional(),
  fechaLimite: fecha.optional(),
  competencias: z.array(z.object({
    nombre: z.string().trim().min(2, 'Escribe el nombre de la competencia').max(80),
    descripcion: z.string().trim().max(300).optional(),
  })).min(1, 'Agrega al menos una competencia').max(15, 'Máximo 15 competencias'),
  metas: z.array(z.object({ texto: z.string().trim().min(3, 'Escribe la meta').max(300) })).max(3, 'Máximo 3 metas').default([]),
  indicadores: z.array(IndicadorDto).max(6, 'Máximo 6 indicadores').default([]),
})
  .refine((d) => d.alcance === 'todos' || d.valorAlcance, { message: 'Elige a quién va dirigida', path: ['valorAlcance'] })
  .refine((d) => !d.fechaLimite || d.fechaLimite >= hoyChile(), { message: 'El plazo no puede ser anterior a hoy', path: ['fechaLimite'] })
  .refine((d) => !d.fechaDesde || !d.fechaHasta || d.fechaDesde <= d.fechaHasta, { message: 'La fecha de inicio debe ser anterior al término', path: ['fechaHasta'] })
  .refine((d) => !usaCursos(d.indicadores) || (d.fechaDesde && d.fechaHasta),
    { message: 'Indica el rango de fechas: define qué capacitaciones cuentan', path: ['fechaDesde'] })
  .refine((d) => d.indicadores.reduce((a, i) => a + i.peso, 0) <= 100, { message: 'Los pesos de los indicadores suman más de 100 %', path: ['indicadores'] })
  .refine((d) => new Set(d.competencias.map((c) => c.nombre.toLowerCase())).size === d.competencias.length,
    { message: 'Hay competencias repetidas', path: ['competencias'] });

/** Lo que envía la persona (autoevaluación) o el evaluador: un puntaje por competencia y el % de cada meta. */
const RespuestasDto = z.object({
  puntajes: z.array(z.object({
    competenciaId: z.string().uuid(),
    puntaje: z.number().int().min(1, 'Va de 1 a 5').max(5, 'Va de 1 a 5'),
    comentario: z.string().trim().max(1000).optional(),
  })).max(15),
  metas: z.array(z.object({
    metaId: z.string().uuid(),
    cumplimiento: z.number().int('Usa un número entero').min(0, 'Va de 0 a 100').max(100, 'Va de 0 a 100'),
  })).max(3).default([]),
  comentario: z.string().trim().max(2000).optional(),
});
type Respuestas = z.infer<typeof RespuestasDto>;

/** Meta y logro de ventas o indicadores personalizados, para una o muchas personas a la vez. null + null = borrar. */
const ValoresDto = z.object({
  valores: z.array(z.object({
    empleadoId: z.string().uuid(),
    indicadorId: z.string().uuid(),
    meta: z.number().positive('La meta debe ser mayor que cero').max(1e12).nullable(),
    logro: z.number().min(0, 'El logro no puede ser negativo').max(1e12).nullable(),
  })).min(1, 'No hay cambios que guardar').max(5000),
});

interface Competencia { id: string; orden: number; nombre: string; descripcion: string | null }
interface Meta { id: string; orden: number; texto: string }

/** Revisa que estén todas las competencias y metas del ciclo (y nada más). Los errores usan el id como campo. */
async function validar(q: Queryable, cicloId: string, dto: Respuestas) {
  const competencias = await q.query<Competencia>(`SELECT id, orden, nombre FROM evaluacion_competencia WHERE ciclo_id = $1 ORDER BY orden`, [cicloId]);
  const metas = await q.query<Meta>(`SELECT id, orden, texto FROM evaluacion_meta WHERE ciclo_id = $1 ORDER BY orden`, [cicloId]);
  const ids = new Set([...competencias.map((c) => c.id), ...metas.map((m) => m.id)]);
  if (dto.puntajes.some((p) => !ids.has(p.competenciaId)) || dto.metas.some((m) => !ids.has(m.metaId))) {
    throw new BadRequestException('Una de las respuestas no corresponde a esta evaluación.');
  }
  if (new Set(dto.puntajes.map((p) => p.competenciaId)).size !== dto.puntajes.length || new Set(dto.metas.map((m) => m.metaId)).size !== dto.metas.length) {
    throw new BadRequestException('Hay competencias o metas evaluadas dos veces.');
  }
  const errores = [
    ...competencias.filter((c) => !dto.puntajes.some((p) => p.competenciaId === c.id)).map((c) => ({ campo: c.id, mensaje: `Falta el puntaje de “${c.nombre}”` })),
    ...metas.filter((m) => !dto.metas.some((x) => x.metaId === m.id)).map((m) => ({ campo: m.id, mensaje: `Falta el % de cumplimiento de la meta ${m.orden}` })),
  ];
  if (errores.length) throw new BadRequestException({ message: 'Faltan puntajes por completar.', errores });
  return promedio(dto.puntajes.map((p) => p.puntaje))!;
}

/** Estado de cada persona en el panel, según hasta dónde avanzó. */
const ESTADO_PARTICIPANTE = `
  CASE WHEN p.conocimiento_en IS NOT NULL THEN 'conocimiento' WHEN p.publicada_en IS NOT NULL THEN 'publicada'
       WHEN p.evaluacion_en IS NOT NULL THEN 'evaluada' WHEN p.autoevaluacion_en IS NOT NULL THEN 'autoevaluada' ELSE 'pendiente' END`;

/** Una jefatura solo ve y evalúa a las personas que le reportan directamente (supervisor_id). */
const esJefatura = (s: Sesion) => s.rol === 'jefatura';

// =====================================================================
// Panel: ciclos de evaluación y evaluación de cada persona
// =====================================================================
@Controller('admin/desempeno')
@Admin('rrhh', 'administrador', 'jefatura')
export class AdminDesempenoController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async listar(@UsuarioActual() s: Sesion) {
    const jefe = esJefatura(s);
    return this.db.query(
      `SELECT c.id, c.titulo, c.descripcion, c.periodo, c.fecha_desde, c.fecha_hasta, c.alcance, ${NOMBRE_ALCANCE('c')} nombre_alcance, c.fecha_limite, c.creada_en,
              (SELECT count(*)::int FROM evaluacion_competencia k WHERE k.ciclo_id = c.id) competencias,
              (SELECT count(*)::int FROM evaluacion_meta m WHERE m.ciclo_id = c.id) metas,
              (SELECT coalesce(json_agg(json_build_object('nombre', i.nombre, 'peso', i.peso) ORDER BY i.orden), '[]'::json)
                 FROM evaluacion_indicador i WHERE i.ciclo_id = c.id) indicadores,
              count(p.empleado_id)::int total, count(p.autoevaluacion_en)::int autoevaluadas, count(p.evaluacion_en)::int evaluadas,
              count(p.publicada_en)::int publicadas, count(p.conocimiento_en)::int conocimiento
         FROM evaluacion_ciclo c
         LEFT JOIN (evaluacion_participante p JOIN empleado e ON e.id = p.empleado_id ${jefe ? 'AND e.supervisor_id = $1' : ''}) ON p.ciclo_id = c.id
        WHERE c.eliminado_en IS NULL
        GROUP BY c.id ${jefe ? 'HAVING count(p.empleado_id) > 0' : ''}
        ORDER BY c.creada_en DESC`, jefe ? [s.eid] : []);
  }

  /** Crear un ciclo lo hace RRHH (la jefatura solo evalúa a su equipo). */
  @Post()
  @Admin()
  async crear(@UsuarioActual() s: Sesion, @Body(new Zod(CicloDto)) dto: z.infer<typeof CicloDto>) {
    return this.db.tx(async (q) => {
      const c = (await q.query<{ id: string }>(
        `INSERT INTO evaluacion_ciclo (titulo, descripcion, periodo, fecha_desde, fecha_hasta, alcance, valor_alcance, fecha_limite, creada_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [dto.titulo, dto.descripcion || null, dto.periodo || null, dto.fechaDesde ?? null, dto.fechaHasta ?? null, dto.alcance,
          dto.alcance === 'todos' ? null : dto.valorAlcance, dto.fechaLimite ?? null, s.sub]))[0];
      for (const [i, k] of dto.competencias.entries()) {
        await q.query(`INSERT INTO evaluacion_competencia (ciclo_id, orden, nombre, descripcion) VALUES ($1,$2,$3,$4)`, [c.id, i + 1, k.nombre, k.descripcion || null]);
      }
      for (const [i, m] of dto.metas.entries()) {
        await q.query(`INSERT INTO evaluacion_meta (ciclo_id, orden, texto) VALUES ($1,$2,$3)`, [c.id, i + 1, m.texto]);
      }
      await guardarIndicadores(q, c.id, dto.indicadores);
      const dest = await destinatarios(q, dto.alcance, dto.valorAlcance);
      // Una sola consulta para todos (con la base remota, una por persona tarda minutos).
      await q.query(`INSERT INTO evaluacion_participante (ciclo_id, empleado_id) SELECT $1, unnest($2::uuid[])`, [c.id, dest]);
      await auditar(q, { usuarioId: s.sub, accion: 'CREAR_EVALUACION', entidad: 'evaluacion_ciclo', registroId: c.id, despues: { ...dto, participantes: dest.length } });
      return { id: c.id, participantes: dest.length };
    });
  }

  /** Elimina un ciclo creado por error: deja de verse en el panel y en el celular (lo ya evaluado se conserva). */
  /**
   * Cambia los indicadores de un ciclo ya creado mientras no haya resultados publicados.
   * Se conservan las metas y logros ya ingresados de los indicadores que siguen (mismo tipo y nombre).
   */
  @Put(':id/indicadores')
  @Admin()
  async cambiarIndicadores(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(IndicadoresCicloDto)) dto: z.infer<typeof IndicadoresCicloDto>) {
    return this.db.tx(async (q) => {
      const c = (await q.query<{ publicadas: number }>(
        `SELECT (SELECT count(*)::int FROM evaluacion_participante p WHERE p.ciclo_id = c.id AND p.publicada_en IS NOT NULL) publicadas
           FROM evaluacion_ciclo c WHERE c.id = $1 AND c.eliminado_en IS NULL FOR UPDATE`, [id]))[0];
      if (!c) throw new NotFoundException('La evaluación no existe o fue eliminada.');
      if (c.publicadas) throw new ConflictException('Ya hay resultados publicados en esta evaluación: sus indicadores no se pueden cambiar.');
      const antes = await indicadoresDe(q, id);
      // Valores ingresados a mano que se pueden traspasar al indicador equivalente.
      const valores = await q.query<{ empleado_id: string; tipo: string; nombre: string; meta: number; logro: number }>(
        `SELECT v.empleado_id, i.tipo, i.nombre, v.meta, v.logro FROM evaluacion_indicador_valor v JOIN evaluacion_indicador i ON i.id = v.indicador_id
          WHERE v.ciclo_id = $1`, [id]);
      await q.query(`DELETE FROM evaluacion_indicador_valor WHERE ciclo_id = $1`, [id]);
      await q.query(`DELETE FROM evaluacion_indicador WHERE ciclo_id = $1`, [id]);
      await guardarIndicadores(q, id, dto.indicadores);
      for (const ind of await indicadoresDe(q, id)) {
        for (const v of valores.filter((x) => x.tipo === ind.tipo && x.nombre.toLowerCase() === ind.nombre.toLowerCase())) {
          await q.query(`INSERT INTO evaluacion_indicador_valor (ciclo_id, empleado_id, indicador_id, meta, logro) VALUES ($1,$2,$3,$4,$5)`,
            [id, v.empleado_id, ind.id, v.meta, v.logro]);
        }
      }
      if (dto.fechaDesde || dto.fechaHasta) {
        await q.query(`UPDATE evaluacion_ciclo SET fecha_desde = COALESCE($2, fecha_desde), fecha_hasta = COALESCE($3, fecha_hasta) WHERE id = $1`,
          [id, dto.fechaDesde ?? null, dto.fechaHasta ?? null]);
      }
      await auditar(q, { usuarioId: s.sub, accion: 'CAMBIAR_INDICADORES_DESEMPENO', entidad: 'evaluacion_ciclo', registroId: id,
        antes: antes.map((i) => ({ tipo: i.tipo, nombre: i.nombre, peso: i.peso })), despues: dto });
      return { id, indicadores: dto.indicadores.length };
    });
  }

  @Post(':id/eliminar')
  @Admin()
  async eliminar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(EliminarDto)) dto: z.infer<typeof EliminarDto>) {
    const r = await this.db.one(
      `UPDATE evaluacion_ciclo SET eliminado_en = now(), eliminado_por = $2, motivo_eliminacion = $3
        WHERE id = $1 AND eliminado_en IS NULL RETURNING titulo`, [id, s.sub, dto.motivo ?? null]);
    if (!r) throw new NotFoundException('La evaluación no existe o ya fue eliminada.');
    await auditar(this.db, { usuarioId: s.sub, accion: 'ELIMINAR_EVALUACION', entidad: 'evaluacion_ciclo', registroId: id, motivo: dto.motivo, despues: r });
    return r;
  }

  /** Personas del ciclo con su estado y su puntaje final (en vivo si aún no se publica). */
  @Get(':id/participantes')
  async participantes(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    const jefe = esJefatura(s);
    const ciclo = await this.db.one(`SELECT id, fecha_desde, fecha_hasta FROM evaluacion_ciclo WHERE id = $1 AND eliminado_en IS NULL`, [id]);
    if (!ciclo) throw new NotFoundException('La evaluación no existe o fue eliminada.');
    const filas = await this.db.query<{ id: string }>(
      `SELECT e.id, e.nombres, e.apellidos, e.rut, ca.nombre cargo, ar.nombre area, su.nombre sucursal, ${ESTADO_PARTICIPANTE} estado,
              p.autoevaluacion_en, p.promedio_auto, p.evaluacion_en, p.promedio_evaluador, p.publicada_en, p.conocimiento_en
         FROM evaluacion_participante p
         JOIN empleado e ON e.id = p.empleado_id
         LEFT JOIN cargo ca ON ca.id = e.cargo_id LEFT JOIN area ar ON ar.id = e.area_id LEFT JOIN sucursal su ON su.id = e.sucursal_id
        WHERE p.ciclo_id = $1 ${jefe ? 'AND e.supervisor_id = $2' : ''}
        ORDER BY CASE ${ESTADO_PARTICIPANTE} WHEN 'autoevaluada' THEN 0 WHEN 'evaluada' THEN 1 WHEN 'pendiente' THEN 2 WHEN 'publicada' THEN 3 ELSE 4 END,
                 e.apellidos, e.nombres`, jefe ? [id, s.eid] : [id]);
    const indicadores = await indicadoresDe(this.db, id);
    const resultados = await calcularResultados(this.db, id, jefe ? filas.map((f) => f.id) : undefined);
    return {
      ...ciclo,
      indicadores,
      peso_competencias: Math.max(0, 100 - indicadores.reduce((a, i) => a + i.peso, 0)),
      filas: filas.map((f) => {
        const r = resultados.get(f.id)!;
        return { ...f, puntaje_final: r.puntaje_final, categoria: r.categoria, faltan: r.faltan, indicadores: r.indicadores };
      }),
    };
  }

  /** Detalle para evaluar: la autoevaluación de la persona al lado de lo que lleva el evaluador, y los indicadores. */
  @Get(':id/participantes/:empleadoId')
  async detalle(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Param('empleadoId', ParseUUIDPipe) empleadoId: string) {
    const p = await this.db.one(
      `SELECT c.id ciclo_id, c.titulo, c.periodo, c.fecha_limite, c.fecha_desde, c.fecha_hasta, e.id, e.nombres, e.apellidos, e.rut, ca.nombre cargo,
              ${ESTADO_PARTICIPANTE} estado,
              p.autoevaluacion_en, p.comentario_auto, p.promedio_auto, p.evaluacion_en, p.comentario_evaluador, p.promedio_evaluador,
              p.publicada_en, p.conocimiento_en, ev.nombres || ' ' || ev.apellidos evaluador
         FROM evaluacion_participante p JOIN evaluacion_ciclo c ON c.id = p.ciclo_id AND c.eliminado_en IS NULL
         JOIN empleado e ON e.id = p.empleado_id LEFT JOIN cargo ca ON ca.id = e.cargo_id
         LEFT JOIN usuario u ON u.id = p.evaluador_id LEFT JOIN empleado ev ON ev.id = u.empleado_id
        WHERE p.ciclo_id = $1 AND p.empleado_id = $2 AND ($3::uuid IS NULL OR e.supervisor_id = $3)`,
      [id, empleadoId, esJefatura(s) ? s.eid : null]);
    if (!p) throw new NotFoundException('Esa persona no participa en esta evaluación.');
    const competencias = await this.db.query(
      `SELECT k.id, k.orden, k.nombre, k.descripcion, x.puntaje_auto, x.comentario_auto, x.puntaje_evaluador, x.comentario_evaluador
         FROM evaluacion_competencia k LEFT JOIN evaluacion_puntaje x ON x.competencia_id = k.id AND x.empleado_id = $2
        WHERE k.ciclo_id = $1 ORDER BY k.orden`, [id, empleadoId]);
    const metas = await this.db.query(
      `SELECT m.id, m.orden, m.texto, r.cumplimiento_auto, r.cumplimiento_evaluador
         FROM evaluacion_meta m LEFT JOIN evaluacion_meta_resultado r ON r.meta_id = m.id AND r.empleado_id = $2
        WHERE m.ciclo_id = $1 ORDER BY m.orden`, [id, empleadoId]);
    const indicadores = await indicadoresDe(this.db, id);
    const r = (await calcularResultados(this.db, id, [empleadoId])).get(empleadoId)!;
    return {
      ...p, propia: empleadoId === s.eid, competencias, metas,
      peso_competencias: r.peso_competencias, puntaje_final: r.puntaje_final, categoria: r.categoria, faltan: r.faltan,
      indicadores: indicadores.map((ind, i) => ({ ...ind, ...r.indicadores[i] })),
    };
  }

  /** Guarda (o corrige, mientras no esté publicada) la evaluación del evaluador. Calcula promedio y categoría. */
  @Post(':id/participantes/:empleadoId/evaluar')
  async evaluar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Param('empleadoId', ParseUUIDPipe) empleadoId: string,
    @Body(new Zod(RespuestasDto)) dto: Respuestas) {
    return this.db.tx(async (q) => {
      const p = await this.bloquear(q, s, id, empleadoId);
      if (p.publicada_en) throw new ConflictException('Este resultado ya fue publicado y no se puede modificar.');
      const prom = await validar(q, id, dto);
      for (const x of dto.puntajes) {
        await q.query(
          `INSERT INTO evaluacion_puntaje (ciclo_id, empleado_id, competencia_id, puntaje_evaluador, comentario_evaluador) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (ciclo_id, empleado_id, competencia_id) DO UPDATE SET puntaje_evaluador = EXCLUDED.puntaje_evaluador, comentario_evaluador = EXCLUDED.comentario_evaluador`,
          [id, empleadoId, x.competenciaId, x.puntaje, x.comentario || null]);
      }
      for (const m of dto.metas) {
        await q.query(
          `INSERT INTO evaluacion_meta_resultado (ciclo_id, empleado_id, meta_id, cumplimiento_evaluador) VALUES ($1,$2,$3,$4)
           ON CONFLICT (ciclo_id, empleado_id, meta_id) DO UPDATE SET cumplimiento_evaluador = EXCLUDED.cumplimiento_evaluador`,
          [id, empleadoId, m.metaId, m.cumplimiento]);
      }
      await q.query(
        `UPDATE evaluacion_participante SET evaluacion_en = now(), evaluador_id = $3, comentario_evaluador = $4, promedio_evaluador = $5
          WHERE ciclo_id = $1 AND empleado_id = $2`, [id, empleadoId, s.sub, dto.comentario || null, prom]);
      // Puntaje final con los indicadores de este momento (se vuelve a calcular y se congela al publicar).
      const r = (await calcularResultados(q, id, [empleadoId])).get(empleadoId)!;
      await q.query(`UPDATE evaluacion_participante SET categoria = $3 WHERE ciclo_id = $1 AND empleado_id = $2`, [id, empleadoId, r.categoria]);
      await auditar(q, {
        usuarioId: s.sub, accion: 'EVALUAR_DESEMPENO', entidad: 'evaluacion_ciclo', registroId: id,
        antes: p.evaluacion_en ? { promedio: p.promedio_evaluador, categoria: p.categoria } : undefined,
        despues: { empleadoId, promedio: prom, puntajeFinal: r.puntaje_final, categoria: r.categoria },
      });
      return { promedio: prom, puntajeFinal: r.puntaje_final, categoria: r.categoria, faltan: r.faltan };
    });
  }

  /**
   * Guarda meta y logro de ventas o indicadores personalizados (una persona desde el detalle, o muchas desde la tabla).
   * Las capacitaciones no se ingresan: salen solas del módulo de capacitaciones.
   */
  @Post(':id/valores')
  async valores(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(ValoresDto)) dto: z.infer<typeof ValoresDto>) {
    return this.db.tx(async (q) => {
      const c = (await q.query(`SELECT id FROM evaluacion_ciclo WHERE id = $1 AND eliminado_en IS NULL`, [id]))[0];
      if (!c) throw new NotFoundException('La evaluación no existe o fue eliminada.');
      const indicadores = new Map((await indicadoresDe(q, id)).map((i) => [i.id, i]));
      const permitidos = new Map((await q.query<{ empleado_id: string; publicada_en: string | null }>(
        `SELECT p.empleado_id, p.publicada_en FROM evaluacion_participante p JOIN empleado e ON e.id = p.empleado_id
          WHERE p.ciclo_id = $1 AND ($2::uuid IS NULL OR e.supervisor_id = $2)`, [id, esJefatura(s) ? s.eid : null])).map((f) => [f.empleado_id, f.publicada_en]));
      const errores: { campo: string; mensaje: string }[] = [];
      for (const v of dto.valores) {
        const ind = indicadores.get(v.indicadorId);
        const campo = `${v.empleadoId}.${v.indicadorId}`;
        if (!ind) throw new BadRequestException('Uno de los indicadores no corresponde a esta evaluación.');
        if (AUTOMATICOS.includes(ind.tipo)) throw new BadRequestException('Las capacitaciones y sus notas se calculan solas; no se ingresan a mano.');
        if (!permitidos.has(v.empleadoId)) throw new NotFoundException('Una de las personas no participa en esta evaluación o no está a tu cargo.');
        if (permitidos.get(v.empleadoId)) errores.push({ campo, mensaje: 'Resultado ya publicado: no se puede modificar' });
        else if ((v.meta === null) !== (v.logro === null)) errores.push({ campo, mensaje: 'Completa la meta y el logro' });
        else if (ind.tipo === 'ventas' && ((v.meta !== null && !Number.isInteger(v.meta)) || (v.logro !== null && !Number.isInteger(v.logro)))) {
          errores.push({ campo, mensaje: 'Las ventas van en pesos, sin decimales' });
        }
      }
      if (errores.length) throw new BadRequestException({ message: 'Hay valores que no se pudieron guardar.', errores });
      for (const v of dto.valores) {
        if (v.meta === null) {
          await q.query(`DELETE FROM evaluacion_indicador_valor WHERE ciclo_id = $1 AND empleado_id = $2 AND indicador_id = $3`, [id, v.empleadoId, v.indicadorId]);
        } else {
          await q.query(
            `INSERT INTO evaluacion_indicador_valor (ciclo_id, empleado_id, indicador_id, meta, logro) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (ciclo_id, empleado_id, indicador_id) DO UPDATE SET meta = EXCLUDED.meta, logro = EXCLUDED.logro`,
            [id, v.empleadoId, v.indicadorId, v.meta, v.logro]);
        }
      }
      await auditar(q, { usuarioId: s.sub, accion: 'INDICADORES_DESEMPENO', entidad: 'evaluacion_ciclo', registroId: id, despues: { valores: dto.valores } });
      return { guardados: dto.valores.length };
    });
  }

  /** Publica el resultado: desde ahora la persona lo ve en su celular y puede confirmar que tomó conocimiento. */
  @Post(':id/participantes/:empleadoId/publicar')
  async publicar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Param('empleadoId', ParseUUIDPipe) empleadoId: string) {
    return this.db.tx(async (q) => {
      const p = await this.bloquear(q, s, id, empleadoId);
      if (p.publicada_en) throw new ConflictException('Este resultado ya estaba publicado.');
      if (!p.evaluacion_en) throw new BadRequestException('Primero completa y guarda la evaluación.');
      const r = (await calcularResultados(q, id, [empleadoId])).get(empleadoId)!;
      if (r.faltan.length) throw new BadRequestException(`Faltan datos para el puntaje final: ${r.faltan.join(', ')}.`);
      await congelar(q, id, empleadoId, r);
      const fila = (await q.query(
        `UPDATE evaluacion_participante SET publicada_en = now(), publicada_por = $3 WHERE ciclo_id = $1 AND empleado_id = $2 RETURNING publicada_en`,
        [id, empleadoId, s.sub]))[0];
      await auditar(q, { usuarioId: s.sub, accion: 'PUBLICAR_EVALUACION', entidad: 'evaluacion_ciclo', registroId: id,
        despues: { empleadoId, puntajeFinal: r.puntaje_final, categoria: r.categoria } });
      return fila;
    });
  }

  /** Publica de una vez las evaluaciones guardadas con datos completos (de su equipo, si es jefatura). */
  @Post(':id/publicar-evaluadas')
  async publicarEvaluadas(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.tx(async (q) => {
      const c = (await q.query(`SELECT id FROM evaluacion_ciclo WHERE id = $1 AND eliminado_en IS NULL`, [id]))[0];
      if (!c) throw new NotFoundException('La evaluación no existe o fue eliminada.');
      const candidatos = (await q.query<{ empleado_id: string }>(
        `SELECT p.empleado_id FROM evaluacion_participante p JOIN empleado e ON e.id = p.empleado_id
          WHERE p.ciclo_id = $1 AND p.evaluacion_en IS NOT NULL AND p.publicada_en IS NULL
            AND p.empleado_id <> $2 AND ($3::uuid IS NULL OR e.supervisor_id = $3)
          FOR UPDATE OF p`, [id, s.eid, esJefatura(s) ? s.eid : null])).map((f) => f.empleado_id);
      const resultados = candidatos.length ? await calcularResultados(q, id, candidatos) : new Map();
      let publicadas = 0;
      for (const empleadoId of candidatos) {
        const r = resultados.get(empleadoId)!;
        if (r.faltan.length) continue;
        await congelar(q, id, empleadoId, r);
        await q.query(`UPDATE evaluacion_participante SET publicada_en = now(), publicada_por = $3 WHERE ciclo_id = $1 AND empleado_id = $2`, [id, empleadoId, s.sub]);
        publicadas++;
      }
      await auditar(q, { usuarioId: s.sub, accion: 'PUBLICAR_EVALUACION', entidad: 'evaluacion_ciclo', registroId: id,
        despues: { publicadas, omitidas: candidatos.length - publicadas, masivo: true } });
      return { publicadas, omitidas: candidatos.length - publicadas };
    });
  }

  /** Bloquea la fila de la persona y revisa que quien evalúa pueda hacerlo (nadie se evalúa a sí mismo). */
  private async bloquear(q: Queryable, s: Sesion, id: string, empleadoId: string) {
    if (empleadoId === s.eid) throw new ForbiddenException('No puedes evaluarte a ti mismo/a: tu evaluación la completa otra persona de RRHH o tu jefatura.');
    const p = (await q.query<{ evaluacion_en: string | null; publicada_en: string | null; promedio_evaluador: number | null; categoria: Categoria | null }>(
      `SELECT p.evaluacion_en, p.publicada_en, p.promedio_evaluador, p.categoria
         FROM evaluacion_participante p JOIN evaluacion_ciclo c ON c.id = p.ciclo_id AND c.eliminado_en IS NULL
         JOIN empleado e ON e.id = p.empleado_id
        WHERE p.ciclo_id = $1 AND p.empleado_id = $2 AND ($3::uuid IS NULL OR e.supervisor_id = $3)
        FOR UPDATE OF p`, [id, empleadoId, esJefatura(s) ? s.eid : null]))[0];
    if (!p) throw new NotFoundException('Esa persona no participa en esta evaluación o no está a tu cargo.');
    return p;
  }
}

// =====================================================================
// Celular: mi autoevaluación y mis resultados
// =====================================================================
@Controller('desempeno')
export class DesempenoController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /**
   * Mis evaluaciones. Lo del evaluador (puntajes, comentarios, indicadores, categoría) solo viaja cuando el resultado está publicado.
   * Estados: pendiente (falta la autoevaluación), vencida (pasó el plazo sin hacerla), en_revision (esperando resultado),
   * publicada (resultado listo, falta confirmar) y conocimiento (ya lo confirmó).
   */
  @Get()
  async mias(@UsuarioActual() s: Sesion) {
    const ciclos = await this.db.query<{ id: string; publicada_en: string | null }>(
      `SELECT c.id, c.titulo, c.descripcion, c.periodo, c.fecha_desde, c.fecha_hasta, c.fecha_limite, c.creada_en,
              p.autoevaluacion_en, p.comentario_auto, p.promedio_auto, p.publicada_en, p.conocimiento_en,
              CASE WHEN p.publicada_en IS NOT NULL THEN p.comentario_evaluador END comentario_evaluador,
              CASE WHEN p.publicada_en IS NOT NULL THEN p.promedio_evaluador END promedio_evaluador,
              CASE WHEN p.publicada_en IS NOT NULL THEN p.categoria END categoria,
              CASE WHEN p.publicada_en IS NOT NULL THEN ev.nombres || ' ' || ev.apellidos END evaluador,
              CASE WHEN p.conocimiento_en IS NOT NULL THEN 'conocimiento' WHEN p.publicada_en IS NOT NULL THEN 'publicada'
                   WHEN p.autoevaluacion_en IS NOT NULL THEN 'en_revision'
                   WHEN c.fecha_limite IS NOT NULL AND c.fecha_limite < $2::date THEN 'vencida' ELSE 'pendiente' END estado
         FROM evaluacion_participante p JOIN evaluacion_ciclo c ON c.id = p.ciclo_id
         LEFT JOIN usuario u ON u.id = p.evaluador_id LEFT JOIN empleado ev ON ev.id = u.empleado_id
        WHERE p.empleado_id = $1 AND c.eliminado_en IS NULL
        ORDER BY c.creada_en DESC`, [s.eid, hoyChile()]);
    if (!ciclos.length) return [];
    const competencias = await this.db.query<Competencia & { ciclo_id: string }>(
      `SELECT k.ciclo_id, k.id, k.orden, k.nombre, k.descripcion, x.puntaje_auto, x.comentario_auto,
              CASE WHEN p.publicada_en IS NOT NULL THEN x.puntaje_evaluador END puntaje_evaluador,
              CASE WHEN p.publicada_en IS NOT NULL THEN x.comentario_evaluador END comentario_evaluador
         FROM evaluacion_participante p JOIN evaluacion_competencia k ON k.ciclo_id = p.ciclo_id
         LEFT JOIN evaluacion_puntaje x ON x.competencia_id = k.id AND x.empleado_id = p.empleado_id
        WHERE p.empleado_id = $1 ORDER BY k.orden`, [s.eid]);
    const metas = await this.db.query<Meta & { ciclo_id: string }>(
      `SELECT m.ciclo_id, m.id, m.orden, m.texto, r.cumplimiento_auto,
              CASE WHEN p.publicada_en IS NOT NULL THEN r.cumplimiento_evaluador END cumplimiento_evaluador
         FROM evaluacion_participante p JOIN evaluacion_meta m ON m.ciclo_id = p.ciclo_id
         LEFT JOIN evaluacion_meta_resultado r ON r.meta_id = m.id AND r.empleado_id = p.empleado_id
        WHERE p.empleado_id = $1 ORDER BY m.orden`, [s.eid]);
    const salida = [];
    for (const c of ciclos) {
      // Qué se evalúa y con qué peso se muestra siempre; los valores, solo con el resultado publicado.
      const indicadores = await indicadoresDe(this.db, c.id);
      const r = c.publicada_en ? (await calcularResultados(this.db, c.id, [s.eid])).get(s.eid) : undefined;
      salida.push({
        ...c,
        peso_competencias: Math.max(0, 100 - indicadores.reduce((a, i) => a + i.peso, 0)),
        puntaje_final: r?.puntaje_final ?? null,
        indicadores: indicadores.map((ind, i) => ({
          id: ind.id, tipo: ind.tipo, nombre: ind.nombre, unidad: ind.unidad, peso: ind.peso,
          meta: r?.indicadores[i].meta ?? null, logro: r?.indicadores[i].logro ?? null,
          cumplimiento: r?.indicadores[i].cumplimiento ?? null, puntaje: r?.indicadores[i].puntaje ?? null,
        })),
        competencias: competencias.filter((k) => k.ciclo_id === c.id).map(({ ciclo_id: _, ...k }) => k),
        metas: metas.filter((m) => m.ciclo_id === c.id).map(({ ciclo_id: _, ...m }) => m),
      });
    }
    return salida;
  }

  /** Enviar la autoevaluación (una sola vez, dentro del plazo y antes de que se publique el resultado). */
  @Post(':id/autoevaluar')
  async autoevaluar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(RespuestasDto)) dto: Respuestas) {
    return this.db.tx(async (q) => {
      const p = (await q.query<{ autoevaluacion_en: string | null; publicada_en: string | null; vencida: boolean }>(
        `SELECT p.autoevaluacion_en, p.publicada_en, (c.fecha_limite IS NOT NULL AND c.fecha_limite < $3::date) vencida
           FROM evaluacion_participante p JOIN evaluacion_ciclo c ON c.id = p.ciclo_id AND c.eliminado_en IS NULL
          WHERE p.ciclo_id = $1 AND p.empleado_id = $2 FOR UPDATE OF p`, [id, s.eid, hoyChile()]))[0];
      if (!p) throw new NotFoundException('Esta evaluación no está dirigida a ti.');
      if (p.autoevaluacion_en) throw new ConflictException('Ya enviaste tu autoevaluación.');
      if (p.publicada_en) throw new BadRequestException('Tu resultado ya fue publicado; la autoevaluación está cerrada.');
      if (p.vencida) throw new BadRequestException('El plazo para la autoevaluación ya venció. Si necesitas hacerla, habla con RRHH.');
      const prom = await validar(q, id, dto);
      for (const x of dto.puntajes) {
        await q.query(
          `INSERT INTO evaluacion_puntaje (ciclo_id, empleado_id, competencia_id, puntaje_auto, comentario_auto) VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (ciclo_id, empleado_id, competencia_id) DO UPDATE SET puntaje_auto = EXCLUDED.puntaje_auto, comentario_auto = EXCLUDED.comentario_auto`,
          [id, s.eid, x.competenciaId, x.puntaje, x.comentario || null]);
      }
      for (const m of dto.metas) {
        await q.query(
          `INSERT INTO evaluacion_meta_resultado (ciclo_id, empleado_id, meta_id, cumplimiento_auto) VALUES ($1,$2,$3,$4)
           ON CONFLICT (ciclo_id, empleado_id, meta_id) DO UPDATE SET cumplimiento_auto = EXCLUDED.cumplimiento_auto`,
          [id, s.eid, m.metaId, m.cumplimiento]);
      }
      await q.query(
        `UPDATE evaluacion_participante SET autoevaluacion_en = now(), comentario_auto = $3, promedio_auto = $4 WHERE ciclo_id = $1 AND empleado_id = $2`,
        [id, s.eid, dto.comentario || null, prom]);
      await auditar(q, { usuarioId: s.sub, accion: 'AUTOEVALUACION', entidad: 'evaluacion_ciclo', registroId: id, despues: { promedio: prom } });
      return { promedio: prom };
    });
  }

  /** "Tomé conocimiento": la persona confirma que leyó su resultado publicado. */
  @Post(':id/conocimiento')
  async conocimiento(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    const p = await this.db.one<{ publicada_en: string | null; conocimiento_en: string | null }>(
      `SELECT p.publicada_en, p.conocimiento_en FROM evaluacion_participante p JOIN evaluacion_ciclo c ON c.id = p.ciclo_id AND c.eliminado_en IS NULL
        WHERE p.ciclo_id = $1 AND p.empleado_id = $2`, [id, s.eid]);
    if (!p) throw new NotFoundException('Esta evaluación no está dirigida a ti.');
    if (!p.publicada_en) throw new BadRequestException('Tu resultado aún no está publicado.');
    if (p.conocimiento_en) throw new ConflictException('Ya confirmaste que tomaste conocimiento.');
    const r = await this.db.one(
      `UPDATE evaluacion_participante SET conocimiento_en = now() WHERE ciclo_id = $1 AND empleado_id = $2 AND conocimiento_en IS NULL RETURNING conocimiento_en`,
      [id, s.eid]);
    if (!r) throw new ConflictException('Ya confirmaste que tomaste conocimiento.');
    await auditar(this.db, { usuarioId: s.sub, accion: 'CONOCIMIENTO_EVALUACION', entidad: 'evaluacion_ciclo', registroId: id });
    return r;
  }
}
