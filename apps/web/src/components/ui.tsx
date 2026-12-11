import { cloneElement, isValidElement, useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactElement, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError, type ErrorCampo } from '../api';
import { IconCerrar, IconOjo, IconOjoTachado } from './Icons';
import { LogoAvenix } from './LogoAvenix';

/**
 * Campo de formulario: etiqueta asociada, ayuda y error accesibles.
 * El control hijo recibe id, aria-invalid y aria-describedby automáticamente.
 */
export function Campo({ etiqueta, error, ayuda, children, className }: {
  etiqueta: ReactNode;
  error?: string | null;
  ayuda?: ReactNode;
  children: ReactElement<Record<string, unknown>>;
  className?: string;
}) {
  const id = useId();
  const describe = [ayuda ? `${id}-ayuda` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  const control = isValidElement(children)
    ? cloneElement(children, { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describe })
    : children;
  return (
    <div className={`campo${error ? ' campo-error' : ''}${className ? ` ${className}` : ''}`}>
      <label htmlFor={id}>{etiqueta}</label>
      {control}
      {ayuda && (
        <p className="campo-ayuda" id={`${id}-ayuda`}>
          {ayuda}
        </p>
      )}
      {error && (
        <p className="campo-msg-error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Campo de contraseña con botón de "ojito" para mostrarla u ocultarla.
 * Recibe los mismos atributos que un <input> (Campo le agrega id y aria-*).
 */
export function InputClave(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="input-clave">
      <input {...props} type={visible ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button
        type="button"
        className="input-clave-ojo"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        aria-pressed={visible}
        title={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
      >
        {visible ? <IconOjoTachado /> : <IconOjo />}
      </button>
    </div>
  );
}

/** Errores por campo devueltos por la API (`errores[]`), indexados por nombre de campo. */
export function erroresPorCampo(e: unknown): Record<string, string> {
  const r: Record<string, string> = {};
  if (e instanceof ApiError) {
    for (const x of e.errores as ErrorCampo[]) if (!r[x.campo]) r[x.campo] = x.mensaje;
  }
  return r;
}

/** Mensaje general + lista de errores por campo que no tienen un control visible. */
export function ErrorFormulario({ error, camposVisibles = [] }: { error: unknown; camposVisibles?: string[] }) {
  if (!error) return null;
  const sueltos = error instanceof ApiError ? error.errores.filter((x) => !camposVisibles.includes(x.campo)) : [];
  return (
    <div className="aviso aviso-error" role="alert">
      <div>
        <strong>{error instanceof Error ? error.message : 'Ocurrió un error.'}</strong>
        {sueltos.length > 0 && (
          <ul>
            {sueltos.map((x, i) => (
              <li key={i}>
                {x.campo ? `${x.campo}: ` : ''}
                {x.mensaje}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <p className="estado-carga" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      {texto}
    </p>
  );
}

export function ErrorMsg({ error, reintentar }: { error: unknown; reintentar?: () => void }) {
  const texto = error instanceof Error ? error.message : String(error ?? 'Ocurrió un error.');
  return (
    <div className="aviso aviso-error" role="alert">
      <span>{texto}</span>
      {reintentar && (
        <button type="button" className="btn btn-sec btn-sm" onClick={reintentar}>
          Reintentar
        </button>
      )}
    </div>
  );
}

export function Vacio({ children }: { children: ReactNode }) {
  return <p className="vacio">{children}</p>;
}

export type Tono = 'ok' | 'alerta' | 'peligro' | 'info' | 'neutro' | 'teal';
export function Badge({ tono, children }: { tono: Tono; children: ReactNode }) {
  return <span className={`badge badge-${tono}`}>{children}</span>;
}

export function Avatar({ texto, grande }: { texto: string; grande?: boolean }) {
  return (
    <span className={grande ? 'avatar avatar-lg' : 'avatar'} aria-hidden="true">
      {texto}
    </span>
  );
}

export function Logo({ variante }: { variante: 'sidebar' | 'login' }) {
  return (
    <div className={`logo-${variante}`}>
      <LogoAvenix ancho={variante === 'login' ? 190 : 128} />
    </div>
  );
}

/** Diálogo de confirmación con <dialog> nativo (foco atrapado y Escape incluidos). */
export function Confirmar(props: {
  abierto: boolean;
  titulo: string;
  children?: ReactNode;
  textoConfirmar: string;
  peligro?: boolean;
  ocupado?: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.abierto && !d.open) d.showModal();
    if (!props.abierto && d.open) d.close();
  }, [props.abierto]);
  return (
    <dialog
      ref={ref}
      className="dialogo"
      aria-labelledby={tituloId}
      onCancel={(e) => {
        e.preventDefault();
        if (!props.ocupado) props.onCancelar();
      }}
    >
      <h2 id={tituloId}>{props.titulo}</h2>
      {props.children && <div className="dialogo-cuerpo">{props.children}</div>}
      <div className="acciones">
        <button type="button" className={props.peligro ? 'btn btn-peligro' : 'btn'} onClick={props.onConfirmar} disabled={props.ocupado}>
          {props.ocupado ? 'Procesando…' : props.textoConfirmar}
        </button>
        <button type="button" className="btn btn-sec" onClick={props.onCancelar} disabled={props.ocupado}>
          Cancelar
        </button>
      </div>
    </dialog>
  );
}

/** Panel lateral (detalle). Cierra con Escape o con el botón; devuelve el foco al abrir. */
export function PanelLateral({ titulo, etiqueta, onCerrar, children }: { titulo: string; etiqueta?: string; onCerrar: () => void; children: ReactNode }) {
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const tituloId = useId();
  // Referencia estable: el efecto corre solo al abrir/cerrar, aunque el padre pase una función nueva en cada render.
  const alCerrar = useRef(onCerrar);
  alCerrar.current = onCerrar;
  useEffect(() => {
    const previo = document.activeElement as HTMLElement | null;
    cerrarRef.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      // Si hay un <dialog> modal abierto encima, Escape le corresponde a él.
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) alCerrar.current();
      // Foco atrapado dentro del panel.
      if (e.key === 'Tab' && panelRef.current) {
        const f = panelRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const [primero, ultimo] = [f[0], f[f.length - 1]];
        if (e.shiftKey && document.activeElement === primero) {
          e.preventDefault();
          ultimo.focus();
        } else if (!e.shiftKey && document.activeElement === ultimo) {
          e.preventDefault();
          primero.focus();
        }
      }
    };
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('keydown', tecla);
      previo?.focus?.();
    };
  }, []);
  return (
    <>
      <div className="velo" onClick={() => alCerrar.current()} aria-hidden="true" />
      <aside ref={panelRef} className="panel-lateral" role="dialog" aria-modal="true" aria-labelledby={tituloId}>
        <div className="panel-cabecera">
          <div>
            {etiqueta && <span className="eyebrow">{etiqueta}</span>}
            <h2 id={tituloId}>{titulo}</h2>
          </div>
          <button ref={cerrarRef} type="button" className="btn-icono" onClick={onCerrar} aria-label="Cerrar panel">
            <IconCerrar />
          </button>
        </div>
        <div className="panel-cuerpo">{children}</div>
      </aside>
    </>
  );
}

/** Lista de pares etiqueta/valor. */
export function Datos({ filas }: { filas: [string, ReactNode][] }) {
  return (
    <dl className="datos">
      {filas.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function useDebounce<T>(valor: T, ms = 300): T {
  const [v, setV] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setV(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return v;
}

/** Tarjeta de indicador. Con `a` se vuelve un enlace a la sección correspondiente. */
export function Kpi({ etiqueta, valor, detalle, a, chico }: { etiqueta: string; valor: ReactNode; detalle?: ReactNode; a?: string; chico?: boolean }) {
  const contenido = (
    <>
      <span className="kpi-etiqueta">{etiqueta}</span>
      <span className={chico ? 'kpi-valor kpi-valor-chico' : 'kpi-valor'}>{valor}</span>
      {detalle && <span className="kpi-detalle">{detalle}</span>}
    </>
  );
  return a ? (
    <Link to={a} className="tarjeta kpi kpi-enlace">
      {contenido}
    </Link>
  ) : (
    <div className="tarjeta kpi">{contenido}</div>
  );
}

/** Encabezado de página: título, bajada y acciones. */
export function Encabezado({ titulo, bajada, antes, children }: { titulo: ReactNode; bajada?: ReactNode; antes?: ReactNode; children?: ReactNode }) {
  return (
    <header className="encabezado">
      <div className="encabezado-texto">
        {antes && <span className="encabezado-antes">{antes}</span>}
        <h1>{titulo}</h1>
        {bajada && <p className="bajada">{bajada}</p>}
      </div>
      {children && <div className="encabezado-acciones">{children}</div>}
    </header>
  );
}

/** Aviso de éxito que se anuncia a lectores de pantalla. */
export function Exito({ children, onCerrar }: { children: ReactNode; onCerrar?: () => void }) {
  return (
    <div className="aviso aviso-ok" role="status">
      <span>{children}</span>
      {onCerrar && (
        <button type="button" className="btn-icono" onClick={onCerrar} aria-label="Cerrar aviso">
          <IconCerrar />
        </button>
      )}
    </div>
  );
}
