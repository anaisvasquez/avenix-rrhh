/**
 * Motor de remuneraciones para Chile.
 *
 * Es puro: no lee la base de datos ni la hora del sistema. Recibe el contrato, las novedades del mes
 * y los indicadores del período (Previred + SII) y devuelve la liquidación línea a línea.
 */

export type TipoContrato = 'indefinido' | 'plazo_fijo';

export interface TramoImpuesto {
  /** Límite superior del tramo en UTM; null = sin límite. */
  hastaUtm: number | null;
  factor: number;
  rebajaUtm: number;
}

export interface TramoAsignacionFamiliar {
  tramo: string;
  monto: number;
  /** Renta máxima del tramo en pesos; null = sin límite. */
  hasta: number | null;
}

export interface Indicadores {
  uf: number;
  utm: number;
  /** Ingreso mínimo mensual. */
  imm: number;
  topeAfpUf: number;
  topeAfcUf: number;
  sis: number;
  rentabilidadProtegida: number;
  expectativaVida: number;
  mutual: number;
  afc: Record<TipoContrato, { empleador: number; trabajador: number }>;
  tramosImpuesto: TramoImpuesto[];
  asignacionFamiliar: TramoAsignacionFamiliar[];
}

export interface EntradaLiquidacion {
  sueldoBase: number;
  horasSemanales: number;
  tipoContrato: TipoContrato;
  afp: { tasaTrabajador: number; tasaEmpleador: number };
  salud: { tipo: 'fonasa' | 'isapre'; planUf?: number | null };
  horasExtra?: number;
  bonos?: number;
  noImponibles?: number;
  otrosDescuentos?: number;
  cargasFamiliares?: number;
}

export interface Liquidacion {
  sueldoBase: number;
  horasExtra: number;
  montoHorasExtra: number;
  bonos: number;
  gratificacion: number;
  totalImponible: number;
  noImponibles: number;
  asignacionFamiliar: number;
  totalHaberes: number;
  descuentoAfp: number;
  descuentoSalud: number;
  descuentoAfc: number;
  baseTributable: number;
  impuesto: number;
  otrosDescuentos: number;
  totalDescuentos: number;
  liquido: number;
  aporteAfpEmpleador: number;
  seguroSocialEmpleador: number;
  sisEmpleador: number;
  afcEmpleador: number;
  mutualEmpleador: number;
  costoEmpresa: number;
}

const peso = (n: number) => Math.round(n);

/** Valor de una hora extra con recargo del 50 % (art. 32 CT): sueldo / 30 × 28 / (jornada × 4) × 1,5. */
export function valorHoraExtra(sueldoBase: number, horasSemanales: number): number {
  return (sueldoBase / 30) * 28 / (horasSemanales * 4) * 1.5;
}

/** Tope mensual de la gratificación del art. 50 CT: 4,75 ingresos mínimos al año. */
export function topeGratificacion(imm: number): number {
  return peso((4.75 * imm) / 12);
}

/** Impuesto único de segunda categoría según la tabla mensual del SII. */
export function impuestoUnico(baseTributable: number, utm: number, tramos: TramoImpuesto[]): number {
  for (const t of tramos) {
    if (t.hastaUtm === null || baseTributable <= t.hastaUtm * utm) {
      return Math.max(0, peso(baseTributable * t.factor - t.rebajaUtm * utm));
    }
  }
  return 0;
}

export function asignacionFamiliar(renta: number, cargas: number, tramos: TramoAsignacionFamiliar[]): number {
  if (cargas <= 0) return 0;
  const tramo = tramos.find((t) => t.hasta === null || renta <= t.hasta);
  return tramo ? tramo.monto * cargas : 0;
}

export function calcularLiquidacion(e: EntradaLiquidacion, ind: Indicadores): Liquidacion {
  const horasExtra = e.horasExtra ?? 0;
  const bonos = e.bonos ?? 0;
  const noImponibles = e.noImponibles ?? 0;
  const otrosDescuentos = e.otrosDescuentos ?? 0;

  const montoHorasExtra = peso(valorHoraExtra(e.sueldoBase, e.horasSemanales) * horasExtra);
  const gratificacion = Math.min(peso(0.25 * (e.sueldoBase + montoHorasExtra + bonos)), topeGratificacion(ind.imm));
  const totalImponible = e.sueldoBase + montoHorasExtra + bonos + gratificacion;

  const imponibleAfp = Math.min(totalImponible, peso(ind.topeAfpUf * ind.uf));
  const imponibleAfc = Math.min(totalImponible, peso(ind.topeAfcUf * ind.uf));

  const descuentoAfp = peso(imponibleAfp * e.afp.tasaTrabajador);
  const saludLegal = peso(imponibleAfp * 0.07);
  const descuentoSalud = e.salud.tipo === 'fonasa'
    ? saludLegal
    : Math.max(saludLegal, peso((e.salud.planUf ?? 0) * ind.uf));
  const tasasAfc = ind.afc[e.tipoContrato];
  const descuentoAfc = peso(imponibleAfc * tasasAfc.trabajador);

  // La cotización de salud sobre el 7 % legal no rebaja impuesto.
  const baseTributable = totalImponible - descuentoAfp - Math.min(descuentoSalud, saludLegal) - descuentoAfc;
  const impuesto = impuestoUnico(baseTributable, ind.utm, ind.tramosImpuesto);
  const asigFam = asignacionFamiliar(totalImponible, e.cargasFamiliares ?? 0, ind.asignacionFamiliar);

  const totalHaberes = totalImponible + noImponibles + asigFam;
  const totalDescuentos = descuentoAfp + descuentoSalud + descuentoAfc + impuesto + otrosDescuentos;

  const aporteAfpEmpleador = peso(imponibleAfp * e.afp.tasaEmpleador);
  const seguroSocialEmpleador = peso(imponibleAfp * (ind.rentabilidadProtegida + ind.expectativaVida));
  const sisEmpleador = peso(imponibleAfp * ind.sis);
  const afcEmpleador = peso(imponibleAfc * tasasAfc.empleador);
  const mutualEmpleador = peso(totalImponible * ind.mutual);

  return {
    sueldoBase: e.sueldoBase,
    horasExtra,
    montoHorasExtra,
    bonos,
    gratificacion,
    totalImponible,
    noImponibles,
    asignacionFamiliar: asigFam,
    totalHaberes,
    descuentoAfp,
    descuentoSalud,
    descuentoAfc,
    baseTributable,
    impuesto,
    otrosDescuentos,
    totalDescuentos,
    liquido: totalHaberes - totalDescuentos,
    aporteAfpEmpleador,
    seguroSocialEmpleador,
    sisEmpleador,
    afcEmpleador,
    mutualEmpleador,
    costoEmpresa: totalHaberes + aporteAfpEmpleador + seguroSocialEmpleador + sisEmpleador + afcEmpleador + mutualEmpleador,
  };
}

/** Fecha ISO (YYYY-MM-DD) sin zona horaria, para contar días calendario sin desfases. */
function* recorrerDias(desde: string, hasta: string): Generator<{ iso: string; diaSemana: number }> {
  const d = new Date(`${desde}T00:00:00Z`);
  const fin = new Date(`${hasta}T00:00:00Z`);
  while (d <= fin) {
    yield { iso: d.toISOString().slice(0, 10), diaSemana: d.getUTCDay() };
    d.setUTCDate(d.getUTCDate() + 1);
  }
}

/**
 * Días hábiles para feriado legal (art. 69 CT): no cuentan sábados, domingos ni feriados.
 */
export function diasHabiles(desde: string, hasta: string, feriados: Iterable<string>): { habiles: number; corridos: number } {
  const f = new Set(feriados);
  let habiles = 0;
  let corridos = 0;
  for (const { iso, diaSemana } of recorrerDias(desde, hasta)) {
    corridos++;
    if (diaSemana !== 0 && diaSemana !== 6 && !f.has(iso)) habiles++;
  }
  return { habiles, corridos };
}

/**
 * Días de feriado devengados en el período anual en curso: 1,25 por mes completo desde el último aniversario.
 */
export function vacacionesDevengadas(fechaIngreso: string, hoy: string): { anios: number; meses: number; dias: number } {
  const [yi, mi, di] = fechaIngreso.split('-').map(Number);
  const [yh, mh, dh] = hoy.split('-').map(Number);
  let anios = yh - yi - (mh < mi || (mh === mi && dh < di) ? 1 : 0);
  if (anios < 0) anios = 0;
  const aniv = { y: yi + anios, m: mi, d: di };
  const meses = Math.max(0, (yh - aniv.y) * 12 + (mh - aniv.m) - (dh < aniv.d ? 1 : 0));
  return { anios, meses, dias: Math.round(meses * 1.25 * 100) / 100 };
}

/** Distancia en metros entre dos coordenadas (fórmula del haversine). */
export function distanciaMetros(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
