import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, refrescar, sesion, usarAmbito, type Ambito, type Usuario } from './api';

type Estado = 'cargando' | 'anonimo' | 'cambio' | 'autenticado';

interface RespuestaLogin {
  cambioObligatorio: boolean;
  /** Clave inicial aún sin cambiar: se sugiere cambiarla, con opción "Más tarde". */
  cambioSugerido?: boolean;
  accessToken: string;
  refreshToken?: string;
  usuario: Usuario;
}

interface Auth {
  ambito: Ambito;
  estado: Estado;
  usuario: Usuario | null;
  ingresar: (rut: string, password: string) => Promise<void>;
  cambiarClave: (actual: string, nueva: string) => Promise<void>;
  /** "Más tarde": sigue a la app sin cambiar la clave (se volverá a sugerir en el próximo ingreso). */
  posponerCambio: () => void;
  /** Abre la pantalla de cambio de clave por iniciativa propia (desde Configuración). */
  pedirCambio: () => void;
  /** true si la pantalla de cambio se puede cerrar sin cambiar la clave. */
  cambioOpcional: boolean;
  salir: () => Promise<void>;
}

const Ctx = createContext<Auth | null>(null);

/** Sesión de un ámbito. Se monta con `key={ambito}`, así cambiar entre /app y /admin no mezcla sesiones. */
export function AuthProvider({ ambito, children }: { ambito: Ambito; children: ReactNode }) {
  usarAmbito(ambito);
  const qc = useQueryClient();
  const [estado, setEstado] = useState<Estado>(() => (sesion.tieneRefresh() && sesion.usuarioGuardado() ? 'cargando' : 'anonimo'));
  const [usuario, setUsuario] = useState<Usuario | null>(() => sesion.usuarioGuardado());
  const [cambioOpcional, setCambioOpcional] = useState(true);

  // Al recargar la pestaña: recuperar el access token con el refresh guardado.
  useEffect(() => {
    if (estado !== 'cargando') return;
    let vivo = true;
    refrescar().then((ok) => {
      if (!vivo) return;
      if (ok) setEstado('autenticado');
      else {
        sesion.limpiar();
        setUsuario(null);
        setEstado('anonimo');
      }
    });
    return () => {
      vivo = false;
    };
  }, [estado]);

  // Si el cliente no pudo refrescar la sesión, volvemos al ingreso.
  useEffect(
    () =>
      sesion.onCerrar(() => {
        qc.clear();
        setUsuario(null);
        setEstado('anonimo');
      }),
    [qc],
  );

  const ingresar = useCallback(async (rut: string, password: string) => {
    const r = await api<RespuestaLogin>('/auth/login', {
      method: 'POST',
      body: { rut, password, ambito },
      sinReintento: true,
    });
    setUsuario(r.usuario);
    if (r.cambioObligatorio) {
      sesion.guardarRestringido(r.accessToken);
      setCambioOpcional(false);
      setEstado('cambio');
    } else {
      sesion.guardar({ accessToken: r.accessToken, refreshToken: r.refreshToken }, r.usuario);
      setCambioOpcional(true);
      setEstado(r.cambioSugerido ? 'cambio' : 'autenticado');
    }
  }, [ambito]);

  const posponerCambio = useCallback(() => setEstado('autenticado'), []);
  const pedirCambio = useCallback(() => {
    setCambioOpcional(true);
    setEstado('cambio');
  }, []);

  const cambiarClave = useCallback(
    async (actual: string, nueva: string) => {
      const r = await api<{ accessToken: string; refreshToken: string }>('/auth/cambiar-password', {
        method: 'POST',
        body: { actual, nueva },
        sinReintento: true,
      });
      sesion.guardar(r, usuario ?? undefined);
      setEstado('autenticado');
    },
    [usuario],
  );

  const salir = useCallback(async () => {
    try {
      if (sesion.accessToken) await api('/auth/logout', { method: 'POST', sinReintento: true });
    } catch {
      /* aunque falle la llamada, la sesión local se cierra igual */
    }
    sesion.limpiar();
    qc.clear();
    setUsuario(null);
    setEstado('anonimo');
  }, [qc]);

  const valor = useMemo(
    () => ({ ambito, estado, usuario, ingresar, cambiarClave, posponerCambio, pedirCambio, cambioOpcional, salir }),
    [ambito, estado, usuario, ingresar, cambiarClave, posponerCambio, pedirCambio, cambioOpcional, salir],
  );
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useAuth(): Auth {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return c;
}
