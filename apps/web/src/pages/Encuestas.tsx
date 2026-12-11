import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { fecha, fechaHora, hoyChile, numero, plural } from '../format';
import {
  Badge, Campo, Cargando, Confirmar, Encabezado, ErrorFormulario, ErrorMsg, erroresPorCampo, Exito, PanelLateral, Vacio,
} from '../components/ui';
import { ALCANCE, Destinatarios, useDestinatarios, type Alcance } from '../components/Destinatarios';
import { EliminarEnvio } from '../components/EliminarEnvio';
import './encuestas.css';

type TipoPregunta = 'escala' | 'opcion' | 'texto';

interface EncuestaFila {
  id: string;
  titulo: string;
  descripcion: string | null;
  anonima: boolean;
  alcance: Alcance;
  nombre_alcance: string | null;
  fecha_cierre: string | null;
  creada_en: string;
  estado: 'abierta' | 'cerrada';
  preguntas: number;
  total: number;
  respondidas: number;
}

interface PreguntaResultado {
  id: string;
  orden: number;
  texto: string;
  tipo: TipoPregunta;
  opciones: string[] | null;
  respuestas: number;
  promedio?: number | null;
  distribucion?: { valor: number; n: number }[];
  conteo?: { opcion: string; n: number }[];
  textos?: string[];
}

interface Resultados {
  id: string;
  titulo: string;
  anonima: boolean;
  estado: 'abierta' | 'cerrada';
  total: number;
  respondidas: number;
  oculto: boolean;
  minimo: number;
  preguntas: PreguntaResultado[];
}

const TIPO: Record<TipoPregunta, string> = { escala: 'Escala de 1 a 5', opcion: 'Alternativas', texto: 'Respuesta libre' };

export function Encuestas() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['encuestas'], queryFn: () => api<EncuestaFila[]>('/admin/encuestas') });
  const [ver, setVer] = useState<EncuestaFila | null>(null);
  const [cerrar, setCerrar] = useState<EncuestaFila | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const cerrarMut = useMutation({
    mutationFn: (id: string) => api(`/admin/encuestas/${id}/cerrar`, { method: 'POST' }),
    onSuccess: () => {
      setAviso(`Encuesta “${cerrar?.titulo}” cerrada. Ya no recibirá respuestas.`);
      setCerrar(null);
      void qc.invalidateQueries({ queryKey: ['encuestas'] });
    },
  });

  return (
    <div className="pagina">
      <Encabezado titulo="Encuestas" bajada="Clima laboral y consultas internas. Las anónimas no guardan quién respondió qué." />
      {aviso && <Exito onCerrar={() => setAviso(null)}>{aviso}</Exito>}
      <div className="grilla-detalle">
        <section className="tarjeta" aria-labelledby="t-encuestas">
          <h2 id="t-encuestas">Encuestas enviadas</h2>
          {q.isPending ? (
            <Cargando />
          ) : q.isError ? (
            <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
          ) : q.data.length === 0 ? (
            <Vacio>Aún no hay encuestas. Crea la primera con el formulario.</Vacio>
          ) : (
            <ul className="lista-envios">
              {q.data.map((e) => {
                const pct = e.total ? Math.round((100 * e.respondidas) / e.total) : 0;
                return (
                  <li key={e.id} className="envio">
                    <div className="envio-cabecera">
                      <div>
                        <span className="eyebrow">{e.anonima ? 'Anónima' : 'Con nombre'} · {plural(e.preguntas, 'pregunta', 'preguntas')}</span>
                        <strong className="destacado">{e.titulo}</strong>
                        <p className="secundario">
                          {e.nombre_alcance ?? ALCANCE[e.alcance]} · enviada el {fechaHora(e.creada_en).slice(0, 10)}
                          {e.fecha_cierre ? ` · cierra el ${fecha(e.fecha_cierre)}` : ''}
                        </p>
                      </div>
                      <div className="envio-cifra">
                        <strong>
                          {numero(e.respondidas)} / {numero(e.total)}
                        </strong>
                        <span className="secundario">respondieron</span>
                      </div>
                    </div>
                    <div
                      className="progreso"
                      role="progressbar"
                      aria-label={`Avance de respuestas: ${e.titulo}`}
                      aria-valuemin={0}
                      aria-valuemax={e.total}
                      aria-valuenow={e.respondidas}
                      aria-valuetext={`${e.respondidas} de ${e.total} respondieron (${pct} %)`}
                    >
                      <span style={{ width: `${pct}%` }} />
                    </div>
                    <div className="acciones">
                      <button type="button" className="btn btn-sec btn-sm" onClick={() => setVer(e)}>
                        Ver resultados
                      </button>
                      {e.estado === 'abierta' ? (
                        <button type="button" className="btn btn-sec btn-sm" onClick={() => setCerrar(e)}>
                          Cerrar encuesta
                        </button>
                      ) : (
                        <Badge tono="neutro">Cerrada</Badge>
                      )}
                      <EliminarEnvio
                        ruta={`/admin/encuestas/${e.id}/eliminar`}
                        nombre={e.titulo}
                        tipo="encuesta"
                        hechos={e.respondidas ? plural(e.respondidas, 'persona ya respondió', 'personas ya respondieron') : null}
                        onEliminado={(msg) => {
                          setAviso(msg);
                          void qc.invalidateQueries({ queryKey: ['encuestas'] });
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <NuevaEncuesta onCreada={setAviso} />
      </div>
      {ver && <PanelResultados encuesta={ver} onCerrar={() => setVer(null)} />}
      <Confirmar
        abierto={!!cerrar}
        titulo="¿Cerrar la encuesta?"
        textoConfirmar="Cerrar encuesta"
        ocupado={cerrarMut.isPending}
        onConfirmar={() => cerrar && cerrarMut.mutate(cerrar.id)}
        onCancelar={() => setCerrar(null)}
      >
        <p>Quienes no hayan respondido ya no podrán hacerlo. Los resultados se mantienen.</p>
        {cerrarMut.isError && <ErrorMsg error={cerrarMut.error} />}
      </Confirmar>
    </div>
  );
}

// ---------------------------------------------------------------------
// Resultados
// ---------------------------------------------------------------------
function PanelResultados({ encuesta, onCerrar }: { encuesta: EncuestaFila; onCerrar: () => void }) {
  const q = useQuery({ queryKey: ['encuestas', encuesta.id, 'resultados'], queryFn: () => api<Resultados>(`/admin/encuestas/${encuesta.id}/resultados`) });
  return (
    <PanelLateral titulo="Resultados" etiqueta={encuesta.titulo} onCerrar={onCerrar}>
      {q.isPending ? (
        <Cargando />
      ) : q.isError ? (
        <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
      ) : (
        <div className="pila">
          <p className="secundario">
            {plural(q.data.respondidas, 'respuesta', 'respuestas')} de {plural(q.data.total, 'destinatario', 'destinatarios')}
            {q.data.anonima ? ' · anónima: no se muestra quién respondió' : ''}
          </p>
          {q.data.oculto ? (
            <p className="nota">
              Por anonimato, los resultados se muestran cuando haya al menos {q.data.minimo} respuestas. Con menos se podría adivinar quién respondió.
            </p>
          ) : (
            <ol className="enc-resultados">
              {q.data.preguntas.map((p) => (
                <li key={p.id} className="enc-resultado">
                  <span className="eyebrow">
                    {p.orden}. {TIPO[p.tipo]} · {plural(p.respuestas, 'respuesta', 'respuestas')}
                  </span>
                  <strong>{p.texto}</strong>
                  {p.tipo === 'escala' && p.distribucion && (
                    <>
                      <p className="enc-promedio">
                        Promedio <strong>{p.promedio === null || p.promedio === undefined ? '—' : numero(p.promedio, 1)}</strong> de 5
                      </p>
                      <Barras filas={p.distribucion.map((d) => [String(d.valor), d.n])} total={p.respuestas} />
                    </>
                  )}
                  {p.tipo === 'opcion' && p.conteo && <Barras filas={p.conteo.map((c) => [c.opcion, c.n])} total={p.respuestas} />}
                  {p.tipo === 'texto' &&
                    (p.textos && p.textos.length ? (
                      <ul className="enc-textos">
                        {p.textos.map((t, i) => (
                          <li key={i}>{t}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="secundario">Sin comentarios.</p>
                    ))}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </PanelLateral>
  );
}

function Barras({ filas, total }: { filas: [string, number][]; total: number }) {
  return (
    <ul className="barras enc-barras">
      {filas.map(([etiqueta, n]) => {
        const pct = total ? Math.round((100 * n) / total) : 0;
        return (
          <li key={etiqueta} className="barra">
            <span className="barra-etiqueta">{etiqueta}</span>
            <span className="barra-pista" aria-hidden="true">
              <span className="barra-relleno" style={{ width: `${pct}%` }} />
            </span>
            <span className="barra-valor">
              {numero(n)}
              <span className="sr-only"> ({pct} %)</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------
// Nueva encuesta
// ---------------------------------------------------------------------
interface PreguntaForm {
  clave: number;
  texto: string;
  tipo: TipoPregunta;
  opciones: string;
  obligatoria: boolean;
}

let siguiente = 1;
const nueva = (texto = '', tipo: TipoPregunta = 'escala'): PreguntaForm => ({ clave: siguiente++, texto, tipo, opciones: '', obligatoria: tipo !== 'texto' });

/** Preguntas de partida para la encuesta de clima, editables. */
const CLIMA = (): PreguntaForm[] => [
  nueva('¿Qué tan satisfecho/a estás con tu trabajo esta semana?'),
  nueva('¿Sientes que tu jefatura te apoya cuando lo necesitas?'),
  nueva('¿Cómo evalúas la comunicación dentro de tu equipo?'),
  nueva('¿Hay algo que quieras contarnos?', 'texto'),
];

function NuevaEncuesta({ onCreada }: { onCreada: (msg: string) => void }) {
  const qc = useQueryClient();
  const d = useDestinatarios();
  const [titulo, setTitulo] = useState('Clima laboral semanal');
  const [descripcion, setDescripcion] = useState('');
  const [anonima, setAnonima] = useState(true);
  const [fechaCierre, setFechaCierre] = useState(hoyChile(7));
  const [preguntas, setPreguntas] = useState<PreguntaForm[]>(CLIMA);

  const cambiar = (clave: number, cambios: Partial<PreguntaForm>) => setPreguntas((ps) => ps.map((p) => (p.clave === clave ? { ...p, ...cambios } : p)));
  const mover = (i: number, delta: number) =>
    setPreguntas((ps) => {
      const r = [...ps];
      const [p] = r.splice(i, 1);
      r.splice(i + delta, 0, p);
      return r;
    });

  const crear = useMutation({
    mutationFn: () =>
      api<{ id: string; destinatarios: number }>('/admin/encuestas', {
        method: 'POST',
        body: {
          titulo: titulo.trim(),
          ...(descripcion.trim() ? { descripcion: descripcion.trim() } : {}),
          anonima,
          ...d.cuerpo(),
          ...(fechaCierre ? { fechaCierre } : {}),
          preguntas: preguntas.map((p) => ({
            texto: p.texto.trim(),
            tipo: p.tipo,
            obligatoria: p.obligatoria,
            ...(p.tipo === 'opcion' ? { opciones: p.opciones.split('\n').map((o) => o.trim()).filter(Boolean) } : {}),
          })),
        },
      }),
    onSuccess: (r) => {
      onCreada(`Encuesta “${titulo.trim()}” enviada a ${plural(r.destinatarios, 'persona', 'personas')}. Ya la ven en su celular.`);
      void qc.invalidateQueries({ queryKey: ['encuestas'] });
      d.limpiar();
      setDescripcion('');
      setPreguntas(CLIMA());
    },
  });
  const err = erroresPorCampo(crear.error);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    crear.mutate();
  };

  return (
    <section className="tarjeta" aria-labelledby="t-nueva-encuesta">
      <h2 id="t-nueva-encuesta">Nueva encuesta</h2>
      <form onSubmit={submit} noValidate className="pila">
        <ErrorFormulario error={crear.error} camposVisibles={['titulo', 'descripcion', 'valorAlcance', 'fechaCierre']} />
        <Campo etiqueta="Título" error={err.titulo}>
          <input type="text" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={150} />
        </Campo>
        <Campo etiqueta="Mensaje para los colaboradores (opcional)" error={err.descripcion}>
          <textarea rows={2} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={1000} />
        </Campo>
        <label className="interruptor">
          <input type="checkbox" checked={anonima} onChange={(e) => setAnonima(e.target.checked)} />
          <span>Anónima (no se guarda quién respondió qué)</span>
        </label>

        <fieldset className="grupo">
          <legend>Preguntas</legend>
          <ol className="enc-preguntas">
            {preguntas.map((p, i) => (
              <li key={p.clave} className="enc-pregunta">
                <div className="enc-pregunta-cabeza">
                  <span className="eyebrow">Pregunta {i + 1}</span>
                  <div className="enc-pregunta-acciones">
                    <button type="button" className="btn-icono" onClick={() => mover(i, -1)} disabled={i === 0} aria-label={`Subir pregunta ${i + 1}`}>
                      ↑
                    </button>
                    <button type="button" className="btn-icono" onClick={() => mover(i, 1)} disabled={i === preguntas.length - 1} aria-label={`Bajar pregunta ${i + 1}`}>
                      ↓
                    </button>
                    <button
                      type="button"
                      className="btn-texto-peligro"
                      onClick={() => setPreguntas((ps) => ps.filter((x) => x.clave !== p.clave))}
                      disabled={preguntas.length === 1}
                    >
                      Quitar
                    </button>
                  </div>
                </div>
                <Campo etiqueta="Texto" error={err[`preguntas.${i}.texto`]}>
                  <input type="text" value={p.texto} onChange={(e) => cambiar(p.clave, { texto: e.target.value })} maxLength={300} />
                </Campo>
                <Campo etiqueta="Tipo de respuesta">
                  <select value={p.tipo} onChange={(e) => cambiar(p.clave, { tipo: e.target.value as TipoPregunta })}>
                    {(Object.keys(TIPO) as TipoPregunta[]).map((t) => (
                      <option key={t} value={t}>
                        {TIPO[t]}
                      </option>
                    ))}
                  </select>
                </Campo>
                {p.tipo === 'opcion' && (
                  <Campo etiqueta="Alternativas" ayuda="Una por línea (mínimo 2)." error={err[`preguntas.${i}.opciones`]}>
                    <textarea rows={3} value={p.opciones} onChange={(e) => cambiar(p.clave, { opciones: e.target.value })} placeholder={'Sí\nNo\nNo sé'} />
                  </Campo>
                )}
                <label className="interruptor">
                  <input type="checkbox" checked={p.obligatoria} onChange={(e) => cambiar(p.clave, { obligatoria: e.target.checked })} />
                  <span>Obligatoria</span>
                </label>
              </li>
            ))}
          </ol>
          <button type="button" className="btn btn-sec" onClick={() => setPreguntas((ps) => [...ps, nueva()])} disabled={preguntas.length >= 30}>
            Agregar pregunta
          </button>
        </fieldset>

        <Destinatarios d={d} error={err.valorAlcance} />
        <Campo etiqueta="Fecha de cierre (opcional)" error={err.fechaCierre} ayuda="Después de esa fecha ya no se puede responder.">
          <input type="date" value={fechaCierre} min={hoyChile()} onChange={(e) => setFechaCierre(e.target.value)} />
        </Campo>
        <button type="submit" className="btn btn-grande" disabled={crear.isPending}>
          {crear.isPending ? 'Enviando…' : 'Enviar encuesta'}
        </button>
      </form>
    </section>
  );
}
