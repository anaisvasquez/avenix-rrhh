import { describe, expect, it } from 'vitest';
import {
  calcularLiquidacion, diasHabiles, distanciaMetros, impuestoUnico, Indicadores, topeGratificacion, vacacionesDevengadas,
} from './index';

// Indicadores Previred septiembre 2026.
const SEP_2026: Indicadores = {
  uf: 41057.2,
  utm: 71721,
  imm: 553553,
  topeAfpUf: 90,
  topeAfcUf: 135.2,
  sis: 0.0178,
  rentabilidadProtegida: 0.009,
  expectativaVida: 0.0072,
  mutual: 0.0093,
  afc: { indefinido: { empleador: 0.024, trabajador: 0.006 }, plazo_fijo: { empleador: 0.03, trabajador: 0 } },
  tramosImpuesto: [
    { hastaUtm: 13.5, factor: 0, rebajaUtm: 0 }, { hastaUtm: 30, factor: 0.04, rebajaUtm: 0.54 },
    { hastaUtm: 50, factor: 0.08, rebajaUtm: 1.74 }, { hastaUtm: 70, factor: 0.135, rebajaUtm: 4.49 },
    { hastaUtm: 90, factor: 0.23, rebajaUtm: 11.14 }, { hastaUtm: 120, factor: 0.304, rebajaUtm: 17.8 },
    { hastaUtm: 310, factor: 0.35, rebajaUtm: 23.32 }, { hastaUtm: null, factor: 0.4, rebajaUtm: 38.82 },
  ],
  asignacionFamiliar: [
    { tramo: 'A', monto: 22601, hasta: 649039 }, { tramo: 'B', monto: 13870, hasta: 947990 },
    { tramo: 'C', monto: 4382, hasta: 1478539 }, { tramo: 'D', monto: 0, hasta: null },
  ],
};

describe('calcularLiquidacion', () => {
  it('Cristóbal López (REM0004): Isapre con plan sobre el 7 %, AFC indefinido e impuesto', () => {
    const l = calcularLiquidacion({
      sueldoBase: 1350000, horasSemanales: 42, tipoContrato: 'indefinido',
      afp: { tasaTrabajador: 0.1144, tasaEmpleador: 0.001 }, salud: { tipo: 'isapre', planUf: 3.9 },
      bonos: 30000, noImponibles: 60000, otrosDescuentos: 15000,
    }, SEP_2026);
    expect(l.gratificacion).toBe(219115);
    expect(l.totalImponible).toBe(1599115);
    expect(l.descuentoAfp).toBe(182939);
    expect(l.descuentoSalud).toBe(160123);
    expect(l.descuentoAfc).toBe(9595);
    expect(l.impuesto).toBe(13056);
    expect(l.liquido).toBe(1278402);
  });

  it('Pablo Cortés (REM0006): horas extra con jornada de 42 h', () => {
    const l = calcularLiquidacion({
      sueldoBase: 830000, horasSemanales: 42, tipoContrato: 'indefinido',
      afp: { tasaTrabajador: 0.1144, tasaEmpleador: 0.001 }, salud: { tipo: 'isapre', planUf: 1.97 },
      horasExtra: 4, bonos: 75000, noImponibles: 15000, otrosDescuentos: 10000,
    }, SEP_2026);
    expect(l.montoHorasExtra).toBe(27667);
    expect(l.totalImponible).toBe(1151782);
    expect(l.impuesto).toBe(0);
  });

  it('plazo fijo no descuenta AFC al trabajador, pero el empleador paga 3 %', () => {
    const l = calcularLiquidacion({
      sueldoBase: 900000, horasSemanales: 42, tipoContrato: 'plazo_fijo',
      afp: { tasaTrabajador: 0.1127, tasaEmpleador: 0.001 }, salud: { tipo: 'fonasa' },
    }, SEP_2026);
    expect(l.descuentoAfc).toBe(0);
    expect(l.afcEmpleador).toBe(Math.round(l.totalImponible * 0.03));
  });

  it('respeta el tope imponible de 90 UF en AFP y salud', () => {
    const l = calcularLiquidacion({
      sueldoBase: 6000000, horasSemanales: 42, tipoContrato: 'indefinido',
      afp: { tasaTrabajador: 0.1144, tasaEmpleador: 0.001 }, salud: { tipo: 'fonasa' },
    }, SEP_2026);
    const tope = Math.round(90 * SEP_2026.uf);
    expect(l.descuentoAfp).toBe(Math.round(tope * 0.1144));
    expect(l.descuentoSalud).toBe(Math.round(tope * 0.07));
  });

  it('el líquido siempre es haberes menos descuentos', () => {
    const l = calcularLiquidacion({
      sueldoBase: 720000, horasSemanales: 42, tipoContrato: 'indefinido',
      afp: { tasaTrabajador: 0.1144, tasaEmpleador: 0.001 }, salud: { tipo: 'fonasa' },
      horasExtra: 4, noImponibles: 20000, otrosDescuentos: 10000, cargasFamiliares: 2,
    }, SEP_2026);
    expect(l.liquido).toBe(l.totalHaberes - l.totalDescuentos);
    expect(l.asignacionFamiliar).toBe(2 * 13870);
  });
});

describe('impuesto y topes', () => {
  it('exento hasta 13,5 UTM', () => {
    expect(impuestoUnico(968000, 71721, SEP_2026.tramosImpuesto)).toBe(0);
  });
  it('tope de gratificación con IMM $553.553', () => {
    expect(topeGratificacion(553553)).toBe(219115);
  });
});

describe('diasHabiles', () => {
  const feriados = ['2026-10-31', '2026-11-01'];
  it('no cuenta fines de semana ni feriados (art. 69)', () => {
    expect(diasHabiles('2026-10-29', '2026-11-01', feriados)).toEqual({ habiles: 2, corridos: 4 });
    expect(diasHabiles('2026-11-11', '2026-11-26', feriados)).toEqual({ habiles: 12, corridos: 16 });
  });
});

describe('vacacionesDevengadas', () => {
  it('1,25 días por mes desde el último aniversario', () => {
    expect(vacacionesDevengadas('2023-04-10', '2026-10-13')).toEqual({ anios: 3, meses: 6, dias: 7.5 });
    expect(vacacionesDevengadas('2025-10-31', '2026-10-13')).toEqual({ anios: 0, meses: 11, dias: 13.75 });
  });
});

describe('distanciaMetros', () => {
  it('Puente Alto a Santiago Centro ≈ 20 km', () => {
    const d = distanciaMetros(-33.6117, -70.5758, -33.4378, -70.6505);
    expect(d).toBeGreaterThan(19000);
    expect(d).toBeLessThan(21000);
  });
});
