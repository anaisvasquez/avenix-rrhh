import { rmSync } from 'node:fs';
import path from 'node:path';
import { config, ROOT } from '../config';

// Solo para la base local de desarrollo: borra la carpeta de PGlite para volver a migrar y sembrar.
if (!config.databaseUrl.startsWith('pglite://')) {
  console.error('db:reset solo funciona con la base local (pglite://). No se tocó nada.');
  process.exit(1);
}
const dir = path.resolve(ROOT, config.databaseUrl.slice('pglite://'.length));
rmSync(dir, { recursive: true, force: true });
console.log(`Base local eliminada: ${dir}`);
