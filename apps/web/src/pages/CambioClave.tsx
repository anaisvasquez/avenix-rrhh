import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth';
import { Campo, ErrorFormulario, erroresPorCampo, InputClave, Logo } from '../components/ui';

/** Revisión local de la política (la API valida de nuevo y también revisa RUT e ID). */
function problemaLocal(nueva: string, confirmar: string, codigo?: string): Record<string, string> {
  const r: Record<string, string> = {};
  if (nueva.length < 10) r.nueva = 'Debe tener al menos 10 caracteres.';
  else if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(nueva) || !/\d/.test(nueva)) r.nueva = 'Debe combinar letras y números.';
  else if (codigo && nueva.toLowerCase().includes(codigo.toLowerCase())) r.nueva = 'No puede contener tu ID de empleado.';
  if (!r.nueva && nueva !== confirmar) r.confirmar = 'Las contraseñas no coinciden.';
  return r;
}

export function CambioClave() {
  const { usuario, cambiarClave, posponerCambio, cambioOpcional, salir } = useAuth();
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [locales, setLocales] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const p = problemaLocal(nueva, confirmar, usuario?.codigo);
    if (!actual) p.actual = 'Ingresa tu contraseña actual.';
    setLocales(p);
    if (Object.keys(p).length) return;
    setEnviando(true);
    try {
      await cambiarClave(actual, nueva);
    } catch (err) {
      setError(err);
      setEnviando(false);
    }
  }

  const api = erroresPorCampo(error);

  return (
    <div className="pantalla-centro">
      <form className="login-form" onSubmit={enviar} noValidate>
        <Logo variante="login" />
        <div>
          <h1 className="titulo-form">{cambioOpcional ? 'Te recomendamos cambiar tu contraseña' : 'Crea tu nueva contraseña'}</h1>
          <p className="bajada">
            {usuario ? `Hola, ${usuario.nombres.split(' ')[0]}. ` : ''}
            {cambioOpcional
              ? 'Tu clave inicial es fácil de adivinar. Cámbiala por una propia para proteger tu información, o hazlo más tarde.'
              : 'Por seguridad debes cambiar tu clave inicial antes de continuar.'}
          </p>
        </div>
        <ErrorFormulario error={error} camposVisibles={['actual', 'nueva']} />
        <Campo etiqueta="Contraseña actual" error={locales.actual ?? api.actual}>
          <InputClave autoComplete="current-password" value={actual} onChange={(e) => setActual(e.target.value)} autoFocus />
        </Campo>
        <Campo
          etiqueta="Nueva contraseña"
          error={locales.nueva ?? api.nueva}
          ayuda="Al menos 10 caracteres, con letras y números. No puede contener tu RUT ni tu ID de empleado."
        >
          <InputClave autoComplete="new-password" value={nueva} onChange={(e) => setNueva(e.target.value)} />
        </Campo>
        <Campo etiqueta="Confirmar nueva contraseña" error={locales.confirmar}>
          <InputClave autoComplete="new-password" value={confirmar} onChange={(e) => setConfirmar(e.target.value)} />
        </Campo>
        <button type="submit" className="btn btn-grande" disabled={enviando}>
          {enviando ? 'Guardando…' : 'Guardar y continuar'}
        </button>
        {cambioOpcional ? (
          <button type="button" className="btn btn-sec" onClick={posponerCambio} disabled={enviando}>
            Más tarde
          </button>
        ) : (
          <button type="button" className="btn btn-sec" onClick={() => void salir()} disabled={enviando}>
            Cancelar y salir
          </button>
        )}
        {cambioOpcional && <p className="nota">Te lo volveremos a recordar la próxima vez que ingreses. También puedes cambiarla en Configuración.</p>}
      </form>
    </div>
  );
}
