import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth';
import { ApiError } from '../api';
import { Campo, ErrorFormulario, erroresPorCampo, InputClave, Logo } from '../components/ui';
import { IconCheck } from '../components/Icons';

/** Formatea el RUT mientras se escribe: 12345678k → 12.345.678-K */
export function formatearRut(v: string): string {
  const limpio = v.replace(/[^0-9kK]/g, '').toUpperCase().slice(0, 9);
  if (limpio.length < 2) return limpio;
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  return `${cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}-${dv}`;
}

export function Login() {
  const { ingresar } = useAuth();
  const [rut, setRut] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!rut.trim() || !clave) {
      setError(new ApiError(400, 'Ingresa tu RUT y tu clave.'));
      return;
    }
    setEnviando(true);
    try {
      await ingresar(rut.trim(), clave);
    } catch (err) {
      setError(err);
      setEnviando(false);
    }
  }

  const campos = erroresPorCampo(error);

  return (
    <div className="login">
      <section className="login-marca" aria-label="Sobre AVENIX">
        <span className="login-sello">AVENIX</span>
        <h1>Gestión de personas con el cumplimiento chileno incorporado.</h1>
        <ul>
          {['Remuneraciones con indicadores Previred del mes', 'Asistencia con GPS y geocerca por sede', 'Firma electrónica simple y seguimiento de Ley Karin'].map((t) => (
            <li key={t}>
              <span className="login-check">
                <IconCheck />
              </span>
              {t}
            </li>
          ))}
        </ul>
      </section>
      <section className="login-lado">
        <form className="login-form" onSubmit={enviar} noValidate>
          <Logo variante="login" />
          <div>
            <h2>Panel de administración</h2>
            <p className="bajada">Ingresa con tu RUT y tu clave de administrador.</p>
          </div>
          <ErrorFormulario error={error} camposVisibles={['rut', 'password']} />
          <Campo etiqueta="RUT" error={campos.rut}>
            <input
              type="text"
              inputMode="text"
              autoComplete="username"
              placeholder="12.345.678-9"
              value={rut}
              onChange={(e) => setRut(formatearRut(e.target.value))}
              required
              autoFocus
            />
          </Campo>
          <Campo etiqueta="Clave de administrador" error={campos.password}>
            <InputClave autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} required />
          </Campo>
          <button type="submit" className="btn btn-grande" disabled={enviando}>
            {enviando ? 'Ingresando…' : 'Ingresar'}
          </button>
          <p className="nota">
            Tu misma cuenta tiene dos perfiles: con tu clave de colaborador entras a la app del celular; con esta clave, al panel. La primera vez tu
            clave es tu ID de empleado (por ejemplo, EMP0123) y te recomendaremos cambiarla.
          </p>
        </form>
      </section>
    </div>
  );
}
