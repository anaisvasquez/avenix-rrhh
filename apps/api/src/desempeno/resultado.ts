import { Queryable } from '../db/db';

// =====================================================================
// Puntaje final: competencias + indicadores objetivos, ponderados
// =====================================================================
export type Categoria = 'destacado' | 'cumple' | 'en_desarrollo' | 'bajo';
export type TipoIndicador = 'ventas' | 'capacitaciones' | 'notas_cursos' | 'asistencia' | 'puntualidad' | 'personalizado';
/** Indicadores que AVENIX calcula solo (Capacitaciones y Marcaje); no se ingresan a mano. */
export const AUTOMATICOS: TipoIndicador[] = ['capacitaciones', 'notas_cursos', 'asistencia', 'puntualidad'];
const DE_MARCAJE: TipoIndicador[] = ['asistencia', 'puntualidad'];

export interface Asistencia {
  laborales: number;
  presentes: number;
  puntuales: number;
  /** % de días laborales con marcaje de entrada. */
  pct_asistencia: number | null;
  /** % de los días asistidos en que llegó a la hora (5 minutos de tolerancia). */
  pct_puntualidad: number | null;
}

/**
 * Asistencia y puntualidad desde el marcaje, entre dos fechas (hasta hoy como máximo). Días laborales = días de su jornada
 * vigente, desde su ingreso, sin feriados ni días con vacaciones o permisos aprobados.
 */
export async function asistenciaDe(q: Queryable, empleados: string[], desde: string, hasta: string): Promise<Map<string, Asistencia>> {
  const filas = await q.query<{ empleado_id: string; laborales: number; presentes: number; puntuales: number }>(
    `WITH dias AS (
       SELECT e.id empleado_id, d::date dia, min(j.hora_entrada) hora_entrada
         FROM empleado e
         CROSS JOIN generate_series($2::date, LEAST($3::date, (now() AT TIME ZONE 'America/Santiago')::date), interval '1 day') d
         JOIN jornada j ON j.empleado_id = e.id AND j.dia_semana = extract(isodow FROM d)::int
                       AND j.vigente_desde <= d::date AND (j.vigente_hasta IS NULL OR j.vigente_hasta >= d::date)
        WHERE e.id = ANY($1::uuid[]) AND d::date >= coalesce(e.fecha_ingreso, d::date)
          AND NOT EXISTS (SELECT 1 FROM feriado f WHERE f.fecha = d::date)
          AND NOT EXISTS (SELECT 1 FROM solicitud s WHERE s.empleado_id = e.id AND s.estado = 'aprobada' AND d::date BETWEEN s.fecha_inicio AND s.fecha_fin)
        GROUP BY e.id, d::date
     ), entradas AS (
       SELECT empleado_id, (registrado_en AT TIME ZONE 'America/Santiago')::date dia, min((registrado_en AT TIME ZONE 'America/Santiago')::time) hora
         FROM marcaje WHERE tipo = 'entrada' AND empleado_id = ANY($1::uuid[]) GROUP BY 1, 2
     )
     SELECT d.empleado_id, count(*)::int laborales, count(x.dia)::int presentes,
            count(x.dia) FILTER (WHERE x.hora <= d.hora_entrada + interval '5 minutes')::int puntuales
       FROM dias d LEFT JOIN entradas x ON x.empleado_id = d.empleado_id AND x.dia = d.dia
      GROUP BY d.empleado_id`, [empleados, desde, hasta]);
  const r = new Map<string, Asistencia>();
  for (const id of empleados) {
    const f = filas.find((x) => x.empleado_id === id) ?? { laborales: 0, presentes: 0, puntuales: 0 };
    r.set(id, {
      laborales: f.laborales, presentes: f.presentes, puntuales: f.puntuales,
      pct_asistencia: f.laborales ? unDecimal((100 * f.presentes) / f.laborales) : null,
      pct_puntualidad: f.presentes ? unDecimal((100 * f.puntuales) / f.presentes) : null,
    });
  }
  return r;
}

/** Promedio con un decimal (así se muestra y así se guarda). */
export const promedio = (nums: number[]) => (nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null);
const unDecimal = (n: number) => Math.round(n * 10) / 10;

/** Categoría final según el puntaje (ya redondeado a un decimal, para que calce con lo que se ve). */
export function categoria(p: number): Categoria {
  if (p >= 4.5) return 'destacado';
  if (p >= 3.5) return 'cumple';
  if (p >= 2.5) return 'en_desarrollo';
  return 'bajo';
}

/** Tabla de conversión del % de cumplimiento a puntaje 1 a 5 (la misma que se muestra en pantalla). */
export function puntajeCumplimiento(pct: number): number {
  if (pct >= 110) return 5;
  if (pct >= 100) return 4;
  if (pct >= 85) return 3;
  if (pct >= 70) return 2;
  return 1;
}

export interface Indicador {
  id: string;
  orden: number;
  tipo: TipoIndicador;
  nombre: string;
  unidad: string | null;
  peso: number;
  meta_cursos: number | null;
  meta_nota: number | null;
  meta_pct: number | null;
}

export interface ResultadoIndicador {
  indicador_id: string;
  meta: number | null;
  logro: number | null;
  cumplimiento: number | null;
  puntaje: number | null;
}

export interface Resultado {
  peso_competencias: number;
  promedio_competencias: number | null;
  indicadores: ResultadoIndicador[];
  puntaje_final: number | null;
  categoria: Categoria | null;
  /** Lo que falta para poder calcular el puntaje final (vacío = completo). */
  faltan: string[];
}

export const indicadoresDe = (q: Queryable, cicloId: string) =>
  q.query<Indicador>(
    `SELECT id, orden, tipo, nombre, unidad, peso, meta_cursos, meta_nota::float meta_nota, meta_pct::float meta_pct
       FROM evaluacion_indicador WHERE ciclo_id = $1 ORDER BY orden`, [cicloId]);

/**
 * Calcula el resultado de las personas de un ciclo (todas, o solo las indicadas).
 * Si el resultado ya está publicado se devuelve lo congelado al publicar; si no, se calcula en vivo
 * (las capacitaciones completadas se cuentan al momento, dentro del rango de fechas del ciclo).
 */
export async function calcularResultados(q: Queryable, cicloId: string, empleados?: string[]): Promise<Map<string, Resultado>> {
  const ciclo = (await q.query<{ fecha_desde: string | null; fecha_hasta: string | null }>(
    `SELECT fecha_desde, fecha_hasta FROM evaluacion_ciclo WHERE id = $1`, [cicloId]))[0];
  const indicadores = await indicadoresDe(q, cicloId);
  const filtro = empleados ? 'AND empleado_id = ANY($2::uuid[])' : '';
  const params = empleados ? [cicloId, empleados] : [cicloId];
  const participantes = await q.query<{
    empleado_id: string; promedio_evaluador: number | null; publicada_en: string | null; puntaje_final: number | null; categoria: Categoria | null;
  }>(`SELECT empleado_id, promedio_evaluador, publicada_en, puntaje_final, categoria FROM evaluacion_participante WHERE ciclo_id = $1 ${filtro}`, params);
  const valores = indicadores.length
    ? await q.query<ResultadoIndicador & { empleado_id: string }>(
      `SELECT empleado_id, indicador_id, meta, logro, cumplimiento, puntaje FROM evaluacion_indicador_valor WHERE ciclo_id = $1 ${filtro}`, params)
    : [];
  // Capacitaciones completadas en el período (fecha de Chile), sin contar las eliminadas: cantidad y promedio de notas.
  const cursos = new Map<string, number>();
  const notas = new Map<string, number>();
  // Asistencia y puntualidad del período (desde el marcaje).
  let asistencia = new Map<string, Asistencia>();
  if (indicadores.some((i) => DE_MARCAJE.includes(i.tipo)) && ciclo?.fecha_desde && ciclo?.fecha_hasta) {
    asistencia = await asistenciaDe(q, participantes.map((p) => p.empleado_id), ciclo.fecha_desde, ciclo.fecha_hasta);
  }
  if (indicadores.some((i) => i.tipo === 'capacitaciones' || i.tipo === 'notas_cursos')) {
    const filas = await q.query<{ empleado_id: string; n: number; promedio_nota: number | null }>(
      `SELECT cp.empleado_id, count(*)::int n, round(avg(cp.nota), 2)::float promedio_nota
         FROM capacitacion_participante cp JOIN capacitacion c ON c.id = cp.capacitacion_id AND c.eliminado_en IS NULL
         JOIN evaluacion_participante p ON p.empleado_id = cp.empleado_id AND p.ciclo_id = $1
        WHERE cp.estado = 'completada' AND cp.completada_en IS NOT NULL
          AND ($2::date IS NULL OR (cp.completada_en AT TIME ZONE 'America/Santiago')::date >= $2::date)
          AND ($3::date IS NULL OR (cp.completada_en AT TIME ZONE 'America/Santiago')::date <= $3::date)
        GROUP BY cp.empleado_id`, [cicloId, ciclo?.fecha_desde ?? null, ciclo?.fecha_hasta ?? null]);
    for (const f of filas) {
      cursos.set(f.empleado_id, f.n);
      if (f.promedio_nota !== null) notas.set(f.empleado_id, f.promedio_nota);
    }
  }

  const pesoIndicadores = indicadores.reduce((a, i) => a + i.peso, 0);
  const pesoCompetencias = Math.max(0, 100 - pesoIndicadores);
  const r = new Map<string, Resultado>();
  for (const p of participantes) {
    const publicada = !!p.publicada_en;
    const faltan: string[] = [];
    const res: ResultadoIndicador[] = indicadores.map((ind) => {
      const v = valores.find((x) => x.empleado_id === p.empleado_id && x.indicador_id === ind.id);
      if (publicada && v && v.puntaje !== null) return { indicador_id: ind.id, meta: v.meta, logro: v.logro, cumplimiento: v.cumplimiento, puntaje: v.puntaje };
      const a = asistencia.get(p.empleado_id);
      const meta = ind.tipo === 'capacitaciones' ? ind.meta_cursos : ind.tipo === 'notas_cursos' ? ind.meta_nota
        : DE_MARCAJE.includes(ind.tipo) ? ind.meta_pct : v?.meta ?? null;
      const logro = ind.tipo === 'capacitaciones' ? cursos.get(p.empleado_id) ?? 0
        : ind.tipo === 'notas_cursos' ? notas.get(p.empleado_id) ?? null
        : ind.tipo === 'asistencia' ? a?.pct_asistencia ?? null
        : ind.tipo === 'puntualidad' ? a?.pct_puntualidad ?? null
        : v?.logro ?? null;
      if (meta === null || logro === null || meta <= 0) {
        faltan.push(
          ind.tipo === 'notas_cursos' ? `${ind.nombre} (aún no tiene cursos con nota en el período)`
            : DE_MARCAJE.includes(ind.tipo) ? `${ind.nombre} (no hay días laborales o marcajes en el período)`
              : `${ind.nombre} (meta y logro)`);
        return { indicador_id: ind.id, meta, logro, cumplimiento: null, puntaje: null };
      }
      const cumplimiento = unDecimal((100 * logro) / meta);
      return { indicador_id: ind.id, meta, logro, cumplimiento, puntaje: puntajeCumplimiento(cumplimiento) };
    });
    if (pesoCompetencias > 0 && p.promedio_evaluador === null) faltan.unshift('Evaluación de competencias');

    let final: number | null = null;
    if (!faltan.length) {
      const suma = pesoCompetencias * (p.promedio_evaluador ?? 0) + indicadores.reduce((a, ind, i) => a + ind.peso * res[i].puntaje!, 0);
      final = unDecimal(suma / 100);
    }
    // Publicadas antes de existir los indicadores: el puntaje final era el promedio de competencias.
    if (publicada) final = p.puntaje_final ?? p.promedio_evaluador ?? final;
    r.set(p.empleado_id, {
      peso_competencias: pesoCompetencias,
      promedio_competencias: p.promedio_evaluador,
      indicadores: res,
      puntaje_final: final,
      categoria: publicada ? p.categoria : final !== null ? categoria(final) : null,
      faltan: publicada ? [] : faltan,
    });
  }
  return r;
}

/** Congela el resultado al publicar: puntaje final, categoría y meta/logro/cumplimiento de cada indicador. */
export async function congelar(q: Queryable, cicloId: string, empleadoId: string, r: Resultado) {
  for (const x of r.indicadores) {
    await q.query(
      `INSERT INTO evaluacion_indicador_valor (ciclo_id, empleado_id, indicador_id, meta, logro, cumplimiento, puntaje) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (ciclo_id, empleado_id, indicador_id) DO UPDATE
         SET meta = EXCLUDED.meta, logro = EXCLUDED.logro, cumplimiento = EXCLUDED.cumplimiento, puntaje = EXCLUDED.puntaje`,
      [cicloId, empleadoId, x.indicador_id, x.meta, x.logro, x.cumplimiento, x.puntaje]);
  }
  await q.query(`UPDATE evaluacion_participante SET puntaje_final = $3, categoria = $4 WHERE ciclo_id = $1 AND empleado_id = $2`,
    [cicloId, empleadoId, r.puntaje_final, r.categoria]);
}
