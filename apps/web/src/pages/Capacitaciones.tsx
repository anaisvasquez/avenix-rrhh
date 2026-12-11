import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { fecha, fechaHora, numero, plural } from '../format';
import {
  Badge, Campo, Cargando, Encabezado, ErrorFormulario, ErrorMsg, erroresPorCampo, Exito, PanelLateral, Vacio,
} from '../components/ui';
import { ALCANCE, Destinatarios, useDestinatarios, type Alcance } from '../components/Destinatarios';
import { EliminarEnvio } from '../components/EliminarEnvio';
import './encuestas.css';

type Modalidad = 'online' | 'presencial';
type EstadoParticipante = 'pendiente' | 'postulado' | 'lista_espera' | 'inscrito' | 'rechazado' | 'completada';
type Seleccion = 'orden_llegada' | 'rrhh';

interface CapacitacionFila {
  id: string;
  titulo: string;
  descripcion: string | null;
  modalidad: Modalidad;
  enlace: string | null;
  lugar: string | null;
  fecha: string | null;
  duracion_horas: number | null;
  obligatoria: boolean;
  categoria: string | null;
  cupos: number | null;
  seleccion: Seleccion;
  alcance: Alcance;
  nombre_alcance: string | null;
  fecha_limite: string | null;
  creada_en: string;
  total: number;
  inscritos: number;
  completadas: number;
  postulados: number;
  en_espera: number;
}

interface Participante {
  id: string;
  nombres: string;
  apellidos: string;
  email: string;
  rut: string;
  cargo: string | null;
  sucursal: string | null;
  estado: EstadoParticipante;
  postulado_en: string | null;
  inscrito_en: string | null;
  completada_en: string | null;
  nota: number | null;
}

const ESTADO: Record<EstadoParticipante, [string, 'alerta' | 'info' | 'ok']> = {
  pendiente: ['Sin postular', 'alerta'],
  postulado: ['Postuló', 'info'],
  lista_espera: ['Lista de espera', 'alerta'],
  inscrito: ['Inscrito/a', 'info'],
  rechazado: ['No seleccionado/a', 'alerta'],
  completada: ['Completada', 'ok'],
};

export function Capacitaciones() {
  const q = useQuery({ queryKey: ['capacitaciones'], queryFn: () => api<CapacitacionFila[]>('/admin/capacitaciones') });
  const [ver, setVer] = useState<CapacitacionFila | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const qc = useQueryClient();

  return (
    <div className="pagina">
      <Encabezado titulo="Capacitaciones" bajada="Cursos obligatorios y voluntarios; cada persona los ve en su celular y puede inscribirse." />
      {aviso && <Exito onCerrar={() => setAviso(null)}>{aviso}</Exito>}
      <div className="grilla-detalle">
        <section className="tarjeta" aria-labelledby="t-capacitaciones">
          <h2 id="t-capacitaciones">Capacitaciones</h2>
          {q.isPending ? (
            <Cargando />
          ) : q.isError ? (
            <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
          ) : q.data.length === 0 ? (
            <Vacio>Aún no hay capacitaciones. Crea la primera con el formulario.</Vacio>
          ) : (
            <ul className="lista-envios">
              {q.data.map((c) => {
                const pct = c.total ? Math.round((100 * c.completadas) / c.total) : 0;
                return (
                  <li key={c.id} className="envio">
                    <div className="envio-cabecera">
                      <div>
                        <span className="eyebrow">
                          {c.categoria ? `${c.categoria} · ` : ''}
                          {c.modalidad === 'online' ? 'Online' : 'Presencial'} · {c.obligatoria ? 'Obligatoria' : 'Voluntaria'}
                          {c.duracion_horas ? ` · ${numero(c.duracion_horas, 1)} h` : ''}
                        </span>
                        <strong className="destacado">{c.titulo}</strong>
                        <p className="secundario">
                          {c.nombre_alcance ?? ALCANCE[c.alcance]}
                          {c.fecha ? ` · el ${fecha(c.fecha)}` : ''}
                          {c.lugar ? ` · ${c.lugar}` : ''}
                          {c.fecha_limite ? ` · plazo ${fecha(c.fecha_limite)}` : ''}
                        </p>
                      </div>
                      <div className="envio-cifra">
                        <strong>
                          {numero(c.completadas)} / {numero(c.total)}
                        </strong>
                        <span className="secundario">completaron</span>
                      </div>
                    </div>
                    <div
                      className="progreso"
                      role="progressbar"
                      aria-label={`Avance: ${c.titulo}`}
                      aria-valuemin={0}
                      aria-valuemax={c.total}
                      aria-valuenow={c.completadas}
                      aria-valuetext={`${c.completadas} de ${c.total} completaron (${pct} %)`}
                    >
                      <span style={{ width: `${pct}%` }} />
                    </div>
                    <div className="acciones">
                      <button type="button" className="btn btn-sec btn-sm" onClick={() => setVer(c)}>
                        {c.postulados > 0 ? `Revisar postulaciones (${numero(c.postulados)})` : 'Ver participantes'}
                      </button>
                      {!c.obligatoria && (
                        <Badge tono={c.cupos != null && c.inscritos + c.completadas >= c.cupos ? 'alerta' : 'info'}>
                          {c.cupos != null
                            ? `${numero(c.inscritos + c.completadas)} / ${numero(c.cupos)} cupos`
                            : plural(c.inscritos + c.completadas, 'inscrito/a', 'inscritos/as')}
                        </Badge>
                      )}
                      {c.en_espera > 0 && <Badge tono="alerta">{plural(c.en_espera, 'en espera', 'en espera')}</Badge>}
                      {!c.obligatoria && <span className="secundario">{c.seleccion === 'rrhh' ? 'Selección de RRHH' : 'Por orden de llegada'}</span>}
                      <EliminarEnvio
                        ruta={`/admin/capacitaciones/${c.id}/eliminar`}
                        nombre={c.titulo}
                        tipo="capacitación"
                        hechos={
                          c.completadas || (!c.obligatoria && c.inscritos + c.postulados + c.en_espera)
                            ? [
                                c.completadas ? plural(c.completadas, 'persona ya la completó', 'personas ya la completaron') : null,
                                !c.obligatoria && c.inscritos + c.postulados + c.en_espera
                                  ? plural(c.inscritos + c.postulados + c.en_espera, 'persona postuló o se inscribió', 'personas postularon o se inscribieron')
                                  : null,
                              ].filter(Boolean).join(' y ')
                            : null
                        }
                        onEliminado={(msg) => {
                          setAviso(msg);
                          void qc.invalidateQueries({ queryKey: ['capacitaciones'] });
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <NuevaCapacitacion onCreada={setAviso} />
      </div>
      {ver && <PanelParticipantes capacitacion={ver} onCerrar={() => setVer(null)} />}
    </div>
  );
}

function PanelParticipantes({ capacitacion, onCerrar }: { capacitacion: CapacitacionFila; onCerrar: () => void }) {
  const qc = useQueryClient();
  const clave = ['capacitaciones', capacitacion.id, 'participantes'];
  const q = useQuery({ queryKey: clave, queryFn: () => api<Participante[]>(`/admin/capacitaciones/${capacitacion.id}/participantes`) });
  const [filtro, setFiltro] = useState<EstadoParticipante | 'todos'>('todos');
  const refrescar = () => {
    void qc.invalidateQueries({ queryKey: clave });
    void qc.invalidateQueries({ queryKey: ['capacitaciones'], exact: true });
  };
  // Una sola mutación para las acciones sobre una persona (completar, aceptar, rechazar).
  const accion = useMutation({
    mutationFn: ({ empleadoId, tipo }: { empleadoId: string; tipo: 'completar' | 'aceptar' | 'rechazar' }) =>
      api(`/admin/capacitaciones/${capacitacion.id}/participantes/${empleadoId}/${tipo}`, { method: 'POST' }),
    onSuccess: refrescar,
  });
  const [busqueda, setBusqueda] = useState('');
  const plano = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const lista =
    q.data
      ?.filter((p) => filtro === 'todos' || p.estado === filtro)
      .filter((p) => !busqueda.trim() || plano(`${p.nombres} ${p.apellidos} ${p.rut}`).includes(plano(busqueda.trim()))) ?? [];
  const ocupados = q.data?.filter((p) => p.estado === 'inscrito' || p.estado === 'completada').length ?? 0;
  const filtros: (EstadoParticipante | 'todos')[] = capacitacion.obligatoria
    ? ['todos', 'inscrito', 'completada']
    : ['todos', 'postulado', 'lista_espera', 'inscrito', 'completada', 'rechazado', 'pendiente'];

  return (
    <PanelLateral titulo="Participantes" etiqueta={capacitacion.titulo} onCerrar={onCerrar}>
      {q.isPending ? (
        <Cargando />
      ) : q.isError ? (
        <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
      ) : (
        <div className="pila">
          {!capacitacion.obligatoria && (
            <p className="secundario">
              {capacitacion.cupos != null ? `Cupos ocupados: ${numero(ocupados)} de ${numero(capacitacion.cupos)}` : `${numero(ocupados)} inscritos (sin límite de cupos)`}
              {' · '}
              {capacitacion.seleccion === 'rrhh' ? 'Tú eliges a quién aceptar.' : 'Por orden de llegada; al liberarse un cupo entra el primero en lista de espera.'}
            </p>
          )}
          <div className="filtro-firma" role="group" aria-label="Filtrar por estado">
            {filtros.map((f) => (
              <button key={f} type="button" className={filtro === f ? 'chip activo' : 'chip'} aria-pressed={filtro === f} onClick={() => setFiltro(f)}>
                {f === 'todos' ? 'Todos' : ESTADO[f][0]} <span>{numero(q.data.filter((p) => f === 'todos' || p.estado === f).length)}</span>
              </button>
            ))}
          </div>
          <div className="buscador buscador-bloque">
            <label htmlFor="buscar-participantes" className="sr-only">
              Buscar por nombre o RUT
            </label>
            <input id="buscar-participantes" type="search" placeholder="Buscar por nombre o RUT" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
          </div>
          {accion.isError && <ErrorMsg error={accion.error} />}
          {lista.length === 0 ? (
            <Vacio>No hay personas en este estado.</Vacio>
          ) : (
            <ul className="lista-personas">
              {lista.map((p) => (
                <li key={p.id}>
                  <div>
                    <strong>
                      {p.nombres} {p.apellidos}
                    </strong>
                    <span className="secundario">
                      {p.rut}
                      {p.cargo ? ` · ${p.cargo}` : ''}
                      {p.postulado_en && p.estado !== 'pendiente' ? ` · postuló el ${fechaHora(p.postulado_en).slice(0, 10)}` : ''}
                      {p.completada_en ? ` · completó el ${fechaHora(p.completada_en).slice(0, 10)}` : ''}
                    </span>
                  </div>
                  <div className="enc-participante-lado">
                    <Badge tono={ESTADO[p.estado][1]}>{ESTADO[p.estado][0]}</Badge>
                    {(p.estado === 'postulado' || p.estado === 'lista_espera' || p.estado === 'rechazado') && (
                      <button type="button" className="btn btn-sm" disabled={accion.isPending} onClick={() => accion.mutate({ empleadoId: p.id, tipo: 'aceptar' })}>
                        Aceptar
                      </button>
                    )}
                    {!capacitacion.obligatoria && (p.estado === 'postulado' || p.estado === 'lista_espera' || p.estado === 'inscrito') && (
                      <button type="button" className="btn btn-sec btn-sm" disabled={accion.isPending} onClick={() => accion.mutate({ empleadoId: p.id, tipo: 'rechazar' })}>
                        {p.estado === 'inscrito' ? 'Quitar' : 'Rechazar'}
                      </button>
                    )}
                    {(p.estado === 'inscrito' || p.estado === 'completada') && (
                      <NotaCurso capacitacionId={capacitacion.id} p={p} onListo={refrescar} />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </PanelLateral>
  );
}

/**
 * Nota del curso (1,0 a 7,0). En una persona inscrita se puede marcar completada con o sin nota;
 * en una que ya completó, se registra o corrige la nota. Cuenta para el indicador "Calificación en capacitaciones" de Desempeño.
 */
function NotaCurso({ capacitacionId, p, onListo }: { capacitacionId: string; p: Participante; onListo: () => void }) {
  const [texto, setTexto] = useState(p.nota != null ? String(p.nota).replace('.', ',') : '');
  const valor = texto.trim() ? Number(texto.replace(',', '.')) : null;
  const invalida = valor !== null && (!Number.isFinite(valor) || valor < 1 || valor > 7);
  const guardar = useMutation({
    mutationFn: () =>
      api(`/admin/capacitaciones/${capacitacionId}/participantes/${p.id}/${p.estado === 'inscrito' ? 'completar' : 'nota'}`, {
        method: 'POST',
        body: { nota: valor === null ? null : Math.round(valor * 10) / 10 },
      }),
    onSuccess: onListo,
  });
  const sinCambios = p.estado === 'completada' && (valor ?? null) === (p.nota ?? null);
  return (
    <span className="nota-curso">
      <label className="sr-only" htmlFor={`nota-${p.id}`}>Nota de {p.nombres} {p.apellidos}</label>
      <input
        id={`nota-${p.id}`}
        type="text"
        inputMode="decimal"
        maxLength={3}
        placeholder="Nota"
        value={texto}
        aria-invalid={invalida || undefined}
        title="Nota de 1,0 a 7,0 (opcional)"
        onChange={(e) => setTexto(e.target.value.replace(/[^\d,.]/g, ''))}
      />
      <button type="button" className="btn btn-sec btn-sm" disabled={invalida || guardar.isPending || sinCambios} onClick={() => guardar.mutate()}>
        {p.estado === 'inscrito' ? 'Marcar completada' : 'Guardar nota'}
      </button>
      {invalida && <span className="campo-msg-error">De 1,0 a 7,0</span>}
      {guardar.isError && <span className="campo-msg-error">{(guardar.error as Error).message}</span>}
    </span>
  );
}

// ---------------------------------------------------------------------
// Nueva capacitación
// ---------------------------------------------------------------------
function NuevaCapacitacion({ onCreada }: { onCreada: (msg: string) => void }) {
  const qc = useQueryClient();
  const d = useDestinatarios();
  const [titulo, setTitulo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [modalidad, setModalidad] = useState<Modalidad>('online');
  const [enlace, setEnlace] = useState('');
  const [lugar, setLugar] = useState('');
  const [fechaCurso, setFechaCurso] = useState('');
  const [duracion, setDuracion] = useState('');
  const [obligatoria, setObligatoria] = useState(false);
  const [fechaLimite, setFechaLimite] = useState('');
  const [categoria, setCategoria] = useState('');
  const [cupos, setCupos] = useState('');
  const [seleccion, setSeleccion] = useState<Seleccion>('orden_llegada');

  const crear = useMutation({
    mutationFn: () => {
      // Acepta "1,5" o "1.5" horas.
      const horas = duracion.trim() ? Number(duracion.trim().replace(',', '.')) : undefined;
      if (horas !== undefined && !Number.isFinite(horas)) throw new Error('La duración debe ser un número de horas, por ejemplo 1,5.');
      const nCupos = !obligatoria && cupos.trim() ? Number(cupos.trim()) : undefined;
      if (nCupos !== undefined && (!Number.isInteger(nCupos) || nCupos <= 0)) throw new Error('Los cupos deben ser un número entero mayor que cero.');
      return api<{ id: string; participantes: number }>('/admin/capacitaciones', {
        method: 'POST',
        body: {
          titulo: titulo.trim(),
          ...(descripcion.trim() ? { descripcion: descripcion.trim() } : {}),
          modalidad,
          ...(modalidad === 'online' && enlace.trim() ? { enlace: enlace.trim() } : {}),
          ...(modalidad === 'presencial' && lugar.trim() ? { lugar: lugar.trim() } : {}),
          ...(fechaCurso ? { fecha: fechaCurso } : {}),
          ...(horas !== undefined ? { duracionHoras: horas } : {}),
          obligatoria,
          ...(categoria.trim() ? { categoria: categoria.trim() } : {}),
          ...(nCupos !== undefined ? { cupos: nCupos } : {}),
          seleccion,
          ...d.cuerpo(),
          ...(fechaLimite ? { fechaLimite } : {}),
        },
      });
    },
    onSuccess: (r) => {
      onCreada(
        `“${titulo.trim()}” enviada a ${plural(r.participantes, 'persona', 'personas')}${obligatoria ? ', inscritas automáticamente por ser obligatoria' : '; ya pueden postular desde su celular'}.`,
      );
      void qc.invalidateQueries({ queryKey: ['capacitaciones'] });
      d.limpiar();
      setTitulo('');
      setDescripcion('');
      setEnlace('');
      setLugar('');
      setFechaCurso('');
      setDuracion('');
      setFechaLimite('');
      setCategoria('');
      setCupos('');
    },
  });
  const err = erroresPorCampo(crear.error);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    crear.mutate();
  };

  return (
    <section className="tarjeta" aria-labelledby="t-nueva-capacitacion">
      <h2 id="t-nueva-capacitacion">Nueva capacitación</h2>
      <form onSubmit={submit} noValidate className="pila">
        <ErrorFormulario
          error={crear.error}
          camposVisibles={['titulo', 'descripcion', 'enlace', 'lugar', 'fecha', 'duracionHoras', 'valorAlcance', 'fechaLimite']}
        />
        <Campo etiqueta="Título" error={err.titulo}>
          <input type="text" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ej.: Prevención de riesgos en bodega" maxLength={150} />
        </Campo>
        <Campo etiqueta="Descripción (opcional)" error={err.descripcion}>
          <textarea rows={3} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={2000} />
        </Campo>
        <Campo etiqueta="Categoría (opcional)" error={err.categoria} ayuda="Ej.: Seguridad, Habilidades digitales, Idiomas, Liderazgo">
          <input type="text" value={categoria} onChange={(e) => setCategoria(e.target.value)} maxLength={60} list="categorias-curso" />
        </Campo>
        <datalist id="categorias-curso">
          {['Seguridad y salud', 'Cumplimiento legal', 'Habilidades digitales', 'Idiomas', 'Liderazgo', 'Atención al cliente'].map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <fieldset className="grupo">
          <legend>Modalidad</legend>
          <div className="opciones-2">
            {(['online', 'presencial'] as const).map((m) => (
              <label key={m} className="opcion">
                <input type="radio" name="modalidad" value={m} checked={modalidad === m} onChange={() => setModalidad(m)} />
                <span>{m === 'online' ? 'Online' : 'Presencial'}</span>
              </label>
            ))}
          </div>
          {modalidad === 'online' ? (
            <Campo etiqueta="Enlace al curso" error={err.enlace}>
              <input type="url" placeholder="https://" value={enlace} onChange={(e) => setEnlace(e.target.value)} />
            </Campo>
          ) : (
            <Campo etiqueta="Lugar" error={err.lugar}>
              <input type="text" value={lugar} onChange={(e) => setLugar(e.target.value)} placeholder="Ej.: Sala de reuniones, Casa Matriz" maxLength={200} />
            </Campo>
          )}
        </fieldset>
        <div className="grilla-2">
          <Campo etiqueta="Fecha (opcional)" error={err.fecha}>
            <input type="date" value={fechaCurso} onChange={(e) => setFechaCurso(e.target.value)} />
          </Campo>
          <Campo etiqueta="Duración en horas (opcional)" error={err.duracionHoras}>
            <input type="text" inputMode="decimal" value={duracion} onChange={(e) => setDuracion(e.target.value)} placeholder="Ej.: 1,5" />
          </Campo>
        </div>
        <fieldset className="grupo">
          <legend>Tipo de curso</legend>
          <div className="opciones-2">
            <label className="opcion">
              <input type="radio" name="tipo-curso" checked={obligatoria} onChange={() => setObligatoria(true)} />
              <span>Obligatorio</span>
            </label>
            <label className="opcion">
              <input type="radio" name="tipo-curso" checked={!obligatoria} onChange={() => setObligatoria(false)} />
              <span>Voluntario (postulan)</span>
            </label>
          </div>
          {obligatoria ? (
            <p className="campo-ayuda">Todas las personas elegidas quedan inscritas automáticamente.</p>
          ) : (
            <>
              <Campo etiqueta="Cupos (opcional)" error={err.cupos} ayuda="Déjalo vacío si no hay límite de participantes.">
                <input type="text" inputMode="numeric" value={cupos} onChange={(e) => setCupos(e.target.value.replace(/\D/g, ''))} placeholder="Ej.: 20" />
              </Campo>
              <div className="opciones-2" role="radiogroup" aria-label="Cómo se asignan los cupos">
                <label className="opcion">
                  <input type="radio" name="seleccion" checked={seleccion === 'orden_llegada'} onChange={() => setSeleccion('orden_llegada')} />
                  <span>Por orden de llegada</span>
                </label>
                <label className="opcion">
                  <input type="radio" name="seleccion" checked={seleccion === 'rrhh'} onChange={() => setSeleccion('rrhh')} />
                  <span>RRHH selecciona</span>
                </label>
              </div>
              <p className="campo-ayuda">
                {seleccion === 'orden_llegada'
                  ? 'Se inscribe quien postula mientras haya cupos; luego quedan en lista de espera y entran si alguien se retira.'
                  : 'Las postulaciones llegan al panel y tú aceptas o rechazas a cada persona, hasta completar los cupos.'}
              </p>
            </>
          )}
        </fieldset>
        <Destinatarios d={d} error={err.valorAlcance} verbo={obligatoria ? 'Se asignará a' : 'Se invitará a'} />
        <Campo etiqueta="Plazo para completarla (opcional)" error={err.fechaLimite}>
          <input type="date" value={fechaLimite} onChange={(e) => setFechaLimite(e.target.value)} />
        </Campo>
        <button type="submit" className="btn btn-grande" disabled={crear.isPending}>
          {crear.isPending ? 'Enviando…' : obligatoria ? 'Asignar capacitación' : 'Enviar invitación'}
        </button>
      </form>
    </section>
  );
}
