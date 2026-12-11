import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Campo, Cargando, ErrorFormulario, ErrorMsg, erroresPorCampo } from '../components/ui';
import { fechaHora } from '../format';
import './mensajes-movil.css';

export type Categoria = 'consulta' | 'remuneraciones' | 'vacaciones' | 'documentos' | 'asistencia' | 'otro';
export const CATEGORIAS: Record<Categoria, string> = {
  consulta: 'Consulta general',
  remuneraciones: 'Remuneraciones y liquidaciones',
  vacaciones: 'Vacaciones y permisos',
  documentos: 'Documentos y contratos',
  asistencia: 'Asistencia y marcaje',
  otro: 'Otro tema',
};

export interface Hilo {
  id: string;
  asunto: string;
  categoria: Categoria;
  estado: 'abierto' | 'respondido' | 'cerrado';
  sin_leer_empleado: boolean;
  sin_leer_rrhh: boolean;
  creado_en: string;
  actualizado_en: string;
  ultimo_texto: string | null;
  ultimo_de_rrhh: boolean | null;
  cantidad: number;
}
export interface Mensaje {
  id: string;
  texto: string;
  de_rrhh: boolean;
  creado_en: string;
  autor: string;
}
export type Conversacion = Hilo & { mensajes: Mensaje[] };

const CLAVE = ['movil', 'mensajes'];

/** Mensajes a RRHH: cada consulta es una conversación con su asunto; RRHH responde desde el panel. */
export function MensajesMovil() {
  const [abierto, setAbierto] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const q = useQuery({ queryKey: CLAVE, queryFn: () => api<Hilo[]>('/mensajes') });

  if (abierto) return <VerConversacion id={abierto} onVolver={() => setAbierto(null)} />;
  if (nuevo) return <NuevoMensaje onCancelar={() => setNuevo(false)} onEnviado={(id) => { setNuevo(false); setAbierto(id); }} />;
  if (q.isPending) return <Cargando />;
  if (q.isError) return <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />;

  return (
    <>
      <section className="m-tarjeta m-msj-intro">
        <h2>¿Tienes una pregunta para RRHH?</h2>
        <p className="m-chico">Escríbenos sobre tus remuneraciones, vacaciones, documentos o cualquier tema. Te responderemos aquí mismo.</p>
        <button type="button" className="m-boton" onClick={() => setNuevo(true)}>
          Escribir un mensaje
        </button>
      </section>
      {q.data.length === 0 ? (
        <p className="m-vacio">Aún no has enviado mensajes.</p>
      ) : (
        <ul className="m-msj-lista" aria-label="Tus conversaciones">
          {q.data.map((h) => (
            <li key={h.id}>
              <button type="button" className={h.sin_leer_empleado ? 'm-msj-hilo m-msj-nuevo' : 'm-msj-hilo'} onClick={() => setAbierto(h.id)}>
                <span className="m-msj-fila">
                  <strong>{h.asunto}</strong>
                  <span className="m-chico">{fechaHora(h.actualizado_en).slice(0, 10)}</span>
                </span>
                <span className="m-chico m-msj-resumen">
                  {h.ultimo_de_rrhh ? 'RRHH: ' : 'Tú: '}
                  {h.ultimo_texto}
                </span>
                <span className="m-msj-fila">
                  <span className="m-eyebrow">{CATEGORIAS[h.categoria]}</span>
                  {h.sin_leer_empleado ? (
                    <span className="badge badge-info">Respuesta nueva</span>
                  ) : (
                    <span className={h.estado === 'cerrado' ? 'badge' : h.estado === 'respondido' ? 'badge badge-ok' : 'badge badge-alerta'}>
                      {h.estado === 'cerrado' ? 'Cerrado' : h.estado === 'respondido' ? 'Respondido' : 'Esperando respuesta'}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function NuevoMensaje({ onCancelar, onEnviado }: { onCancelar: () => void; onEnviado: (id: string) => void }) {
  const qc = useQueryClient();
  const [asunto, setAsunto] = useState('');
  const [categoria, setCategoria] = useState<Categoria>('consulta');
  const [texto, setTexto] = useState('');
  const enviar = useMutation({
    mutationFn: () => api<Conversacion>('/mensajes', { method: 'POST', body: { asunto: asunto.trim(), categoria, texto: texto.trim() } }),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: CLAVE });
      onEnviado(c.id);
    },
  });
  const err = erroresPorCampo(enviar.error);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    enviar.mutate();
  };

  return (
    <form className="m-tarjeta m-form" onSubmit={submit} noValidate>
      <h2>Nuevo mensaje a RRHH</h2>
      <ErrorFormulario error={enviar.error} camposVisibles={['asunto', 'categoria', 'texto']} />
      <Campo etiqueta="Tema" error={err.categoria}>
        <select value={categoria} onChange={(e) => setCategoria(e.target.value as Categoria)}>
          {(Object.keys(CATEGORIAS) as Categoria[]).map((c) => (
            <option key={c} value={c}>
              {CATEGORIAS[c]}
            </option>
          ))}
        </select>
      </Campo>
      <Campo etiqueta="Asunto" error={err.asunto}>
        <input type="text" value={asunto} onChange={(e) => setAsunto(e.target.value)} placeholder="Ej.: Duda sobre mi liquidación de septiembre" maxLength={120} />
      </Campo>
      <Campo etiqueta="Mensaje" error={err.texto}>
        <textarea rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={4000} />
      </Campo>
      <button type="submit" className="m-boton" disabled={enviar.isPending}>
        {enviar.isPending ? 'Enviando…' : 'Enviar a RRHH'}
      </button>
      <button type="button" className="m-boton-sec" onClick={onCancelar}>
        Cancelar
      </button>
    </form>
  );
}

function VerConversacion({ id, onVolver }: { id: string; onVolver: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: [...CLAVE, id], queryFn: () => api<Conversacion>(`/mensajes/${id}`) });
  const [texto, setTexto] = useState('');
  const fin = useRef<HTMLDivElement>(null);
  const responder = useMutation({
    mutationFn: () => api<Conversacion>(`/mensajes/${id}`, { method: 'POST', body: { texto: texto.trim() } }),
    onSuccess: (c) => {
      setTexto('');
      qc.setQueryData([...CLAVE, id], c);
      void qc.invalidateQueries({ queryKey: CLAVE, exact: true });
    },
  });
  // Al abrirla queda leída: se actualizan la lista y los avisos del inicio.
  useEffect(() => {
    if (q.isSuccess) {
      void qc.invalidateQueries({ queryKey: CLAVE, exact: true });
      void qc.invalidateQueries({ queryKey: ['movil', 'inicio'] });
    }
  }, [q.isSuccess, qc]);
  // Llaves: en navegadores nuevos scrollIntoView devuelve una promesa y React no acepta que el efecto devuelva algo.
  useEffect(() => {
    void fin.current?.scrollIntoView({ block: 'end' });
  }, [q.data?.mensajes.length]);

  if (q.isPending) return <Cargando />;
  if (q.isError) return <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />;
  const c = q.data;

  return (
    <>
      <button type="button" className="m-enlace-boton m-msj-volver" onClick={onVolver}>
        ← Mis mensajes
      </button>
      <section className="m-tarjeta">
        <span className="m-eyebrow">{CATEGORIAS[c.categoria]}</span>
        <h2>{c.asunto}</h2>
        <div className="m-msj-chat" aria-label="Mensajes de la conversación">
          {c.mensajes.map((m) => (
            <div key={m.id} className={m.de_rrhh ? 'm-msj-burbuja m-msj-rrhh' : 'm-msj-burbuja m-msj-mio'}>
              <span className="m-msj-autor">{m.de_rrhh ? `RRHH · ${m.autor}` : 'Tú'}</span>
              <p>{m.texto}</p>
              <span className="m-msj-hora">{fechaHora(m.creado_en)}</span>
            </div>
          ))}
          <div ref={fin} />
        </div>
        {c.estado === 'cerrado' ? (
          <p className="m-aviso-suave">RRHH cerró esta conversación. Si necesitas algo más, escribe un mensaje nuevo.</p>
        ) : (
          <form
            className="m-msj-responder"
            onSubmit={(e) => {
              e.preventDefault();
              if (texto.trim()) responder.mutate();
            }}
          >
            <label htmlFor="m-msj-texto" className="sr-only">
              Escribe tu respuesta
            </label>
            <textarea id="m-msj-texto" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribe tu respuesta…" maxLength={4000} />
            <button type="submit" className="m-boton" disabled={!texto.trim() || responder.isPending}>
              {responder.isPending ? 'Enviando…' : 'Enviar'}
            </button>
            {responder.isError && <ErrorMsg error={responder.error} />}
          </form>
        )}
      </section>
    </>
  );
}
