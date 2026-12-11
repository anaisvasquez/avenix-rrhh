import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import { Queryable } from '../db/db';
import { hoyChile } from '../common/util';
import { guardarArchivo } from './almacen';
import { b, Bloque, generarPdf, p } from './pdf';
import { Contexto, fechaLarga, PLANTILLAS } from './plantillas';

export function plantillaDe(codigo: string) {
  const pl = PLANTILLAS[codigo];
  if (!pl) throw new BadRequestException('Esa plantilla no existe.');
  return pl;
}

/** Completa los parámetros con sus valores por defecto y valida los obligatorios. */
export function prepararParametros(codigo: string, recibidos: Record<string, string> = {}): Record<string, string> {
  const pl = plantillaDe(codigo);
  const r: Record<string, string> = {};
  for (const prm of pl.parametros) {
    const v = (recibidos[prm.campo] ?? prm.defecto ?? '').trim();
    if (prm.requerido && !v) throw new BadRequestException(`Falta: ${prm.etiqueta}.`);
    r[prm.campo] = v;
  }
  const error = pl.validar?.(r);
  if (error) throw new BadRequestException(error);
  return r;
}

const nombreCompleto = (e: { nombres: string; apellidos: string }) => `${e.nombres} ${e.apellidos}`;

export async function contexto(q: Queryable, empleadoId: string, representanteId: string, parametros: Record<string, string>, fecha = hoyChile()): Promise<Contexto> {
  const [empresa] = await q.query(`SELECT razon_social, nombre_fantasia, rut, direccion, comuna FROM empresa LIMIT 1`);
  const [rep] = await q.query(`SELECT nombres, apellidos, rut FROM empleado WHERE id = $1`, [representanteId]);
  const [t] = await q.query(
    `SELECT e.nombres, e.apellidos, e.rut, e.direccion, c.nombre cargo, e.fecha_ingreso, e.tipo_contrato, e.fecha_termino,
            e.sueldo_base, e.nacionalidad, e.fecha_nacimiento, e.horas_semanales, af.nombre afp, sa.nombre salud
       FROM empleado e LEFT JOIN cargo c ON c.id = e.cargo_id
       LEFT JOIN afp af ON af.codigo = e.afp_codigo LEFT JOIN institucion_salud sa ON sa.codigo = e.salud_codigo
      WHERE e.id = $1`, [empleadoId]);
  if (!rep || !t) throw new BadRequestException('No se encontró al trabajador o al representante.');
  const jornada = await q.query(
    `SELECT dia_semana, to_char(hora_entrada, 'HH24:MI') entrada, to_char(hora_salida, 'HH24:MI') salida, minutos_colacion
       FROM jornada WHERE empleado_id = $1 AND vigente_desde <= $2 AND (vigente_hasta IS NULL OR vigente_hasta >= $2)
      ORDER BY dia_semana`, [empleadoId, fecha]);
  return {
    empresa: { nombre: empresa.nombre_fantasia || empresa.razon_social, rut: empresa.rut, direccion: empresa.direccion, comuna: empresa.comuna },
    representante: { nombre: nombreCompleto(rep), rut: rep.rut },
    trabajador: {
      nombre: nombreCompleto(t), rut: t.rut, domicilio: t.direccion, jornada,
      cargo: t.cargo, fechaIngreso: t.fecha_ingreso, tipoContrato: t.tipo_contrato, fechaTermino: t.fecha_termino,
      sueldoBase: t.sueldo_base == null ? null : Number(t.sueldo_base), nacionalidad: t.nacionalidad, fechaNacimiento: t.fecha_nacimiento,
      afp: t.afp, salud: t.salud, horasSemanales: t.horas_semanales == null ? null : Number(t.horas_semanales),
    },
    parametros,
    fecha,
  };
}

export async function renderizar(codigo: string, c: Contexto, extra: Bloque[] = []): Promise<Buffer> {
  const pl = plantillaDe(codigo);
  return generarPdf([...pl.bloques(c), ...extra], { titulo: pl.titulo, autor: c.empresa.nombre });
}

/** Genera y guarda el PDF personal de cada destinatario del documento. Devuelve cuántos se generaron. */
export async function emitir(q: Queryable, documentoId: string, codigo: string, parametros: Record<string, string>, representanteId: string,
  soloSinArchivo = false): Promise<number> {
  const fecha = hoyChile();
  // soloSinArchivo: completa un envío antiguo; quien ya firmó conserva lo que firmó.
  const dest = await q.query<{ id: string; empleado_id: string }>(
    `SELECT id, empleado_id FROM documento_destinatario WHERE documento_id = $1
       ${soloSinArchivo ? `AND archivo_ruta IS NULL AND estado <> 'firmado'` : ''}`, [documentoId]);
  for (const d of dest) {
    const pdf = await renderizar(codigo, await contexto(q, d.empleado_id, representanteId, parametros, fecha));
    const ruta = `${documentoId}/${d.empleado_id}.pdf`;
    await guardarArchivo(q, ruta, pdf);
    await q.query(`UPDATE documento_destinatario SET archivo_ruta = $2, archivo_hash = $3 WHERE id = $1`, [d.id, ruta, huella(pdf)]);
  }
  return dest.length;
}

/** SHA-256 de los bytes exactos del archivo. */
export const huella = (datos: Buffer) => createHash('sha256').update(datos).digest('hex');

/** Copia firmada: el PDF original sin tocar + una página final con la constancia de firma. */
export async function agregarConstancia(original: Buffer, constancia: Bloque[], autor: string): Promise<Buffer> {
  const final = await PDFDocument.load(original);
  const pagina = await generarPdf([{ t: 'titulo', texto: 'CONSTANCIA DE FIRMA ELECTRÓNICA' }, ...constancia],
    { titulo: 'Constancia de firma', autor, paginasPrevias: final.getPageCount() });
  const extra = await PDFDocument.load(pagina);
  for (const pg of await final.copyPages(extra, extra.getPageIndices())) final.addPage(pg);
  return Buffer.from(await final.save());
}

/** Bloques de la constancia de firma electrónica que se agrega a la copia firmada. */
export function bloquesConstancia(e: {
  nombre: string; rut: string; firmadoEn: Date; ip: string | null; dispositivo: string | null;
  latitud?: number | null; longitud?: number | null; hashDocumento: string; hashEvidencia: string; texto: string;
}): Bloque[] {
  const hora = new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(e.firmadoEn);
  const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(e.firmadoEn);
  return [
    { t: 'separador' },
    { t: 'subtitulo', texto: 'Constancia de firma electrónica simple (Ley N.º 19.799)' },
    p('Firmado por: ', b(`${e.nombre}, RUT ${e.rut}`)),
    p(`Fecha y hora: ${fechaLarga(fecha)}, ${hora} (hora de Chile)`),
    p(`Declaración aceptada: “${e.texto}”`),
    p(`Dirección IP: ${e.ip ?? 'no informada'} · Dispositivo: ${(e.dispositivo ?? 'no informado').slice(0, 120)}`),
    p(`Ubicación: ${e.latitud != null && e.longitud != null ? `${e.latitud.toFixed(5)}, ${e.longitud.toFixed(5)}` : 'no informada'}`),
    p(`Huella del documento original (SHA-256): ${e.hashDocumento}`),
    p(`Huella de la evidencia (SHA-256): ${e.hashEvidencia}`),
  ];
}
