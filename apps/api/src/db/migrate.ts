import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { config } from '../config';
import { Db } from './db';

/**
 * Aplica en orden los archivos database/migrations/V###__nombre.sql que falten.
 * Mismo formato que Flyway, que se usará en Azure.
 */
export async function migrate(db: Db): Promise<string[]> {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migraciones (
    version text PRIMARY KEY, archivo text NOT NULL, aplicada_en timestamptz NOT NULL DEFAULT now())`);
  const hechas = new Set((await db.query<{ version: string }>('SELECT version FROM schema_migraciones')).map((r) => r.version));
  const archivos = readdirSync(config.migrationsDir).filter((f) => /^V\d+__.+\.sql$/.test(f)).sort();
  const aplicadas: string[] = [];
  for (const archivo of archivos) {
    const version = archivo.split('__')[0];
    if (hechas.has(version)) continue;
    const sql = readFileSync(path.join(config.migrationsDir, archivo), 'utf8');
    await db.exec(`BEGIN;\n${sql}\nINSERT INTO schema_migraciones (version, archivo) VALUES ('${version}', '${archivo}');\nCOMMIT;`);
    aplicadas.push(archivo);
  }
  return aplicadas;
}

if (require.main === module) {
  (async () => {
    const db = await Db.connect(config.databaseUrl);
    const aplicadas = await migrate(db);
    console.log(aplicadas.length ? `Migraciones aplicadas:\n  ${aplicadas.join('\n  ')}` : 'La base de datos ya está al día.');
    await db.close();
  })().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
