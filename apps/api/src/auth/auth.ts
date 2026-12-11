import { Body, Controller, ForbiddenException, HttpCode, Inject, Ip, Post, UnauthorizedException, HttpException } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config';
import { Db, Queryable } from '../db/db';
import { auditar, DB, PermiteClaveTemporal, Publica, UsuarioActual, Zod } from '../common/nest';
import { Ambito, firmarToken, Rol, Sesion, tokenOpaco } from '../common/tokens';
import { normalizarRut, rutSinDv, sha256 } from '../common/util';

const MAX_INTENTOS = 5;
const MINUTOS_BLOQUEO = 15;

/** Clave inicial del PRD: móvil = RUT sin DV + ID de empleado; escritorio = ID de empleado. */
export function claveInicial(ambito: Ambito, rut: string, codigoEmpleado: string): string {
  return ambito === 'movil' ? `${rutSinDv(rut)}${codigoEmpleado}` : codigoEmpleado;
}

export const hashClave = (clave: string) => hash(clave, { algorithm: 2 /* Argon2id */ });

/** Crea o reinicia la credencial temporal de un ámbito. */
export async function crearCredencialTemporal(q: Queryable, usuarioId: string, ambito: Ambito, rut: string, codigo: string, ttlHoras = config.initialPasswordTtlHours) {
  const passwordHash = await hashClave(claveInicial(ambito, rut, codigo));
  const expira = ttlHoras > 0 ? new Date(Date.now() + ttlHoras * 3600_000) : null;
  await q.query(
    `INSERT INTO credencial (usuario_id, ambito, password_hash, debe_cambiar, es_temporal, expira_en)
     VALUES ($1, $2, $3, true, true, $4)
     ON CONFLICT (usuario_id, ambito) DO UPDATE SET password_hash = EXCLUDED.password_hash, debe_cambiar = true,
       es_temporal = true, expira_en = EXCLUDED.expira_en, intentos_fallidos = 0, bloqueado_hasta = NULL`,
    [usuarioId, ambito, passwordHash, expira],
  );
}

const LoginDto = z.object({
  rut: z.string().min(8),
  password: z.string().min(1),
  ambito: z.enum(['movil', 'escritorio']),
});
const RefreshDto = z.object({ refreshToken: z.string().min(20) });
const CambioDto = z.object({ actual: z.string().min(1), nueva: z.string().min(1) });

interface FilaLogin {
  usuario_id: string; empleado_id: string; rol: Rol; estado_usuario: string; acceso_movil: boolean; acceso_escritorio: boolean;
  rut: string; codigo: string; nombres: string; apellidos: string;
  credencial_id: string | null; password_hash: string | null; debe_cambiar: boolean; es_temporal: boolean;
  expira_en: Date | null; intentos_fallidos: number; bloqueado_hasta: Date | null;
}

@Controller('auth')
export class AuthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Publica()
  @Post('login')
  @HttpCode(200)
  async login(@Body(new Zod(LoginDto)) dto: z.infer<typeof LoginDto>, @Ip() ip: string) {
    const rut = normalizarRut(dto.rut);
    const invalido = new UnauthorizedException('RUT o contraseña incorrectos.');
    if (!rut) throw invalido;

    const u = await this.db.one<FilaLogin>(
      `SELECT u.id usuario_id, e.id empleado_id, u.rol, u.estado estado_usuario, u.acceso_movil, u.acceso_escritorio,
              e.rut, e.codigo, e.nombres, e.apellidos,
              c.id credencial_id, c.password_hash, c.debe_cambiar, c.es_temporal, c.expira_en, c.intentos_fallidos, c.bloqueado_hasta
         FROM empleado e JOIN usuario u ON u.empleado_id = e.id
         LEFT JOIN credencial c ON c.usuario_id = u.id AND c.ambito = $2
        WHERE e.rut = $1 AND e.estado = 'activo'`,
      [rut, dto.ambito],
    );
    if (!u || u.estado_usuario === 'suspendido') throw invalido;
    if (dto.ambito === 'escritorio' && !u.acceso_escritorio) throw new ForbiddenException('Tu cuenta no tiene acceso al panel de escritorio.');
    if (dto.ambito === 'movil' && !u.acceso_movil) throw new ForbiddenException('Tu cuenta no tiene acceso a la app móvil.');
    if (!u.credencial_id || !u.password_hash) throw new UnauthorizedException('Tu acceso aún no está activado. Pide a RRHH tu clave inicial.');
    if (u.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date()) {
      throw new HttpException('Cuenta bloqueada por intentos fallidos. Intenta en 15 minutos o pide ayuda a RRHH.', 423);
    }

    const ok = await verify(u.password_hash, dto.password);
    if (!ok) {
      const intentos = u.intentos_fallidos + 1;
      await this.db.query(
        `UPDATE credencial SET intentos_fallidos = $2, bloqueado_hasta = $3 WHERE id = $1`,
        [u.credencial_id, intentos >= MAX_INTENTOS ? 0 : intentos, intentos >= MAX_INTENTOS ? new Date(Date.now() + MINUTOS_BLOQUEO * 60_000) : null],
      );
      await auditar(this.db, { usuarioId: u.usuario_id, accion: 'LOGIN_FALLIDO', entidad: 'credencial', registroId: u.credencial_id, ip });
      throw invalido;
    }
    if (u.es_temporal && u.expira_en && new Date(u.expira_en) < new Date()) {
      throw new UnauthorizedException('Tu clave inicial venció. Pide a RRHH que la renueve.');
    }

    await this.db.query(`UPDATE credencial SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = now() WHERE id = $1`, [u.credencial_id]);
    await auditar(this.db, { usuarioId: u.usuario_id, accion: 'LOGIN', entidad: 'credencial', registroId: u.credencial_id, ip });

    const base = { sub: u.usuario_id, eid: u.empleado_id, rol: u.rol, aud: dto.ambito };
    const usuario = { nombres: u.nombres, apellidos: u.apellidos, rol: u.rol, codigo: u.codigo };
    // Decisión de producto: el cambio de la clave inicial se SUGIERE (con opción "Más tarde"), no se obliga.
    // Mientras no la cambie, se le vuelve a sugerir en cada ingreso; la clave temporal igual vence según INITIAL_PASSWORD_TTL_HOURS.
    return { cambioObligatorio: false, cambioSugerido: u.debe_cambiar, ...(await this.emitir(this.db, base, randomUUID())), usuario };
  }

  @Publica()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body(new Zod(RefreshDto)) dto: z.infer<typeof RefreshDto>) {
    const fila = await this.db.one<{ id: string; usuario_id: string; ambito: Ambito; familia: string; expira_en: Date; usado_en: Date | null; revocado_en: Date | null; empleado_id: string; rol: Rol }>(
      `SELECT r.*, u.empleado_id, u.rol FROM refresh_token r JOIN usuario u ON u.id = r.usuario_id WHERE r.token_hash = $1`,
      [sha256(dto.refreshToken)],
    );
    const invalido = new UnauthorizedException('Tu sesión expiró. Vuelve a ingresar.');
    if (!fila || fila.revocado_en || new Date(fila.expira_en) < new Date()) throw invalido;
    if (fila.usado_en) {
      // Reutilización de un token ya rotado: posible robo. Se cierra toda la familia.
      await this.db.query(`UPDATE refresh_token SET revocado_en = now() WHERE familia = $1 AND revocado_en IS NULL`, [fila.familia]);
      throw invalido;
    }
    return this.db.tx(async (q) => {
      await q.query(`UPDATE refresh_token SET usado_en = now() WHERE id = $1`, [fila.id]);
      return this.emitir(q, { sub: fila.usuario_id, eid: fila.empleado_id, rol: fila.rol, aud: fila.ambito }, fila.familia);
    });
  }

  @Post('logout')
  @HttpCode(204)
  @PermiteClaveTemporal()
  async logout(@UsuarioActual() s: Sesion) {
    await this.db.query(`UPDATE refresh_token SET revocado_en = now() WHERE usuario_id = $1 AND ambito = $2 AND revocado_en IS NULL`, [s.sub, s.aud]);
  }

  @Post('cambiar-password')
  @HttpCode(200)
  @PermiteClaveTemporal()
  async cambiarPassword(@UsuarioActual() s: Sesion, @Body(new Zod(CambioDto)) dto: z.infer<typeof CambioDto>, @Ip() ip: string) {
    const c = await this.db.one<{ id: string; password_hash: string; rut: string; codigo: string }>(
      `SELECT c.id, c.password_hash, e.rut, e.codigo FROM credencial c
         JOIN usuario u ON u.id = c.usuario_id JOIN empleado e ON e.id = u.empleado_id
        WHERE c.usuario_id = $1 AND c.ambito = $2`, [s.sub, s.aud]);
    if (!c || !(await verify(c.password_hash, dto.actual))) throw new UnauthorizedException('La contraseña actual no es correcta.');

    const problema = validarClave(dto.nueva, c.rut, c.codigo);
    if (problema) throw new HttpException({ message: problema }, 400);

    await this.db.query(
      `UPDATE credencial SET password_hash = $2, debe_cambiar = false, es_temporal = false, expira_en = NULL WHERE id = $1`,
      [c.id, await hashClave(dto.nueva)],
    );
    await auditar(this.db, { usuarioId: s.sub, accion: 'CAMBIO_PASSWORD', entidad: 'credencial', registroId: c.id, ip });
    return this.emitir(this.db, { sub: s.sub, eid: s.eid, rol: s.rol, aud: s.aud }, randomUUID());
  }

  private async emitir(q: Queryable, base: Omit<Sesion, 'pwd' | 'exp'>, familia: string) {
    const refreshToken = tokenOpaco();
    const dias = config.refreshDays[base.aud];
    await q.query(
      `INSERT INTO refresh_token (usuario_id, ambito, token_hash, familia, expira_en) VALUES ($1, $2, $3, $4, $5)`,
      [base.sub, base.aud, sha256(refreshToken), familia, new Date(Date.now() + dias * 86400_000)],
    );
    return { accessToken: firmarToken({ ...base, pwd: false }), refreshToken, expiraEnSegundos: config.accessTokenMinutes * 60 };
  }
}

/** Política de contraseñas: mínimo 10 caracteres, letras y números, sin el RUT ni el ID de empleado. */
export function validarClave(clave: string, rut: string, codigo: string): string | null {
  if (clave.length < 10) return 'La nueva contraseña debe tener al menos 10 caracteres.';
  if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(clave) || !/\d/.test(clave)) return 'La nueva contraseña debe combinar letras y números.';
  const minus = clave.toLowerCase();
  if (minus.includes(rutSinDv(rut)) || minus.includes(codigo.toLowerCase())) return 'La nueva contraseña no puede contener tu RUT ni tu ID de empleado.';
  return null;
}
