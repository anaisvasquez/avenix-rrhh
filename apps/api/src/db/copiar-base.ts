/**
 * Copia todos los datos de una base PostgreSQL a otra (p. ej. al cambiar de región en Neon).
 * Uso: COPIAR_DESDE=<url origen> COPIAR_HACIA=<url destino> tsx src/db/copiar-base.ts
 * El destino recibe las migraciones, se vacía y se llena con las filas del origen en orden de dependencias.
 */
import { Db } from './db';
import { migrate } from './migrate';

const LOTE = 400;
const limpiar = (v: string) => (v.match(/postgres(?:ql)?:\/\/[^\s'"]+/)?.[0] ?? v.trim());

async function tablas(db: Db): Promise<string[]> {
  const filas = await db.query<{ t: string }>(
    `SELECT tablename t FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migraciones' ORDER BY tablename`);
  return filas.map((f) => f.t);
}

/** Orden en que se pueden insertar sin romper llaves foráneas (padres primero). */
async function ordenar(db: Db, lista: string[]): Promise<string[]> {
  const deps = await db.query<{ hija: string; padre: string }>(
    `SELECT c.conrelid::regclass::text hija, c.confrelid::regclass::text padre
       FROM pg_constraint c WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`);
  const pendientes = new Set(lista);
  const orden: string[] = [];
  while (pendientes.size) {
    const listas = [...pendientes].filter((t) => !deps.some((d) => d.hija === t && d.padre !== t && pendientes.has(d.padre)));
    if (!listas.length) throw new Error(`Dependencia circular entre: ${[...pendientes].join(', ')}`);
    for (const t of listas) { orden.push(t); pendientes.delete(t); }
  }
  return orden;
}

(async () => {
  const desde = limpiar(process.env.COPIAR_DESDE ?? '');
  const hacia = limpiar(process.env.COPIAR_HACIA ?? '');
  if (!desde || !hacia || desde === hacia) throw new Error('Faltan COPIAR_DESDE y COPIAR_HACIA (distintas).');
  const origen = await Db.connect(desde);
  const destino = await Db.connect(hacia);

  const aplicadas = await migrate(destino);
  console.log(`Migraciones en destino: ${aplicadas.length} aplicadas`);
  const vOrigen = (await origen.query<{ version: string }>(`SELECT version FROM schema_migraciones ORDER BY version`)).map((r) => r.version).join(',');
  const vDestino = (await destino.query<{ version: string }>(`SELECT version FROM schema_migraciones ORDER BY version`)).map((r) => r.version).join(',');
  if (vOrigen !== vDestino) throw new Error('Las dos bases no tienen las mismas migraciones; actualiza primero el origen.');

  const lista = await tablas(origen);
  const orden = await ordenar(origen, lista);
  // TRUNCATE no activa los disparadores de inmutabilidad (son por fila) y deja el destino limpio.
  await destino.exec(`TRUNCATE ${orden.map((t) => `"${t}"`).join(', ')} CASCADE`);

  for (const t of orden) {
    const total = Number((await origen.one<{ n: number }>(`SELECT count(*)::int n FROM "${t}"`))!.n);
    // Tablas que se apuntan a sí mismas (p. ej. empleado.supervisor_id) van en un solo lote.
    const autoref = (await origen.query(`SELECT 1 FROM pg_constraint WHERE contype = 'f' AND conrelid = $1::regclass AND confrelid = conrelid`, [t])).length > 0;
    const tam = autoref ? Math.max(total, 1) : LOTE;
    for (let desdeFila = 0; desdeFila < total; desdeFila += tam) {
      const lote = (await origen.one<{ j: unknown }>(
        `SELECT coalesce(json_agg(x), '[]'::json) j FROM (SELECT * FROM "${t}" ORDER BY ctid LIMIT ${tam} OFFSET ${desdeFila}) x`))!.j;
      await destino.query(`INSERT INTO "${t}" OVERRIDING SYSTEM VALUE SELECT * FROM json_populate_recordset(null::"${t}", $1::json)`, [JSON.stringify(lote)]);
    }
    const copiadas = Number((await destino.one<{ n: number }>(`SELECT count(*)::int n FROM "${t}"`))!.n);
    if (copiadas !== total) throw new Error(`${t}: origen ${total}, destino ${copiadas}`);
    if (total) console.log(`  ${t}: ${total}`);
  }

  // Columnas autonuméricas: que sigan desde el último número copiado.
  const identidades = await destino.query<{ t: string; c: string }>(
    `SELECT table_name t, column_name c FROM information_schema.columns WHERE table_schema = 'public' AND is_identity = 'YES'`);
  for (const { t, c } of identidades) {
    await destino.query(`SELECT setval(pg_get_serial_sequence('"${t}"', '${c}'), coalesce((SELECT max("${c}") FROM "${t}"), 0) + 1, false)`);
  }

  console.log(`Copia completa: ${orden.length} tablas.`);
  await origen.close();
  await destino.close();
})().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
