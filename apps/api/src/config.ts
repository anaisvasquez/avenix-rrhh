import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Raíz del monorepo (funciona desde src/ con tsx y desde dist/ compilado). */
export const ROOT = path.resolve(__dirname, '..', '..', '..');

// Carga apps/api/.env si existe (sin dependencias extra).
const envFile = path.resolve(__dirname, '..', '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const env = (k: string, def?: string) => {
  const v = process.env[k] ?? def;
  if (v === undefined) throw new Error(`Falta la variable de entorno ${k}`);
  return v;
};

/**
 * Acepta la conexión aunque se haya pegado con comillas, espacios, "DATABASE_URL=" o el comando psql de Neon:
 * se queda solo con la parte postgresql://… .
 */
function limpiarUrlBase(v: string): string {
  const m = v.match(/postgres(?:ql)?:\/\/[^\s'"]+/);
  return m ? m[0] : v.trim();
}

export const config = {
  databaseUrl: limpiarUrlBase(env('DATABASE_URL', 'pglite://.data/avenix')),
  port: Number(env('PORT', '3000')),
  jwtSecret: env('JWT_SECRET', 'solo-desarrollo-no-usar-en-produccion'),
  // Además de CORS_ORIGINS, siempre se acepta el sitio publicado del panel y la app (Cloudflare).
  corsOrigins: [...new Set([
    ...env('CORS_ORIGINS', 'http://localhost:5173,http://localhost:8081').split(',').map((s) => s.trim()).filter(Boolean),
    'https://avenix-app.avasquez-5d8.workers.dev',
  ])],
  initialPasswordTtlHours: Number(env('INITIAL_PASSWORD_TTL_HOURS', '72')),
  seedXlsx: path.resolve(ROOT, env('SEED_XLSX', 'app rrhh corregida.xlsx')),
  migrationsDir: path.resolve(ROOT, 'database', 'migrations'),
  /** Carpeta de los PDF generados (desarrollo). En Azure se reemplaza por Blob Storage. */
  documentosDir: path.resolve(ROOT, env('DOCUMENTOS_DIR', '.data/documentos')),
  accessTokenMinutes: 15,
  refreshDays: { movil: 30, escritorio: 0.5 },
  zonaHoraria: 'America/Santiago',
};

if (process.env.NODE_ENV === 'production' && config.jwtSecret.startsWith('solo-desarrollo')) {
  throw new Error('JWT_SECRET es obligatorio en producción');
}
