import {
  BadRequestException, Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { calcularLiquidacion, Indicadores } from '@avenix/payroll-cl';
import { z } from 'zod';
import { Db, Queryable } from '../db/db';
import { Admin, auditar, DB, UsuarioActual, Zod } from '../common/nest';
import { Sesion } from '../common/tokens';
import { hoyChile, normalizarRut } from '../common/util';
import { crearCredencialTemporal } from '../auth/auth';
import { calcularSaldos } from '../colaborador/saldos';
import { SELECT_SOLICITUD } from '../colaborador/solicitudes';
import { enviarPdf } from '../colaborador/documentos';
import { contexto, emitir, plantillaDe, prepararParametros, renderizar } from '../documentos/generar';
import { PLANTILLAS } from '../documentos/plantillas';
import { enviarLiquidacionPdf } from '../documentos/liquidacion';

// =====================================================================
// Dashboard
// =====================================================================
@Controller('admin/dashboard')
@Admin()
export class DashboardController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async resumen() {
    const hoy = hoyChile();
    const dot = await this.db.one(
      `SELECT count(*)::int total,
              count(*) FILTER (WHERE tipo_contrato = 'indefinido')::int indefinidos,
              count(*) FILTER (WHERE tipo_contrato = 'plazo_fijo')::int plazo_fijo,
              count(*) FILTER (WHERE situacion = 'vacaciones')::int vacaciones,
              count(*) FILTER (WHERE situacion = 'licencia')::int licencia
         FROM empleado WHERE estado = 'activo'`);
    const porSucursal = await this.db.query(
      `SELECT s.nombre, count(e.id)::int n FROM sucursal s LEFT JOIN empleado e ON e.sucursal_id = s.id AND e.estado = 'activo'
        GROUP BY s.nombre HAVING count(e.id) > 0 ORDER BY n DESC`);
    const porArea = await this.db.query(
      `SELECT a.nombre, count(e.id)::int n FROM area a LEFT JOIN empleado e ON e.area_id = a.id AND e.estado = 'activo'
        GROUP BY a.nombre ORDER BY n DESC`);
    const sol = await this.db.one(
      `SELECT count(*)::int n, COALESCE(sum(dias_habiles), 0) dias FROM solicitud WHERE estado = 'pendiente'`);
    const firmas = await this.db.one(
      `SELECT count(*)::int pendientes, count(DISTINCT dd.documento_id)::int documentos
         FROM documento_destinatario dd JOIN documento d ON d.id = dd.documento_id
        WHERE d.requiere_firma AND dd.estado <> 'firmado' AND d.eliminado_en IS NULL`);
    const rem = await this.db.one(
      `SELECT periodo, sum(costo_empresa)::bigint costo, sum(liquido)::bigint liquido, count(*)::int n,
              count(*) FILTER (WHERE estado_pago = 'pendiente')::int pendientes_pago
         FROM liquidacion GROUP BY periodo ORDER BY periodo DESC LIMIT 1`);
    const fuera = await this.db.query(
      `SELECT e.nombres, e.apellidos, count(*)::int n, max(m.distancia_m) distancia
         FROM marcaje m JOIN empleado e ON e.id = m.empleado_id
        WHERE NOT m.dentro_geocerca AND m.registrado_en > now() - interval '7 days'
        GROUP BY e.nombres, e.apellidos`);
    const [mes, dia] = [Number(hoy.slice(5, 7)), Number(hoy.slice(8, 10))];
    const cumple = await this.db.query(
      `SELECT e.nombres, e.apellidos, c.nombre cargo, extract(day FROM e.fecha_nacimiento)::int dia, cf.url_foto foto FROM empleado e
         LEFT JOIN cargo c ON c.id = e.cargo_id
         LEFT JOIN usuario u ON u.empleado_id = e.id LEFT JOIN configuracion_usuario cf ON cf.usuario_id = u.id
        WHERE e.estado = 'activo' AND extract(month FROM e.fecha_nacimiento) = $1 AND extract(day FROM e.fecha_nacimiento) >= $2
        ORDER BY dia LIMIT 6`, [mes, dia]);

    const alertas: { nivel: 'alta' | 'media'; titulo: string; detalle: string; seccion: string }[] = [];
    for (const f of fuera) {
      alertas.push({ nivel: 'alta', titulo: 'Marcajes fuera de la geocerca', detalle: `${f.nombres.split(' ')[0]} ${f.apellidos.split(' ')[0]}: ${f.n} ${f.n === 1 ? 'registro' : 'registros'}, hasta ${(f.distancia / 1000).toLocaleString('es-CL', { maximumFractionDigits: 1 })} km de su sede`, seccion: 'marcajes' });
    }
    if (dot!.licencia) alertas.push({ nivel: 'media', titulo: `${dot!.licencia} personas con licencia médica`, detalle: 'Registra folio y fechas para descontar días y gestionar el subsidio', seccion: 'empleados' });
    if (rem?.pendientes_pago) alertas.push({ nivel: 'media', titulo: `${rem.pendientes_pago} liquidaciones sin pagar`, detalle: `Período ${rem.periodo}`, seccion: 'remuneraciones' });
    if (sol!.n) alertas.push({ nivel: 'media', titulo: `${sol!.n} solicitudes por aprobar`, detalle: `${sol!.dias} días hábiles en total`, seccion: 'solicitudes' });

    return { hoy, dotacion: dot, porSucursal, porArea, solicitudesPendientes: sol, firmasPendientes: firmas, remuneraciones: rem, alertas, cumpleanios: cumple };
  }
}

// =====================================================================
// Empleados
// =====================================================================
const NuevoEmpleadoDto = z.object({
  rut: z.string(),
  nombres: z.string().min(2),
  apellidos: z.string().min(2),
  email: z.string().email(),
  telefono: z.string().optional(),
  fechaNacimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cargo: z.string().min(2),
  areaId: z.string().uuid(),
  sucursalId: z.string().uuid(),
  supervisorId: z.string().uuid().optional(),
  tipoContrato: z.enum(['indefinido', 'plazo_fijo']),
  fechaIngreso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fechaTermino: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sueldoBase: z.number().int().positive(),
  horasSemanales: z.number().positive().max(42).default(42),
  afp: z.string(),
  salud: z.string(),
  planIsapreUf: z.number().nonnegative().optional(),
  rol: z.enum(['colaborador', 'jefatura', 'rrhh', 'administrador']).default('colaborador'),
}).refine((d) => d.tipoContrato === 'indefinido' || d.fechaTermino, { message: 'Un contrato a plazo fijo necesita fecha de término', path: ['fechaTermino'] });

@Controller('admin/empleados')
@Admin()
export class EmpleadosController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async listar(@Query('q') q?: string, @Query('sucursalId') sucursalId?: string, @Query('limite') limite = '50', @Query('desde') desde = '0') {
    const filtros: string[] = [`e.estado = 'activo'`];
    const params: unknown[] = [];
    if (q) {
      // Búsqueda sin distinguir tildes ni mayúsculas ("lopez" encuentra "López"); el RUT se compara sin puntos.
      const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      params.push(`%${sinTildes(q)}%`, `%${q.replace(/[.\s]/g, '')}%`);
      const plano = (col: string) => `translate(lower(${col}), 'áéíóúüñ', 'aeiouun')`;
      filtros.push(`(${plano(`e.nombres || ' ' || e.apellidos`)} LIKE $${params.length - 1} OR ${plano('c.nombre')} LIKE $${params.length - 1}
        OR replace(e.rut, '.', '') LIKE $${params.length})`);
    }
    if (sucursalId) { params.push(sucursalId); filtros.push(`e.sucursal_id = $${params.length}`); }
    const where = filtros.join(' AND ');
    const total = (await this.db.one<{ n: number }>(`SELECT count(*)::int n FROM empleado e LEFT JOIN cargo c ON c.id = e.cargo_id WHERE ${where}`, params))!.n;
    params.push(Math.min(Number(limite) || 50, 200), Number(desde) || 0);
    const filas = await this.db.query(
      `SELECT e.id, e.codigo, e.rut, e.nombres, e.apellidos, e.email, e.tipo_contrato, e.fecha_ingreso, e.situacion,
              c.nombre cargo, a.nombre area, s.nombre sucursal, u.rol
         FROM empleado e LEFT JOIN cargo c ON c.id = e.cargo_id LEFT JOIN area a ON a.id = e.area_id
         LEFT JOIN sucursal s ON s.id = e.sucursal_id LEFT JOIN usuario u ON u.empleado_id = e.id
        WHERE ${where} ORDER BY e.apellidos, e.nombres LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
    return { total, filas };
  }

  @Get(':id')
  async ficha(@Param('id', ParseUUIDPipe) id: string) {
    const e = await this.db.one(
      `SELECT e.*, c.nombre cargo, a.nombre area, s.nombre sucursal, af.nombre afp, sa.nombre salud,
              sup.nombres || ' ' || sup.apellidos supervisor, u.codigo usuario_codigo, u.rol, u.estado estado_acceso
         FROM empleado e LEFT JOIN cargo c ON c.id = e.cargo_id LEFT JOIN area a ON a.id = e.area_id
         LEFT JOIN sucursal s ON s.id = e.sucursal_id LEFT JOIN afp af ON af.codigo = e.afp_codigo
         LEFT JOIN institucion_salud sa ON sa.codigo = e.salud_codigo LEFT JOIN empleado sup ON sup.id = e.supervisor_id
         LEFT JOIN usuario u ON u.empleado_id = e.id WHERE e.id = $1`, [id]);
    if (!e) throw new NotFoundException('Empleado no encontrado.');
    return { ...e, saldos: await calcularSaldos(this.db, id) };
  }

  /** Alta de colaborador: crea ficha, usuario y clave inicial temporal (cambio obligatorio al primer ingreso). */
  @Post()
  async crear(@UsuarioActual() s: Sesion, @Body(new Zod(NuevoEmpleadoDto)) dto: z.infer<typeof NuevoEmpleadoDto>) {
    const rut = normalizarRut(dto.rut);
    if (!rut) throw new BadRequestException('El RUT no es válido.');
    return this.db.tx(async (q) => {
      if ((await q.query(`SELECT 1 FROM empleado WHERE rut = $1`, [rut])).length) throw new ConflictException('Ya existe un empleado con ese RUT.');
      if ((await q.query(`SELECT 1 FROM usuario WHERE lower(email) = lower($1)`, [dto.email])).length) throw new ConflictException('Ese correo ya está en uso.');
      const empresa = (await q.query<{ id: string }>(`SELECT id FROM empresa LIMIT 1`))[0];
      const sig = (await q.query<{ n: number }>(`SELECT COALESCE(max(substring(codigo from 4)::int), 0) + 1 n FROM empleado`))[0].n;
      const codigo = `EMP${String(sig).padStart(4, '0')}`;
      const cargo = (await q.query<{ id: string }>(
        `INSERT INTO cargo (empresa_id, area_id, nombre) VALUES ($1, $2, $3)
         ON CONFLICT (empresa_id, nombre) DO UPDATE SET nombre = EXCLUDED.nombre RETURNING id`, [empresa.id, dto.areaId, dto.cargo]))[0];
      const e = (await q.query<{ id: string }>(
        `INSERT INTO empleado (empresa_id, codigo, rut, nombres, apellidos, email, telefono, fecha_nacimiento, cargo_id, area_id,
           sucursal_id, supervisor_id, tipo_contrato, fecha_ingreso, fecha_termino, sueldo_base, horas_semanales, afp_codigo,
           salud_codigo, plan_isapre_uf)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`,
        [empresa.id, codigo, rut, dto.nombres, dto.apellidos, dto.email.toLowerCase(), dto.telefono ?? null, dto.fechaNacimiento ?? null,
          cargo.id, dto.areaId, dto.sucursalId, dto.supervisorId ?? null, dto.tipoContrato, dto.fechaIngreso, dto.fechaTermino ?? null,
          dto.sueldoBase, dto.horasSemanales, dto.afp, dto.salud, dto.planIsapreUf ?? null]))[0];
      const escritorio = dto.rol === 'rrhh' || dto.rol === 'administrador';
      const u = (await q.query<{ id: string }>(
        `INSERT INTO usuario (empleado_id, codigo, email, rol, estado, acceso_movil, acceso_escritorio)
         VALUES ($1, $2, $3, $4, 'activo', true, $5) RETURNING id`,
        [e.id, `USR${String(sig).padStart(4, '0')}`, dto.email.toLowerCase(), dto.rol, escritorio]))[0];
      await crearCredencialTemporal(q, u.id, 'movil', rut, codigo);
      if (escritorio) await crearCredencialTemporal(q, u.id, 'escritorio', rut, codigo);
      await q.query(`INSERT INTO configuracion_usuario (usuario_id) VALUES ($1)`, [u.id]);
      await auditar(q, { usuarioId: s.sub, accion: 'CREAR_EMPLEADO', entidad: 'empleado', registroId: e.id, despues: { ...dto, rut, codigo } });
      return {
        id: e.id, codigo,
        mensaje: 'Colaborador creado. Su clave inicial de la app es su RUT sin dígito verificador seguido de su ID de empleado; vence en 72 horas y deberá cambiarla al ingresar.',
      };
    });
  }

  @Post(':id/reiniciar-clave')
  async reiniciarClave(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    const u = await this.db.one<{ id: string; rut: string; codigo: string; acceso_escritorio: boolean }>(
      `SELECT u.id, e.rut, e.codigo, u.acceso_escritorio FROM usuario u JOIN empleado e ON e.id = u.empleado_id WHERE e.id = $1`, [id]);
    if (!u) throw new NotFoundException('Empleado no encontrado.');
    await this.db.tx(async (q) => {
      await crearCredencialTemporal(q, u.id, 'movil', u.rut, u.codigo);
      if (u.acceso_escritorio) await crearCredencialTemporal(q, u.id, 'escritorio', u.rut, u.codigo);
      await q.query(`UPDATE refresh_token SET revocado_en = now() WHERE usuario_id = $1 AND revocado_en IS NULL`, [u.id]);
      await auditar(q, { usuarioId: s.sub, accion: 'REINICIAR_CLAVE', entidad: 'usuario', registroId: u.id });
    });
    return { mensaje: 'Clave reiniciada a la clave inicial. Vence en 72 horas.' };
  }
}

// =====================================================================
// Marcajes (monitoreo)
// =====================================================================
@Controller('admin/marcajes')
@Admin()
export class AdminMarcajesController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async listar(@Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('fueraGeocerca') fuera?: string) {
    const params: unknown[] = [desde ?? '1900-01-01', hasta ?? '2999-12-31'];
    return this.db.query(
      `SELECT m.id, m.tipo, m.registrado_en, m.latitud, m.longitud, m.precision_m, m.direccion, m.distancia_m, m.dentro_geocerca,
              m.dispositivo, e.id empleado_id, e.nombres, e.apellidos, s.nombre sucursal, s.latitud sede_latitud, s.longitud sede_longitud
         FROM marcaje m JOIN empleado e ON e.id = m.empleado_id LEFT JOIN sucursal s ON s.id = m.sucursal_id
        WHERE (m.registrado_en AT TIME ZONE 'America/Santiago')::date BETWEEN $1::date AND $2::date
          ${fuera === 'true' ? 'AND NOT m.dentro_geocerca' : ''}
        ORDER BY m.registrado_en DESC LIMIT 500`, params);
  }
}

// =====================================================================
// Solicitudes (bandeja de aprobación)
// =====================================================================
const RechazoDto = z.object({ motivo: z.string().min(3, 'Indica el motivo del rechazo') });

@Controller('admin/solicitudes')
@Admin('rrhh', 'administrador', 'jefatura')
export class AdminSolicitudesController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async listar(@Query('estado') estado = 'pendiente') {
    const filas = await this.db.query(`${SELECT_SOLICITUD} WHERE s.estado = $1 ORDER BY s.fecha_inicio`, [estado]);
    const saldosCache = new Map<string, Awaited<ReturnType<typeof calcularSaldos>>>();
    for (const f of filas) {
      if (!saldosCache.has(f.empleado_id)) saldosCache.set(f.empleado_id, await calcularSaldos(this.db, f.empleado_id));
      const sal = saldosCache.get(f.empleado_id)!;
      f.saldos = sal;
      f.avisos = [];
      if (f.tipo === 'vacaciones' && f.fecha_inicio < sal.vacaciones.cumpleAnio && sal.vacaciones.aniosServicio === 0) {
        const [y, m, d] = sal.vacaciones.cumpleAnio.split('-');
        f.avisos.push(`Anticipo de feriado: cumple su primer año el ${d}/${m}/${y}.`);
      }
      if (f.tipo === 'vacaciones' && sal.vacaciones.disponibles < 0) {
        f.avisos.push(`Sus solicitudes superan el saldo en ${Math.abs(sal.vacaciones.disponibles).toLocaleString('es-CL')} días.`);
      }
    }
    return filas;
  }

  @Post(':id/aprobar')
  async aprobar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    return this.resolver(s, id, 'aprobada', null);
  }

  @Post(':id/rechazar')
  async rechazar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(RechazoDto)) dto: z.infer<typeof RechazoDto>) {
    return this.resolver(s, id, 'rechazada', dto.motivo);
  }

  private async resolver(s: Sesion, id: string, estado: 'aprobada' | 'rechazada', motivo: string | null) {
    return this.db.tx(async (q: Queryable) => {
      const r = (await q.query(
        `UPDATE solicitud SET estado = $2, resuelto_por = $3, resuelto_en = now(), motivo_rechazo = $4
          WHERE id = $1 AND estado = 'pendiente' RETURNING id, estado, empleado_id`, [id, estado, s.sub, motivo]))[0];
      if (!r) throw new NotFoundException('La solicitud no existe o ya fue resuelta.');
      await auditar(q, { usuarioId: s.sub, accion: estado === 'aprobada' ? 'APROBAR_SOLICITUD' : 'RECHAZAR_SOLICITUD', entidad: 'solicitud', registroId: id,
        antes: { estado: 'pendiente' }, despues: { estado }, motivo });
      return r;
    });
  }
}

// =====================================================================
// Documentos (envío y seguimiento de firmas)
// =====================================================================
/** Motivo (opcional) al eliminar un envío equivocado: documento, encuesta o capacitación. */
export const EliminarDto = z.object({ motivo: z.string().trim().max(300).optional() });

const EnvioDto = z.object({
  tipo: z.string().min(2).optional(),
  titulo: z.string().min(3).optional(),
  alcance: z.enum(['todos', 'area', 'sucursal', 'persona']),
  valorAlcance: z.string().uuid().optional(),
  requiereFirma: z.boolean().default(true),
  fechaLimite: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  archivoUrl: z.string().url().optional(),
  /** Con plantilla, cada destinatario recibe su propio PDF con sus datos. */
  plantilla: z.string().optional(),
  parametros: z.record(z.string()).optional(),
  /** Quién firma por el empleador (empleado con rol RRHH o administrador). Por defecto, quien envía. */
  representanteId: z.string().uuid().optional(),
})
  .refine((d) => d.alcance === 'todos' || d.valorAlcance, { message: 'Elige a quién va dirigido', path: ['valorAlcance'] })
  .refine((d) => d.plantilla || (d.tipo && d.titulo), { message: 'Indica el tipo y el título, o elige una plantilla', path: ['titulo'] });

const EmpresaDto = z.object({
  razonSocial: z.string().min(2),
  nombreFantasia: z.string().optional(),
  rut: z.string().optional(),
  direccion: z.string().optional(),
  comuna: z.string().optional(),
});

@Controller('admin')
@Admin()
export class AdminDocumentosController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Plantillas disponibles y los datos que pide cada una. */
  @Get('plantillas')
  plantillas() {
    return Object.values(PLANTILLAS).map(({ codigo, tipo, titulo, descripcion, parametros }) => ({ codigo, tipo, titulo, descripcion, parametros }));
  }

  /** Personas que pueden firmar por el empleador. */
  @Get('representantes')
  async representantes() {
    return this.db.query(
      `SELECT e.id, e.nombres, e.apellidos, e.rut, u.rol FROM empleado e JOIN usuario u ON u.empleado_id = e.id
        WHERE e.estado = 'activo' AND u.rol IN ('administrador', 'rrhh') ORDER BY (u.rol = 'administrador') DESC, e.apellidos`);
  }

  @Get('empresa')
  async empresa() {
    return this.db.one(`SELECT id, rut, razon_social, nombre_fantasia, direccion, comuna FROM empresa LIMIT 1`);
  }

  @Put('empresa')
  async editarEmpresa(@UsuarioActual() s: Sesion, @Body(new Zod(EmpresaDto)) dto: z.infer<typeof EmpresaDto>) {
    const rut = dto.rut ? normalizarRut(dto.rut) : null;
    if (dto.rut && !rut) throw new BadRequestException('El RUT de la empresa no es válido.');
    const antes = await this.empresa();
    const r = await this.db.one(
      `UPDATE empresa SET razon_social = $1, nombre_fantasia = $2, rut = $3, direccion = $4, comuna = $5
        RETURNING id, rut, razon_social, nombre_fantasia, direccion, comuna`,
      [dto.razonSocial, dto.nombreFantasia ?? null, rut, dto.direccion ?? null, dto.comuna ?? null]);
    await auditar(this.db, { usuarioId: s.sub, accion: 'EDITAR_EMPRESA', entidad: 'empresa', registroId: r.id, antes, despues: r });
    return r;
  }

  @Get('documentos')
  async listar() {
    return this.db.query(
      `SELECT d.id, d.tipo, d.titulo, d.periodo, d.alcance, d.requiere_firma, d.fecha_limite, d.creado_en, d.plantilla,
              r.nombres || ' ' || r.apellidos representante, r.rut representante_rut,
              count(dd.id)::int total, count(dd.id) FILTER (WHERE dd.estado = 'firmado')::int firmados
         FROM documento d LEFT JOIN documento_destinatario dd ON dd.documento_id = d.id
         LEFT JOIN empleado r ON r.id = d.representante_id
        WHERE d.eliminado_en IS NULL
        GROUP BY d.id, r.nombres, r.apellidos, r.rut ORDER BY d.creado_en DESC`);
  }

  /** Elimina un envío equivocado: deja de verse en el panel y en el celular; las firmas ya hechas se conservan como respaldo. */
  @Post('documentos/:id/eliminar')
  async eliminar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(EliminarDto)) dto: z.infer<typeof EliminarDto>) {
    const r = await this.db.one<{ titulo: string; firmados: number }>(
      `UPDATE documento d SET eliminado_en = now(), eliminado_por = $2, motivo_eliminacion = $3
        WHERE d.id = $1 AND d.eliminado_en IS NULL
        RETURNING d.titulo, (SELECT count(*) FROM documento_destinatario x WHERE x.documento_id = d.id AND x.estado = 'firmado')::int firmados`,
      [id, s.sub, dto.motivo ?? null]);
    if (!r) throw new NotFoundException('El documento no existe o ya fue eliminado.');
    await auditar(this.db, { usuarioId: s.sub, accion: 'ELIMINAR_DOCUMENTO', entidad: 'documento', registroId: id, motivo: dto.motivo, despues: r });
    return r;
  }

  @Get('documentos/:id/pendientes')
  async pendientes(@Param('id', ParseUUIDPipe) id: string) {
    return this.db.query(
      `SELECT e.id, e.nombres, e.apellidos, e.email, s.nombre sucursal, dd.estado, dd.visto_en
         FROM documento_destinatario dd JOIN empleado e ON e.id = dd.empleado_id LEFT JOIN sucursal s ON s.id = e.sucursal_id
        WHERE dd.documento_id = $1 AND dd.estado <> 'firmado' ORDER BY e.apellidos`, [id]);
  }

  /** Todos los destinatarios de un envío con su estado (para filtrar quién firmó y quién no). */
  @Get('documentos/:id/destinatarios')
  async destinatarios(@Param('id', ParseUUIDPipe) id: string) {
    return this.db.query(
      `SELECT dd.id, e.id empleado_id, e.nombres, e.apellidos, e.rut, e.email, c.nombre cargo, dd.estado, dd.visto_en, f.firmado_en,
              (dd.archivo_ruta IS NOT NULL) tiene_archivo
         FROM documento_destinatario dd JOIN empleado e ON e.id = dd.empleado_id
         LEFT JOIN cargo c ON c.id = e.cargo_id LEFT JOIN firma f ON f.destinatario_id = dd.id
        WHERE dd.documento_id = $1 ORDER BY e.apellidos, e.nombres`, [id]);
  }

  /** Vista previa de una plantilla con los datos de un trabajador (no guarda nada). */
  @Post('plantillas/:codigo/vista-previa')
  async vistaPrevia(@UsuarioActual() s: Sesion, @Param('codigo') codigo: string,
    @Body(new Zod(z.object({ parametros: z.record(z.string()).optional(), representanteId: z.string().uuid().optional(), empleadoId: z.string().uuid().optional() }))) dto: { parametros?: Record<string, string>; representanteId?: string; empleadoId?: string },
    @Res() res: Response) {
    const parametros = prepararParametros(codigo, dto.parametros);
    const empleadoId = dto.empleadoId ?? (await this.db.one<{ id: string }>(`SELECT id FROM empleado WHERE estado = 'activo' ORDER BY codigo LIMIT 1`))!.id;
    const pdf = await renderizar(codigo, await contexto(this.db, empleadoId, dto.representanteId ?? s.eid, parametros));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="vista-previa.pdf"');
    res.send(pdf);
  }

  /** PDF de un destinatario (para revisar lo que recibió o firmó). */
  @Get('documentos/destinatarios/:id/archivo')
  async archivo(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    await enviarPdf(this.db, id, res);
  }

  /** Agrega el PDF de una plantilla a un envío antiguo que no tenía archivo (solo para quienes aún no firman). */
  @Post('documentos/:id/plantilla')
  async completarConPlantilla(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(z.object({ plantilla: z.string(), parametros: z.record(z.string()).optional(), representanteId: z.string().uuid().optional() })))
    dto: { plantilla: string; parametros?: Record<string, string>; representanteId?: string }) {
    const pl = plantillaDe(dto.plantilla);
    const parametros = prepararParametros(pl.codigo, dto.parametros);
    const representanteId = dto.representanteId ?? s.eid;
    return this.db.tx(async (q) => {
      const d = (await q.query(`SELECT id, plantilla FROM documento WHERE id = $1`, [id]))[0];
      if (!d) throw new NotFoundException('Documento no encontrado.');
      if (d.plantilla) throw new ConflictException('Este documento ya tiene su PDF.');
      await q.query(`UPDATE documento SET plantilla = $2, parametros = $3, representante_id = $4 WHERE id = $1`,
        [id, pl.codigo, JSON.stringify(parametros), representanteId]);
      const generados = await emitir(q, id, pl.codigo, parametros, representanteId, true);
      await auditar(q, { usuarioId: s.sub, accion: 'COMPLETAR_DOCUMENTO', entidad: 'documento', registroId: id, despues: { plantilla: pl.codigo, pdfGenerados: generados } });
      return { id, pdfGenerados: generados };
    });
  }

  @Post('documentos')
  async enviar(@UsuarioActual() s: Sesion, @Body(new Zod(EnvioDto)) dto: z.infer<typeof EnvioDto>) {
    const filtro = { todos: 'TRUE', area: 'area_id = $1', sucursal: 'sucursal_id = $1', persona: 'id = $1' }[dto.alcance];
    const pl = dto.plantilla ? plantillaDe(dto.plantilla) : null;
    const parametros = pl ? prepararParametros(pl.codigo, dto.parametros) : null;
    const representanteId = dto.representanteId ?? s.eid;
    if (dto.representanteId && !(await this.db.query(
      `SELECT 1 FROM usuario WHERE empleado_id = $1 AND rol IN ('administrador', 'rrhh')`, [dto.representanteId])).length) {
      throw new BadRequestException('El representante del empleador debe ser alguien de RRHH o administración.');
    }
    return this.db.tx(async (q) => {
      const d = (await q.query<{ id: string }>(
        `INSERT INTO documento (tipo, titulo, alcance, valor_alcance, requiere_firma, fecha_limite, archivo_url, enviado_por, plantilla, parametros, representante_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [dto.tipo ?? pl!.tipo, dto.titulo ?? pl!.titulo, dto.alcance, dto.valorAlcance ?? null, dto.requiereFirma, dto.fechaLimite ?? null,
          dto.archivoUrl ?? null, s.sub, pl?.codigo ?? null, parametros ? JSON.stringify(parametros) : null, representanteId]))[0];
      const dest = await q.query<{ id: string }>(`SELECT id FROM empleado WHERE estado = 'activo' AND ${filtro}`, dto.alcance === 'todos' ? [] : [dto.valorAlcance]);
      if (!dest.length) throw new BadRequestException('No hay colaboradores activos en ese destino.');
      // Una sola consulta para todos los destinatarios (con la base remota, una por persona tarda minutos).
      await q.query(`INSERT INTO documento_destinatario (documento_id, empleado_id) SELECT $1, unnest($2::uuid[])`, [d.id, dest.map((e) => e.id)]);
      const generados = pl ? await emitir(q, d.id, pl.codigo, parametros!, representanteId) : 0;
      await auditar(q, { usuarioId: s.sub, accion: 'ENVIAR_DOCUMENTO', entidad: 'documento', registroId: d.id,
        despues: { ...dto, representanteId, destinatarios: dest.length, pdfGenerados: generados } });
      return { id: d.id, destinatarios: dest.length, pdfGenerados: generados };
    });
  }
}

// =====================================================================
// Remuneraciones
// =====================================================================
export async function indicadoresDe(q: Queryable, periodo: string): Promise<{ ind: Indicadores; tasas: Map<string, { t: number; e: number }> }> {
  const i = (await q.query(`SELECT * FROM indicador_periodo WHERE periodo = $1`, [periodo]))[0];
  if (!i) throw new NotFoundException(`No hay indicadores cargados para ${periodo}. Carga los de Previred primero.`);
  const tasas = new Map((await q.query(`SELECT afp_codigo, tasa_trabajador, tasa_empleador FROM tasa_afp WHERE periodo = $1`, [periodo]))
    .map((t: any) => [t.afp_codigo, { t: Number(t.tasa_trabajador), e: Number(t.tasa_empleador) }]));
  return {
    tasas,
    ind: {
      uf: Number(i.uf), utm: Number(i.utm), imm: Number(i.imm), topeAfpUf: Number(i.tope_afp_uf), topeAfcUf: Number(i.tope_afc_uf),
      sis: Number(i.sis), rentabilidadProtegida: Number(i.rentabilidad_prot), expectativaVida: Number(i.expectativa_vida), mutual: Number(i.mutual),
      afc: i.afc, tramosImpuesto: i.tramos_impuesto, asignacionFamiliar: i.asignacion_familiar,
    },
  };
}

const NovedadesDto = z.object({
  horasExtra: z.number().min(0, 'No puede ser negativo').max(200, 'Revisa las horas extra'),
  bonos: z.number().int('Usa pesos sin decimales').min(0, 'No puede ser negativo'),
  noImponibles: z.number().int('Usa pesos sin decimales').min(0, 'No puede ser negativo'),
  otrosDescuentos: z.number().int('Usa pesos sin decimales').min(0, 'No puede ser negativo'),
});

@Controller('admin/liquidaciones')
@Admin()
export class AdminLiquidacionesController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async listar(@Query('periodo') periodo?: string) {
    const p = periodo ?? (await this.db.one<{ periodo: string }>(`SELECT max(periodo) periodo FROM liquidacion`))?.periodo;
    const filas = await this.db.query(
      `SELECT l.id, l.codigo, l.periodo, l.total_imponible, l.descuento_afp, l.descuento_salud, l.descuento_afc, l.impuesto,
              l.total_haberes, l.total_descuentos, l.liquido, l.costo_empresa, l.estado_pago, l.fecha_pago,
              l.publicada_en, l.recibida_en, e.id empleado_id, e.nombres, e.apellidos, e.rut, c.nombre cargo
         FROM liquidacion l JOIN empleado e ON e.id = l.empleado_id LEFT JOIN cargo c ON c.id = e.cargo_id
        WHERE l.periodo = $1 ORDER BY e.apellidos, e.nombres`, [p]);
    const indicadores = p ? await this.db.one(`SELECT periodo, uf, utm, imm, tope_afp_uf FROM indicador_periodo WHERE periodo = $1`, [p]) : null;
    const tot = filas.reduce((a: any, f: any) => ({
      imponible: a.imponible + f.total_imponible, liquido: a.liquido + f.liquido, costo: a.costo + f.costo_empresa,
      pendientes: a.pendientes + (f.estado_pago === 'pendiente' ? 1 : 0),
      enviadas: a.enviadas + (f.publicada_en ? 1 : 0),
      recibidas: a.recibidas + (f.recibida_en ? 1 : 0),
    }), { imponible: 0, liquido: 0, costo: 0, pendientes: 0, enviadas: 0, recibidas: 0 });
    return { periodo: p, indicadores, totales: { ...tot, cantidad: filas.length }, filas };
  }

  @Get(':id')
  async detalle(@Param('id', ParseUUIDPipe) id: string) {
    const l = await this.db.one(
      `SELECT l.*, e.nombres, e.apellidos, e.rut, e.tipo_contrato, c.nombre cargo, af.nombre afp, sa.nombre salud, e.plan_isapre_uf,
              t.tasa_trabajador tasa_afp
         FROM liquidacion l JOIN empleado e ON e.id = l.empleado_id LEFT JOIN cargo c ON c.id = e.cargo_id
         LEFT JOIN afp af ON af.codigo = e.afp_codigo LEFT JOIN institucion_salud sa ON sa.codigo = e.salud_codigo
         LEFT JOIN tasa_afp t ON t.periodo = l.periodo AND t.afp_codigo = e.afp_codigo
        WHERE l.id = $1`, [id]);
    if (!l) throw new NotFoundException('Liquidación no encontrada.');
    return l;
  }

  /** Envía al celular las liquidaciones del período que aún no se han enviado. Cada persona confirma su recepción. */
  @Post('enviar')
  async enviar(@UsuarioActual() s: Sesion, @Body(new Zod(z.object({ periodo: z.string().regex(/^\d{4}-\d{2}$/) }))) dto: { periodo: string }) {
    return this.db.tx(async (q) => {
      const r = await q.query<{ id: string }>(
        `UPDATE liquidacion SET publicada_en = now(), publicada_por = $2 WHERE periodo = $1 AND publicada_en IS NULL RETURNING id`, [dto.periodo, s.sub]);
      await auditar(q, { usuarioId: s.sub, accion: 'ENVIAR_LIQUIDACIONES', entidad: 'liquidacion', registroId: dto.periodo, despues: { enviadas: r.length } });
      return { periodo: dto.periodo, enviadas: r.length };
    });
  }

  /** PDF de la liquidación (mismo formato que recibe el trabajador). */
  @Get(':id/pdf')
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    await enviarLiquidacionPdf(this.db, id, res);
  }

  /** Meses con liquidaciones, para elegir el período y ver su avance. */
  @Get('periodos/resumen')
  async periodos() {
    return this.db.query(
      `SELECT l.periodo, count(*)::int cantidad, count(l.publicada_en)::int enviadas, count(l.recibida_en)::int firmadas,
              sum(l.liquido)::bigint liquido, bool_or(i.provisorio) provisorio
         FROM liquidacion l LEFT JOIN indicador_periodo i ON i.periodo = l.periodo
        GROUP BY l.periodo ORDER BY l.periodo DESC`);
  }

  /**
   * Genera las liquidaciones de un mes para todo el personal activo que aún no tenga la suya.
   * Si Previred aún no publica los indicadores del mes, se usan los del último mes cargado (marcados como provisorios).
   */
  @Post('generar')
  async generar(@UsuarioActual() s: Sesion, @Body(new Zod(z.object({ periodo: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Elige un mes válido') }))) dto: { periodo: string }) {
    return this.db.tx(async (q) => {
      let provisorio = false;
      if (!(await q.query(`SELECT 1 FROM indicador_periodo WHERE periodo = $1`, [dto.periodo])).length) {
        const base = (await q.query<{ periodo: string }>(`SELECT periodo FROM indicador_periodo WHERE periodo < $1 ORDER BY periodo DESC LIMIT 1`, [dto.periodo]))[0];
        if (!base) throw new BadRequestException('No hay indicadores Previred cargados de meses anteriores para calcular este mes.');
        await q.query(
          `INSERT INTO indicador_periodo (periodo, uf, utm, imm, tope_afp_uf, tope_afc_uf, sis, rentabilidad_prot, expectativa_vida, mutual,
             afc, tramos_impuesto, asignacion_familiar, fuente, provisorio)
           SELECT $1, uf, utm, imm, tope_afp_uf, tope_afc_uf, sis, rentabilidad_prot, expectativa_vida, mutual,
                  afc, tramos_impuesto, asignacion_familiar, 'Provisorio: copiado de ' || periodo, true
             FROM indicador_periodo WHERE periodo = $2`, [dto.periodo, base.periodo]);
        await q.query(
          `INSERT INTO tasa_afp (periodo, afp_codigo, tasa_trabajador, tasa_empleador)
           SELECT $1, afp_codigo, tasa_trabajador, tasa_empleador FROM tasa_afp WHERE periodo = $2`, [dto.periodo, base.periodo]);
        provisorio = true;
      }
      const nuevas = await q.query<{ id: string }>(
        `INSERT INTO liquidacion (empleado_id, periodo, sueldo_base, total_imponible, total_haberes, descuento_afp, descuento_salud,
           descuento_afc, base_tributable, impuesto, total_descuentos, liquido, costo_empresa)
         SELECT e.id, $1, e.sueldo_base, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 FROM empleado e
          WHERE e.estado = 'activo' AND NOT EXISTS (SELECT 1 FROM liquidacion l WHERE l.empleado_id = e.id AND l.periodo = $1)
         RETURNING id`, [dto.periodo]);
      await recalcular(q, `l.periodo = $1 AND l.id = ANY($2::uuid[])`, [dto.periodo, nuevas.map((n) => n.id)]);
      await auditar(q, { usuarioId: s.sub, accion: 'GENERAR_LIQUIDACIONES', entidad: 'liquidacion', registroId: dto.periodo, despues: { generadas: nuevas.length, provisorio } });
      return { periodo: dto.periodo, generadas: nuevas.length, provisorio };
    });
  }

  /** Novedades del mes de una persona (horas extra, bonos, colación/movilización, otros descuentos) y recálculo. */
  @Put(':id/novedades')
  async novedades(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(NovedadesDto)) dto: z.infer<typeof NovedadesDto>) {
    return this.db.tx(async (q) => {
      const antes = (await q.query(`SELECT horas_extra, bonos, no_imponibles, otros_descuentos, recibida_en FROM liquidacion WHERE id = $1`, [id]))[0];
      if (!antes) throw new NotFoundException('Liquidación no encontrada.');
      if (antes.recibida_en) throw new ConflictException('Esta liquidación ya fue firmada por el trabajador y no se puede modificar.');
      await q.query(`UPDATE liquidacion SET horas_extra = $2, bonos = $3, no_imponibles = $4, otros_descuentos = $5 WHERE id = $1`,
        [id, dto.horasExtra, dto.bonos, dto.noImponibles, dto.otrosDescuentos]);
      await recalcular(q, `l.id = $1`, [id]);
      const { recibida_en: _r, ...previo } = antes;
      await auditar(q, { usuarioId: s.sub, accion: 'EDITAR_NOVEDADES_LIQUIDACION', entidad: 'liquidacion', registroId: id, antes: previo, despues: dto });
      return { id };
    });
  }

  /** Recalcula las liquidaciones del período (no toca las ya firmadas). */
  @Post('recalcular')
  async recalcularTodo(@UsuarioActual() s: Sesion, @Body(new Zod(z.object({ periodo: z.string().regex(/^\d{4}-\d{2}$/) }))) dto: { periodo: string }) {
    return this.db.tx(async (q) => {
      const n = await recalcular(q, `l.periodo = $1 AND l.recibida_en IS NULL`, [dto.periodo]);
      await auditar(q, { usuarioId: s.sub, accion: 'RECALCULAR_LIQUIDACIONES', entidad: 'liquidacion', registroId: dto.periodo, despues: { liquidaciones: n } });
      return { periodo: dto.periodo, liquidaciones: n };
    });
  }
}

/**
 * Recalcula con el motor las liquidaciones que cumplan `donde` (sobre el alias `l`), conservando sus novedades.
 * Todas deben ser del mismo período (usan sus indicadores).
 */
async function recalcular(q: Queryable, donde: string, params: unknown[]): Promise<number> {
  const filas = await q.query(
    `SELECT l.id, l.periodo, l.horas_extra, l.bonos, l.no_imponibles, l.otros_descuentos, e.sueldo_base, e.horas_semanales, e.tipo_contrato,
            e.afp_codigo, e.cargas_familiares, e.plan_isapre_uf, sa.tipo salud_tipo
       FROM liquidacion l JOIN empleado e ON e.id = l.empleado_id JOIN institucion_salud sa ON sa.codigo = e.salud_codigo
      WHERE ${donde}`, params);
  if (!filas.length) return 0;
  const { ind, tasas } = await indicadoresDe(q, filas[0].periodo);
  for (const f of filas) {
    const tasa = tasas.get(f.afp_codigo)!;
    const r = calcularLiquidacion({
      sueldoBase: f.sueldo_base, horasSemanales: Number(f.horas_semanales), tipoContrato: f.tipo_contrato,
      afp: { tasaTrabajador: tasa.t, tasaEmpleador: tasa.e }, salud: { tipo: f.salud_tipo, planUf: f.plan_isapre_uf },
      horasExtra: Number(f.horas_extra), bonos: f.bonos, noImponibles: f.no_imponibles, otrosDescuentos: f.otros_descuentos,
      cargasFamiliares: f.cargas_familiares,
    }, ind);
    await q.query(
      `UPDATE liquidacion SET sueldo_base=$2, monto_horas_extra=$3, gratificacion=$4, total_imponible=$5, asignacion_familiar=$6,
         total_haberes=$7, descuento_afp=$8, descuento_salud=$9, descuento_afc=$10, base_tributable=$11, impuesto=$12,
         total_descuentos=$13, liquido=$14, aporte_afp_empleador=$15, seguro_social_empleador=$16, sis_empleador=$17,
         afc_empleador=$18, mutual_empleador=$19, costo_empresa=$20, calculado_en=now() WHERE id=$1`,
      [f.id, r.sueldoBase, r.montoHorasExtra, r.gratificacion, r.totalImponible, r.asignacionFamiliar, r.totalHaberes,
        r.descuentoAfp, r.descuentoSalud, r.descuentoAfc, r.baseTributable, r.impuesto, r.totalDescuentos, r.liquido,
        r.aporteAfpEmpleador, r.seguroSocialEmpleador, r.sisEmpleador, r.afcEmpleador, r.mutualEmpleador, r.costoEmpresa]);
  }
  return filas.length;
}

// =====================================================================
// Catálogos
// =====================================================================
@Controller('catalogos')
export class CatalogosController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async todos() {
    const [sucursales, areas, afp, salud, tiposSolicitud, feriados] = await Promise.all([
      // Solo sedes en uso (las antiguas se conservan por los marcajes históricos).
      this.db.query(`SELECT id, codigo, nombre, comuna, latitud, longitud, radio_m FROM sucursal s
                      WHERE EXISTS (SELECT 1 FROM empleado e WHERE e.sucursal_id = s.id) ORDER BY nombre`),
      this.db.query(`SELECT id, nombre FROM area ORDER BY nombre`),
      this.db.query(`SELECT codigo, nombre FROM afp ORDER BY nombre`),
      this.db.query(`SELECT codigo, nombre, tipo FROM institucion_salud ORDER BY tipo, nombre`),
      this.db.query(`SELECT codigo, nombre, requiere_aprob, descuenta FROM tipo_solicitud ORDER BY nombre`),
      this.db.query(`SELECT fecha, nombre FROM feriado WHERE fecha >= current_date - 30 ORDER BY fecha`),
    ]);
    return { sucursales, areas, afp, salud, tiposSolicitud, feriados };
  }
}
