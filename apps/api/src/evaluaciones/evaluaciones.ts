import { BadRequestException, Body, Controller, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { Db } from '../db/db';
import { Admin, auditar, DB, UsuarioActual, Zod } from '../common/nest';
import { Sesion } from '../common/tokens';
import { fecha } from '../encuestas/alcance';
import { guardarIndicadores, IndicadorDto } from '../desempeno/desempeno';
import { asistenciaDe, calcularResultados, congelar, indicadoresDe, promedio } from '../desempeno/resultado';

/** Notas de un curso para varias personas a la vez. completar = marcar como completada a quien está inscrita. */
const NotasDto = z.object({
  notas: z.array(z.object({
    empleadoId: z.string().uuid(),
    nota: z.number().min(1, 'La nota va de 1,0 a 7,0').max(7, 'La nota va de 1,0 a 7,0').nullable(),
    completar: z.boolean().default(false),
  })).min(1, 'No hay notas que guardar').max(5000),
});

/** Desempeño individual armado desde la sección Evaluaciones: competencias evaluadas + indicadores, en un paso. */
const DesempenoIndividualDto = z.object({
  titulo: z.string().trim().min(3, 'Escribe un título').max(150),
  periodo: z.string().trim().max(80).optional(),
  fechaDesde: fecha,
  fechaHasta: fecha,
  competencias: z.array(z.object({
    nombre: z.string().trim().min(2, 'Escribe el nombre de la competencia').max(80),
    puntaje: z.number().int().min(1, 'Va de 1 a 5').max(5, 'Va de 1 a 5'),
    comentario: z.string().trim().max(1000).optional(),
  })).max(15),
  indicadores: z.array(IndicadorDto.and(z.object({
    /** Solo ventas y personalizados: los ingresa RRHH. */
    meta: z.number().positive('La meta debe ser mayor que cero').max(1e12).nullable().optional(),
    logro: z.number().min(0, 'El logro no puede ser negativo').max(1e12).nullable().optional(),
  }))).max(6, 'Máximo 6 indicadores'),
  comentario: z.string().trim().max(2000).optional(),
  /** true = se publica de inmediato y le llega al celular. */
  publicar: z.boolean().default(true),
})
  .refine((d) => d.fechaDesde <= d.fechaHasta, { message: 'La fecha de inicio debe ser anterior al término', path: ['fechaHasta'] })
  .refine((d) => d.competencias.length > 0 || d.indicadores.length > 0, { message: 'Evalúa al menos una competencia o un indicador', path: ['competencias'] })
  .refine((d) => d.indicadores.reduce((a, i) => a + i.peso, 0) <= 100, { message: 'Los pesos de los indicadores suman más de 100 %', path: ['indicadores'] })
  .refine((d) => d.competencias.length > 0 || d.indicadores.reduce((a, i) => a + i.peso, 0) === 100,
    { message: 'Sin competencias, los indicadores deben sumar 100 %', path: ['indicadores'] });

@Controller('admin/evaluaciones')
@Admin()
export class AdminEvaluacionesController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Cursos con su avance de notas. */
  @Get('cursos')
  async cursos() {
    return this.db.query(
      `SELECT c.id, c.titulo, c.categoria, c.modalidad, c.fecha, c.obligatoria,
              count(*) FILTER (WHERE p.estado IN ('inscrito', 'completada'))::int participantes,
              count(*) FILTER (WHERE p.estado = 'completada')::int completadas,
              count(p.nota)::int con_nota, round(avg(p.nota), 1)::float promedio
         FROM capacitacion c LEFT JOIN capacitacion_participante p ON p.capacitacion_id = c.id
        WHERE c.eliminado_en IS NULL
        GROUP BY c.id ORDER BY c.fecha DESC NULLS LAST, c.creada_en DESC`);
  }

  /** Integrantes de un curso (inscritos y que lo completaron) con su nota. */
  @Get('cursos/:id')
  async curso(@Param('id', ParseUUIDPipe) id: string) {
    const c = await this.db.one(`SELECT id, titulo, categoria, fecha FROM capacitacion WHERE id = $1 AND eliminado_en IS NULL`, [id]);
    if (!c) throw new NotFoundException('El curso no existe o fue eliminado.');
    const integrantes = await this.db.query(
      `SELECT e.id, e.nombres, e.apellidos, e.rut, ca.nombre cargo, p.estado, p.completada_en, p.nota::float nota
         FROM capacitacion_participante p JOIN empleado e ON e.id = p.empleado_id LEFT JOIN cargo ca ON ca.id = e.cargo_id
        WHERE p.capacitacion_id = $1 AND p.estado IN ('inscrito', 'completada')
        ORDER BY e.apellidos, e.nombres`, [id]);
    return { ...c, integrantes };
  }

  /** Guarda las notas de muchas personas de una vez (y marca completadas a quienes se indique). */
  @Put('cursos/:id/notas')
  async guardarNotas(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(NotasDto)) dto: z.infer<typeof NotasDto>) {
    return this.db.tx(async (q) => {
      if (!(await q.query(`SELECT 1 FROM capacitacion WHERE id = $1 AND eliminado_en IS NULL`, [id])).length) throw new NotFoundException('El curso no existe o fue eliminado.');
      const errores: { campo: string; mensaje: string }[] = [];
      let guardadas = 0;
      for (const n of dto.notas) {
        const nota = n.nota === null ? null : Math.round(n.nota * 10) / 10;
        const r = await q.query(
          `UPDATE capacitacion_participante
              SET nota = $3,
                  estado = CASE WHEN $4 AND estado = 'inscrito' THEN 'completada' ELSE estado END,
                  completada_en = CASE WHEN $4 AND estado = 'inscrito' THEN now() ELSE completada_en END
            WHERE capacitacion_id = $1 AND empleado_id = $2 AND (estado = 'completada' OR ($4 AND estado = 'inscrito'))
            RETURNING 1`, [id, n.empleadoId, nota, n.completar]);
        if (r.length) guardadas++;
        else errores.push({ campo: n.empleadoId, mensaje: 'Para poner nota, la persona debe haber completado el curso (marca “Completó”).' });
      }
      if (errores.length) throw new BadRequestException({ message: 'Algunas notas no se pudieron guardar.', errores });
      await auditar(q, { usuarioId: s.sub, accion: 'NOTAS_CAPACITACION', entidad: 'capacitacion', registroId: id, despues: { notas: dto.notas } });
      return { guardadas };
    });
  }

  /** Lo que AVENIX ya sabe de la persona en el período: cursos y notas, asistencia y puntualidad, y desempeños anteriores. */
  @Get('personas/:empleadoId')
  async resumen(@Param('empleadoId', ParseUUIDPipe) empleadoId: string, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    if (!desde || !hasta || !/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) throw new BadRequestException('Indica el período (desde y hasta).');
    const e = await this.db.one(
      `SELECT e.id, e.nombres, e.apellidos, e.rut, ca.nombre cargo, ar.nombre area, e.fecha_ingreso
         FROM empleado e LEFT JOIN cargo ca ON ca.id = e.cargo_id LEFT JOIN area ar ON ar.id = e.area_id WHERE e.id = $1`, [empleadoId]);
    if (!e) throw new NotFoundException('Esa persona no existe.');
    const cursos = await this.db.query<{ nota: number | null; estado: string }>(
      `SELECT c.id, c.titulo, c.categoria, c.obligatoria, p.estado, p.completada_en, p.nota::float nota
         FROM capacitacion_participante p JOIN capacitacion c ON c.id = p.capacitacion_id AND c.eliminado_en IS NULL
        WHERE p.empleado_id = $1 AND p.estado IN ('inscrito', 'completada')
          AND (p.estado = 'inscrito' OR (p.completada_en AT TIME ZONE 'America/Santiago')::date BETWEEN $2::date AND $3::date)
        ORDER BY p.completada_en DESC NULLS FIRST`, [empleadoId, desde, hasta]);
    const completados = cursos.filter((c) => c.estado === 'completada');
    const notas = completados.map((c) => c.nota).filter((n): n is number => n !== null);
    const asistencia = (await asistenciaDe(this.db, [empleadoId], desde, hasta)).get(empleadoId)!;
    const anteriores = await this.db.query(
      `SELECT c.id, c.titulo, c.periodo, p.publicada_en, p.puntaje_final::float puntaje_final, p.categoria
         FROM evaluacion_participante p JOIN evaluacion_ciclo c ON c.id = p.ciclo_id AND c.eliminado_en IS NULL
        WHERE p.empleado_id = $1 AND p.publicada_en IS NOT NULL ORDER BY p.publicada_en DESC LIMIT 5`, [empleadoId]);
    return {
      empleado: e, cursos,
      cursos_completados: completados.length,
      promedio_notas: notas.length ? Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 100) / 100 : null,
      asistencia, anteriores,
    };
  }

  /**
   * Arma y envía el desempeño individual en un paso: crea una evaluación solo para esa persona con sus competencias
   * e indicadores, guarda la evaluación y (si se pide) la publica para que le llegue al celular.
   */
  @Post('personas/:empleadoId/desempeno')
  async enviar(@UsuarioActual() s: Sesion, @Param('empleadoId', ParseUUIDPipe) empleadoId: string,
    @Body(new Zod(DesempenoIndividualDto)) dto: z.infer<typeof DesempenoIndividualDto>) {
    if (empleadoId === s.eid) throw new ForbiddenException('No puedes evaluarte a ti mismo/a: tu desempeño lo envía otra persona de RRHH.');
    return this.db.tx(async (q) => {
      if (!(await q.query(`SELECT 1 FROM empleado WHERE id = $1 AND estado = 'activo'`, [empleadoId])).length) throw new NotFoundException('Esa persona no está activa.');
      const c = (await q.query<{ id: string }>(
        `INSERT INTO evaluacion_ciclo (titulo, periodo, fecha_desde, fecha_hasta, alcance, valor_alcance, creada_por)
         VALUES ($1, $2, $3, $4, 'persona', $5, $6) RETURNING id`,
        [dto.titulo, dto.periodo || null, dto.fechaDesde, dto.fechaHasta, empleadoId, s.sub]))[0];
      await q.query(`INSERT INTO evaluacion_participante (ciclo_id, empleado_id) VALUES ($1, $2)`, [c.id, empleadoId]);
      for (const [i, k] of dto.competencias.entries()) {
        const comp = (await q.query<{ id: string }>(
          `INSERT INTO evaluacion_competencia (ciclo_id, orden, nombre) VALUES ($1, $2, $3) RETURNING id`, [c.id, i + 1, k.nombre]))[0];
        await q.query(
          `INSERT INTO evaluacion_puntaje (ciclo_id, empleado_id, competencia_id, puntaje_evaluador, comentario_evaluador) VALUES ($1,$2,$3,$4,$5)`,
          [c.id, empleadoId, comp.id, k.puntaje, k.comentario || null]);
      }
      await guardarIndicadores(q, c.id, dto.indicadores);
      const creados = await indicadoresDe(q, c.id);
      for (const [i, ind] of dto.indicadores.entries()) {
        if ((ind.tipo === 'ventas' || ind.tipo === 'personalizado') && ind.meta != null && ind.logro != null) {
          await q.query(`INSERT INTO evaluacion_indicador_valor (ciclo_id, empleado_id, indicador_id, meta, logro) VALUES ($1,$2,$3,$4,$5)`,
            [c.id, empleadoId, creados[i].id, ind.meta, ind.logro]);
        }
      }
      const prom = dto.competencias.length ? promedio(dto.competencias.map((k) => k.puntaje)) : null;
      await q.query(
        `UPDATE evaluacion_participante SET evaluacion_en = now(), evaluador_id = $3, comentario_evaluador = $4, promedio_evaluador = $5
          WHERE ciclo_id = $1 AND empleado_id = $2`, [c.id, empleadoId, s.sub, dto.comentario || null, prom]);
      const r = (await calcularResultados(q, c.id, [empleadoId])).get(empleadoId)!;
      if (dto.publicar) {
        if (r.faltan.length) throw new BadRequestException(`Faltan datos para el puntaje final: ${r.faltan.join(', ')}.`);
        await congelar(q, c.id, empleadoId, r);
        await q.query(`UPDATE evaluacion_participante SET publicada_en = now(), publicada_por = $3 WHERE ciclo_id = $1 AND empleado_id = $2`,
          [c.id, empleadoId, s.sub]);
      } else {
        await q.query(`UPDATE evaluacion_participante SET categoria = $3 WHERE ciclo_id = $1 AND empleado_id = $2`, [c.id, empleadoId, r.categoria]);
      }
      await auditar(q, { usuarioId: s.sub, accion: 'DESEMPENO_INDIVIDUAL', entidad: 'evaluacion_ciclo', registroId: c.id,
        despues: { empleadoId, puntajeFinal: r.puntaje_final, categoria: r.categoria, publicado: dto.publicar } });
      return { cicloId: c.id, publicado: dto.publicar, puntaje_final: r.puntaje_final, categoria: r.categoria, indicadores: r.indicadores, faltan: r.faltan };
    });
  }
}
