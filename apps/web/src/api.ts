/**
 * Cliente de la API de AVENIX para la aplicación web (panel del empleador y vista de celular del empleado).
 *
 * Cada ámbito tiene su propia sesión, igual que en la API:
 * - escritorio (/admin): refresh token en sessionStorage → la sesión dura lo que dure la pestaña.
 * - movil (/app): refresh token en localStorage → el empleado no vuelve a escribir su clave en 30 días.
 * El access token vive solo en memoria y se recupera con el refresh token al recargar.
 * NOTA: en producción el refresh token del panel se moverá a una cookie HttpOnly + Secure + SameSite=Strict
 * emitida por la API (ver docs/01-arquitectura-tecnica.md), para que no sea accesible desde JavaScript.
 * Ante un 401 se intenta /auth/refresh una sola vez (con rotación: siempre se guarda el refresh NUEVO)
 * y si falla se cierra la sesión.
 */

export type Ambito = 'movil' | 'escritorio';

export interface Usuario {
  nombres: string;
  apellidos: string;
  rol: string;
  codigo: string;
}

export interface ErrorCampo {
  campo: string;
  mensaje: string;
}

export class ApiError extends Error {
  status: number;
  errores: ErrorCampo[];
  constructor(status: number, message: string, errores: ErrorCampo[] = []) {
    super(message);
    this.status = status;
    this.errores = errores;
  }
}

/**
 * URL base de la API. En desarrollo es `/api` y el proxy de Vite la reenvía a http://localhost:3000.
 * Para desplegar (p. ej. Azure Static Web Apps) se define VITE_API_URL al compilar, ver .env.example.
 */
const BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

let ambito: Ambito = 'escritorio';
const tokens: Record<Ambito, string | null> = { movil: null, escritorio: null };
const refrescando: Record<Ambito, Promise<boolean> | null> = { movil: null, escritorio: null };
const alCerrarSesion = new Set<() => void>();

const claveRefresh = (a: Ambito) => `avenix.${a}.refresh`;
const claveUsuario = (a: Ambito) => `avenix.${a}.usuario`;
const almacen = (a: Ambito): Storage => (a === 'movil' ? localStorage : sessionStorage);

function leer(a: Ambito, clave: string): string | null {
  try {
    return almacen(a).getItem(clave);
  } catch {
    return null;
  }
}
function escribir(a: Ambito, clave: string, valor: string | null) {
  try {
    if (valor === null) almacen(a).removeItem(clave);
    else almacen(a).setItem(clave, valor);
  } catch {
    /* almacenamiento no disponible: la sesión dura lo que dure la pestaña */
  }
}

/** Fija con qué sesión hablan las llamadas siguientes (lo decide la ruta: /app = movil, el resto = escritorio). */
export function usarAmbito(a: Ambito) {
  ambito = a;
}

export const sesion = {
  get ambito() {
    return ambito;
  },
  get accessToken() {
    return tokens[ambito];
  },
  tieneRefresh: () => !!leer(ambito, claveRefresh(ambito)),
  usuarioGuardado(): Usuario | null {
    const u = leer(ambito, claveUsuario(ambito));
    if (!u) return null;
    try {
      return JSON.parse(u) as Usuario;
    } catch {
      return null;
    }
  },
  guardar(t: { accessToken: string; refreshToken?: string }, usuario?: Usuario) {
    tokens[ambito] = t.accessToken;
    if (t.refreshToken) escribir(ambito, claveRefresh(ambito), t.refreshToken);
    if (usuario) escribir(ambito, claveUsuario(ambito), JSON.stringify(usuario));
  },
  /** Token restringido (cambio obligatorio de clave): solo en memoria, sin refresh. */
  guardarRestringido(token: string) {
    tokens[ambito] = token;
    escribir(ambito, claveRefresh(ambito), null);
  },
  limpiar() {
    tokens[ambito] = null;
    escribir(ambito, claveRefresh(ambito), null);
    escribir(ambito, claveUsuario(ambito), null);
  },
  onCerrar(fn: () => void) {
    alCerrarSesion.add(fn);
    return () => {
      alCerrarSesion.delete(fn);
    };
  },
};

function forzarCierre() {
  sesion.limpiar();
  alCerrarSesion.forEach((fn) => fn());
}

async function leerError(r: Response): Promise<ApiError> {
  let message = 'Ocurrió un error inesperado. Intenta nuevamente.';
  let errores: ErrorCampo[] = [];
  try {
    const cuerpo = await r.json();
    if (cuerpo?.message) message = Array.isArray(cuerpo.message) ? cuerpo.message.join(' ') : String(cuerpo.message);
    if (Array.isArray(cuerpo?.errores)) errores = cuerpo.errores;
  } catch {
    if (r.status >= 500) message = 'El servidor no respondió correctamente. Intenta nuevamente en unos minutos.';
  }
  return new ApiError(r.status, message, errores);
}

/**
 * Pide un access token nuevo con el refresh token. Las llamadas concurrentes comparten la misma
 * promesa: reutilizar un refresh ya rotado haría que la API cierre toda la sesión.
 */
export function refrescar(): Promise<boolean> {
  const a = ambito;
  if (refrescando[a]) return refrescando[a]!;
  const rt = leer(a, claveRefresh(a));
  if (!rt) return Promise.resolve(false);
  refrescando[a] = (async () => {
    try {
      const r = await fetch(`${BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      });
      if (!r.ok) return false;
      const d = (await r.json()) as { accessToken: string; refreshToken: string };
      tokens[a] = d.accessToken;
      escribir(a, claveRefresh(a), d.refreshToken); // rotación: se guarda siempre el refresh nuevo
      return true;
    } catch {
      return false;
    } finally {
      refrescando[a] = null;
    }
  })();
  return refrescando[a]!;
}

interface Opciones {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Para llamadas de autenticación: no intentar refresh ante 401. */
  sinReintento?: boolean;
  /** Devuelve el cuerpo como archivo (PDF) en vez de JSON. */
  archivo?: boolean;
}

export async function api<T>(ruta: string, opciones: Opciones = {}): Promise<T> {
  const hacer = () => {
    const headers: Record<string, string> = {};
    if (opciones.body !== undefined) headers['Content-Type'] = 'application/json';
    const token = tokens[ambito];
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetch(`${BASE}${ruta}`, {
      method: opciones.method ?? 'GET',
      headers,
      body: opciones.body !== undefined ? JSON.stringify(opciones.body) : undefined,
    });
  };

  let r: Response;
  try {
    r = await hacer();
  } catch {
    throw new ApiError(0, 'No pudimos conectar con el servidor. Revisa tu conexión.');
  }

  if (r.status === 401 && !opciones.sinReintento) {
    if (await refrescar()) {
      r = await hacer();
    } else {
      const e = await leerError(r);
      forzarCierre();
      throw e;
    }
    if (r.status === 401) {
      const e = await leerError(r);
      forzarCierre();
      throw e;
    }
  }

  if (!r.ok) throw await leerError(r);
  if (r.status === 204) return undefined as T;
  if (opciones.archivo) return (await r.blob()) as T;
  const texto = await r.text();
  return (texto ? JSON.parse(texto) : undefined) as T;
}

/**
 * Abre un PDF protegido en una pestaña nueva. Los archivos requieren el token, así que no se pueden enlazar
 * directo: se descargan con la sesión y se muestran como blob. La pestaña se abre antes de la descarga para
 * que el navegador no la bloquee como ventana emergente.
 */
export async function abrirPdf(ruta: string, opciones: Opciones = {}): Promise<void> {
  const ventana = window.open('', '_blank');
  try {
    const blob = await api<Blob>(ruta, { ...opciones, archivo: true });
    const url = URL.createObjectURL(blob);
    if (ventana) ventana.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    ventana?.close();
    throw e;
  }
}

/** Construye un query string omitiendo valores vacíos. */
export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

export function mensajeDe(e: unknown): string {
  if (e instanceof ApiError || e instanceof Error) return e.message;
  return 'Ocurrió un error inesperado.';
}
