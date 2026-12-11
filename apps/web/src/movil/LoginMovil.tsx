import { useState, type FormEvent } from 'react';
import { ApiError } from '../api';
import { useAuth } from '../auth';
import { Campo, ErrorFormulario, erroresPorCampo, InputClave } from '../components/ui';
import { formatearRut } from '../pages/Login';
import { LogoAvenix } from '../components/LogoAvenix';

export function LoginMovil() {
  const { ingresar } = useAuth();
  const [rut, setRut] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!rut.trim() || !clave) {
      setError(new ApiError(400, 'Ingresa tu RUT y tu contraseña.'));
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
    <div className="m-login">
      <div className="m-login-logo">
        <LogoAvenix ancho={230} />
      </div>
      <p className="m-login-lema">Tu trabajo, tus documentos y tus días, en un solo lugar.</p>
      <form className="m-login-form" onSubmit={enviar} noValidate>
        <ErrorFormulario error={error} camposVisibles={['rut', 'password']} />
        <Campo etiqueta="RUT" error={campos.rut}>
          <input
            type="text"
            inputMode="text"
            autoComplete="username"
            placeholder="12.345.678-9"
            value={rut}
            onChange={(e) => setRut(formatearRut(e.target.value))}
            autoFocus
          />
        </Campo>
        <Campo etiqueta="Contraseña" error={campos.password}>
          <InputClave autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} />
        </Campo>
        <button type="submit" className="m-boton" disabled={enviando}>
          {enviando ? 'Ingresando…' : 'Ingresar'}
        </button>
      </form>
      <div className="m-nota">
        <strong>¿Primer ingreso?</strong> Usa la clave inicial que te entregó RRHH. Te recomendaremos cambiarla por una propia; puedes hacerlo ahora o más tarde.
      </div>
      <a className="m-login-panel" href="/login">Soy empleador · ir al panel de escritorio</a>
    </div>
  );
}
