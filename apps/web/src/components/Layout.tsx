import type { CSSProperties, ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useAuth } from '../auth';
import { iniciales, ROL } from '../format';
import type { Solicitud } from '../types';
import { Logo } from './ui';
import {
  IconCapacitaciones, IconDashboard, IconDesempeno, IconDocumentos, IconEmpleados, IconEncuestas, IconMarcaje,
  IconRemuneraciones, IconSalir, IconVacaciones, IconMensajes, IconAjustes, IconEvaluaciones, IconActualizar,
} from './Icons';

function Item({ to, icono, children, badge }: { to: string; icono: ReactNode; children: ReactNode; badge?: number }) {
  return (
    <NavLink to={to} className="nav-item">
      {icono}
      <span>{children}</span>
      {!!badge && (
        <span className="nav-badge" aria-label={`${badge} pendientes`}>
          {badge}
        </span>
      )}
    </NavLink>
  );
}

/** Variables de color del panel a partir del color elegido (fondos y bordes suaves teñidos con el mismo tono). */
export function estiloPanel(color: string): Record<string, string> {
  return {
    '--marino': color,
    '--azul': color,
    '--fondo-suave': `color-mix(in srgb, ${color} 8%, #fff)`,
    '--info-fondo': `color-mix(in srgb, ${color} 12%, #fff)`,
  };
}

export function Layout() {
  const { usuario, salir } = useAuth();
  // Botón "Actualizar": vuelve a pedir al servidor todos los datos visibles, sin recargar la página.
  const qc = useQueryClient();
  const cargando = useIsFetching();
  // Misma clave que la bandeja de Vacaciones: el contador se actualiza al aprobar o rechazar.
  const pendientes = useQuery({
    queryKey: ['solicitudes', 'pendiente'],
    queryFn: () => api<Solicitud[]>('/admin/solicitudes?estado=pendiente'),
  });
  // Mensajes nuevos de los trabajadores (se revisa cada minuto).
  const mensajes = useQuery({
    queryKey: ['mensajes', 'contadores'],
    queryFn: () => api<{ sin_leer: number }>('/admin/mensajes/resumen/contadores'),
    refetchInterval: 60_000,
  });
  // Color del panel elegido por la persona en Configuración (por defecto, el azul AVENIX).
  const yo = useQuery({ queryKey: ['panel', 'me'], queryFn: () => api<{ color_panel: string | null }>('/me') });
  const color = yo.data?.color_panel;

  return (
    <div className="shell" style={color ? (estiloPanel(color) as CSSProperties) : undefined}>
      <a href="#contenido" className="saltar">
        Saltar al contenido
      </a>
      <nav className="sidebar" aria-label="Menú de administración">
        <Logo variante="sidebar" />
        <Item to="/admin/dashboard" icono={<IconDashboard />}>Dashboard</Item>
        <Item to="/admin/empleados" icono={<IconEmpleados />}>Empleados</Item>
        <Item to="/admin/marcajes" icono={<IconMarcaje />}>Marcaje</Item>
        <Item to="/admin/solicitudes" icono={<IconVacaciones />} badge={pendientes.data?.length}>Vacaciones</Item>
        <Item to="/admin/documentos" icono={<IconDocumentos />}>Documentos y firmas</Item>
        <Item to="/admin/encuestas" icono={<IconEncuestas />}>Encuestas</Item>
        <Item to="/admin/capacitaciones" icono={<IconCapacitaciones />}>Capacitaciones</Item>
        <Item to="/admin/evaluaciones" icono={<IconEvaluaciones />}>Evaluaciones</Item>
        <Item to="/admin/desempeno" icono={<IconDesempeno />}>Desempeño</Item>
        <Item to="/admin/liquidaciones" icono={<IconRemuneraciones />}>Remuneraciones</Item>
        <Item to="/admin/mensajes" icono={<IconMensajes />} badge={mensajes.data?.sin_leer}>Mensajes</Item>
        <div className="nav-pie">
          <Item to="/admin/configuracion" icono={<IconAjustes />}>Configuración</Item>
        </div>
      </nav>
      <div className="principal">
        <header className="topbar">
          {usuario && (
            <div className="usuario">
              <span className="avatar avatar-oscuro" aria-hidden="true">
                {iniciales(usuario.nombres, usuario.apellidos)}
              </span>
              <div className="usuario-texto">
                <span className="usuario-nombre">
                  {usuario.nombres} {usuario.apellidos}
                </span>
                <span className="usuario-rol">{ROL[usuario.rol] ?? usuario.rol}</span>
              </div>
            </div>
          )}
          <button
            type="button"
            className="btn btn-sec btn-actualizar"
            onClick={() => void qc.invalidateQueries()}
            disabled={cargando > 0}
            aria-label={cargando > 0 ? 'Actualizando datos' : 'Actualizar los datos de la página'}
          >
            <span className={cargando > 0 ? 'girando' : undefined} aria-hidden="true">
              <IconActualizar />
            </span>
            {cargando > 0 ? 'Actualizando…' : 'Actualizar'}
          </button>
          <button type="button" className="btn btn-sec" onClick={() => void salir()}>
            <IconSalir />
            Cerrar sesión
          </button>
        </header>
        <main id="contenido" className="contenido" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
