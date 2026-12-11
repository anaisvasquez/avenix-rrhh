import { createHash } from 'node:crypto';
import path from 'node:path';
import { NotFoundException } from '@nestjs/common';
import type { Response } from 'express';
import PDFDocument from 'pdfkit';
import { Queryable } from '../db/db';

const LOGO = path.resolve(__dirname, '..', '..', 'assets', 'logo-avenix.png');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const GRIS = '#8A8F98';
const LINEA = '#D5D9E0';
const X = 56;

const clp = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`;
const periodoLargo = (p: string) => `${MESES[Number(p.slice(5, 7)) - 1]} de ${p.slice(0, 4)}`;
const fechaCorta = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '—');

/** Liquidación con sus datos, filtrada por trabajador cuando la pide el propio trabajador. */
export async function datosLiquidacion(q: Queryable, id: string, empleadoId?: string) {
  const [l] = await q.query(
    `SELECT l.*, e.nombres, e.apellidos, e.rut, e.fecha_ingreso, e.tipo_contrato, e.cargas_familiares, c.nombre cargo,
            af.nombre afp, sa.nombre salud, t.tasa_trabajador tasa_afp,
            em.razon_social, em.nombre_fantasia, em.rut rut_empresa, em.direccion dir_empresa, em.comuna comuna_empresa
       FROM liquidacion l JOIN empleado e ON e.id = l.empleado_id JOIN empresa em ON em.id = e.empresa_id
       LEFT JOIN cargo c ON c.id = e.cargo_id
       LEFT JOIN afp af ON af.codigo = e.afp_codigo LEFT JOIN institucion_salud sa ON sa.codigo = e.salud_codigo
       LEFT JOIN tasa_afp t ON t.periodo = l.periodo AND t.afp_codigo = e.afp_codigo
      WHERE l.id = $1 ${empleadoId ? 'AND l.empleado_id = $2 AND l.publicada_en IS NOT NULL' : ''}`,
    empleadoId ? [id, empleadoId] : [id]);
  if (!l) throw new NotFoundException('Liquidación no encontrada.');
  return l;
}

/**
 * Huella SHA-256 del contenido de la liquidación (montos y datos de las partes). El PDF cambia en cada descarga
 * (fecha de creación interna), por eso la firma se ancla a estos datos, que son los que se pueden verificar después.
 */
export function huellaLiquidacion(l: any): string {
  const campos = ['id', 'periodo', 'rut', 'rut_empresa', 'sueldo_base', 'horas_extra', 'monto_horas_extra', 'bonos', 'gratificacion',
    'total_imponible', 'no_imponibles', 'asignacion_familiar', 'total_haberes', 'descuento_afp', 'descuento_salud', 'descuento_afc',
    'base_tributable', 'impuesto', 'otros_descuentos', 'total_descuentos', 'liquido'];
  return createHash('sha256').update(JSON.stringify(campos.map((c) => [c, l[c] == null ? null : String(l[c])]))).digest('hex');
}

/** Dibuja la liquidación de sueldo en una página A4 con el logo de la empresa. */
export function liquidacionPdf(l: any): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 40, left: X, right: X },
      info: { Title: `Liquidación ${periodoLargo(l.periodo)}`, Author: l.nombre_fantasia || l.razon_social, Creator: 'AVENIX' } });
    const trozos: Buffer[] = [];
    doc.on('data', (c: Buffer) => trozos.push(c));
    doc.on('end', () => resolve(Buffer.concat(trozos)));
    doc.on('error', reject);
    const ancho = doc.page.width - X * 2;

    doc.image(LOGO, X, 36, { width: 70 });
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#000').text('LIQUIDACIÓN DE SUELDO', X, 48, { width: ancho, align: 'right' });
    doc.font('Helvetica').fontSize(11).text(periodoLargo(l.periodo).replace(/^./, (c) => c.toUpperCase()), { width: ancho, align: 'right' });
    doc.y = 130;

    // Empleador y trabajador
    const empresa = l.nombre_fantasia || l.razon_social;
    const fila = (pares: [string, string][]) => {
      const y = doc.y;
      const col = ancho / 2;
      pares.forEach(([k, v], i) => {
        doc.font('Helvetica').fontSize(8).fillColor(GRIS).text(k, X + i * col, y, { width: col - 10 });
        doc.font('Helvetica').fontSize(10).fillColor('#000').text(v, X + i * col, y + 11, { width: col - 10 });
      });
      doc.y = y + 32;
    };
    fila([['Empleador', `${empresa}${l.rut_empresa ? ` · RUT ${l.rut_empresa}` : ''}`], ['Domicilio', [l.dir_empresa, l.comuna_empresa].filter(Boolean).join(', ') || '—']]);
    fila([['Trabajador', `${l.nombres} ${l.apellidos}`], ['RUT', l.rut]]);
    fila([['Cargo', l.cargo ?? '—'], ['Fecha de ingreso', fechaCorta(l.fecha_ingreso)]]);
    fila([['AFP', `${l.afp ?? '—'}${l.tasa_afp ? ` (${(Number(l.tasa_afp) * 100).toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %)` : ''}`], ['Salud', l.salud ?? '—']]);

    const raya = () => {
      doc.moveTo(X, doc.y).lineTo(X + ancho, doc.y).lineWidth(0.7).strokeColor(LINEA).stroke();
    };
    const titulo = (t: string) => {
      doc.y += 8;
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#000').text(t, X, doc.y, { width: ancho });
      doc.y += 4;
      raya();
      doc.y += 6;
    };
    const linea = (k: string, v: number, fuerte = false) => {
      const y = doc.y;
      doc.font(fuerte ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor('#000').text(k, X, y, { width: ancho - 120 });
      doc.text(clp(v), X + ancho - 120, y, { width: 120, align: 'right' });
      doc.y = y + 17;
    };

    titulo('Haberes');
    linea('Sueldo base', l.sueldo_base);
    if (l.monto_horas_extra > 0) linea(`Horas extraordinarias (${String(Number(l.horas_extra)).replace('.', ',')} h)`, l.monto_horas_extra);
    if (l.bonos > 0) linea('Bonos y comisiones', l.bonos);
    linea('Gratificación legal', l.gratificacion);
    linea('Total imponible', l.total_imponible, true);
    if (l.no_imponibles > 0) linea('Colación y movilización (no imponible)', l.no_imponibles);
    if (l.asignacion_familiar > 0) linea(`Asignación familiar (${l.cargas_familiares} cargas)`, l.asignacion_familiar);
    linea('Total haberes', l.total_haberes, true);

    titulo('Descuentos');
    linea('Cotización AFP', l.descuento_afp);
    linea('Cotización de salud', l.descuento_salud);
    linea('Seguro de cesantía', l.descuento_afc);
    linea(`Impuesto único (base ${clp(l.base_tributable)})`, l.impuesto);
    if (l.otros_descuentos > 0) linea('Otros descuentos', l.otros_descuentos);
    linea('Total descuentos', l.total_descuentos, true);

    doc.y += 10;
    const yl = doc.y;
    doc.rect(X, yl, ancho, 34).fillColor('#F1F3F6').fill();
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#000').text('LÍQUIDO A PAGAR', X + 12, yl + 11, { width: ancho - 160 });
    doc.text(clp(l.liquido), X + ancho - 160, yl + 11, { width: 148, align: 'right' });
    doc.y = yl + 50;

    doc.font('Helvetica').fontSize(9).fillColor(GRIS)
      .text(`Estado de pago: ${l.estado_pago === 'pagado' ? `pagada el ${fechaCorta(l.fecha_pago)}` : 'pendiente'}.`, X, doc.y, { width: ancho });
    doc.text('Los aportes del empleador (SIS, seguro de cesantía y mutual) no se descuentan de la remuneración.', { width: ancho });

    // Firma del trabajador (firma electrónica simple, Ley 19.799).
    doc.y += 24;
    doc.moveTo(X, doc.y).lineTo(X + ancho, doc.y).lineWidth(0.7).strokeColor(LINEA).stroke();
    doc.y += 10;
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#000').text('Firma del trabajador', X, doc.y, { width: ancho });
    doc.font('Helvetica').fontSize(10).text(`${l.nombres} ${l.apellidos} · RUT ${l.rut}`, { width: ancho });
    if (l.recibida_en) {
      const cuando = new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', dateStyle: 'long', timeStyle: 'medium' }).format(new Date(l.recibida_en));
      doc.fontSize(9).fillColor(GRIS)
        .text(`Firmada con firma electrónica simple (Ley N.º 19.799) en la app el ${cuando} (hora de Chile).`, { width: ancho });
      if (l.firma_hash_documento) doc.text(`Huella de la liquidación (SHA-256): ${l.firma_hash_documento}`, { width: ancho });
      if (l.firma_hash_evidencia) doc.text(`Huella de la evidencia (SHA-256): ${l.firma_hash_evidencia}`, { width: ancho });
    } else {
      doc.fontSize(9).fillColor(GRIS).text('Pendiente de firma del trabajador en la app.', { width: ancho });
    }
    doc.end();
  });
}

export async function enviarLiquidacionPdf(q: Queryable, id: string, res: Response, empleadoId?: string) {
  const l = await datosLiquidacion(q, id, empleadoId);
  const pdf = await liquidacionPdf(l);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(`Liquidación ${l.periodo} - ${l.apellidos}.pdf`)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}
