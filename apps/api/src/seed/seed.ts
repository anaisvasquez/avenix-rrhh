/**
 * Carga inicial desde la planilla corregida del prototipo ("app rrhh corregida.xlsx").
 * Uso: npm run db:seed   (para empezar de cero: npm run db:reset)
 */
import { existsSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { hash } from '@node-rs/argon2';
import { calcularLiquidacion } from '@avenix/payroll-cl';
import { config } from '../config';
import { Db, Queryable } from '../db/db';
import { migrate } from '../db/migrate';
import { claveInicial } from '../auth/auth';
import { registrarMarcaje } from '../colaborador/marcajes';
import { indicadoresDe } from '../admin/admin';
import { auditar } from '../common/nest';
import { normalizarRut, offsetChile } from '../common/util';

type Fila = Record<string, any>;

const AFP: Record<string, string> = { Capital: 'capital', Cuprum: 'cuprum', Habitat: 'habitat', Modelo: 'modelo', PlanVital: 'planvital', Provida: 'provida', Uno: 'uno' };
const SALUD: Record<string, string> = { Fonasa: 'fonasa', 'Isapre Banmédica': 'banmedica', 'Isapre Colmena': 'colmena', 'Isapre Consalud': 'consalud', 'Isapre Cruz Blanca': 'cruzblanca' };
const ROL: Record<string, string> = { Colaborador: 'colaborador', Jefatura: 'jefatura', RRHH: 'rrhh', Administrador: 'administrador' };
const DIA: Record<string, number> = { Lunes: 1, Martes: 2, 'Miércoles': 3, Jueves: 4, Viernes: 5, 'Sábado': 6, Domingo: 7 };

function valor(v: any): any {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('richText' in v) return v.richText.map((r: any) => r.text).join('');
    if ('text' in v) return v.text;
    if ('result' in v) return v.result;
  }
  return v;
}

async function leerHojas(archivo: string): Promise<Record<string, Fila[]>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(archivo);
  const hojas: Record<string, Fila[]> = {};
  wb.eachSheet((ws) => {
    const cab: string[] = [];
    const filas: Fila[] = [];
    ws.eachRow((row, n) => {
      const vals = (row.values as any[]).slice(1).map(valor);
      if (n === 1) cab.push(...vals.map(String));
      else if (vals.some((v) => v !== null && v !== undefined && v !== '')) filas.push(Object.fromEntries(cab.map((c, i) => [c, vals[i] ?? null])));
    });
    hojas[ws.name] = filas;
  });
  return hojas;
}

/** Excel guarda fechas en UTC a medianoche: se toma el día sin convertir zona. */
const fecha = (v: any): string | null => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v) : null);
/** Las horas vienen como 1899-12-30T08:30:00Z. */
const hora = (v: any): string | null => (v instanceof Date ? v.toISOString().slice(11, 19) : v ? String(v) : null);
/** Fecha + hora local de Chile → instante real. */
const instanteChile = (f: string, h: string) => {
  const aprox = new Date(`${f}T${h}Z`);
  return new Date(`${f}T${h}${offsetChile(aprox)}`);
};
const si = (v: any) => String(v ?? '').trim().toLowerCase().startsWith('s');

function dvRut(cuerpo: number): string {
  let s = 0; let m = 2;
  for (const d of String(cuerpo).split('').reverse()) { s += Number(d) * m; m = m === 7 ? 2 : m + 1; }
  const r = 11 - (s % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

/** Dirección donde marca asistencia todo el equipo (coordenadas de OpenStreetMap). Igual que en V010. */
const CASA_MATRIZ = {
  codigo: 'CM', nombre: 'Casa matriz', comuna: 'Vitacura', direccion: 'Espoz 3150, Vitacura, Santiago de Chile',
  latitud: -33.3972126, longitud: -70.5986698, radio_m: 150,
};

async function sembrar(q: Queryable, h: Record<string, Fila[]>) {
  const reqHoja = (n: string) => { if (!h[n]) throw new Error(`La planilla no tiene la hoja "${n}"`); return h[n]; };
  const ttl = Number(process.env.SEED_PASSWORD_TTL_HOURS ?? 0);

  // --- Empresa (RUT ficticio de demostración, con dígito verificador válido; reemplazar por el real) ---
  const rutEmpresa = normalizarRut(`78954321${dvRut(78954321)}`)!;
  const empresa = (await q.query<{ id: string }>(
    `INSERT INTO empresa (rut, razon_social, nombre_fantasia, direccion, comuna)
     VALUES ($1, 'AVENIX SpA', 'AVENIX', 'Espoz 3150', 'Vitacura') RETURNING id`, [rutEmpresa]))[0].id;

  // --- Sucursales, áreas y cargos ---
  // Todos marcan en la casa matriz (decisión de la empresa); las sedes de la planilla de prueba no se cargan.
  const suc = new Map<string, string>();
  const casaMatriz = (await q.query<{ id: string }>(
    `INSERT INTO sucursal (empresa_id, codigo, nombre, comuna, direccion, latitud, longitud, radio_m) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [empresa, CASA_MATRIZ.codigo, CASA_MATRIZ.nombre, CASA_MATRIZ.comuna, CASA_MATRIZ.direccion, CASA_MATRIZ.latitud, CASA_MATRIZ.longitud, CASA_MATRIZ.radio_m]))[0].id;
  suc.set(CASA_MATRIZ.nombre, casaMatriz);
  const areas = new Map<string, string>();
  for (const a of reqHoja('Areas')) {
    areas.set(a.Area, (await q.query<{ id: string }>(`INSERT INTO area (empresa_id, nombre) VALUES ($1, $2) RETURNING id`, [empresa, a.Area]))[0].id);
  }
  const cargos = new Map<string, string>();
  for (const c of reqHoja('Cargos')) {
    cargos.set(c.Cargo, (await q.query<{ id: string }>(`INSERT INTO cargo (empresa_id, area_id, nombre) VALUES ($1,$2,$3) RETURNING id`, [empresa, areas.get(c.Area), c.Cargo]))[0].id);
  }

  // --- Empleados ---
  const emp = new Map<string, { id: string; rut: string }>();
  for (const e of reqHoja('Empleados')) {
    const rut = normalizarRut(String(e.RUT));
    if (!rut) throw new Error(`RUT inválido en ${e.ID_Empleado}: ${e.RUT}`);
    const id = (await q.query<{ id: string }>(
      `INSERT INTO empleado (empresa_id, codigo, rut, nombres, apellidos, email, telefono, fecha_nacimiento, direccion, cargo_id, area_id,
         sucursal_id, tipo_contrato, fecha_ingreso, fecha_termino, estado, situacion, sueldo_base, horas_semanales, afp_codigo, salud_codigo,
         plan_isapre_uf, cargas_familiares, nacionalidad, observaciones)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'activo',$16,$17,$18,$19,$20,$21,$22,$23,$24) RETURNING id`,
      [empresa, e.ID_Empleado, rut, e.Nombres, e.Apellidos, String(e.Correo_Electronico).toLowerCase(), e.Telefono ? String(e.Telefono) : null,
        fecha(e.Fecha_Nacimiento), e.Direccion_Residencia, cargos.get(e.Cargo_Puesto), areas.get(e.Departamento_Area), casaMatriz,
        e.Tipo_Contrato === 'Plazo Fijo' ? 'plazo_fijo' : 'indefinido', fecha(e.Fecha_Ingreso), fecha(e.Fecha_Termino_Contrato),
        String(e.Situacion_Actual ?? 'Trabajando').toLowerCase(), Number(e.Sueldo_Base), Number(e.Horas_Semanales ?? 42),
        AFP[e.AFP], SALUD[e.Sistema_Salud], e.Plan_Isapre_UF ?? null, Number(e.Cargas_Familiares ?? 0), e.Nacionalidad ?? null, e.Observaciones ?? null]))[0].id;
    emp.set(e.ID_Empleado, { id, rut });
  }
  for (const e of h.Empleados) {
    if (e.ID_Supervisor && emp.has(e.ID_Supervisor)) await q.query(`UPDATE empleado SET supervisor_id = $2 WHERE id = $1`, [emp.get(e.ID_Empleado)!.id, emp.get(e.ID_Supervisor)!.id]);
  }

  // --- Usuarios, credenciales iniciales y preferencias ---
  const usr = new Map<string, string>();
  const colores = new Map((h.Configuracion_App ?? []).map((c) => [c.ID_Usuario, c.Color_Tema]));
  const pendientes: { usuarioId: string; ambito: 'movil' | 'escritorio'; clave: string }[] = [];
  for (const u of reqHoja('Usuarios')) {
    const e = emp.get(u.ID_Empleado)!;
    const escritorio = si(u.Acceso_Escritorio);
    const id = (await q.query<{ id: string }>(
      `INSERT INTO usuario (empleado_id, codigo, email, rol, estado, acceso_movil, acceso_escritorio) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [e.id, u.ID_Usuario, String(u.Correo_Electronico).toLowerCase(), ROL[u.Rol_App] ?? 'colaborador',
        String(u.Estado_Acceso).toLowerCase() === 'pendiente' ? 'pendiente' : 'activo', u.Acceso_Movil ? si(u.Acceso_Movil) : true, escritorio]))[0].id;
    usr.set(u.ID_Usuario, id);
    await q.query(`INSERT INTO configuracion_usuario (usuario_id, color_tema) VALUES ($1, $2)`, [id, colores.get(u.ID_Usuario) ?? '#1F3E6D']);
    pendientes.push({ usuarioId: id, ambito: 'movil', clave: claveInicial('movil', e.rut, u.ID_Empleado) });
    if (escritorio) pendientes.push({ usuarioId: id, ambito: 'escritorio', clave: claveInicial('escritorio', e.rut, u.ID_Empleado) });
  }
  process.stdout.write(`Generando ${pendientes.length} claves iniciales (Argon2id)…`);
  const expira = ttl > 0 ? new Date(Date.now() + ttl * 3600_000) : null;
  for (let i = 0; i < pendientes.length; i += 32) {
    const lote = pendientes.slice(i, i + 32);
    const hashes = await Promise.all(lote.map((p) => hash(p.clave, { algorithm: 2 })));
    for (let j = 0; j < lote.length; j++) {
      await q.query(
        `INSERT INTO credencial (usuario_id, ambito, password_hash, debe_cambiar, es_temporal, expira_en) VALUES ($1,$2,$3,true,true,$4)`,
        [lote[j].usuarioId, lote[j].ambito, hashes[j], expira]);
    }
  }
  console.log(' listo.');

  // --- Jornadas ---
  for (const j of reqHoja('Jornadas')) {
    await q.query(
      `INSERT INTO jornada (empleado_id, dia_semana, hora_entrada, hora_salida, minutos_colacion, vigente_desde, vigente_hasta) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [emp.get(j.ID_Empleado)!.id, DIA[j.Dia_Semana], hora(j.Hora_Entrada_Esperada), hora(j.Hora_Salida_Esperada), Number(j.Minutos_Colacion),
        fecha(j.Vigente_Desde), fecha(j.Vigente_Hasta)]);
  }

  // --- Marcajes (entrada y salida por fila, con cadena de hashes) ---
  for (const a of h.Asistencia ?? []) {
    const f = fecha(a.Fecha)!;
    const e = emp.get(a.ID_Empleado)!.id;
    await registrarMarcaje(q, e, { tipo: 'entrada', registradoEn: instanteChile(f, hora(a.Hora_Entrada)!), latitud: Number(a.GPS_Latitud_Entrada), longitud: Number(a.GPS_Longitud_Entrada), direccion: a.Direccion_Registro_Entrada });
    if (a.Hora_Salida) {
      await registrarMarcaje(q, e, { tipo: 'salida', registradoEn: instanteChile(f, hora(a.Hora_Salida)!), latitud: Number(a.GPS_Latitud_Salida), longitud: Number(a.GPS_Longitud_Salida), direccion: a.Direccion_Registro_Salida });
    }
  }

  // --- Solicitudes de vacaciones ---
  for (const s of h.Solicitudes_Vacaciones ?? []) {
    const estado = String(s.Estado_Solicitud).toLowerCase() === 'aprobada' ? 'aprobada' : String(s.Estado_Solicitud).toLowerCase() === 'rechazada' ? 'rechazada' : 'pendiente';
    const creado = s.Fecha_Solicitud instanceof Date ? instanteChile(fecha(s.Fecha_Solicitud)!, hora(s.Fecha_Solicitud)!) : new Date();
    await q.query(
      `INSERT INTO solicitud (empleado_id, tipo, fecha_inicio, fecha_fin, dias_habiles, dias_corridos, comentario, estado, resuelto_por, resuelto_en, motivo_rechazo, creado_en)
       VALUES ($1,'vacaciones',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [emp.get(s.ID_Empleado)!.id, fecha(s.Fecha_Inicio), fecha(s.Fecha_Fin), Number(s.Dias_Solicitados), Number(s.Dias_Corridos),
        s.Comentario_Solicitante ?? null, estado, s.Aprobado_Por ? usr.get(s.Aprobado_Por) : null,
        s.Fecha_Respuesta ? new Date(`${fecha(s.Fecha_Respuesta)}T12:00:00-03:00`) : null, s.Motivo_Rechazo_Comentario ?? null, creado]);
  }

  // --- Documentos y destinatarios ---
  const docs = new Map<string, string>();
  for (const d of h.Documentos ?? []) {
    const alcance = String(d.Alcance).toLowerCase();
    docs.set(d.ID_Documento, (await q.query<{ id: string }>(
      `INSERT INTO documento (tipo, titulo, periodo, alcance, valor_alcance, requiere_firma, fecha_limite, archivo_url, enviado_por, creado_en)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [d.Tipo_Documento, d.Titulo, d.Periodo ?? null, ['todos', 'area', 'sucursal', 'persona'].includes(alcance) ? alcance : 'todos',
        // Las liquidaciones se confirman en "Mis liquidaciones" (igual que V013), no se firman como documento.
        d.Valor_Alcance ?? null, si(d.Requiere_Firma) && !/^liquidaci/i.test(String(d.Tipo_Documento)), fecha(d.Fecha_Limite_Firma), d.URL_Archivo ?? null,
        d.Enviado_Por ? usr.get(d.Enviado_Por) ?? null : null, d.Fecha_Envio ? new Date(`${fecha(d.Fecha_Envio)}T09:00:00-03:00`) : new Date()]))[0].id);
  }
  for (const f of h.Firmas_Documentos ?? []) {
    await q.query(`INSERT INTO documento_destinatario (documento_id, empleado_id, archivo_url) VALUES ($1,$2,$3)`,
      [docs.get(f.ID_Documento), emp.get(f.ID_Empleado)!.id, f.URL_Archivo_Personal ?? null]);
  }

  // --- Liquidaciones: se recalculan con el motor y se comparan con la planilla ---
  const periodo = '2026-09';
  const { ind, tasas } = await indicadoresDe(q, periodo);
  const filasEmp = new Map(h.Empleados.map((e) => [e.ID_Empleado, e]));
  let distintas = 0;
  for (const r of reqHoja('Remuneraciones')) {
    const e = filasEmp.get(r.ID_Empleado)!;
    const tasa = tasas.get(AFP[e.AFP])!;
    const l = calcularLiquidacion({
      sueldoBase: Number(e.Sueldo_Base), horasSemanales: Number(e.Horas_Semanales ?? 42),
      tipoContrato: e.Tipo_Contrato === 'Plazo Fijo' ? 'plazo_fijo' : 'indefinido',
      afp: { tasaTrabajador: tasa.t, tasaEmpleador: tasa.e },
      salud: { tipo: e.Sistema_Salud === 'Fonasa' ? 'fonasa' : 'isapre', planUf: e.Plan_Isapre_UF ?? null },
      horasExtra: Number(r.Horas_Extras_Cantidad ?? 0), bonos: Number(r.Bonos_Comisiones ?? 0),
      noImponibles: Number(r.Asignaciones_No_Imponibles ?? 0), otrosDescuentos: Number(r.Otros_Descuentos ?? 0),
      cargasFamiliares: Number(e.Cargas_Familiares ?? 0),
    }, ind);
    if (Math.abs(l.liquido - Number(r.Sueldo_Liquido_Pagar)) > 2) distintas++;
    const pagado = String(r.Estado_Pago).toLowerCase() === 'pagado';
    await q.query(
      `INSERT INTO liquidacion (codigo, empleado_id, periodo, sueldo_base, horas_extra, monto_horas_extra, bonos, gratificacion, total_imponible,
         no_imponibles, asignacion_familiar, total_haberes, descuento_afp, descuento_salud, descuento_afc, base_tributable, impuesto,
         otros_descuentos, total_descuentos, liquido, aporte_afp_empleador, seguro_social_empleador, sis_empleador, afc_empleador,
         mutual_empleador, costo_empresa, estado_pago, fecha_pago)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)`,
      [r.ID_Remuneracion, emp.get(r.ID_Empleado)!.id, periodo, l.sueldoBase, l.horasExtra, l.montoHorasExtra, l.bonos, l.gratificacion,
        l.totalImponible, l.noImponibles, l.asignacionFamiliar, l.totalHaberes, l.descuentoAfp, l.descuentoSalud, l.descuentoAfc,
        l.baseTributable, l.impuesto, l.otrosDescuentos, l.totalDescuentos, l.liquido, l.aporteAfpEmpleador, l.seguroSocialEmpleador,
        l.sisEmpleador, l.afcEmpleador, l.mutualEmpleador, l.costoEmpresa, pagado ? 'pagado' : 'pendiente', pagado ? fecha(r.Fecha_Pago) : null]);
  }
  // Igual que V011: el historial queda enviado y el último período, listo para enviar desde el panel.
  await q.query(`UPDATE liquidacion SET publicada_en = calculado_en WHERE periodo < (SELECT max(periodo) FROM liquidacion)`);

  await auditar(q, { accion: 'CARGA_INICIAL', entidad: 'sistema', motivo: 'Importación desde la planilla del prototipo',
    despues: { empleados: emp.size, usuarios: usr.size, credenciales: pendientes.length, liquidaciones: h.Remuneraciones.length } });

  return { empleados: emp.size, usuarios: usr.size, credenciales: pendientes.length, sucursales: suc.size, liquidaciones: h.Remuneraciones.length, liquidacionesDistintas: distintas };
}

/**
 * SEED_SOLO_DEMO=1 (base publicada): carga solo a las personas ficticias de la planilla (RUT 12.000.xxx) y a quienes
 * se indiquen en SEED_INCLUIR (códigos separados por coma, p. ej. la administradora). Las demás personas reales no se suben.
 */
function soloDemo(h: Record<string, Fila[]>): Record<string, Fila[]> {
  if (process.env.SEED_SOLO_DEMO !== '1') return h;
  const incluir = new Set((process.env.SEED_INCLUIR ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  const ids = new Set((h.Empleados ?? [])
    .filter((e) => incluir.has(e.ID_Empleado) || String(e.RUT).replace(/[^\dkK]/g, '').startsWith('12000'))
    .map((e) => e.ID_Empleado));
  const filtradas = Object.fromEntries(Object.entries(h).map(([n, filas]) =>
    [n, filas.length && 'ID_Empleado' in filas[0] ? filas.filter((f) => ids.has(f.ID_Empleado)) : filas]));
  const usuarios = new Set((filtradas.Usuarios ?? []).map((u) => u.ID_Usuario));
  if (filtradas.Configuracion_App) filtradas.Configuracion_App = filtradas.Configuracion_App.filter((c) => usuarios.has(c.ID_Usuario));
  console.log(`Solo datos de demostración: ${ids.size} de ${h.Empleados?.length ?? 0} personas.`);
  return filtradas;
}

(async () => {
  if (!existsSync(config.seedXlsx)) throw new Error(`No encontré la planilla: ${config.seedXlsx} (ajusta SEED_XLSX)`);
  const db = await Db.connect(config.databaseUrl);
  await migrate(db);
  if (await db.one(`SELECT 1 FROM empresa LIMIT 1`)) {
    console.log('La base ya tiene datos. Para empezar de cero usa: npm run db:reset');
    await db.close();
    return;
  }
  console.log(`Leyendo ${config.seedXlsx}…`);
  const hojas = soloDemo(await leerHojas(config.seedXlsx));
  const r = await db.tx((q) => sembrar(q, hojas));
  console.log('Carga inicial completa:', r);
  if (r.liquidacionesDistintas) console.warn(`Atención: ${r.liquidacionesDistintas} liquidaciones difieren más de $2 de la planilla.`);
  await db.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
