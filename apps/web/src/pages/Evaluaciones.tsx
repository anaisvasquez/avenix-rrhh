import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../api';
import { fecha, fechaHora, hoyChile, numero, plural } from '../format';
import type { EmpleadoFila } from '../types';
import {
  Badge, Campo, Cargando, Encabezado, ErrorFormulario, ErrorMsg, erroresPorCampo, Exito, useDebounce, Vacio,
} from '../components/ui';
import {
  aNumero, CATEGORIA, categoria, nota, puntajeCumplimiento, TablaCumplimiento, TIPO_INDICADOR, type Categoria, type TipoIndicador,
} from './desempeno-reglas';
import './evaluaciones.css';

type Pestana = 'notas' | 'individual';

/** Evaluaciones: notas de cada integrante por curso y desempeño individual (notas, cursos, asistencia, ventas y competencias). */
export function Evaluaciones() {
  const [pestana, setPestana] = useState<Pestana>('notas');
  const [aviso, setAviso] = useState<string | null>(null);
  return (
    <div className="pagina">
      <Encabezado
        titulo="Evaluaciones"
        bajada="Registra las notas de cada curso y envía a cada persona su desempeño individual, combinando notas, cursos, asistencia, ventas y competencias."
      />
      {aviso && <Exito onCerrar={() => setAviso(null)}>{aviso}</Exito>}
      <div className="filtro-firma eva-pestanas" role="tablist" aria-label="Evaluaciones">
        <button type="button" role="tab" aria-selected={pestana === 'notas'} className={pestana === 'notas' ? 'chip activo' : 'chip'} onClick={() => setPestana('notas')}>
          Notas por curso
        </button>
        <button type="button" role="tab" aria-selected={pestana === 'individual'} className={pestana === 'individual' ? 'chip activo' : 'chip'} onClick={() => setPestana('individual')}>
          Desempeño individual
        </button>
      </div>
      {pestana === 'notas' ? <NotasPorCurso onAviso={setAviso} /> : <DesempenoIndividual onAviso={setAviso} />}
    </div>
  );
}

// ---------------------------------------------------------------------
// Notas por curso
// ---------------------------------------------------------------------
interface CursoFila {
  id: string;
  titulo: string;
  categoria: string | null;
  modalidad: string;
  fecha: string | null;
  obligatoria: boolean;
  participantes: number;
  completadas: number;
  con_nota: number;
  promedio: number | null;
}
interface Integrante {
  id: string;
  nombres: string;
  apellidos: string;
  rut: string;
  cargo: string | null;
  estado: 'inscrito' | 'completada';
  completada_en: string | null;
  nota: number | null;
}

function NotasPorCurso({ onAviso }: { onAviso: (m: string) => void }) {
  const cursos = useQuery({ queryKey: ['evaluaciones', 'cursos'], queryFn: () => api<CursoFila[]>('/admin/evaluaciones/cursos') });
  const [sel, setSel] = useState<string | null>(null);
  return (
    <div className="grilla-detalle eva-grilla-notas">
      <section className="tarjeta" aria-labelledby="t-cursos">
        <h2 id="t-cursos">Cursos</h2>
        {cursos.isPending ? (
          <Cargando />
        ) : cursos.isError ? (
          <ErrorMsg error={cursos.error} reintentar={() => void cursos.refetch()} />
        ) : cursos.data.length === 0 ? (
          <Vacio>Aún no hay cursos. Créalos en Capacitaciones.</Vacio>
        ) : (
          <ul className="eva-cursos">
            {cursos.data.map((c) => (
              <li key={c.id}>
                <button type="button" className={c.id === sel ? 'eva-curso activo' : 'eva-curso'} aria-pressed={c.id === sel} onClick={() => setSel(c.id)}>
                  <span className="eyebrow">{[c.categoria, c.obligatoria ? 'Obligatorio' : 'Voluntario'].filter(Boolean).join(' · ')}</span>
                  <strong>{c.titulo}</strong>
                  <span className="secundario">
                    {plural(c.participantes, 'integrante', 'integrantes')} · {numero(c.completadas)} completaron · {numero(c.con_nota)} con nota
                    {c.promedio != null ? ` · promedio ${nota(c.promedio)}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="tarjeta" aria-labelledby="t-notas">
        {sel ? <TablaNotas cursoId={sel} onAviso={onAviso} /> : (
          <>
            <h2 id="t-notas">Notas</h2>
            <Vacio>Elige un curso para registrar la nota de cada integrante (escala de 1,0 a 7,0).</Vacio>
          </>
        )}
      </section>
    </div>
  );
}

function TablaNotas({ cursoId, onAviso }: { cursoId: string; onAviso: (m: string) => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['evaluaciones', 'curso', cursoId],
    queryFn: () => api<{ titulo: string; fecha: string | null; integrantes: Integrante[] }>(`/admin/evaluaciones/cursos/${cursoId}`),
  });
  // Cambios sin guardar: nota escrita y si se marca "Completó".
  const [cambios, setCambios] = useState<Record<string, { nota?: string; completar?: boolean }>>({});
  const [buscar, setBuscar] = useState('');
  const plano = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const guardar = useMutation({
    mutationFn: () => {
      const notas = Object.entries(cambios).map(([empleadoId, c]) => {
        const p = q.data!.integrantes.find((x) => x.id === empleadoId)!;
        const texto = c.nota ?? (p.nota != null ? String(p.nota) : '');
        const n = texto.trim() ? Number(texto.replace(',', '.')) : null;
        return { empleadoId, nota: n, completar: !!c.completar };
      });
      if (notas.some((n) => n.nota !== null && (!Number.isFinite(n.nota) || n.nota < 1 || n.nota > 7))) throw new Error('Las notas van de 1,0 a 7,0.');
      return api<{ guardadas: number }>(`/admin/evaluaciones/cursos/${cursoId}/notas`, { method: 'PUT', body: { notas } });
    },
    onSuccess: (r) => {
      setCambios({});
      onAviso(`Se guardaron ${plural(r.guardadas, 'nota', 'notas')} de “${q.data?.titulo}”.`);
      void qc.invalidateQueries({ queryKey: ['evaluaciones'] });
      void qc.invalidateQueries({ queryKey: ['capacitaciones'] });
    },
  });
  const err = erroresPorCampo(guardar.error);

  if (q.isPending) return <Cargando />;
  if (q.isError) return <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />;
  const lista = q.data.integrantes.filter((p) => !buscar.trim() || plano(`${p.nombres} ${p.apellidos} ${p.rut}`).includes(plano(buscar.trim())));
  const pendientes = Object.keys(cambios).length;

  return (
    <>
      <h2 id="t-notas">{q.data.titulo}</h2>
      <p className="secundario">
        {q.data.fecha ? `Curso del ${fecha(q.data.fecha)} · ` : ''}Escribe la nota (1,0 a 7,0). Si alguien está inscrito y terminó, marca “Completó” para poder ponerle nota.
      </p>
      <div className="buscador buscador-bloque">
        <label htmlFor="buscar-notas" className="sr-only">Buscar por nombre o RUT</label>
        <input id="buscar-notas" type="search" placeholder="Buscar por nombre o RUT" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
      </div>
      {q.data.integrantes.length === 0 ? (
        <Vacio>Este curso aún no tiene integrantes inscritos.</Vacio>
      ) : (
        <div className="tabla-scroll">
          <table className="tabla eva-tabla">
            <caption className="sr-only">Notas por integrante</caption>
            <thead>
              <tr>
                <th scope="col">Integrante</th>
                <th scope="col">Estado</th>
                <th scope="col">Completó</th>
                <th scope="col" className="num">Nota</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((p) => {
                const c = cambios[p.id] ?? {};
                const completo = p.estado === 'completada' || !!c.completar;
                const texto = c.nota ?? (p.nota != null ? String(p.nota).replace('.', ',') : '');
                const n = texto.trim() ? Number(texto.replace(',', '.')) : null;
                const invalida = n !== null && (!Number.isFinite(n) || n < 1 || n > 7);
                return (
                  <tr key={p.id} className={err[p.id] ? 'fila-error' : undefined}>
                    <td>
                      <strong>{p.nombres} {p.apellidos}</strong>
                      <span className="secundario">{p.rut}{p.cargo ? ` · ${p.cargo}` : ''}</span>
                      {err[p.id] && <span className="campo-msg-error"> {err[p.id]}</span>}
                    </td>
                    <td>{p.estado === 'completada' ? <Badge tono="ok">Completado{p.completada_en ? ` ${fechaHora(p.completada_en).slice(0, 10)}` : ''}</Badge> : <Badge tono="info">Inscrito/a</Badge>}</td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`${p.nombres} ${p.apellidos} completó el curso`}
                        checked={completo}
                        disabled={p.estado === 'completada'}
                        onChange={(e) => setCambios({ ...cambios, [p.id]: { ...c, completar: e.target.checked } })}
                      />
                    </td>
                    <td className="num">
                      <input
                        className="eva-nota"
                        type="text"
                        inputMode="decimal"
                        maxLength={3}
                        placeholder="—"
                        value={texto}
                        disabled={!completo}
                        aria-label={`Nota de ${p.nombres} ${p.apellidos}`}
                        aria-invalid={invalida || undefined}
                        onChange={(e) => setCambios({ ...cambios, [p.id]: { ...c, nota: e.target.value.replace(/[^\d,.]/g, '') } })}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {guardar.isError && <ErrorMsg error={guardar.error} />}
      <div className="acciones">
        <button type="button" className="btn" disabled={!pendientes || guardar.isPending} onClick={() => guardar.mutate()}>
          {guardar.isPending ? 'Guardando…' : pendientes ? `Guardar ${plural(pendientes, 'cambio', 'cambios')}` : 'Sin cambios'}
        </button>
        {pendientes > 0 && (
          <button type="button" className="btn btn-sec" onClick={() => setCambios({})}>
            Descartar
          </button>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------
// Desempeño individual
// ---------------------------------------------------------------------
interface Resumen {
  empleado: { id: string; nombres: string; apellidos: string; rut: string; cargo: string | null; area: string | null };
  cursos: { id: string; titulo: string; categoria: string | null; estado: string; completada_en: string | null; nota: number | null }[];
  cursos_completados: number;
  promedio_notas: number | null;
  asistencia: { laborales: number; presentes: number; puntuales: number; pct_asistencia: number | null; pct_puntualidad: number | null };
  anteriores: { id: string; titulo: string; periodo: string | null; publicada_en: string; puntaje_final: number | null; categoria: Categoria | null }[];
}

interface Ind {
  activo: boolean;
  peso: string;
  meta: string;
  logro: string;
  nombre: string;
  unidad: string;
}
type ClaveInd = 'notas_cursos' | 'capacitaciones' | 'asistencia' | 'puntualidad' | 'ventas' | 'personalizado';
const ORDEN: ClaveInd[] = ['notas_cursos', 'capacitaciones', 'asistencia', 'puntualidad', 'ventas', 'personalizado'];
const INICIAL: Record<ClaveInd, Ind> = {
  notas_cursos: { activo: true, peso: '20', meta: '5,5', logro: '', nombre: TIPO_INDICADOR.notas_cursos, unidad: '' },
  capacitaciones: { activo: false, peso: '10', meta: '2', logro: '', nombre: TIPO_INDICADOR.capacitaciones, unidad: '' },
  asistencia: { activo: true, peso: '20', meta: '95', logro: '', nombre: TIPO_INDICADOR.asistencia, unidad: '' },
  puntualidad: { activo: false, peso: '10', meta: '90', logro: '', nombre: TIPO_INDICADOR.puntualidad, unidad: '' },
  ventas: { activo: false, peso: '20', meta: '', logro: '', nombre: 'Ventas', unidad: '' },
  personalizado: { activo: false, peso: '10', meta: '', logro: '', nombre: '', unidad: '' },
};
const COMPETENCIAS = ['Calidad del trabajo', 'Trabajo en equipo', 'Compromiso'];

function semestre(): [string, string, string] {
  const [y, m] = hoyChile().split('-').map(Number);
  return m <= 6 ? [`${y}-01-01`, `${y}-06-30`, `Primer semestre ${y}`] : [`${y}-07-01`, `${y}-12-31`, `Segundo semestre ${y}`];
}

function DesempenoIndividual({ onAviso }: { onAviso: (m: string) => void }) {
  const qc = useQueryClient();
  const [s0, s1, sPer] = semestre();
  const [persona, setPersona] = useState<EmpleadoFila | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const bq = useDebounce(busqueda.trim(), 300);
  const [desde, setDesde] = useState(s0);
  const [hasta, setHasta] = useState(s1);
  const [periodo, setPeriodo] = useState(sPer);
  const [inds, setInds] = useState<Record<ClaveInd, Ind>>(INICIAL);
  const [comps, setComps] = useState(COMPETENCIAS.map((nombre) => ({ nombre, puntaje: 0, comentario: '' })));
  const [comentario, setComentario] = useState('');

  const resultados = useQuery({
    queryKey: ['empleados', { q: bq, limite: 8 }],
    queryFn: () => api<{ total: number; filas: EmpleadoFila[] }>(`/admin/empleados${qs({ q: bq, limite: 8 })}`),
    enabled: bq.length >= 2 && !persona,
  });
  const resumen = useQuery({
    queryKey: ['evaluaciones', 'persona', persona?.id, desde, hasta],
    queryFn: () => api<Resumen>(`/admin/evaluaciones/personas/${persona!.id}${qs({ desde, hasta })}`),
    enabled: !!persona && !!desde && !!hasta && desde <= hasta,
  });
  const r = resumen.data;

  // Vista previa del cálculo (las mismas reglas que aplica la API al enviar).
  const vista = useMemo(() => {
    const filas = ORDEN.filter((k) => inds[k].activo).map((k) => {
      const i = inds[k];
      const meta = k === 'ventas' || k === 'personalizado' ? aNumero(i.meta) : Number(i.meta.replace(',', '.')) || null;
      const logro = k === 'notas_cursos' ? r?.promedio_notas ?? null
        : k === 'capacitaciones' ? r?.cursos_completados ?? 0
        : k === 'asistencia' ? r?.asistencia.pct_asistencia ?? null
        : k === 'puntualidad' ? r?.asistencia.pct_puntualidad ?? null
        : aNumero(i.logro);
      const ok = meta !== null && !Number.isNaN(meta) && meta > 0 && logro !== null && !Number.isNaN(logro);
      const cumplimiento = ok ? Math.round((1000 * logro!) / meta!) / 10 : null;
      return { k, peso: Number(i.peso) || 0, meta, logro, cumplimiento, puntaje: cumplimiento === null ? null : puntajeCumplimiento(cumplimiento) };
    });
    const pesoInd = filas.reduce((a, f) => a + f.peso, 0);
    const conCompetencias = comps.length > 0;
    const pesoComp = conCompetencias ? 100 - pesoInd : 0;
    const evaluadas = comps.filter((c) => c.puntaje > 0);
    const promComp = evaluadas.length === comps.length && comps.length ? Math.round((10 * evaluadas.reduce((a, c) => a + c.puntaje, 0)) / evaluadas.length) / 10 : null;
    const faltan = [
      ...(conCompetencias && promComp === null ? ['puntaje de cada competencia'] : []),
      ...filas.filter((f) => f.puntaje === null).map((f) => inds[f.k].nombre || TIPO_INDICADOR[f.k as TipoIndicador]),
    ];
    const final = !faltan.length && pesoInd <= 100 && (conCompetencias || pesoInd === 100)
      ? Math.round((pesoComp * (promComp ?? 0) + filas.reduce((a, f) => a + f.peso * f.puntaje!, 0)) / 10) / 10
      : null;
    return { filas, pesoInd, pesoComp, promComp, faltan, final };
  }, [inds, comps, r]);

  const enviar = useMutation({
    mutationFn: (publicar: boolean) => {
      if (!persona) throw new Error('Elige a la persona.');
      const indicadores = vista.filas.map((f) => {
        const i = inds[f.k];
        const base = { tipo: f.k, nombre: (i.nombre || TIPO_INDICADOR[f.k as TipoIndicador]).trim(), peso: f.peso };
        if (f.k === 'capacitaciones') return { ...base, metaCursos: Number(i.meta) || 0 };
        if (f.k === 'notas_cursos') return { ...base, metaNota: Number(i.meta.replace(',', '.')) || 0 };
        if (f.k === 'asistencia' || f.k === 'puntualidad') return { ...base, metaPct: Number(i.meta.replace(',', '.')) || 0 };
        return { ...base, ...(f.k === 'personalizado' && i.unidad.trim() ? { unidad: i.unidad.trim() } : {}), meta: f.meta, logro: f.logro };
      });
      return api<{ publicado: boolean; puntaje_final: number | null; categoria: Categoria | null }>(`/admin/evaluaciones/personas/${persona.id}/desempeno`, {
        method: 'POST',
        body: {
          titulo: `Desempeño individual · ${periodo || `${fecha(desde)} al ${fecha(hasta)}`}`,
          ...(periodo.trim() ? { periodo: periodo.trim() } : {}),
          fechaDesde: desde,
          fechaHasta: hasta,
          competencias: comps.map((c) => ({ nombre: c.nombre.trim(), puntaje: c.puntaje, ...(c.comentario.trim() ? { comentario: c.comentario.trim() } : {}) })),
          indicadores,
          ...(comentario.trim() ? { comentario: comentario.trim() } : {}),
          publicar,
        },
      });
    },
    onSuccess: (res) => {
      onAviso(res.publicado
        ? `Desempeño enviado a ${persona!.nombres} ${persona!.apellidos}: ${nota(res.puntaje_final)}${res.categoria ? ` · ${CATEGORIA[res.categoria][0]}` : ''}. Ya lo ve en su celular y debe confirmar que lo leyó.`
        : `Desempeño de ${persona!.nombres} ${persona!.apellidos} guardado sin enviar. Puedes publicarlo desde Desempeño.`);
      void qc.invalidateQueries({ queryKey: ['desempeno'] });
      void qc.invalidateQueries({ queryKey: ['evaluaciones', 'persona'] });
      setComps(COMPETENCIAS.map((nombre) => ({ nombre, puntaje: 0, comentario: '' })));
      setComentario('');
      setInds(INICIAL);
      setPersona(null);
      setBusqueda('');
    },
  });
  const err = erroresPorCampo(enviar.error);
  const cambiarInd = (k: ClaveInd, c: Partial<Ind>) => setInds({ ...inds, [k]: { ...inds[k], ...c } });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    enviar.mutate(true);
  };

  return (
    <form className="grilla-detalle eva-individual" onSubmit={submit} noValidate>
      <section className="tarjeta pila" aria-labelledby="t-persona">
        <h2 id="t-persona">1. Persona y período</h2>
        {persona ? (
          <div className="persona-elegida">
            <span>
              <strong>{persona.nombres} {persona.apellidos}</strong>
              <span className="secundario"> · {persona.rut} · {persona.cargo ?? 'Sin cargo'}</span>
            </span>
            <button type="button" className="btn btn-sec btn-sm" onClick={() => setPersona(null)}>Cambiar</button>
          </div>
        ) : (
          <>
            <Campo etiqueta="Buscar persona" ayuda="Escribe al menos 2 letras del nombre, cargo o RUT.">
              <input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} autoComplete="off" />
            </Campo>
            {resultados.isFetching && <Cargando texto="Buscando…" />}
            {resultados.data && (
              <ul className="resultados" aria-label="Resultados de la búsqueda">
                {resultados.data.filas.length === 0 && <li className="secundario">Sin resultados.</li>}
                {resultados.data.filas.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => setPersona(p)}>
                      <strong>{p.nombres} {p.apellidos}</strong>
                      <span className="secundario">{p.rut} · {p.cargo ?? 'Sin cargo'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <div className="grilla-2">
          <Campo etiqueta="Desde" error={err.fechaDesde}>
            <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
          </Campo>
          <Campo etiqueta="Hasta" error={err.fechaHasta}>
            <input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} />
          </Campo>
        </div>
        <Campo etiqueta="Nombre del período" ayuda="Aparece en el resultado que recibe la persona.">
          <input type="text" value={periodo} onChange={(e) => setPeriodo(e.target.value)} maxLength={80} />
        </Campo>

        {persona && (
          resumen.isPending ? <Cargando texto="Reuniendo sus datos…" /> : resumen.isError ? <ErrorMsg error={resumen.error} reintentar={() => void resumen.refetch()} /> : r && (
            <div className="pila">
              <h3>Lo que AVENIX sabe del período</h3>
              <ul className="eva-datos">
                <li><span>Cursos completados</span><strong>{numero(r.cursos_completados)}</strong></li>
                <li><span>Promedio de notas</span><strong>{r.promedio_notas != null ? nota(r.promedio_notas) : '—'}</strong></li>
                <li>
                  <span>Asistencia</span>
                  <strong>{r.asistencia.pct_asistencia != null ? `${numero(r.asistencia.pct_asistencia, 1)} %` : '—'}</strong>
                  <small>{numero(r.asistencia.presentes)} de {numero(r.asistencia.laborales)} días laborales</small>
                </li>
                <li>
                  <span>Puntualidad</span>
                  <strong>{r.asistencia.pct_puntualidad != null ? `${numero(r.asistencia.pct_puntualidad, 1)} %` : '—'}</strong>
                  <small>{numero(r.asistencia.puntuales)} llegadas a la hora</small>
                </li>
              </ul>
              {r.cursos.length > 0 && (
                <ul className="lista-personas">
                  {r.cursos.map((c) => (
                    <li key={c.id}>
                      <div>
                        <strong>{c.titulo}</strong>
                        <span className="secundario">{c.estado === 'completada' ? `Completado${c.completada_en ? ` el ${fechaHora(c.completada_en).slice(0, 10)}` : ''}` : 'Inscrito/a, aún no completa'}</span>
                      </div>
                      {c.estado === 'completada' && (c.nota != null ? <Badge tono="ok">Nota {nota(c.nota)}</Badge> : <Badge tono="alerta">Sin nota</Badge>)}
                    </li>
                  ))}
                </ul>
              )}
              {r.anteriores.length > 0 && (
                <p className="secundario">
                  Desempeños anteriores: {r.anteriores.map((a) => `${a.periodo ?? a.titulo} ${nota(a.puntaje_final)}${a.categoria ? ` (${CATEGORIA[a.categoria][0]})` : ''}`).join(' · ')}
                </p>
              )}
            </div>
          )
        )}
      </section>

      <section className="tarjeta pila" aria-labelledby="t-evaluar">
        <h2 id="t-evaluar">2. Qué se evalúa</h2>
        <ErrorFormulario error={enviar.error} camposVisibles={['competencias', 'indicadores', 'fechaDesde', 'fechaHasta']} />
        <fieldset className="grupo">
          <legend>Indicadores (cada uno con su peso)</legend>
          <ul className="eva-indicadores">
            {ORDEN.map((k) => {
              const i = inds[k];
              const v = vista.filas.find((f) => f.k === k);
              const auto = k === 'notas_cursos' ? (r?.promedio_notas != null ? `promedio ${nota(r.promedio_notas)}` : 'sin cursos con nota')
                : k === 'capacitaciones' ? `${numero(r?.cursos_completados ?? 0)} completados`
                : k === 'asistencia' ? (r?.asistencia.pct_asistencia != null ? `${numero(r.asistencia.pct_asistencia, 1)} %` : 'sin datos')
                : k === 'puntualidad' ? (r?.asistencia.pct_puntualidad != null ? `${numero(r.asistencia.pct_puntualidad, 1)} %` : 'sin datos') : null;
              return (
                <li key={k} className={i.activo ? 'eva-ind activo' : 'eva-ind'}>
                  <label className="interruptor">
                    <input type="checkbox" checked={i.activo} onChange={(e) => cambiarInd(k, { activo: e.target.checked })} />
                    <span>{k === 'personalizado' ? 'Otro indicador' : TIPO_INDICADOR[k]}</span>
                  </label>
                  {i.activo && (
                    <div className="eva-ind-campos">
                      {k === 'personalizado' && (
                        <>
                          <Campo etiqueta="Nombre"><input type="text" value={i.nombre} onChange={(e) => cambiarInd(k, { nombre: e.target.value })} placeholder="Ej.: Atenciones a clientes" maxLength={80} /></Campo>
                          <Campo etiqueta="Unidad"><input type="text" value={i.unidad} onChange={(e) => cambiarInd(k, { unidad: e.target.value })} placeholder="atenciones" maxLength={40} /></Campo>
                        </>
                      )}
                      <Campo etiqueta="Peso (%)">
                        <input type="text" inputMode="numeric" maxLength={3} value={i.peso} onChange={(e) => cambiarInd(k, { peso: e.target.value.replace(/\D/g, '') })} />
                      </Campo>
                      <Campo etiqueta={k === 'notas_cursos' ? 'Nota meta' : k === 'capacitaciones' ? 'Cursos meta' : k === 'asistencia' || k === 'puntualidad' ? '% esperado' : k === 'ventas' ? 'Meta ($)' : 'Meta'}>
                        <input type="text" inputMode="decimal" value={i.meta} onChange={(e) => cambiarInd(k, { meta: e.target.value })} />
                      </Campo>
                      {(k === 'ventas' || k === 'personalizado') ? (
                        <Campo etiqueta={k === 'ventas' ? 'Logro ($)' : 'Logro'}>
                          <input type="text" inputMode="decimal" value={i.logro} onChange={(e) => cambiarInd(k, { logro: e.target.value })} />
                        </Campo>
                      ) : (
                        <p className="secundario eva-auto">Logro: <strong>{auto}</strong> (automático)</p>
                      )}
                      <p className="eva-puntaje" aria-label="Puntaje del indicador">
                        {v?.cumplimiento != null ? `${numero(v.cumplimiento, 1)} % → ${v.puntaje}` : '—'}
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <TablaCumplimiento />
        </fieldset>

        <fieldset className="grupo">
          <legend>Competencias (de 1 a 5)</legend>
          {comps.map((c, idx) => (
            <div key={idx} className="eva-comp">
              <input type="text" className="eva-comp-nombre" aria-label={`Competencia ${idx + 1}`} value={c.nombre}
                onChange={(e) => setComps(comps.map((x, j) => (j === idx ? { ...x, nombre: e.target.value } : x)))} maxLength={80} />
              <div className="eva-escala" role="radiogroup" aria-label={`Puntaje de ${c.nombre}`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={c.puntaje === n} className={c.puntaje === n ? 'activo' : ''}
                    onClick={() => setComps(comps.map((x, j) => (j === idx ? { ...x, puntaje: n } : x)))}>
                    {n}
                  </button>
                ))}
              </div>
              <button type="button" className="btn-texto-peligro" onClick={() => setComps(comps.filter((_, j) => j !== idx))}>Quitar</button>
            </div>
          ))}
          <button type="button" className="btn btn-sec btn-sm" disabled={comps.length >= 15} onClick={() => setComps([...comps, { nombre: '', puntaje: 0, comentario: '' }])}>
            Agregar competencia
          </button>
        </fieldset>

        <Campo etiqueta="Comentario para la persona (opcional)">
          <textarea rows={3} value={comentario} onChange={(e) => setComentario(e.target.value)} maxLength={2000} />
        </Campo>

        <div className="eva-resultado" aria-live="polite">
          <span className="secundario">
            {[comps.length ? `Competencias ${vista.pesoComp} %` : null, ...vista.filas.map((f) => `${inds[f.k].nombre || TIPO_INDICADOR[f.k as TipoIndicador]} ${f.peso} %`)].filter(Boolean).join(' · ')}
          </span>
          {vista.pesoInd > 100 ? (
            <strong className="campo-msg-error">Los indicadores suman {vista.pesoInd} %: deben sumar 100 % o menos.</strong>
          ) : !comps.length && vista.pesoInd !== 100 ? (
            <strong className="campo-msg-error">Sin competencias, los indicadores deben sumar 100 %.</strong>
          ) : vista.final !== null ? (
            <>
              <span>Puntaje final</span>
              <strong className="eva-final">{nota(vista.final)}</strong>
              <Badge tono={CATEGORIA[categoria(vista.final)][1]}>{CATEGORIA[categoria(vista.final)][0]}</Badge>
            </>
          ) : (
            <span className="secundario">Falta: {vista.faltan.join(', ') || 'elegir a la persona'}.</span>
          )}
        </div>
        {enviar.isError && <ErrorMsg error={enviar.error} />}
        <div className="acciones">
          <button type="submit" className="btn btn-grande" disabled={!persona || vista.final === null || enviar.isPending}>
            {enviar.isPending ? 'Enviando…' : 'Enviar desempeño a su celular'}
          </button>
          <button type="button" className="btn btn-sec" disabled={!persona || enviar.isPending} onClick={() => enviar.mutate(false)}>
            Guardar sin enviar
          </button>
        </div>
      </section>
    </form>
  );
}
