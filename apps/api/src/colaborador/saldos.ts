import { vacacionesDevengadas } from '@avenix/payroll-cl';
import { Queryable } from '../db/db';
import { hoyChile } from '../common/util';

export const DIAS_ADMINISTRATIVOS_ANUALES = 3;

export interface Saldos {
  vacaciones: { devengados: number; inicial: number; aprobados: number; pendientes: number; disponibles: number; aniosServicio: number; cumpleAnio: string };
  administrativos: { anuales: number; usados: number; pendientes: number; disponibles: number };
  solicitudesPendientes: number;
}

/** Saldo de feriado del período en curso + saldo arrastrado que carga RRHH, menos lo ya solicitado. */
export async function calcularSaldos(q: Queryable, empleadoId: string, hoy = hoyChile()): Promise<Saldos> {
  const e = (await q.query<{ fecha_ingreso: string; saldo_vacaciones_inicial: number }>(
    `SELECT fecha_ingreso, saldo_vacaciones_inicial FROM empleado WHERE id = $1`, [empleadoId]))[0];
  const dev = vacacionesDevengadas(e.fecha_ingreso, hoy);
  const anio = hoy.slice(0, 4);
  const sumas = (await q.query<{ tipo: string; estado: string; dias: number; n: number }>(
    `SELECT tipo, estado, COALESCE(sum(dias_habiles), 0) dias, count(*) n FROM solicitud
      WHERE empleado_id = $1 AND estado IN ('pendiente', 'aprobada')
        AND (tipo <> 'administrativo' OR to_char(fecha_inicio, 'YYYY') = $2)
      GROUP BY tipo, estado`, [empleadoId, anio]));
  const s = (tipo: string, estado: string) => Number(sumas.find((x) => x.tipo === tipo && x.estado === estado)?.dias ?? 0);
  const aprobados = s('vacaciones', 'aprobada');
  const pendientes = s('vacaciones', 'pendiente');
  const inicial = Number(e.saldo_vacaciones_inicial);
  const admUsados = s('administrativo', 'aprobada');
  const admPend = s('administrativo', 'pendiente');
  const [y, m, d] = e.fecha_ingreso.split('-').map(Number);
  return {
    vacaciones: {
      devengados: dev.dias, inicial, aprobados, pendientes,
      disponibles: Math.round((dev.dias + inicial - aprobados - pendientes) * 100) / 100,
      aniosServicio: dev.anios,
      cumpleAnio: `${y + dev.anios + 1}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    },
    administrativos: {
      anuales: DIAS_ADMINISTRATIVOS_ANUALES, usados: admUsados, pendientes: admPend,
      disponibles: DIAS_ADMINISTRATIVOS_ANUALES - admUsados - admPend,
    },
    solicitudesPendientes: sumas.filter((x) => x.estado === 'pendiente').reduce((a, x) => a + Number(x.n), 0),
  };
}
