const ZONA = 'America/Santiago';

const num = (v: unknown) => (typeof v === 'number' ? v : Number(v ?? 0));

/** $1.234.567 */
export function clp(v: unknown): string {
  const n = Math.round(num(v));
  return `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('es-CL')}`;
}

/** $532,7 M para montos grandes; bajo un millón usa el formato completo. */
export function clpCorto(v: unknown): string {
  const n = num(v);
  if (Math.abs(n) >= 1_000_000_000) return `$${(n / 1_000_000_000).toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil M`;
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M`;
  return clp(n);
}

export function numero(v: unknown, decimales = 0): string {
  return num(v).toLocaleString('es-CL', { minimumFractionDigits: 0, maximumFractionDigits: decimales });
}

/** Distancia en metros → "850 m" o "18,0 km". */
export function distancia(m: unknown): string {
  if (m === null || m === undefined) return '—';
  const n = num(m);
  return n < 1000 ? `${Math.round(n)} m` : `${(n / 1000).toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}

/** Fecha AAAA-MM-DD (sin zona) → 20/10/2026. */
export function fecha(f: string | null | undefined): string {
  if (!f) return '—';
  const [y, m, d] = f.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/** Fecha AAAA-MM-DD → 20/10 */
export function fechaCorta(f: string | null | undefined): string {
  if (!f) return '—';
  const [, m, d] = f.slice(0, 10).split('-');
  return `${d}/${m}`;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export function nombreMes(mes: number): string {
  return MESES[mes - 1] ?? '';
}

/** AAAA-MM → "septiembre 2026" */
export function periodo(p: string | null | undefined): string {
  if (!p) return '—';
  const [y, m] = p.split('-');
  return `${nombreMes(Number(m))} ${y}`;
}

/** AAAA-MM-DD → "Martes 13 de octubre de 2026" */
export function fechaLarga(f: string): string {
  const [y, m, d] = f.split('-').map(Number);
  const dia = DIAS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const s = `${dia} ${d} de ${nombreMes(m)} de ${y}`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Instante ISO → "13/10/2026 15:22" en hora de Chile. */
export function fechaHora(iso: string | null | undefined, conSegundos = false): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-CL', {
    timeZone: ZONA,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: conSegundos ? '2-digit' : undefined,
    hour12: false,
  }).format(new Date(iso));
}

export function soloFechaChile(iso: string): string {
  return new Intl.DateTimeFormat('es-CL', { timeZone: ZONA, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso));
}

export function soloHoraChile(iso: string): string {
  return new Intl.DateTimeFormat('es-CL', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(iso));
}

/** Fecha de hoy en Chile como AAAA-MM-DD, desplazada n días. */
export function hoyChile(desplazamientoDias = 0): string {
  const d = new Date(Date.now() + desplazamientoDias * 86_400_000);
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return partes; // en-CA ya entrega AAAA-MM-DD
}

export function iniciales(nombres: string, apellidos: string): string {
  return `${nombres.trim().charAt(0)}${apellidos.trim().charAt(0)}`.toUpperCase();
}

/** "Valeria Fernanda Michelle" + "Zapata Pérez" → "Valeria Zapata" */
export function nombreCorto(nombres: string, apellidos: string): string {
  return `${nombres.split(' ')[0]} ${apellidos.split(' ')[0]}`;
}

export const CONTRATO: Record<string, string> = { indefinido: 'Indefinido', plazo_fijo: 'Plazo fijo' };
export const SITUACION: Record<string, string> = { trabajando: 'Trabajando', vacaciones: 'Vacaciones', licencia: 'Licencia' };
export const ROL: Record<string, string> = {
  colaborador: 'Colaborador/a',
  jefatura: 'Jefatura',
  rrhh: 'Recursos Humanos',
  administrador: 'Administrador/a',
};

export function plural(n: number, uno: string, varios: string): string {
  return `${numero(n)} ${n === 1 ? uno : varios}`;
}
