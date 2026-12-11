import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Cargando, ErrorFormulario, ErrorMsg, erroresPorCampo } from '../components/ui';
import { IconCheck, IconDesempeno } from '../components/Icons';
import { fecha, fechaHora, numero } from '../format';
import { CATEGORIA, ESCALA_DESEMPENO, nota, valorIndicador, type Categoria, type TipoIndicador } from '../pages/desempeno-reglas';
import './encuestas-movil.css';
import './desempeno-movil.css';

/** pendiente = falta mi autoevaluación · vencida = pasó el plazo · en_revision = esperando resultado · publicada = falta confirmar. */
export type EstadoEvaluacion = 'pendiente' | 'vencida' | 'en_revision' | 'publicada' | 'conocimiento';

export interface CompetenciaMia {
  id: string;
  orden: number;
  nombre: string;
  descripcion: string | null;
  puntaje_auto: number | null;
  comentario_auto: string | null;
  puntaje_evaluador: number | null;
  comentario_evaluador: string | null;
}

export interface EvaluacionMia {
  id: string;
  titulo: string;
  descripcion: string | null;
  periodo: string | null;
  fecha_limite: string | null;
  creada_en: string;
  autoevaluacion_en: string | null;
  comentario_auto: string | null;
  promedio_auto: number | null;
  publicada_en: string | null;
  conocimiento_en: string | null;
  comentario_evaluador: string | null;
  promedio_evaluador: number | null;
  categoria: Categoria | null;
  evaluador: string | null;
  estado: EstadoEvaluacion;
  competencias: CompetenciaMia[];
  metas: { id: string; orden: number; texto: string; cumplimiento_auto: number | null; cumplimiento_evaluador: number | null }[];
  /** Peso de las competencias en el puntaje final (el resto lo aportan los indicadores). */
  peso_competencias: number;
  puntaje_final: number | null;
  indicadores: {
    id: string; tipo: TipoIndicador; nombre: string; unidad: string | null; peso: number;
    meta: number | null; logro: number | null; cumplimiento: number | null; puntaje: number | null;
  }[];
}

export const CLAVE_DESEMPENO = ['movil', 'desempeno'];
export const useMisEvaluaciones = () => useQuery({ queryKey: CLAVE_DESEMPENO, queryFn: () => api<EvaluacionMia[]>('/desempeno') });
/** Lo que la persona tiene que hacer: autoevaluarse o confirmar que leyó un resultado publicado. */
export const pendientesDesempeno = (lista?: EvaluacionMia[]) => lista?.filter((e) => e.estado === 'pendiente' || e.estado === 'publicada').length ?? 0;

export function DesempenoMovil() {
  const q = useMisEvaluaciones();
  const [pestana, setPestana] = useState<'pendientes' | 'resultados'>('pendientes');
  const [aviso, setAviso] = useState<string | null>(null);

  if (q.isPending) return <Cargando />;
  if (q.isError) return <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />;

  const pendientes = q.data.filter((e) => e.estado === 'pendiente' || e.estado === 'publicada');
  const resultados = q.data.filter((e) => e.estado !== 'pendiente' && e.estado !== 'publicada');
  const lista = pestana === 'pendientes' ? pendientes : resultados;

  return (
    <>
      <div className="m-pestanas" role="tablist" aria-label="Desempeño">
        <button type="button" role="tab" aria-selected={pestana === 'pendientes'} className={pestana === 'pendientes' ? 'activa' : ''} onClick={() => setPestana('pendientes')}>
          Pendientes ({pendientes.length})
        </button>
        <button type="button" role="tab" aria-selected={pestana === 'resultados'} className={pestana === 'resultados' ? 'activa' : ''} onClick={() => setPestana('resultados')}>
          Resultados ({resultados.length})
        </button>
      </div>
      {aviso && (
        <div className="aviso aviso-ok" role="status">
          {aviso}
        </div>
      )}
      {lista.length === 0 && (
        <p className="m-vacio m-vacio-grande">{pestana === 'pendientes' ? 'No tienes evaluaciones pendientes.' : 'Aún no tienes resultados de desempeño.'}</p>
      )}
      {lista.map((e) =>
        e.estado === 'pendiente' ? <Autoevaluar key={e.id} e={e} onListo={setAviso} /> : <Evaluacion key={e.id} e={e} onListo={setAviso} />,
      )}
    </>
  );
}

function Cabeza({ e }: { e: EvaluacionMia }) {
  return (
    <div className="m-documento-cabeza">
      <span className="m-documento-icono">
        <IconDesempeno />
      </span>
      <div>
        <span className="m-eyebrow">{e.periodo ?? 'Evaluación de desempeño'}</span>
        <h2>{e.titulo}</h2>
        <span className="m-chico">
          {e.competencias.length} {e.competencias.length === 1 ? 'competencia' : 'competencias'}
          {e.metas.length ? ` · ${e.metas.length} ${e.metas.length === 1 ? 'meta' : 'metas'}` : ''}
          {e.fecha_limite && (e.estado === 'pendiente' || e.estado === 'vencida') ? ` · Plazo: ${fecha(e.fecha_limite)}` : ''}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Autoevaluación
// ---------------------------------------------------------------------
function Autoevaluar({ e, onListo }: { e: EvaluacionMia; onListo: (msg: string) => void }) {
  const qc = useQueryClient();
  const [abierta, setAbierta] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [puntajes, setPuntajes] = useState<Record<string, number>>({});
  const [comentarios, setComentarios] = useState<Record<string, string>>({});
  const [metas, setMetas] = useState<Record<string, string>>({});
  const [comentario, setComentario] = useState('');

  const faltan =
    e.competencias.filter((k) => puntajes[k.id] === undefined).length +
    e.metas.filter((m) => !metas[m.id] || Number(metas[m.id]) > 100).length;

  const enviar = useMutation({
    mutationFn: () =>
      api('/desempeno/' + e.id + '/autoevaluar', {
        method: 'POST',
        body: {
          puntajes: e.competencias.map((k) => ({
            competenciaId: k.id,
            puntaje: puntajes[k.id],
            ...(comentarios[k.id]?.trim() ? { comentario: comentarios[k.id].trim() } : {}),
          })),
          metas: e.metas.map((m) => ({ metaId: m.id, cumplimiento: Number(metas[m.id]) })),
          ...(comentario.trim() ? { comentario: comentario.trim() } : {}),
        },
      }),
    onSuccess: () => {
      onListo(`¡Listo! Recibimos tu autoevaluación de “${e.titulo}”. Te avisaremos aquí cuando esté tu resultado.`);
      void qc.invalidateQueries({ queryKey: CLAVE_DESEMPENO });
    },
  });
  const err = erroresPorCampo(enviar.error);

  return (
    <article className="m-tarjeta">
      <Cabeza e={e} />
      {e.descripcion && <p className="m-enc-descripcion">{e.descripcion}</p>}
      {!abierta ? (
        <button type="button" className="m-boton" onClick={() => setAbierta(true)}>
          Hacer mi autoevaluación
        </button>
      ) : (
        <form
          className="m-enc-form"
          noValidate
          onSubmit={(ev) => {
            ev.preventDefault();
            setConfirmar(true);
          }}
        >
          <p className="m-enc-anonima">Evalúa con honestidad cómo te fue en cada punto, de 1 (muy por debajo de lo esperado) a 5 (supera lo esperado).</p>
          {e.competencias.map((k) => (
            <fieldset key={k.id} className="m-enc-pregunta m-dsp-competencia" aria-describedby={err[k.id] ? `err-${k.id}` : undefined}>
              <legend>
                {k.orden}. {k.nombre}
                {k.descripcion && <span className="m-dsp-descripcion">{k.descripcion}</span>}
              </legend>
              <div className="m-enc-escala">
                {[1, 2, 3, 4, 5].map((n) => (
                  <label key={n} className={puntajes[k.id] === n ? 'activo' : ''}>
                    <input
                      type="radio"
                      name={`auto-${k.id}`}
                      value={n}
                      checked={puntajes[k.id] === n}
                      onChange={() => setPuntajes({ ...puntajes, [k.id]: n })}
                      className="sr-only"
                    />
                    <span aria-hidden="true">{n}</span>
                    <span className="sr-only">{`${n}: ${ESCALA_DESEMPENO[n - 1]}`}</span>
                  </label>
                ))}
              </div>
              <div className="m-enc-escala-pie" aria-hidden="true">
                <span>Bajo lo esperado</span>
                <span>Supera lo esperado</span>
              </div>
              <textarea
                className="m-dsp-comentario"
                rows={2}
                maxLength={1000}
                placeholder="Comentario (opcional)"
                aria-label={`Comentario sobre ${k.nombre} (opcional)`}
                value={comentarios[k.id] ?? ''}
                onChange={(ev) => setComentarios({ ...comentarios, [k.id]: ev.target.value })}
              />
              {err[k.id] && (
                <span id={`err-${k.id}`} className="m-texto-error">
                  {err[k.id]}
                </span>
              )}
            </fieldset>
          ))}
          {e.metas.length > 0 && <h3 className="m-dsp-subtitulo">Metas: ¿cuánto lograste?</h3>}
          {e.metas.map((m) => (
            <div key={m.id} className="m-enc-pregunta m-dsp-competencia">
              <label htmlFor={`meta-${m.id}`}>
                <strong>
                  {m.orden}. {m.texto}
                </strong>
              </label>
              <span className="m-dsp-porcentaje">
                <input
                  id={`meta-${m.id}`}
                  type="text"
                  inputMode="numeric"
                  maxLength={3}
                  placeholder="0–100"
                  value={metas[m.id] ?? ''}
                  onChange={(ev) => setMetas({ ...metas, [m.id]: ev.target.value.replace(/\D/g, '') })}
                  aria-describedby={err[m.id] || Number(metas[m.id]) > 100 ? `err-${m.id}` : undefined}
                />
                % de cumplimiento
              </span>
              {(err[m.id] || Number(metas[m.id]) > 100) && (
                <span id={`err-${m.id}`} className="m-texto-error">
                  {Number(metas[m.id]) > 100 ? 'Va de 0 a 100' : err[m.id]}
                </span>
              )}
            </div>
          ))}
          <div className="m-enc-pregunta m-dsp-competencia">
            <label htmlFor={`com-${e.id}`}>
              <strong>Comentario general (opcional)</strong>
            </label>
            <textarea
              id={`com-${e.id}`}
              className="m-enc-texto"
              rows={3}
              maxLength={2000}
              placeholder="Logros, dificultades o lo que te gustaría mejorar"
              value={comentario}
              onChange={(ev) => setComentario(ev.target.value)}
            />
          </div>
          <ErrorFormulario error={enviar.error} camposVisibles={[...e.competencias.map((k) => k.id), ...e.metas.map((m) => m.id)]} />
          {confirmar ? (
            <div className="m-enc-confirmar">
              <p className="m-chico">¿Enviar tu autoevaluación? Después no podrás modificarla.</p>
              <button type="button" className="m-boton" disabled={enviar.isPending} onClick={() => enviar.mutate()}>
                {enviar.isPending ? 'Enviando…' : 'Sí, enviar'}
              </button>
              <button type="button" className="m-boton-sec" disabled={enviar.isPending} onClick={() => setConfirmar(false)}>
                Revisar de nuevo
              </button>
            </div>
          ) : (
            <button type="submit" className="m-boton" disabled={faltan > 0}>
              {faltan > 0 ? `Faltan ${faltan} ${faltan === 1 ? 'respuesta' : 'respuestas'}` : 'Enviar autoevaluación'}
            </button>
          )}
        </form>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------
// En revisión, vencida o con resultado publicado
// ---------------------------------------------------------------------
function Evaluacion({ e, onListo }: { e: EvaluacionMia; onListo: (msg: string) => void }) {
  const qc = useQueryClient();
  const [ver, setVer] = useState(e.estado === 'publicada');
  const conocimiento = useMutation({
    mutationFn: () => api(`/desempeno/${e.id}/conocimiento`, { method: 'POST' }),
    onSuccess: () => {
      onListo('Gracias. Quedó registrado que tomaste conocimiento de tu resultado.');
      void qc.invalidateQueries({ queryKey: CLAVE_DESEMPENO });
    },
  });
  const publicada = e.estado === 'publicada' || e.estado === 'conocimiento';

  return (
    <article className="m-tarjeta">
      <Cabeza e={e} />
      {e.estado === 'en_revision' && (
        <p className="m-aviso-suave">
          Enviaste tu autoevaluación{e.autoevaluacion_en ? ` el ${fechaHora(e.autoevaluacion_en).slice(0, 10)}` : ''}. Tu resultado aparecerá aquí cuando esté
          publicado.
        </p>
      )}
      {e.estado === 'vencida' && <p className="m-chico">El plazo de la autoevaluación venció sin tu respuesta. Si necesitas hacerla, habla con RRHH.</p>}

      {publicada && e.categoria && (
        <div className="m-dsp-resultado">
          <span className="m-chico">Resultado</span>
          <span className={`badge badge-${CATEGORIA[e.categoria][1]}`}>{CATEGORIA[e.categoria][0]}</span>
          <div className="m-dsp-promedios">
            <div>
              <span>Tu autoevaluación</span>
              <strong>{nota(e.promedio_auto)}</strong>
            </div>
            <div>
              <span>{e.indicadores.length ? 'Competencias' : 'Evaluación'}</span>
              <strong>{nota(e.promedio_evaluador)}</strong>
            </div>
            {e.indicadores.length > 0 && (
              <div>
                <span>Puntaje final</span>
                <strong>{nota(e.puntaje_final)}</strong>
              </div>
            )}
          </div>
          {e.indicadores.length > 0 && (
            <div className="m-dsp-indicadores">
              <span className="m-chico">
                Cómo se calcula: competencias {e.peso_competencias} %
                {e.indicadores.map((i) => ` · ${i.nombre} ${i.peso} %`).join('')}
              </span>
              {e.indicadores.map((i) => (
                <div key={i.id} className="m-dsp-indicador">
                  <strong>{i.nombre}</strong>
                  <span className="m-chico">
                    {i.meta != null || i.logro != null
                      ? `Logro ${valorIndicador(i.tipo, i.logro, i.unidad)} de ${valorIndicador(i.tipo, i.meta, i.unidad)}`
                      : 'Sin datos'}
                    {i.cumplimiento != null ? ` · ${numero(i.cumplimiento, 1)} % de cumplimiento` : ''}
                  </span>
                  <span className="m-dsp-nota">{nota(i.puntaje)}</span>
                </div>
              ))}
            </div>
          )}
          {e.evaluador && <span className="m-chico">Evaluado por {e.evaluador}</span>}
        </div>
      )}

      {publicada && (ver ? <Detalle e={e} /> : (
        <button type="button" className="m-boton-sec" onClick={() => setVer(true)}>
          Ver detalle
        </button>
      ))}

      {e.estado === 'publicada' && (
        <div className="m-enc-confirmar">
          <p className="m-chico">Al confirmar declaras que leíste tu resultado. No significa que estés de acuerdo con él; si tienes dudas, conversa con tu jefatura o RRHH.</p>
          <button type="button" className="m-boton" disabled={conocimiento.isPending} onClick={() => conocimiento.mutate()}>
            {conocimiento.isPending ? 'Guardando…' : 'Tomé conocimiento'}
          </button>
        </div>
      )}
      {e.estado === 'conocimiento' && e.conocimiento_en && (
        <p className="m-firmado">
          <IconCheck /> Tomaste conocimiento el {fechaHora(e.conocimiento_en).slice(0, 10)}
        </p>
      )}
      {conocimiento.isError && <ErrorMsg error={conocimiento.error} />}
    </article>
  );
}

function Detalle({ e }: { e: EvaluacionMia }) {
  return (
    <>
      <h3 className="m-dsp-subtitulo">Competencias</h3>
      <ul className="m-dsp-lista">
        {e.competencias.map((k) => (
          <li key={k.id} className="m-dsp-item">
            <div className="m-dsp-item-cabeza">
              <strong>{k.nombre}</strong>
              <span className="m-dsp-notas">
                <span className="m-dsp-nota">
                  <strong>{k.puntaje_auto ?? '—'}</strong>Tú
                </span>
                <span className="m-dsp-nota m-dsp-nota-evaluador">
                  <strong>{k.puntaje_evaluador ?? '—'}</strong>Evaluación
                </span>
              </span>
            </div>
            {k.comentario_evaluador && <p className="m-dsp-cita">{k.comentario_evaluador}</p>}
          </li>
        ))}
      </ul>
      {e.metas.length > 0 && (
        <>
          <h3 className="m-dsp-subtitulo">Metas</h3>
          <ul className="m-dsp-lista">
            {e.metas.map((m) => (
              <li key={m.id} className="m-dsp-item">
                <div className="m-dsp-item-cabeza">
                  <span>{m.texto}</span>
                  <span className="m-dsp-notas">
                    <span className="m-dsp-nota">
                      <strong>{m.cumplimiento_auto === null ? '—' : `${numero(m.cumplimiento_auto)} %`}</strong>Tú
                    </span>
                    <span className="m-dsp-nota m-dsp-nota-evaluador">
                      <strong>{m.cumplimiento_evaluador === null ? '—' : `${numero(m.cumplimiento_evaluador)} %`}</strong>Evaluación
                    </span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {e.comentario_evaluador && (
        <>
          <h3 className="m-dsp-subtitulo">Comentario de tu evaluador</h3>
          <p className="m-dsp-cita">{e.comentario_evaluador}</p>
        </>
      )}
      {e.comentario_auto && (
        <>
          <h3 className="m-dsp-subtitulo">Tu comentario</h3>
          <p className="m-dsp-cita">{e.comentario_auto}</p>
        </>
      )}
    </>
  );
}
