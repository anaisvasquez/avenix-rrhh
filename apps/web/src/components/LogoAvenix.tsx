/**
 * Logo de AVENIX en vectores (SVG, sin fondo), calcado del logo original: nítido en cualquier tamaño.
 * Archivos en public/: logo-avenix.svg (completo), logo-avenix-isotipo.svg (solo la "A" con las hojas)
 * y logo-avenix-blanco.svg (para fondos oscuros). Las letras también son vectores: no dependen de fuentes.
 */
type Variante = 'completo' | 'isotipo' | 'blanco';

const ARCHIVO: Record<Variante, { src: string; proporcion: number }> = {
  completo: { src: '/logo-avenix.svg', proporcion: 325 / 432 },
  blanco: { src: '/logo-avenix-blanco.svg', proporcion: 325 / 432 },
  isotipo: { src: '/logo-avenix-isotipo.svg', proporcion: 232 / 253 },
};

export function LogoAvenix({ ancho = 200, variante = 'completo' }: { ancho?: number; variante?: Variante }) {
  const a = ARCHIVO[variante];
  return <img className="logo-avenix" src={a.src} alt="AVENIX" width={ancho} height={Math.round(ancho * a.proporcion)} />;
}
