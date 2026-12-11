/* Reglas y piezas de Desempeño compartidas entre el panel y el celular (las mismas que aplica la API). */
import { clp, numero } from '../format';
import type { Tono } from '../components/ui';

export type Categoria = 'destacado' | 'cumple' | 'en_desarrollo' | 'bajo';
export type TipoIndicador = 'ventas' | 'capacitaciones' | 'notas_cursos' | 'asistencia' | 'puntualidad' | 'personalizado';
/** Se calculan solos desde Capacitaciones y Marcaje (no se ingresan a mano). */
export const AUTOMATICOS: TipoIndicador[] = ['capacitaciones', 'notas_cursos', 'asistencia', 'puntualidad'];
export const DE_MARCAJE: TipoIndicador[] = ['asistencia', 'puntualidad'];

export const CATEGORIA: Record<Categoria, [string, Tono]> = {
  destacado: ['Destacado', 'teal'],
  cumple: ['Cumple', 'ok'],
  en_desarrollo: ['En desarrollo', 'alerta'],
  bajo: ['Bajo lo esperado', 'peligro'],
};

export const TIPO_INDICADOR: Record<TipoIndicador, string> = {
  ventas: 'Ventas',
  capacitaciones: 'Capacitaciones completadas',
  notas_cursos: 'Calificación en capacitaciones',
  asistencia: 'Asistencia',
  puntualidad: 'Puntualidad',
  personalizado: 'Indicador personalizado',
};

/** Promedio con un decimal y categoría según ese promedio. */
export const promedio = (nums: number[]) => (nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null);
export function categoria(p: number): Categoria {
  if (p >= 4.5) return 'destacado';
  if (p >= 3.5) return 'cumple';
  if (p >= 2.5) return 'en_desarrollo';
  return 'bajo';
}

/** % de cumplimiento → puntaje 1 a 5. */
export const ESCALA_CUMPLIMIENTO: [number, number, string][] = [
  [110, 5, '110 % o más'],
  [100, 4, '100 % a 109 %'],
  [85, 3, '85 % a 99 %'],
  [70, 2, '70 % a 84 %'],
  [0, 1, 'Menos de 70 %'],
];
export const puntajeCumplimiento = (pct: number) => ESCALA_CUMPLIMIENTO.find(([min]) => pct >= min)![1];

/** 4 → "4,0" (siempre con un decimal). */
export const nota = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : v.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const ESCALA_DESEMPENO = ['Muy por debajo de lo esperado', 'Bajo lo esperado', 'Cumple parcialmente', 'Cumple', 'Supera lo esperado'];

/** Meta o logro según el tipo: $1.234.567, "2 cursos" o "45,5 puntos". */
export function valorIndicador(tipo: TipoIndicador, v: number | null | undefined, unidad?: string | null): string {
  if (v === null || v === undefined) return '—';
  if (tipo === 'ventas') return clp(v);
  if (tipo === 'capacitaciones') return `${numero(v)} ${v === 1 ? 'curso' : 'cursos'}`;
  if (tipo === 'notas_cursos') return `nota ${v.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}`;
  if (tipo === 'asistencia' || tipo === 'puntualidad') return `${numero(v, 1)} %`;
  return `${numero(v, 2)}${unidad ? ` ${unidad}` : ''}`;
}

/** Texto a número aceptando formato chileno: "1.234.567", "$ 1.234", "45,5". Vacío = null; inválido = NaN. */
export function aNumero(s: string): number | null {
  const t = s.replace(/[$\s]/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t);
  return Number.isFinite(n) ? n : NaN;
}

/** "Competencias 50 % · Ventas 30 % · Capacitaciones 20 %" */
export const reparto = (pesoCompetencias: number, indicadores: { nombre: string; peso: number }[]) =>
  [`Competencias ${pesoCompetencias} %`, ...indicadores.map((i) => `${i.nombre} ${i.peso} %`)].join(' · ');

/** Tabla de conversión visible en el panel y en el celular. */
export function TablaCumplimiento({ className = 'dsp-tabla-escala' }: { className?: string }) {
  return (
    <table className={className}>
      <caption>Cómo se convierte el % de cumplimiento en puntaje</caption>
      <thead>
        <tr>
          <th scope="col">Cumplimiento</th>
          <th scope="col">Puntaje</th>
        </tr>
      </thead>
      <tbody>
        {ESCALA_CUMPLIMIENTO.map(([, p, t]) => (
          <tr key={p}>
            <td>{t}</td>
            <td>{p}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
