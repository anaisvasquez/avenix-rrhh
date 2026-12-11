import { createHash } from 'node:crypto';
import { config } from '../config';

/** Fecha de hoy (YYYY-MM-DD) en Chile continental, sin importar la zona del servidor. */
export function hoyChile(fecha = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: config.zonaHoraria, year: 'numeric', month: '2-digit', day: '2-digit' }).format(fecha);
}

/** Día de la semana en Chile: 1 = lunes … 7 = domingo. */
export function diaSemanaChile(fecha = new Date()): number {
  const d = new Intl.DateTimeFormat('en-US', { timeZone: config.zonaHoraria, weekday: 'short' }).format(fecha);
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(d) + 1;
}

/** Desfase de America/Santiago para una fecha dada, p. ej. "-03:00". */
export function offsetChile(fecha: Date): string {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: config.zonaHoraria, timeZoneName: 'longOffset' })
    .formatToParts(fecha).find((x) => x.type === 'timeZoneName')?.value ?? 'GMT-03:00';
  return p === 'GMT' ? '+00:00' : p.replace('GMT', '');
}

/** Normaliza un RUT a 12.345.678-9. Devuelve null si el dígito verificador no calza. */
export function normalizarRut(rut: string): string | null {
  const limpio = rut.replace(/[.\-\s]/g, '').toUpperCase();
  if (!/^\d{7,8}[\dK]$/.test(limpio)) return null;
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  let suma = 0;
  let mult = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * mult;
    mult = mult === 7 ? 2 : mult + 1;
  }
  const r = 11 - (suma % 11);
  const esperado = r === 11 ? '0' : r === 10 ? 'K' : String(r);
  if (dv !== esperado) return null;
  return `${Number(cuerpo).toLocaleString('es-CL').replace(/,/g, '.')}-${dv}`;
}

export const rutSinDv = (rut: string) => rut.replace(/[.\-\s]/g, '').slice(0, -1);

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Contraste del color con texto blanco (WCAG). Debe ser ≥ 4,5 para texto normal. */
export function contrasteConBlanco(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return 1.05 / (l + 0.05);
}
