import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Cargando, ErrorFormulario, ErrorMsg, erroresPorCampo } from '../components/ui';
import { IconCheck, IconEncuestas } from '../components/Icons';
import { fecha, fechaHora } from '../format';
import './encuestas-movil.css';

export interface PreguntaMia {
  id: string;
  orden: number;
  texto: string;
  tipo: 'escala' | 'opcion' | 'texto';
  opciones: string[] | null;
  obligatoria: boolean;
}

export interface EncuestaMia {
  id: string;
  titulo: string;
  descripcion: string | null;
  anonima: boolean;
  fecha_cierre: string | null;
  creada_en: string;
  respondida_en: string | null;
  estado: 'pendiente' | 'respondida' | 'cerrada';
  preguntas: PreguntaMia[];
}

export const CLAVE_ENCUESTAS = ['movil', 'encuestas'];
export const useMisEncuestas = () => useQuery({ queryKey: CLAVE_ENCUESTAS, queryFn: () => api<EncuestaMia[]>('/encuestas') });

const ESCALA = ['Muy mal', 'Mal', 'Regular', 'Bien', 'Muy bien'];

export function EncuestasMovil() {
  const q = useMisEncuestas();
  const [pestana, setPestana] = useState<'pendientes' | 'respondidas'>('pendientes');
  const [gracias, setGracias] = useState<string | null>(null);

  if (q.isPending) return <Cargando />;
  if (q.isError) return <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />;

  const pendientes = q.data.filter((e) => e.estado === 'pendiente');
  const otras = q.data.filter((e) => e.estado !== 'pendiente');
  const lista = pestana === 'pendientes' ? pendientes : otras;

  return (
    <>
      <div className="m-pestanas" role="tablist" aria-label="Encuestas">
        <button type="button" role="tab" aria-selected={pestana === 'pendientes'} className={pestana === 'pendientes' ? 'activa' : ''} onClick={() => setPestana('pendientes')}>
          Por responder ({pendientes.length})
        </button>
        <button type="button" role="tab" aria-selected={pestana === 'respondidas'} className={pestana === 'respondidas' ? 'activa' : ''} onClick={() => setPestana('respondidas')}>
          Anteriores ({otras.length})
        </button>
      </div>
      {gracias && (
        <div className="aviso aviso-ok" role="status">
          {gracias}
        </div>
      )}
      {lista.length === 0 && (
        <p className="m-vacio m-vacio-grande">{pestana === 'pendientes' ? 'No tienes encuestas por responder. ¡Gracias!' : 'Aún no has respondido encuestas.'}</p>
      )}
      {lista.map((e) => (e.estado === 'pendiente' ? <Responder key={e.id} e={e} onListo={setGracias} /> : <Resumen key={e.id} e={e} />))}
    </>
  );
}

function Cabeza({ e }: { e: EncuestaMia }) {
  return (
    <div className="m-documento-cabeza">
      <span className="m-documento-icono">
        <IconEncuestas />
      </span>
      <div>
        <span className="m-eyebrow">{e.anonima ? 'Anónima' : 'Con tu nombre'}</span>
        <h2>{e.titulo}</h2>
        <span className="m-chico">
          {e.preguntas.length} {e.preguntas.length === 1 ? 'pregunta' : 'preguntas'}
          {e.fecha_cierre && e.estado === 'pendiente' ? ` · Responde antes del ${fecha(e.fecha_cierre)}` : ''}
        </span>
      </div>
    </div>
  );
}

function Resumen({ e }: { e: EncuestaMia }) {
  return (
    <article className="m-tarjeta">
      <Cabeza e={e} />
      {e.estado === 'respondida' && e.respondida_en ? (
        <p className="m-firmado">
          <IconCheck /> Respondida el {fechaHora(e.respondida_en).slice(0, 10)}
        </p>
      ) : (
        <p className="m-chico">Se cerró sin tu respuesta.</p>
      )}
    </article>
  );
}

function Responder({ e, onListo }: { e: EncuestaMia; onListo: (msg: string) => void }) {
  const qc = useQueryClient();
  const [abierta, setAbierta] = useState(false);
  const [valores, setValores] = useState<Record<string, number | string>>({});
  const faltan = e.preguntas.filter((p) => p.obligatoria && (valores[p.id] === undefined || valores[p.id] === '')).length;

  const enviar = useMutation({
    mutationFn: () =>
      api('/encuestas/' + e.id + '/responder', {
        method: 'POST',
        body: {
          respuestas: Object.entries(valores)
            .filter(([, v]) => v !== '' && !(typeof v === 'string' && !v.trim()))
            .map(([preguntaId, valor]) => ({ preguntaId, valor })),
        },
      }),
    onSuccess: () => {
      onListo(`¡Gracias! Recibimos tus respuestas a “${e.titulo}”.`);
      void qc.invalidateQueries({ queryKey: CLAVE_ENCUESTAS });
    },
  });
  const err = erroresPorCampo(enviar.error);

  return (
    <article className="m-tarjeta">
      <Cabeza e={e} />
      {e.descripcion && <p className="m-enc-descripcion">{e.descripcion}</p>}
      {!abierta ? (
        <button type="button" className="m-boton" onClick={() => setAbierta(true)}>
          Responder encuesta
        </button>
      ) : (
        <form
          className="m-enc-form"
          noValidate
          onSubmit={(ev) => {
            ev.preventDefault();
            enviar.mutate();
          }}
        >
          {e.anonima && (
            <p className="m-enc-anonima">
              Tus respuestas son anónimas: se guardan sin tu nombre y RRHH solo ve resultados agrupados.
            </p>
          )}
          {e.preguntas.map((p) => (
            <fieldset key={p.id} className="m-enc-pregunta" aria-describedby={err[p.id] ? `err-${p.id}` : undefined}>
              <legend>
                {p.orden}. {p.texto}
                {!p.obligatoria && <span className="m-chico"> (opcional)</span>}
              </legend>
              {p.tipo === 'escala' && (
                <>
                  <div className="m-enc-escala">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <label key={n} className={valores[p.id] === n ? 'activo' : ''}>
                        <input
                          type="radio"
                          name={p.id}
                          value={n}
                          checked={valores[p.id] === n}
                          onChange={() => setValores({ ...valores, [p.id]: n })}
                          className="sr-only"
                        />
                        <span aria-hidden="true">{n}</span>
                        <span className="sr-only">{`${n}: ${ESCALA[n - 1]}`}</span>
                      </label>
                    ))}
                  </div>
                  <div className="m-enc-escala-pie" aria-hidden="true">
                    <span>{ESCALA[0]}</span>
                    <span>{ESCALA[4]}</span>
                  </div>
                </>
              )}
              {p.tipo === 'opcion' && (
                <div className="m-enc-opciones">
                  {(p.opciones ?? []).map((o) => (
                    <label key={o} className={valores[p.id] === o ? 'm-tipo activo' : 'm-tipo'}>
                      <input type="radio" name={p.id} value={o} checked={valores[p.id] === o} onChange={() => setValores({ ...valores, [p.id]: o })} className="sr-only" />
                      {o}
                    </label>
                  ))}
                </div>
              )}
              {p.tipo === 'texto' && (
                <textarea
                  className="m-enc-texto"
                  rows={3}
                  maxLength={2000}
                  aria-label={p.texto}
                  value={(valores[p.id] as string | undefined) ?? ''}
                  onChange={(ev) => setValores({ ...valores, [p.id]: ev.target.value })}
                />
              )}
              {err[p.id] && (
                <span id={`err-${p.id}`} className="m-texto-error">
                  {err[p.id]}
                </span>
              )}
            </fieldset>
          ))}
          <ErrorFormulario error={enviar.error} camposVisibles={e.preguntas.map((p) => p.id)} />
          <button type="submit" className="m-boton" disabled={enviar.isPending || faltan > 0}>
            {enviar.isPending ? 'Enviando…' : faltan > 0 ? `Faltan ${faltan} ${faltan === 1 ? 'respuesta' : 'respuestas'}` : 'Enviar respuestas'}
          </button>
        </form>
      )}
    </article>
  );
}
