import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../config';

export type Ambito = 'movil' | 'escritorio';
export type Rol = 'colaborador' | 'jefatura' | 'rrhh' | 'administrador';

/** Lo que viaja dentro del token de acceso. */
export interface Sesion {
  sub: string;      // usuario.id
  eid: string;      // empleado.id
  rol: Rol;
  aud: Ambito;
  pwd: boolean;     // true = solo puede cambiar la contraseña
  exp: number;
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** JWT HS256 firmado con node:crypto. En producción se migra a RS256 con la llave en Key Vault. */
export function firmarToken(datos: Omit<Sesion, 'exp'>, minutos = config.accessTokenMinutes): string {
  const header = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64(JSON.stringify({ ...datos, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + minutos * 60 }));
  const firma = createHmac('sha256', config.jwtSecret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${firma}`;
}

export function verificarToken(token: string): Sesion | null {
  const partes = token.split('.');
  if (partes.length !== 3) return null;
  const [header, payload, firma] = partes;
  const esperada = createHmac('sha256', config.jwtSecret).update(`${header}.${payload}`).digest();
  const recibida = Buffer.from(firma, 'base64url');
  if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) return null;
  try {
    const h = JSON.parse(Buffer.from(header, 'base64url').toString());
    if (h.alg !== 'HS256') return null;
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Sesion;
    if (typeof s.exp !== 'number' || s.exp * 1000 < Date.now()) return null;
    return s;
  } catch {
    return null;
  }
}

export const tokenOpaco = () => randomBytes(32).toString('base64url');
