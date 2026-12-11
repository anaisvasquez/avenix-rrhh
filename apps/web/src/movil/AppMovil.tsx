import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useAuth } from '../auth';
import { Cargando } from '../components/ui';
import { CambioClave } from '../pages/CambioClave';
import {
  IconCampana, IconCapacitaciones, IconCasa, IconCerrar, IconDocumentos, IconEncuestas, IconMarcaje, IconMenu,
  IconRemuneraciones, IconSalir, IconVacaciones, IconAjustes, IconMensajes, IconDesempeno,
} from '../components/Icons';
import { COLOR_AVENIX } from './colores';
import { Avatar } from './Avatar';
import { LoginMovil } from './LoginMovil';
import { Inicio } from './Inicio';
import { MarcajeMovil } from './MarcajeMovil';
import { DocumentosMovil } from './DocumentosMovil';
import { SolicitudesMovil } from './SolicitudesMovil';
import { LiquidacionesMovil } from './LiquidacionesMovil';
import { Configuracion } from './Configuracion';
import { EncuestasMovil, useMisEncuestas } from './EncuestasMovil';
import { CapacitacionesMovil, useMisCapacitaciones } from './CapacitacionesMovil';
import { DesempenoMovil, pendientesDesempeno, useMisEvaluaciones } from './DesempenoMovil';
import { MensajesMovil } from './MensajesMovil';
import type { Perfil, InicioDatos } from './tipos';

/** Vista de celular del empleado (/app). Pensada para el teléfono; en un computador se ve centrada. */
export function AppMovil() {
  const { estado } = useAuth();
  const location = useLocation();

  if (estado === 'cargando') {
    return (
      <div className="m-centro">
        <Cargando texto="Recuperando tu sesión…" />
      </div>
    );
  }
  if (estado === 'cambio') return <CambioClave />;
  if (estado === 'anonimo') {
    return (
      <Routes>
        <Route path="/app/login" element={<LoginMovil />} />
        <Route path="*" element={<Navigate to="/app/login" replace state={{ desde: location.pathname }} />} />
      </Routes>
    );
  }

  const desde = (location.state as { desde?: string } | null)?.desde;
  return (
    <Routes>
      <Route path="/app/login" element={<Navigate to={desde?.startsWith('/app/') && desde !== '/app/login' ? desde : '/app/inicio'} replace />} />
      <Route path="/app" element={<Marco />}>
        <Route index element={<Navigate to="/app/inicio" replace />} />
        <Route path="inicio" element={<Inicio />} />
        <Route path="marcaje" element={<MarcajeMovil />} />
        <Route path="documentos" element={<DocumentosMovil />} />
        <Route path="solicitudes" element={<SolicitudesMovil />} />
        <Route path="liquidaciones" element={<LiquidacionesMovil />} />
        <Route path="configuracion" element={<Configuracion />} />
        <Route path="encuestas" element={<EncuestasMovil />} />
        <Route path="capacitaciones" element={<CapacitacionesMovil />} />
        <Route path="desempeno" element={<DesempenoMovil />} />
        <Route path="mensajes" element={<MensajesMovil />} />
        <Route path="*" element={<Navigate to="/app/inicio" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/app/inicio" replace />} />
    </Routes>
  );
}

const TITULOS: Record<string, string> = {
  inicio: 'Inicio', marcaje: 'Marcaje', documentos: 'Documentos', solicitudes: 'Solicitudes',
  liquidaciones: 'Mis liquidaciones', configuracion: 'Configuración', encuestas: 'Encuestas', capacitaciones: 'Capacitaciones',
  desempeno: 'Desempeño',
  mensajes: 'Mensajes a RRHH',
};

/** Encabezado con el color de la persona + menú lateral. */
function Marco() {
  const { pathname } = useLocation();
  const seccion = pathname.split('/')[2] ?? 'inicio';
  const [menu, setMenu] = useState(false);
  const perfil = useQuery({ queryKey: ['movil', 'me'], queryFn: () => api<Perfil>('/me') });
  const inicio = useQuery({ queryKey: ['movil', 'inicio'], queryFn: () => api<InicioDatos>('/me/inicio') });
  const color = perfil.data?.color_tema ?? COLOR_AVENIX;

  useEffect(() => setMenu(false), [pathname]);
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  }, [color]);

  return (
    <div className="m-app" style={{ '--tema': color } as CSSProperties}>
      <a className="saltar" href="#m-contenido">Saltar al contenido</a>
      <header className={seccion === 'inicio' ? 'm-cabecera m-cabecera-alta' : 'm-cabecera'}>
        <button type="button" className="m-icono-cab" onClick={() => setMenu(true)} aria-label="Abrir menú" aria-expanded={menu}>
          <IconMenu />
        </button>
        {seccion === 'inicio' ? <span className="m-marca">AVENIX</span> : <h1 className="m-titulo">{TITULOS[seccion] ?? 'AVENIX'}</h1>}
        <Link to="/app/documentos" className="m-icono-cab m-campana" aria-label={`Documentos por firmar: ${inicio.data?.documentosPorFirmar ?? 0}`}>
          <IconCampana />
          {!!inicio.data?.documentosPorFirmar && <span className="m-punto">{inicio.data.documentosPorFirmar}</span>}
        </Link>
      </header>
      <main id="m-contenido" className={seccion === 'inicio' ? 'm-contenido m-contenido-inicio' : 'm-contenido'}>
        <Outlet />
      </main>
      {menu && <Menu perfil={perfil.data} porFirmar={inicio.data?.documentosPorFirmar ?? 0} liquidaciones={inicio.data?.liquidacionesPorFirmar ?? 0} mensajes={inicio.data?.mensajesSinLeer ?? 0} onCerrar={() => setMenu(false)} />}
    </div>
  );
}

function Menu({ perfil, porFirmar, liquidaciones, mensajes, onCerrar }: {
  perfil?: Perfil; porFirmar: number; liquidaciones: number; mensajes: number; onCerrar: () => void;
}) {
  const { salir } = useAuth();
  const cerrarRef = useRef<HTMLButtonElement>(null);
  // Pendientes para los contadores del menú (encuestas por responder y capacitaciones por inscribir o terminar).
  const encuestas = useMisEncuestas();
  const capacitaciones = useMisCapacitaciones();
  const porResponder = encuestas.data?.filter((e) => e.estado === 'pendiente').length ?? 0;
  // Cursos en los que está inscrito/a y aún no termina.
  const porHacer = capacitaciones.data?.filter((c) => c.estado === 'inscrito').length ?? 0;
  // Autoevaluaciones por hacer y resultados publicados sin confirmar.
  const evaluaciones = useMisEvaluaciones();
  const porEvaluar = pendientesDesempeno(evaluaciones.data);
  useEffect(() => {
    cerrarRef.current?.focus();
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [onCerrar]);

  const item = (a: string, icono: ReactNode, texto: string, extra?: ReactNode) => (
    <NavLink to={a} className={({ isActive }) => (isActive ? 'm-menu-item activo' : 'm-menu-item')}>
      {icono}
      <span>{texto}</span>
      {extra}
    </NavLink>
  );

  return (
    <>
      <div className="m-velo" onClick={onCerrar} aria-hidden="true" />
      <nav className="m-menu" aria-label="Menú principal">
        <div className="m-menu-perfil">
          <Avatar nombre={perfil ? `${perfil.nombres} ${perfil.apellidos}` : ''} foto={perfil?.url_foto} />
          <div>
            <strong>{perfil ? `${perfil.nombres.split(' ')[0]} ${perfil.apellidos.split(' ')[0]}` : ''}</strong>
            <span>{perfil?.cargo ?? ''}</span>
          </div>
          <button ref={cerrarRef} type="button" className="m-menu-cerrar" onClick={onCerrar} aria-label="Cerrar menú">
            <IconCerrar />
          </button>
        </div>
        {item('/app/inicio', <IconCasa />, 'Inicio')}
        {item('/app/marcaje', <IconMarcaje />, 'Marcaje')}
        {item('/app/documentos', <IconDocumentos />, 'Documentos', porFirmar > 0 ? <span className="m-menu-badge">{porFirmar}</span> : null)}
        {item('/app/solicitudes', <IconVacaciones />, 'Solicitudes')}
        {item('/app/liquidaciones', <IconRemuneraciones />, 'Mis liquidaciones', liquidaciones > 0 ? <span className="m-menu-badge">{liquidaciones}</span> : null)}
        {item('/app/encuestas', <IconEncuestas />, 'Encuestas', porResponder > 0 ? <span className="m-menu-badge" aria-label={`${porResponder} por responder`}>{porResponder}</span> : null)}
        {item('/app/capacitaciones', <IconCapacitaciones />, 'Capacitaciones', porHacer > 0 ? <span className="m-menu-badge" aria-label={`${porHacer} pendientes`}>{porHacer}</span> : null)}
        {item('/app/desempeno', <IconDesempeno />, 'Desempeño', porEvaluar > 0 ? <span className="m-menu-badge" aria-label={`${porEvaluar} pendientes`}>{porEvaluar}</span> : null)}
        {item('/app/mensajes', <IconMensajes />, 'Mensajes a RRHH', mensajes > 0 ? <span className="m-menu-badge" aria-label={`${mensajes} respuestas nuevas`}>{mensajes}</span> : null)}
        {item('/app/configuracion', <IconAjustes />, 'Configuración')}
        <button type="button" className="m-menu-item m-menu-salir" onClick={() => void salir()}>
          <IconSalir />
          <span>Cerrar sesión</span>
        </button>
        <span className="m-menu-pie">AVENIX</span>
      </nav>
    </>
  );
}
