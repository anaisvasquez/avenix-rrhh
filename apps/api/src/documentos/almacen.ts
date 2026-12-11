import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { config } from '../config';
import { Queryable } from '../db/db';

/**
 * Archivos de documentos, guardados en la tabla `archivo` (V023): en los servidores gratuitos el disco se borra
 * en cada reinicio. Los PDF emitidos antes de V023 siguen en .data/documentos y se leen desde ahí.
 * Las rutas guardadas en la base son relativas. Se usa el mismo `q` de quien llama para respetar su transacción.
 */
const base = () => config.documentosDir;

function segura(ruta: string): string {
  const completa = path.resolve(base(), ruta);
  if (!completa.startsWith(path.resolve(base()) + path.sep)) throw new Error('Ruta de documento inválida');
  return completa;
}

export async function guardarArchivo(q: Queryable, ruta: string, datos: Buffer): Promise<void> {
  segura(ruta);
  // Nunca sobrescribe: los documentos emitidos no se alteran.
  const r = await q.query(`INSERT INTO archivo (ruta, datos) VALUES ($1, $2) ON CONFLICT (ruta) DO NOTHING RETURNING ruta`, [ruta, datos]);
  if (!r.length) throw new ConflictException('Ese archivo ya existe y no se puede reemplazar.');
}

export async function leerArchivo(q: Queryable, ruta: string): Promise<Buffer> {
  const fila = (await q.query<{ datos: Uint8Array }>(`SELECT datos FROM archivo WHERE ruta = $1`, [ruta]))[0];
  if (fila) return Buffer.from(fila.datos);
  try {
    return await readFile(segura(ruta));
  } catch {
    throw new NotFoundException('No encontramos el archivo de este documento.');
  }
}
