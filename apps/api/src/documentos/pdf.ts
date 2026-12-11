import path from 'node:path';
import PDFDocument from 'pdfkit';

/** Bloques de contenido de un documento laboral. */
export type Parte = { texto: string; negrita?: boolean };
export type Bloque =
  | { t: 'titulo'; texto: string }
  | { t: 'subtitulo'; texto: string }
  | { t: 'p'; partes: Parte[] }
  | { t: 'lista'; items: Parte[][] }
  | { t: 'firmas'; bloques: { titulo: string; nombre: string; rut: string }[] }
  | { t: 'separador' };

export const p = (...partes: (string | Parte)[]): Bloque => ({ t: 'p', partes: partes.map((x) => (typeof x === 'string' ? { texto: x } : x)) });
export const b = (texto: string): Parte => ({ texto, negrita: true });

const LOGO = path.resolve(__dirname, '..', '..', 'assets', 'logo-avenix.png');
const MARGEN_X = 72;          // 2,54 cm, como las plantillas originales
const INICIO_Y = 150;         // bajo el logo
const TAM = 11;
const INTERLINEA = 3.2;
const GRIS = '#8A8F98';

/**
 * Dibuja el documento en A4 con el estilo de las plantillas de la empresa: logo arriba a la izquierda en cada
 * página, título en negrita, cláusulas con subtítulo y bloques de firma con línea separadora.
 */
export function generarPdf(bloques: Bloque[], meta: { titulo: string; autor: string; paginasPrevias?: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: INICIO_Y, bottom: 72, left: MARGEN_X, right: MARGEN_X },
      info: { Title: meta.titulo, Author: meta.autor, Creator: 'AVENIX' },
      bufferPages: true,
    });
    const trozos: Buffer[] = [];
    doc.on('data', (c: Buffer) => trozos.push(c));
    doc.on('end', () => resolve(Buffer.concat(trozos)));
    doc.on('error', reject);

    const ancho = doc.page.width - MARGEN_X * 2;
    const logo = () => doc.image(LOGO, MARGEN_X, 44, { width: 78 });
    logo();
    doc.on('pageAdded', logo);

    const parrafo = (partes: Parte[], opciones: PDFKit.Mixins.TextOptions = {}) => {
      partes.forEach((pt, i) => {
        doc.font(pt.negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(TAM).fillColor('#000000');
        doc.text(pt.texto, { width: ancho, lineGap: INTERLINEA, continued: i < partes.length - 1, ...opciones });
      });
    };

    for (const bl of bloques) {
      switch (bl.t) {
        case 'titulo':
          doc.font('Helvetica-Bold').fontSize(TAM).text(bl.texto, { width: ancho });
          doc.moveDown(1.6);
          break;
        case 'subtitulo':
          if (doc.y > doc.page.height - 140) doc.addPage();
          doc.font('Helvetica-Bold').fontSize(TAM).text(bl.texto, { width: ancho });
          doc.moveDown(0.8);
          break;
        case 'p':
          parrafo(bl.partes);
          doc.moveDown(0.9);
          break;
        case 'lista':
          for (const it of bl.items) {
            const y = doc.y;
            doc.font('Helvetica').fontSize(TAM).text('•', MARGEN_X + 14, y, { width: 10 });
            doc.y = y;
            it.forEach((pt, i) => {
              doc.font(pt.negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(TAM);
              doc.text(pt.texto, MARGEN_X + 32, i === 0 ? y : undefined, { width: ancho - 32, lineGap: INTERLINEA, continued: i < it.length - 1 });
            });
            doc.x = MARGEN_X;
            doc.moveDown(0.3);
          }
          doc.moveDown(0.6);
          break;
        case 'separador':
          doc.moveDown(0.6);
          doc.moveTo(MARGEN_X, doc.y).lineTo(MARGEN_X + ancho, doc.y).lineWidth(0.8).strokeColor(GRIS).stroke();
          doc.moveDown(1.2);
          break;
        case 'firmas':
          if (doc.y > doc.page.height - 260) doc.addPage();
          for (const f of bl.bloques) {
            doc.moveDown(0.6);
            doc.moveTo(MARGEN_X, doc.y).lineTo(MARGEN_X + ancho, doc.y).lineWidth(0.8).strokeColor(GRIS).stroke();
            doc.moveDown(1.6);
            doc.font('Helvetica-Bold').fontSize(TAM).fillColor('#000000').text(f.titulo, MARGEN_X, doc.y, { width: ancho });
            doc.font('Helvetica').text(`Nombre: ${f.nombre}`, { width: ancho });
            doc.text(`RUT: ${f.rut}`, { width: ancho });
            doc.moveDown(0.8);
          }
          break;
      }
    }

    // Pie de página: número de página. Si estas páginas van al final de otro PDF (constancia de firma),
    // la numeración continúa la del documento original.
    const paginas = doc.bufferedPageRange();
    const previas = meta.paginasPrevias ?? 0;
    for (let i = 0; i < paginas.count; i++) {
      doc.switchToPage(paginas.start + i);
      doc.page.margins.bottom = 0; // escribir en el pie sin que pdfkit agregue una página nueva
      doc.font('Helvetica').fontSize(8).fillColor(GRIS)
        .text(`Página ${previas + i + 1} de ${previas + paginas.count}`, MARGEN_X, doc.page.height - 50, { width: ancho, align: 'right', lineBreak: false });
    }
    doc.end();
  });
}
