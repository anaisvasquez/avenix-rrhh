import {
  ArgumentMetadata, BadRequestException, CanActivate, createParamDecorator, ExecutionContext, ForbiddenException,
  Global, Inject, Injectable, Module, OnApplicationShutdown, PipeTransform, SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ZodSchema } from 'zod';
import { config } from '../config';
import { Db, Queryable } from '../db/db';
import { Rol, Sesion, verificarToken } from './tokens';

// ---------- Base de datos como dependencia global ----------
export const DB = Symbol('DB');

@Global()
@Module({
  providers: [{ provide: DB, useFactory: () => Db.connect(config.databaseUrl) }],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Cierra la base al apagar la API. Con PGlite es clave: un cierre brusco puede dañar los archivos locales. */
  async onApplicationShutdown() {
    await this.db.close();
  }
}

// ---------- Decoradores ----------
const PUBLICA = 'publica';
const ROLES = 'roles';
const PERMITE_PWD = 'permitePwd';

/** Ruta sin sesión (login, refresh). */
export const Publica = () => SetMetadata(PUBLICA, true);
/** Ruta del panel de escritorio: exige token de ámbito escritorio y uno de estos roles. */
export const Admin = (...roles: Rol[]) => SetMetadata(ROLES, roles.length ? roles : ['rrhh', 'administrador']);
/** Ruta accesible con el token restringido de cambio de contraseña. */
export const PermiteClaveTemporal = () => SetMetadata(PERMITE_PWD, true);

export const UsuarioActual = createParamDecorator((_: unknown, ctx: ExecutionContext): Sesion => ctx.switchToHttp().getRequest().sesion);

// ---------- Guard único: sesión, cambio obligatorio de clave y roles ----------
@Injectable()
export class SesionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const objetivos = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLICA, objetivos)) return true;

    const req = ctx.switchToHttp().getRequest();
    const auth: string = req.headers.authorization ?? '';
    const sesion = auth.startsWith('Bearer ') ? verificarToken(auth.slice(7)) : null;
    if (!sesion) throw new UnauthorizedException('Tu sesión expiró. Vuelve a ingresar.');

    if (sesion.pwd && !this.reflector.getAllAndOverride<boolean>(PERMITE_PWD, objetivos)) {
      throw new ForbiddenException('Debes cambiar tu contraseña antes de continuar.');
    }
    const roles = this.reflector.getAllAndOverride<Rol[]>(ROLES, objetivos);
    if (roles) {
      if (sesion.aud !== 'escritorio') throw new ForbiddenException('Esta sección es solo para el panel de escritorio.');
      if (!roles.includes(sesion.rol)) throw new ForbiddenException('No tienes permiso para esta acción.');
    }
    req.sesion = sesion;
    return true;
  }
}

// ---------- Validación con zod ----------
export class Zod<T> implements PipeTransform {
  constructor(private readonly schema: ZodSchema<T>) {}
  transform(value: unknown, _m: ArgumentMetadata): T {
    const r = this.schema.safeParse(value);
    if (!r.success) {
      throw new BadRequestException({
        message: 'Revisa los datos enviados.',
        errores: r.error.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message })),
      });
    }
    return r.data;
  }
}

// ---------- Auditoría ----------
export async function auditar(q: Queryable, e: {
  usuarioId?: string | null; accion: string; entidad: string; registroId?: string | null;
  antes?: unknown; despues?: unknown; motivo?: string | null; ip?: string | null;
}): Promise<void> {
  await q.query(
    `INSERT INTO auditoria (usuario_id, accion, entidad, registro_id, valor_anterior, valor_nuevo, motivo, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [e.usuarioId ?? null, e.accion, e.entidad, e.registroId ?? null,
      e.antes === undefined ? null : JSON.stringify(e.antes), e.despues === undefined ? null : JSON.stringify(e.despues),
      e.motivo ?? null, e.ip ?? null],
  );
}
