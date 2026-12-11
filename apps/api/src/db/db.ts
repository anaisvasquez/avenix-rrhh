import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { PGlite, types } from '@electric-sql/pglite';
import { Pool, PoolClient, types as pgTypes } from 'pg';
import { ROOT } from '../config';

/** Lo mínimo que necesitan los servicios: consultas parametrizadas. Igual en PGlite y en PostgreSQL real. */
export interface Queryable {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
}

// Fechas sin hora como texto (evita desfases de zona horaria) y numéricos como número.
const DATE = 1082;
const NUMERIC = 1700;
const INT8 = 20;
pgTypes.setTypeParser(DATE, (v) => v);
pgTypes.setTypeParser(NUMERIC, (v) => (v === null ? null : Number(v)));
pgTypes.setTypeParser(INT8, (v) => (v === null ? null : Number(v)));

export class Db implements Queryable {
  private constructor(
    private readonly lite: PGlite | null,
    private readonly pool: Pool | null,
  ) {}

  static async connect(url: string): Promise<Db> {
    if (url.startsWith('pglite://')) {
      const dir = path.resolve(ROOT, url.slice('pglite://'.length));
      mkdirSync(path.dirname(dir), { recursive: true });
      const lite = new PGlite(dir, {
        parsers: {
          [types.DATE]: (v: string) => v,
          [types.NUMERIC]: (v: string) => Number(v),
          [types.INT8]: (v: string) => Number(v),
        },
      });
      await lite.waitReady;
      return new Db(lite, null);
    }
    // Solo el servidor, nunca el usuario ni la clave: sirve para revisar la configuración en los registros.
    try {
      console.log(`Base de datos: ${new URL(url).hostname}`);
    } catch {
      console.error('DATABASE_URL no tiene el formato postgresql://usuario:clave@servidor/base');
    }
    const pool = new Pool({ connectionString: url, max: 10 });
    await pool.query('select 1');
    return new Db(null, pool);
  }

  async query<T = any>(sql: string, params: unknown[] = []): Promise<T[]> {
    if (this.lite) return (await this.lite.query<T>(sql, params)).rows;
    return (await this.pool!.query(sql, params)).rows as T[];
  }

  async one<T = any>(sql: string, params: unknown[] = []): Promise<T | null> {
    return (await this.query<T>(sql, params))[0] ?? null;
  }

  /** Ejecuta varias sentencias SQL sin parámetros (migraciones). */
  async exec(sql: string): Promise<void> {
    if (this.lite) await this.lite.exec(sql);
    else await this.pool!.query(sql);
  }

  /** Todo o nada: si fn lanza un error, nada queda guardado. */
  async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    if (this.lite) {
      return this.lite.transaction(async (t) => fn({
        query: async <R>(sql: string, params: unknown[] = []) => (await t.query<R>(sql, params)).rows,
      }));
    }
    const client: PoolClient = await this.pool!.connect();
    try {
      await client.query('BEGIN');
      const r = await fn({ query: async (sql, params = []) => (await client.query(sql, params)).rows });
      await client.query('COMMIT');
      return r;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    if (this.lite) await this.lite.close();
    if (this.pool) await this.pool.end();
  }
}
