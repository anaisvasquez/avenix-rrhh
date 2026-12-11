import { Navigate, Route, Routes, useLocation } from 'react-router';
import { useAuth } from './auth';
import { Layout } from './components/Layout';
import { Cargando } from './components/ui';
import { Login } from './pages/Login';
import { CambioClave } from './pages/CambioClave';
import { Dashboard } from './pages/Dashboard';
import { Empleados } from './pages/Empleados';
import { Marcaje } from './pages/Marcaje';
import { Vacaciones } from './pages/Vacaciones';
import { Documentos } from './pages/Documentos';
import { Remuneraciones } from './pages/Remuneraciones';
import { Encuestas } from './pages/Encuestas';
import { Capacitaciones } from './pages/Capacitaciones';
import { Desempeno } from './pages/Desempeno';
import { Mensajes } from './pages/Mensajes';
import { Configuracion } from './pages/Configuracion';
import { Evaluaciones } from './pages/Evaluaciones';
import { AppMovil } from './movil/AppMovil';

const INICIO = '/admin/dashboard';

export function App() {
  const { ambito } = useAuth();
  return ambito === 'movil' ? <AppMovil /> : <Panel />;
}

/** Panel de escritorio del empleador. */
function Panel() {
  const { estado } = useAuth();
  const location = useLocation();

  if (estado === 'cargando') {
    return (
      <div className="pantalla-centro">
        <Cargando texto="Recuperando tu sesión…" />
      </div>
    );
  }

  if (estado === 'cambio') return <CambioClave />;

  if (estado === 'anonimo') {
    return (
      <Routes>
        <Route path="/login" element={<Login />} />
        {/* Rutas protegidas: se recuerda adónde iba para volver después de ingresar. */}
        <Route path="*" element={<Navigate to="/login" replace state={{ desde: location.pathname + location.search }} />} />
      </Routes>
    );
  }

  const desde = (location.state as { desde?: string } | null)?.desde;
  return (
    <Routes>
      <Route path="/login" element={<Navigate to={desde && desde.startsWith('/admin') ? desde : INICIO} replace />} />
      <Route path="/admin" element={<Layout />}>
        <Route index element={<Navigate to={INICIO} replace />} />
        <Route path="dashboard" element={<Dashboard />} />
        <Route path="empleados/:id?" element={<Empleados />} />
        <Route path="marcajes" element={<Marcaje />} />
        <Route path="solicitudes" element={<Vacaciones />} />
        <Route path="documentos" element={<Documentos />} />
        <Route path="liquidaciones" element={<Remuneraciones />} />
        <Route path="encuestas" element={<Encuestas />} />
        <Route path="capacitaciones" element={<Capacitaciones />} />
        <Route path="evaluaciones" element={<Evaluaciones />} />
        <Route path="desempeno" element={<Desempeno />} />
        <Route path="mensajes" element={<Mensajes />} />
        <Route path="configuracion" element={<Configuracion />} />
        <Route path="*" element={<Navigate to={INICIO} replace />} />
      </Route>
      <Route path="*" element={<Navigate to={INICIO} replace />} />
    </Routes>
  );
}
