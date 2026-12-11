/** Color de la app de cada empleado (PRD 3.2): seis gamas de seis tonos, todos legibles con texto blanco. */
export const COLOR_AVENIX = '#1F3E6D';

export const GAMAS: { nombre: string; tonos: [string, string][] }[] = [
  { nombre: 'Azules', tonos: [['#1F3E6D', 'Azul marino AVENIX'], ['#1E3A8A', 'Azul noche'], ['#1D4ED8', 'Azul rey'], ['#2B70AB', 'Azul AVENIX'], ['#0B5CAD', 'Azul cobalto'], ['#3B5998', 'Azul acero']] },
  { nombre: 'Verdes', tonos: [['#1D6F80', 'Turquesa AVENIX'], ['#0F766E', 'Verde azulado'], ['#047857', 'Esmeralda'], ['#2E7D32', 'Verde bosque'], ['#4D7C0F', 'Verde oliva'], ['#166534', 'Verde pino']] },
  { nombre: 'Morados', tonos: [['#5B21B6', 'Violeta'], ['#6D28D9', 'Morado'], ['#7E22CE', 'Púrpura'], ['#5B3E96', 'Lavanda oscuro'], ['#86198F', 'Magenta'], ['#4C1D95', 'Uva']] },
  { nombre: 'Rojos', tonos: [['#9F1239', 'Granate'], ['#B42318', 'Rojo'], ['#BE123C', 'Frambuesa'], ['#BE185D', 'Rosa fucsia'], ['#9D174D', 'Rosa vino'], ['#991B1B', 'Carmín']] },
  { nombre: 'Naranjos', tonos: [['#B45309', 'Ámbar'], ['#C2410C', 'Naranjo'], ['#9A3412', 'Terracota'], ['#92400E', 'Canela'], ['#7C5A2E', 'Café'], ['#A16207', 'Mostaza']] },
  { nombre: 'Grises', tonos: [['#4A566E', 'Gris pizarra'], ['#374151', 'Grafito'], ['#1F2937', 'Carbón'], ['#475569', 'Gris azulado'], ['#57534E', 'Gris piedra'], ['#3F3F46', 'Gris humo']] },
];

/** Contraste WCAG del color con texto blanco. Se exige ≥ 4,5 (la API valida lo mismo). */
export function contrasteConBlanco(hex: string): number {
  const c = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return 1.05 / (l + 0.05);
}

export function nombreColor(hex: string): string {
  for (const g of GAMAS) for (const [h, n] of g.tonos) if (h.toLowerCase() === hex.toLowerCase()) return n;
  return 'Personalizado';
}
