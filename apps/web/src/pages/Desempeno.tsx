import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useAuth } from '../auth';
import { clp, fecha, fechaHora, hoyChile, numero, plural } from '../format';
import {
  Badge, Campo, Cargando, Confirmar, Encabezado, ErrorFormulario, ErrorMsg, erroresPorCampo, Exito, PanelLateral, Vacio, type Tono,
} from '../components/ui';
import { ALCANCE, Destinatarios, useDestinatarios, type Alcance } from '../components/Destinatarios';
import { EliminarEnvio } from '../components/EliminarEnvio';
import {
  AUTOMATICOS, aNumero, CATEGORIA, DE_MARCAJE, categoria, ESCALA_DESEMPENO, nota, promedio, reparto, TablaCumplimiento, TIPO_INDICADOR, valorIndicador,
  type Categoria, type TipoIndicador,
} from './desempeno-reglas';
import './encuestas.css';
import './desempeno.css';

type EstadoParticipante = 'pendiente' | 'autoevaluada' | 'evaluada' | 'publicada' | 'conocimiento';

const ESTADO: Record<EstadoParticipante, [string, Tono]> = {
  pendiente: ['Sin autoevaluación', 'neutro'],
  autoevaluada: ['Por evaluar', 'alerta'],
  evaluada: ['Evaluada, sin publicar', 'info'],
  publicada: ['Publicada', 'teal'],
  conocimiento: ['Tomó conocimiento', 'ok'],
};

interface CicloFila {
  id: string;
  titulo: string;
  descripcion: string | null;
  periodo: string | null;
  fecha_desde: string | null;
  fecha_hasta: string | null;
  alcance: Alcance;
  nombre_alcance: string | null;
  fecha_limite: string | null;
  creada_en: string;
  competencias: number;
  metas: number;
  indicadores: { nombre: string; peso: number }[];
  total: number;
  autoevaluadas: number;
  evaluadas: number;
  publicadas: number;
  conocimiento: number;
}

interface Indicador {
  id: string;
  orden: number;
  tipo: TipoIndicador;
  nombre: string;
  unidad: string | null;
  peso: number;
  meta_cursos: number | null;
  meta_nota: number | null;
  meta_pct: number | null;
}

interface ValorIndicador {
  indicador_id: string;
  meta: number | null;
  logro: number | null;
  cumplimiento: number | null;
  puntaje: number | null;
}

interface Participante {
  id: string;
  nombres: string;
  apellidos: string;
  rut: string;
  cargo: string | null;
  area: string | null;
  sucursal: string | null;
  estado: EstadoParticipante;
  autoevaluacion_en: string | null;
  promedio_auto: number | null;
  evaluacion_en: string | null;
  promedio_evaluador: number | null;
  publicada_en: string | null;
  conocimiento_en: string | null;
  puntaje_final: number | null;
  categoria: Categoria | null;
  faltan: string[];
  indicadores: ValorIndicador[];
}

interface Participantes {
  fecha_desde: string | null;
  fecha_hasta: string | null;
  indicadores: Indicador[];
  peso_competencias: number;
  filas: Participante[];
}

interface Detalle {
  ciclo_id: string;
  titulo: string;
  periodo: string | null;
  fecha_limite: string | null;
  fecha_desde: string | null;
  fecha_hasta: string | null;
  id: string;
  nombres: string;
  apellidos: string;
  rut: string;
  cargo: string | null;
  estado: EstadoParticipante;
  autoevaluacion_en: string | null;
  comentario_auto: string | null;
  promedio_auto: number | null;
  evaluacion_en: string | null;
  comentario_evaluador: string | null;
  promedio_evaluador: number | null;
  publicada_en: string | null;
  conocimiento_en: string | null;
  evaluador: string | null;
  propia: boolean;
  peso_competencias: number;
  puntaje_final: number | null;
  categoria: Categoria | null;
  faltan: string[];
  indicadores: (Indicador & ValorIndicador)[];
  competencias: {
    id: string;
    orden: number;
    nombre: string;
    descripcion: string | null;
    puntaje_auto: number | null;
    comentario_auto: string | null;
    puntaje_evaluador: number | null;
    comentario_evaluador: string | null;
  }[];
  metas: { id: string; orden: number; texto: string; cumplimiento_auto: number | null; cumplimiento_evaluador: number | null }[];
}

const pct = (v: number | null) => (v === null ? '—' : `${numero(v, 1)} %`);
/** Valor de un input de meta/logro a texto: ventas con formato $1.234.567. */
const textoInicial = (tipo: TipoIndicador, v: number | null) => (v === null ? '' : tipo === 'ventas' ? clp(v) : numero(v, 2));
/** Mientras se escribe: ventas solo dígitos y se muestra con puntos; personalizado acepta decimales con coma. */
const alEscribir = (tipo: TipoIndicador, s: string) => {
  if (tipo !== 'ventas') return s.replace(/[^\d.,]/g, '');
  const d = s.replace(/\D/g, '');
  return d ? clp(Number(d)) : '';
};

export function Desempeno() {
  const { usuario } = useAuth();
  // La jefatura evalúa a su equipo; crear y eliminar ciclos es de RRHH.
  const esRrhh = usuario?.rol !== 'jefatura';
  const q = useQuery({ queryKey: ['desempeno'], queryFn: () => api<CicloFila[]>('/admin/desempeno') });
  const [ver, setVer] = useState<CicloFila | null>(null);
  const [editarInd, setEditarInd] = useState<CicloFila | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const qc = useQueryClient();

  const lista = (
    <section className="tarjeta" aria-labelledby="t-desempeno">
      <h2 id="t-desempeno">Evaluaciones</h2>
      {q.isPending ? (
        <Cargando />
      ) : q.isError ? (
        <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
      ) : q.data.length === 0 ? (
        <Vacio>{esRrhh ? 'Aún no hay evaluaciones. Crea la primera con el formulario.' : 'No hay evaluaciones con personas de tu equipo.'}</Vacio>
      ) : (
        <ul className="lista-envios">
          {q.data.map((c) => {
            const avance = c.total ? Math.round((100 * c.publicadas) / c.total) : 0;
            const pesoComp = Math.max(0, 100 - c.indicadores.reduce((a, i) => a + i.peso, 0));
            return (
              <li key={c.id} className="envio">
                <div className="envio-cabecera">
                  <div>
                    <span className="eyebrow">
                      {c.periodo ? `${c.periodo} · ` : ''}
                      {plural(c.competencias, 'competencia', 'competencias')}
                      {c.metas ? ` · ${plural(c.metas, 'meta', 'metas')}` : ''}
                      {c.indicadores.length ? ` · ${plural(c.indicadores.length, 'indicador', 'indicadores')}` : ''}
                    </span>
                    <strong className="destacado">{c.titulo}</strong>
                    <p className="secundario">
                      {c.nombre_alcance ?? ALCANCE[c.alcance]} · creada el {fechaHora(c.creada_en).slice(0, 10)}
                      {c.fecha_desde && c.fecha_hasta ? ` · período ${fecha(c.fecha_desde)} al ${fecha(c.fecha_hasta)}` : ''}
                      {c.fecha_limite ? ` · autoevaluación hasta el ${fecha(c.fecha_limite)}` : ''}
                    </p>
                    {c.indicadores.length > 0 && <p className="secundario">{reparto(pesoComp, c.indicadores)}</p>}
                  </div>
                  <div className="envio-cifra">
                    <strong>
                      {numero(c.publicadas)} / {numero(c.total)}
                    </strong>
                    <span className="secundario">publicadas</span>
                  </div>
                </div>
                <div
                  className="progreso"
                  role="progressbar"
                  aria-label={`Resultados publicados: ${c.titulo}`}
                  aria-valuemin={0}
                  aria-valuemax={c.total}
                  aria-valuenow={c.publicadas}
                  aria-valuetext={`${c.publicadas} de ${c.total} publicadas (${avance} %)`}
                >
                  <span style={{ width: `${avance}%` }} />
                </div>
                <ul className="dsp-avance" aria-label="Avance">
                  {(
                    [
                      ['Autoevaluaciones', c.autoevaluadas],
                      ['Evaluadas', c.evaluadas],
                      ['Publicadas', c.publicadas],
                      ['Tomaron conocimiento', c.conocimiento],
                    ] as const
                  ).map(([t, n]) => (
                    <li key={t}>
                      <span>{t}</span>
                      <strong>
                        {numero(n)} de {numero(c.total)}
                      </strong>
                    </li>
                  ))}
                </ul>
                <div className="acciones">
                  <button type="button" className="btn btn-sec btn-sm" onClick={() => setVer(c)}>
                    {c.autoevaluadas > c.evaluadas ? 'Evaluar personas' : 'Ver participantes'}
                  </button>
                  {esRrhh && c.publicadas === 0 && (
                    <button type="button" className="btn btn-sec btn-sm" onClick={() => setEditarInd(c)}>
                      {c.indicadores.length ? 'Cambiar indicadores' : 'Agregar indicadores (ventas, cursos, notas…)'}
                    </button>
                  )}
                  {esRrhh && (
                    <EliminarEnvio
                      ruta={`/admin/desempeno/${c.id}/eliminar`}
                      nombre={c.titulo}
                      tipo="evaluación"
                      hechos={
                        c.autoevaluadas || c.evaluadas
                          ? [
                              c.autoevaluadas ? plural(c.autoevaluadas, 'persona ya hizo su autoevaluación', 'personas ya hicieron su autoevaluación') : null,
                              c.evaluadas ? plural(c.evaluadas, 'persona ya fue evaluada', 'personas ya fueron evaluadas') : null,
                            ].filter(Boolean).join(' y ')
                          : null
                      }
                      onEliminado={(msg) => {
                        setAviso(msg);
                        void qc.invalidateQueries({ queryKey: ['desempeno'] });
                      }}
                    />
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  return (
    <div className="pagina">
      <Encabezado
        titulo="Desempeño"
        bajada="Competencias e indicadores objetivos (ventas, capacitaciones y otros) ponderados en un puntaje final. Cada persona se autoevalúa en el celular y ve su resultado cuando lo publicas."
      />
      {aviso && <Exito onCerrar={() => setAviso(null)}>{aviso}</Exito>}
      {esRrhh ? (
        <div className="grilla-detalle">
          {lista}
          <NuevoCiclo onCreado={setAviso} />
        </div>
      ) : (
        lista
      )}
      {ver && <PanelParticipantes ciclo={ver} onCerrar={() => setVer(null)} />}
      {editarInd && <EditarIndicadores ciclo={editarInd} onCerrar={() => setEditarInd(null)} onGuardado={setAviso} />}
    </div>
  );
}

// ---------------------------------------------------------------------
// Participantes: estado, categoría, ranking e ingreso masivo de indicadores
// ---------------------------------------------------------------------
type Vista = { tipo: 'lista' } | { tipo: 'evaluar'; empleadoId: string } | { tipo: 'tabla' };

function PanelParticipantes({ ciclo, onCerrar }: { ciclo: CicloFila; onCerrar: () => void }) {
  const qc = useQueryClient();
  const clave = ['desempeno', ciclo.id, 'participantes'];
  const q = useQuery({ queryKey: clave, queryFn: () => api<Participantes>(`/admin/desempeno/${ciclo.id}/participantes`) });
  const [filtro, setFiltro] = useState<EstadoParticipante | 'todos'>('todos');
  const [filtroCat, setFiltroCat] = useState<Categoria | 'todas'>('todas');
  const [orden, setOrden] = useState<'estado' | 'puntaje'>('estado');
  const [busqueda, setBusqueda] = useState('');
  const [vista, setVista] = useState<Vista>({ tipo: 'lista' });
  const [confirmarTodas, setConfirmarTodas] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const publicarTodas = useMutation({
    mutationFn: () => api<{ publicadas: number; omitidas: number }>(`/admin/desempeno/${ciclo.id}/publicar-evaluadas`, { method: 'POST' }),
    onSuccess: (r) => {
      setConfirmarTodas(false);
      setAviso(
        `Se ${r.publicadas === 1 ? 'publicó 1 resultado' : `publicaron ${numero(r.publicadas)} resultados`}. Ya los ven en su celular.` +
          (r.omitidas ? ` ${plural(r.omitidas, 'quedó pendiente', 'quedaron pendientes')} por falta de datos de indicadores.` : ''),
      );
      void qc.invalidateQueries({ queryKey: ['desempeno'] });
    },
  });

  const plano = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const filas = q.data?.filas ?? [];
  const buscadas = filas.filter((p) => !busqueda.trim() || plano(`${p.nombres} ${p.apellidos} ${p.rut}`).includes(plano(busqueda.trim())));
  const lista = buscadas
    .filter((p) => filtro === 'todos' || p.estado === filtro)
    .filter((p) => filtroCat === 'todas' || p.categoria === filtroCat);
  if (orden === 'puntaje') lista.sort((a, b) => (b.puntaje_final ?? -1) - (a.puntaje_final ?? -1) || a.apellidos.localeCompare(b.apellidos));
  // Lugar en el ranking (empates comparten lugar), sobre todas las personas con puntaje.
  const puntajes = filas.map((p) => p.puntaje_final).filter((n): n is number => n !== null).sort((a, b) => b - a);
  const lugar = (p: number | null) => (p === null ? null : puntajes.indexOf(p) + 1);
  const sinPublicar = filas.filter((p) => p.estado === 'evaluada').length;
  const editables = q.data?.indicadores.filter((i) => !AUTOMATICOS.includes(i.tipo)) ?? [];

  if (vista.tipo === 'evaluar') {
    return (
      <PanelLateral titulo="Evaluación" etiqueta={ciclo.titulo} onCerrar={onCerrar}>
        <Evaluar cicloId={ciclo.id} empleadoId={vista.empleadoId} onVolver={() => setVista({ tipo: 'lista' })} />
      </PanelLateral>
    );
  }
  if (vista.tipo === 'tabla' && q.data) {
    return (
      <PanelLateral titulo="Ingresar indicadores" etiqueta={ciclo.titulo} onCerrar={onCerrar}>
        <TablaIndicadores cicloId={ciclo.id} indicadores={editables} filas={buscadas} onVolver={() => setVista({ tipo: 'lista' })} />
      </PanelLateral>
    );
  }

  return (
    <PanelLateral titulo="Participantes" etiqueta={ciclo.titulo} onCerrar={onCerrar}>
      {q.isPending ? (
        <Cargando />
      ) : q.isError ? (
        <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
      ) : (
        <div className="pila">
          {aviso && <Exito onCerrar={() => setAviso(null)}>{aviso}</Exito>}
          {q.data.indicadores.length > 0 && <p className="secundario">Puntaje final: {reparto(q.data.peso_competencias, q.data.indicadores)}</p>}
          <div className="filtro-firma" role="group" aria-label="Filtrar por estado">
            {(['todos', ...Object.keys(ESTADO)] as (EstadoParticipante | 'todos')[]).map((f) => (
              <button key={f} type="button" className={filtro === f ? 'chip activo' : 'chip'} aria-pressed={filtro === f} onClick={() => setFiltro(f)}>
                {f === 'todos' ? 'Todos' : ESTADO[f][0]} <span>{numero(buscadas.filter((p) => f === 'todos' || p.estado === f).length)}</span>
              </button>
            ))}
          </div>
          <div className="filtro-firma" role="group" aria-label="Filtrar por categoría">
            {(['todas', ...Object.keys(CATEGORIA)] as (Categoria | 'todas')[]).map((f) => (
              <button key={f} type="button" className={filtroCat === f ? 'chip activo' : 'chip'} aria-pressed={filtroCat === f} onClick={() => setFiltroCat(f)}>
                {f === 'todas' ? 'Todas las categorías' : CATEGORIA[f][0]}{' '}
                <span>{numero(buscadas.filter((p) => f === 'todas' || p.categoria === f).length)}</span>
              </button>
            ))}
          </div>
          <div className="dsp-barra-lista">
            <div className="buscador buscador-chico">
              <label htmlFor="buscar-evaluados" className="sr-only">
                Buscar por nombre o RUT
              </label>
              <input id="buscar-evaluados" type="search" placeholder="Buscar por nombre o RUT" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
            </div>
            <label className="dsp-orden">
              <span>Ordenar</span>
              <select value={orden} onChange={(e) => setOrden(e.target.value as 'estado' | 'puntaje')}>
                <option value="estado">Por estado</option>
                <option value="puntaje">Ranking por puntaje</option>
              </select>
            </label>
          </div>
          <div className="acciones">
            {editables.length > 0 && (
              <button type="button" className="btn btn-sec btn-sm" onClick={() => setVista({ tipo: 'tabla' })}>
                Ingresar {editables.map((i) => i.nombre.toLowerCase()).join(' y ')} en tabla
              </button>
            )}
            {sinPublicar > 0 && (
              <button type="button" className="btn btn-sm" onClick={() => { publicarTodas.reset(); setConfirmarTodas(true); }}>
                Publicar las {plural(sinPublicar, 'evaluada', 'evaluadas')}
              </button>
            )}
          </div>
          {lista.length === 0 ? (
            <Vacio>No hay personas con estos filtros.</Vacio>
          ) : (
            <ul className="lista-personas">
              {lista.map((p) => (
                <li key={p.id}>
                  {orden === 'puntaje' && <span className="dsp-lugar">{lugar(p.puntaje_final) ? `#${lugar(p.puntaje_final)}` : '—'}</span>}
                  <div className="dsp-persona">
                    <strong>
                      {p.nombres} {p.apellidos}
                    </strong>
                    <span className="secundario">
                      {p.rut}
                      {p.cargo ? ` · ${p.cargo}` : ''}
                    </span>
                    <span className="secundario">
                      Autoevaluación {nota(p.promedio_auto)}
                      {p.promedio_evaluador !== null ? ` · Competencias ${nota(p.promedio_evaluador)}` : ''}
                      {p.conocimiento_en ? ` · leyó el ${fechaHora(p.conocimiento_en).slice(0, 10)}` : ''}
                    </span>
                    {p.puntaje_final === null && p.evaluacion_en && p.faltan.length > 0 && (
                      <span className="secundario">Falta: {p.faltan.join(', ')}</span>
                    )}
                  </div>
                  <div className="dsp-final" aria-label={`Puntaje final ${nota(p.puntaje_final)}`}>
                    <strong>{nota(p.puntaje_final)}</strong>
                    <span className="secundario">final</span>
                  </div>
                  <div className="enc-participante-lado">
                    <Badge tono={ESTADO[p.estado][1]}>{ESTADO[p.estado][0]}</Badge>
                    {p.categoria && <Badge tono={CATEGORIA[p.categoria][1]}>{CATEGORIA[p.categoria][0]}</Badge>}
                    <button type="button" className="btn btn-sec btn-sm" onClick={() => setVista({ tipo: 'evaluar', empleadoId: p.id })}>
                      {p.publicada_en ? 'Ver' : p.evaluacion_en ? 'Revisar' : 'Evaluar'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <Confirmar
        abierto={confirmarTodas}
        titulo="¿Publicar los resultados?"
        textoConfirmar="Publicar"
        ocupado={publicarTodas.isPending}
        onConfirmar={() => publicarTodas.mutate()}
        onCancelar={() => setConfirmarTodas(false)}
      >
        <p>
          {plural(sinPublicar, 'persona evaluada', 'personas evaluadas')}: se publicarán las que tengan todos sus indicadores completos. Verán su resultado en el
          celular y podrán confirmar que lo leyeron. Una vez publicado ya no se puede modificar.
        </p>
        {publicarTodas.isError && <ErrorMsg error={publicarTodas.error} />}
      </Confirmar>
    </PanelLateral>
  );
}

/** Tabla para ingresar meta y logro de ventas e indicadores personalizados de muchas personas de una vez. */
function TablaIndicadores({ cicloId, indicadores, filas, onVolver }: {
  cicloId: string; indicadores: Indicador[]; filas: Participante[]; onVolver: () => void;
}) {
  const qc = useQueryClient();
  const clave = (e: string, i: string) => `${e}.${i}`;
  const inicial = () => {
    const r: Record<string, { meta: string; logro: string }> = {};
    for (const p of filas) {
      for (const ind of indicadores) {
        const v = p.indicadores.find((x) => x.indicador_id === ind.id);
        r[clave(p.id, ind.id)] = { meta: textoInicial(ind.tipo, v?.meta ?? null), logro: textoInicial(ind.tipo, v?.logro ?? null) };
      }
    }
    return r;
  };
  const [valores, setValores] = useState(inicial);
  const [cambiados, setCambiados] = useState<Set<string>>(new Set());
  const [aviso, setAviso] = useState<string | null>(null);
  const cambiar = (k: string, campo: 'meta' | 'logro', tipo: TipoIndicador, texto: string) => {
    setValores((v) => ({ ...v, [k]: { ...v[k], [campo]: alEscribir(tipo, texto) } }));
    setCambiados((c) => new Set(c).add(k));
  };
  const guardar = useMutation({
    mutationFn: () => {
      const lista = [...cambiados].map((k) => {
        const [empleadoId, indicadorId] = k.split('.');
        return { empleadoId, indicadorId, meta: aNumero(valores[k].meta), logro: aNumero(valores[k].logro) };
      });
      if (lista.some((v) => Number.isNaN(v.meta) || Number.isNaN(v.logro))) throw new Error('Hay valores que no son números. Revisa las celdas marcadas.');
      return api<{ guardados: number }>(`/admin/desempeno/${cicloId}/valores`, { method: 'POST', body: { valores: lista } });
    },
    onSuccess: (r) => {
      setCambiados(new Set());
      setAviso(`Se guardaron ${plural(r.guardados, 'valor', 'valores')}. Los puntajes se recalcularon.`);
      void qc.invalidateQueries({ queryKey: ['desempeno', cicloId] });
    },
  });
  const err = erroresPorCampo(guardar.error);

  return (
    <div className="pila dsp-evaluar">
      <button type="button" className="btn btn-sec btn-sm dsp-volver" onClick={onVolver} disabled={guardar.isPending}>
        ← Volver a la lista{cambiados.size ? ' (sin guardar)' : ''}
      </button>
      <p className="secundario">
        Escribe la meta y el logro de cada persona. Las ventas van en pesos sin decimales. Deja ambas celdas vacías para borrar. Las personas con resultado publicado
        no se pueden modificar. {filas.length < 1 ? '' : `Se muestran ${plural(filas.length, 'persona', 'personas')} (según la búsqueda).`}
      </p>
      {aviso && <Exito onCerrar={() => setAviso(null)}>{aviso}</Exito>}
      <ErrorFormulario error={guardar.error} camposVisibles={Object.keys(valores)} />
      <div className="tabla-scroll tabla-alta">
        <table className="tabla dsp-tabla-ind">
          <thead>
            <tr>
              <th scope="col">Persona</th>
              {indicadores.map((ind) => (
                <th key={ind.id} scope="col" colSpan={3}>
                  {ind.nombre}
                  {ind.unidad ? ` (${ind.unidad})` : ind.tipo === 'ventas' ? ' ($)' : ''}
                </th>
              ))}
            </tr>
            <tr>
              <th scope="col" className="sr-only">
                Persona
              </th>
              {indicadores.map((ind) => [
                <th key={`${ind.id}m`} scope="col">Meta</th>,
                <th key={`${ind.id}l`} scope="col">Logro</th>,
                <th key={`${ind.id}c`} scope="col" className="num">%</th>,
              ])}
            </tr>
          </thead>
          <tbody>
            {filas.map((p) => (
              <tr key={p.id}>
                <th scope="row">
                  {p.nombres.split(' ')[0]} {p.apellidos.split(' ')[0]}
                  <span className="secundario"> {p.rut}</span>
                </th>
                {indicadores.map((ind) => {
                  const k = clave(p.id, ind.id);
                  const v = valores[k];
                  const meta = aNumero(v.meta);
                  const logro = aNumero(v.logro);
                  const cumpl = meta && logro !== null && !Number.isNaN(meta) && !Number.isNaN(logro) ? Math.round((1000 * logro) / meta) / 10 : null;
                  const nombre = `${p.nombres} ${p.apellidos}, ${ind.nombre}`;
                  return [
                    <td key={`${k}m`} className={err[k] ? 'campo-error' : undefined}>
                      <input
                        type="text"
                        inputMode={ind.tipo === 'ventas' ? 'numeric' : 'decimal'}
                        aria-label={`Meta: ${nombre}`}
                        value={v.meta}
                        disabled={!!p.publicada_en}
                        onChange={(e) => cambiar(k, 'meta', ind.tipo, e.target.value)}
                      />
                    </td>,
                    <td key={`${k}l`} className={err[k] ? 'campo-error' : undefined}>
                      <input
                        type="text"
                        inputMode={ind.tipo === 'ventas' ? 'numeric' : 'decimal'}
                        aria-label={`Logro: ${nombre}`}
                        value={v.logro}
                        disabled={!!p.publicada_en}
                        onChange={(e) => cambiar(k, 'logro', ind.tipo, e.target.value)}
                      />
                      {err[k] && <span className="campo-msg-error">{err[k]}</span>}
                    </td>,
                    <td key={`${k}c`} className="num">
                      {pct(cumpl)}
                    </td>,
                  ];
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="acciones">
        <button type="button" className="btn" disabled={!cambiados.size || guardar.isPending} onClick={() => guardar.mutate()}>
          {guardar.isPending ? 'Guardando…' : cambiados.size ? `Guardar ${plural(cambiados.size, 'cambio', 'cambios')}` : 'Sin cambios'}
        </button>
      </div>
    </div>
  );
}

function Evaluar({ cicloId, empleadoId, onVolver }: { cicloId: string; empleadoId: string; onVolver: () => void }) {
  const q = useQuery({
    queryKey: ['desempeno', cicloId, 'participantes', empleadoId],
    queryFn: () => api<Detalle>(`/admin/desempeno/${cicloId}/participantes/${empleadoId}`),
  });
  return (
    <div className="pila dsp-evaluar">
      <button type="button" className="btn btn-sec btn-sm dsp-volver" onClick={onVolver}>
        ← Volver a la lista
      </button>
      {q.isPending ? (
        <Cargando />
      ) : q.isError ? (
        <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
      ) : (
        // La clave cambia al guardar o publicar: el formulario parte de nuevo con lo guardado.
        <FormEvaluacion key={`${q.data.evaluacion_en}-${q.data.publicada_en}`} d={q.data} />
      )}
    </div>
  );
}

/** Meta y logro de ventas / personalizados de una persona, y capacitaciones calculadas. Se guarda aparte de la evaluación. */
function IndicadoresPersona({ d, soloLectura }: { d: Detalle; soloLectura: boolean }) {
  const qc = useQueryClient();
  const [valores, setValores] = useState<Record<string, { meta: string; logro: string }>>(() =>
    Object.fromEntries(d.indicadores.map((i) => [i.id, { meta: textoInicial(i.tipo, i.meta), logro: textoInicial(i.tipo, i.logro) }])),
  );
  const [cambiado, setCambiado] = useState(false);
  const guardar = useMutation({
    mutationFn: () => {
      const lista = d.indicadores
        .filter((i) => !AUTOMATICOS.includes(i.tipo))
        .map((i) => ({ empleadoId: d.id, indicadorId: i.id, meta: aNumero(valores[i.id].meta), logro: aNumero(valores[i.id].logro) }));
      if (lista.some((v) => Number.isNaN(v.meta) || Number.isNaN(v.logro))) throw new Error('Hay valores que no son números.');
      return api(`/admin/desempeno/${d.ciclo_id}/valores`, { method: 'POST', body: { valores: lista } });
    },
    onSuccess: () => {
      setCambiado(false);
      void qc.invalidateQueries({ queryKey: ['desempeno', d.ciclo_id] });
    },
  });
  const err = erroresPorCampo(guardar.error);
  const hayEditables = d.indicadores.some((i) => !AUTOMATICOS.includes(i.tipo));

  return (
    <fieldset className="grupo">
      <legend>Indicadores objetivos</legend>
      <ul className="dsp-competencias">
        {d.indicadores.map((i) => {
          const k = `${d.id}.${i.id}`;
          return (
            <li key={i.id} className="dsp-competencia">
              <div className="dsp-competencia-cabeza">
                <div>
                  <strong>{i.nombre}</strong>
                  <p className="secundario">
                    {TIPO_INDICADOR[i.tipo]} · peso {i.peso} %
                    {AUTOMATICOS.includes(i.tipo) && d.fecha_desde && d.fecha_hasta
                      ? ` · ${i.tipo === 'notas_cursos' ? 'promedio de notas de los cursos' : 'cursos'} completados entre el ${fecha(d.fecha_desde)} y el ${fecha(d.fecha_hasta)}`
                      : ''}
                  </p>
                </div>
                <span className={i.puntaje ? 'dsp-puntaje' : 'dsp-puntaje dsp-puntaje-vacio'} aria-label={`Puntaje ${i.puntaje ?? 'sin calcular'}`}>
                  {i.puntaje ?? '—'}
                </span>
              </div>
              {AUTOMATICOS.includes(i.tipo) || soloLectura ? (
                <p className="secundario">
                  Meta {valorIndicador(i.tipo, i.meta, i.unidad)} · Logro {valorIndicador(i.tipo, i.logro, i.unidad)} · Cumplimiento {pct(i.cumplimiento)}
                </p>
              ) : (
                <div className="grilla-2">
                  {(['meta', 'logro'] as const).map((campo) => (
                    <Campo key={campo} etiqueta={`${campo === 'meta' ? 'Meta' : 'Logro'}${i.unidad ? ` (${i.unidad})` : ''}`} error={campo === 'logro' ? err[k] : undefined}>
                      <input
                        type="text"
                        inputMode={i.tipo === 'ventas' ? 'numeric' : 'decimal'}
                        value={valores[i.id][campo]}
                        placeholder={i.tipo === 'ventas' ? '$0' : '0'}
                        onChange={(e) => {
                          setValores({ ...valores, [i.id]: { ...valores[i.id], [campo]: alEscribir(i.tipo, e.target.value) } });
                          setCambiado(true);
                        }}
                      />
                    </Campo>
                  ))}
                </div>
              )}
              {!AUTOMATICOS.includes(i.tipo) && !soloLectura && <p className="secundario">Cumplimiento guardado: {pct(i.cumplimiento)}</p>}
            </li>
          );
        })}
      </ul>
      {hayEditables && !soloLectura && (
        <div className="acciones">
          <button type="button" className="btn btn-sec" disabled={!cambiado || guardar.isPending} onClick={() => guardar.mutate()}>
            {guardar.isPending ? 'Guardando…' : 'Guardar indicadores'}
          </button>
          {guardar.isError && !Object.keys(err).length && <ErrorMsg error={guardar.error} />}
        </div>
      )}
    </fieldset>
  );
}

function FormEvaluacion({ d }: { d: Detalle }) {
  const qc = useQueryClient();
  const soloLectura = !!d.publicada_en || d.propia;
  const [puntajes, setPuntajes] = useState<Record<string, number | undefined>>(() =>
    Object.fromEntries(d.competencias.map((k) => [k.id, k.puntaje_evaluador ?? undefined])),
  );
  const [comentarios, setComentarios] = useState<Record<string, string>>(() =>
    Object.fromEntries(d.competencias.map((k) => [k.id, k.comentario_evaluador ?? ''])),
  );
  const [metas, setMetas] = useState<Record<string, string>>(() =>
    Object.fromEntries(d.metas.map((m) => [m.id, m.cumplimiento_evaluador === null ? '' : String(m.cumplimiento_evaluador)])),
  );
  const [comentario, setComentario] = useState(d.comentario_evaluador ?? '');
  const [cambiado, setCambiado] = useState(false);
  const [confirmar, setConfirmar] = useState(false);

  const refrescar = () => {
    void qc.invalidateQueries({ queryKey: ['desempeno'] });
  };
  const guardar = useMutation({
    mutationFn: () => {
      const metasNum = d.metas.map((m) => ({ metaId: m.id, cumplimiento: metas[m.id].trim() === '' ? NaN : Number(metas[m.id]) }));
      const malas = metasNum.filter((m) => !Number.isInteger(m.cumplimiento) || m.cumplimiento < 0 || m.cumplimiento > 100);
      if (malas.length) throw new Error('Indica el % de cumplimiento de cada meta (número entero de 0 a 100).');
      return api(`/admin/desempeno/${d.ciclo_id}/participantes/${d.id}/evaluar`, {
        method: 'POST',
        body: {
          puntajes: d.competencias
            .filter((k) => puntajes[k.id] !== undefined)
            .map((k) => ({ competenciaId: k.id, puntaje: puntajes[k.id], ...(comentarios[k.id].trim() ? { comentario: comentarios[k.id].trim() } : {}) })),
          metas: metasNum,
          ...(comentario.trim() ? { comentario: comentario.trim() } : {}),
        },
      });
    },
    onSuccess: refrescar,
  });
  const publicar = useMutation({
    mutationFn: () => api(`/admin/desempeno/${d.ciclo_id}/participantes/${d.id}/publicar`, { method: 'POST' }),
    onSuccess: () => {
      setConfirmar(false);
      refrescar();
    },
  });
  const err = erroresPorCampo(guardar.error);

  const valores = d.competencias.map((k) => puntajes[k.id]).filter((n): n is number => n !== undefined);
  const faltan = d.competencias.length - valores.length;
  const promComp = soloLectura ? d.promedio_evaluador : promedio(valores);
  // Puntaje final en vivo: competencias del formulario + indicadores guardados.
  const faltanInd = d.indicadores.filter((i) => i.puntaje === null);
  const final = soloLectura
    ? d.puntaje_final
    : (d.peso_competencias === 0 || (promComp !== null && faltan === 0)) && !faltanInd.length
      ? Math.round((d.peso_competencias * (promComp ?? 0) + d.indicadores.reduce((a, i) => a + i.peso * i.puntaje!, 0)) / 10) / 10
      : null;
  const cat = soloLectura ? d.categoria : final !== null ? categoria(final) : null;
  const metasAuto = d.metas.map((m) => m.cumplimiento_auto).filter((n): n is number => n !== null);
  const sinIndicadores = d.indicadores.length === 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    guardar.mutate();
  };

  return (
    <form onSubmit={submit} noValidate className="pila">
      <div>
        <strong className="destacado">
          {d.nombres} {d.apellidos}
        </strong>
        <p className="secundario">
          {d.rut}
          {d.cargo ? ` · ${d.cargo}` : ''}
        </p>
      </div>
      <div className="acciones">
        <Badge tono={ESTADO[d.estado][1]}>{ESTADO[d.estado][0]}</Badge>
        <span className="secundario">
          {d.autoevaluacion_en
            ? `Autoevaluación enviada el ${fechaHora(d.autoevaluacion_en).slice(0, 10)}`
            : `Aún no hace su autoevaluación${d.fecha_limite ? ` (plazo: ${fecha(d.fecha_limite)})` : ''}`}
        </span>
      </div>
      {d.propia && <p className="nota">Esta es tu propia evaluación: la completa otra persona de RRHH o tu jefatura.</p>}
      {d.publicada_en && (
        <p className="nota">
          Resultado publicado el {fechaHora(d.publicada_en).slice(0, 10)}
          {d.evaluador ? ` · evaluó ${d.evaluador}` : ''}
          {d.conocimiento_en ? ` · la persona tomó conocimiento el ${fechaHora(d.conocimiento_en)}` : ' · la persona aún no confirma que lo leyó'}.
        </p>
      )}
      {!soloLectura && !d.autoevaluacion_en && (
        <p className="nota">Puedes evaluar ahora, pero conviene esperar su autoevaluación para compararlas.</p>
      )}
      <ErrorFormulario error={guardar.error} camposVisibles={[...d.competencias.map((k) => k.id), ...d.metas.map((m) => m.id)]} />

      <fieldset className="grupo">
        <legend>Competencias (1 a 5){sinIndicadores ? '' : ` · peso ${d.peso_competencias} %`}</legend>
        <ol className="dsp-competencias">
          {d.competencias.map((k) => (
            <li key={k.id} className="dsp-competencia">
              <div className="dsp-competencia-cabeza">
                <div>
                  <strong>
                    {k.orden}. {k.nombre}
                  </strong>
                  {k.descripcion && <p className="secundario">{k.descripcion}</p>}
                </div>
              </div>
              <div className="dsp-lado-a-lado">
                <div className="dsp-columna dsp-columna-auto">
                  <h4>Autoevaluación</h4>
                  <span className={k.puntaje_auto ? 'dsp-puntaje' : 'dsp-puntaje dsp-puntaje-vacio'}>{k.puntaje_auto ?? '—'}</span>
                  {k.comentario_auto && <p className="dsp-comentario">{k.comentario_auto}</p>}
                </div>
                <div className="dsp-columna">
                  <h4 id={`dsp-ev-${k.id}`}>{soloLectura ? 'Evaluador' : 'Tu evaluación'}</h4>
                  <div className="dsp-escala" role="radiogroup" aria-labelledby={`dsp-ev-${k.id}`}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <label key={n} className={puntajes[k.id] === n ? 'activo' : ''} title={ESCALA_DESEMPENO[n - 1]}>
                        <input
                          type="radio"
                          className="sr-only"
                          name={`ev-${k.id}`}
                          checked={puntajes[k.id] === n}
                          disabled={soloLectura}
                          onChange={() => {
                            setPuntajes({ ...puntajes, [k.id]: n });
                            setCambiado(true);
                          }}
                        />
                        <span aria-hidden="true">{n}</span>
                        <span className="sr-only">{`${n}: ${ESCALA_DESEMPENO[n - 1]}`}</span>
                      </label>
                    ))}
                  </div>
                  {err[k.id] && <p className="campo-msg-error">{err[k.id]}</p>}
                  {soloLectura ? (
                    comentarios[k.id] && <p className="dsp-comentario">{comentarios[k.id]}</p>
                  ) : (
                    <Campo etiqueta="Comentario (opcional)">
                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={comentarios[k.id]}
                        onChange={(e) => {
                          setComentarios({ ...comentarios, [k.id]: e.target.value });
                          setCambiado(true);
                        }}
                      />
                    </Campo>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </fieldset>

      {!sinIndicadores && <IndicadoresPersona key={`${d.publicada_en}`} d={d} soloLectura={!!d.publicada_en} />}

      {d.metas.length > 0 && (
        <fieldset className="grupo">
          <legend>Metas (% de cumplimiento, referencial)</legend>
          <ol className="dsp-metas">
            {d.metas.map((m) => (
              <li key={m.id} className="dsp-competencia">
                <strong>
                  {m.orden}. {m.texto}
                </strong>
                <div className="dsp-lado-a-lado">
                  <div className="dsp-columna dsp-columna-auto">
                    <h4>Autoevaluación</h4>
                    <span className="destacado">{m.cumplimiento_auto === null ? '—' : `${numero(m.cumplimiento_auto)} %`}</span>
                  </div>
                  <div className="dsp-columna">
                    {soloLectura ? (
                      <>
                        <h4>Evaluador</h4>
                        <span className="destacado">{metas[m.id] === '' ? '—' : `${numero(Number(metas[m.id]))} %`}</span>
                      </>
                    ) : (
                      <Campo etiqueta="Tu evaluación (%)" error={err[m.id]}>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={3}
                          value={metas[m.id]}
                          placeholder="0 a 100"
                          onChange={(e) => {
                            setMetas({ ...metas, [m.id]: e.target.value.replace(/\D/g, '') });
                            setCambiado(true);
                          }}
                        />
                      </Campo>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </fieldset>
      )}

      <fieldset className="grupo">
        <legend>Comentario general</legend>
        <div className="dsp-lado-a-lado">
          <div className="dsp-columna dsp-columna-auto">
            <h4>Autoevaluación</h4>
            <p className="dsp-comentario">{d.comentario_auto || <span className="secundario">Sin comentario.</span>}</p>
          </div>
          <div className="dsp-columna">
            {soloLectura ? (
              <>
                <h4>Evaluador</h4>
                <p className="dsp-comentario">{comentario || <span className="secundario">Sin comentario.</span>}</p>
              </>
            ) : (
              <Campo etiqueta="Tu comentario (opcional)" ayuda="La persona lo verá cuando publiques el resultado.">
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={comentario}
                  onChange={(e) => {
                    setComentario(e.target.value);
                    setCambiado(true);
                  }}
                />
              </Campo>
            )}
          </div>
        </div>
      </fieldset>

      {/* Desglose del puntaje final */}
      <div className="dsp-desglose" aria-live="polite">
        <h3>Puntaje final</h3>
        <table className="tabla dsp-tabla-desglose">
          <thead>
            <tr>
              <th scope="col">Componente</th>
              <th scope="col" className="num">Cumplimiento</th>
              <th scope="col" className="num">Puntaje</th>
              <th scope="col" className="num">Peso</th>
              <th scope="col" className="num">Aporte</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Competencias (promedio del evaluador)</th>
              <td className="num">—</td>
              <td className="num">{nota(promComp)}</td>
              <td className="num">{d.peso_competencias} %</td>
              <td className="num">{promComp === null ? '—' : nota((promComp * d.peso_competencias) / 100)}</td>
            </tr>
            {d.indicadores.map((i) => (
              <tr key={i.id}>
                <th scope="row">{i.nombre}</th>
                <td className="num">{pct(i.cumplimiento)}</td>
                <td className="num">{i.puntaje ?? '—'}</td>
                <td className="num">{i.peso} %</td>
                <td className="num">{i.puntaje === null ? '—' : nota((i.puntaje * i.peso) / 100)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={4}>
                Puntaje final
              </th>
              <td className="num">
                <strong>{nota(final)}</strong>
              </td>
            </tr>
          </tfoot>
        </table>
        <div className="dsp-resumen">
          <div>
            <span className="secundario">Promedio autoevaluación</span>
            <strong>{nota(d.promedio_auto)}</strong>
            {metasAuto.length > 0 && <span className="secundario">Metas: {numero(Math.round(metasAuto.reduce((a, b) => a + b, 0) / metasAuto.length))} %</span>}
          </div>
          <div>
            <span className="secundario">Puntaje final</span>
            <strong>{nota(final)}</strong>
            {!soloLectura && faltan > 0 && d.peso_competencias > 0 && <span className="secundario">Faltan {plural(faltan, 'competencia', 'competencias')}</span>}
            {!soloLectura && faltanInd.length > 0 && <span className="secundario">Faltan datos: {faltanInd.map((i) => i.nombre).join(', ')}</span>}
          </div>
          <div>
            <span className="secundario">Categoría</span>
            {cat ? <Badge tono={CATEGORIA[cat][1]}>{CATEGORIA[cat][0]}</Badge> : <span className="secundario">Se calcula al completar</span>}
          </div>
        </div>
        <p className="campo-ayuda">
          Puntaje final = promedio ponderado de competencias e indicadores. Destacado: 4,5 o más · Cumple: 3,5 o más · En desarrollo: 2,5 o más · Bajo lo
          esperado: menos de 2,5.
        </p>
        {!sinIndicadores && <TablaCumplimiento />}
      </div>

      {!soloLectura && (
        <div className="acciones">
          <button type="submit" className="btn" disabled={guardar.isPending || faltan > 0}>
            {guardar.isPending ? 'Guardando…' : faltan > 0 ? `Faltan ${plural(faltan, 'puntaje', 'puntajes')}` : d.evaluacion_en ? 'Guardar cambios' : 'Guardar evaluación'}
          </button>
          <button
            type="button"
            className="btn btn-sec"
            disabled={!d.evaluacion_en || cambiado || d.faltan.length > 0}
            title={
              !d.evaluacion_en
                ? 'Primero guarda la evaluación'
                : cambiado
                  ? 'Guarda los cambios antes de publicar'
                  : d.faltan.length
                    ? `Faltan datos: ${d.faltan.join(', ')}`
                    : undefined
            }
            onClick={() => {
              publicar.reset();
              setConfirmar(true);
            }}
          >
            Publicar resultado
          </button>
          {d.evaluacion_en && !cambiado && <span className="secundario">Guardada el {fechaHora(d.evaluacion_en)}</span>}
        </div>
      )}
      <Confirmar
        abierto={confirmar}
        titulo="¿Publicar el resultado?"
        textoConfirmar="Publicar resultado"
        ocupado={publicar.isPending}
        onConfirmar={() => publicar.mutate()}
        onCancelar={() => setConfirmar(false)}
      >
        <p>
          {d.nombres.split(' ')[0]} verá en su celular el puntaje final {nota(d.puntaje_final)}
          {d.categoria ? ` (“${CATEGORIA[d.categoria][0]}”)` : ''}, el desglose, tus comentarios, y podrá confirmar que tomó conocimiento. Los indicadores
          quedan congelados y ya no se puede modificar.
        </p>
        {publicar.isError && <ErrorMsg error={publicar.error} />}
      </Confirmar>
    </form>
  );
}

// ---------------------------------------------------------------------
// Nueva evaluación (ciclo)
// ---------------------------------------------------------------------
interface CompetenciaForm {
  clave: number;
  nombre: string;
  descripcion: string;
}
interface IndicadorForm {
  clave: number;
  tipo: TipoIndicador;
  nombre: string;
  unidad: string;
  peso: string;
  metaCursos: string;
  metaNota: string;
  metaPct: string;
}

let siguiente = 1;
const competencia = (nombre = '', descripcion = ''): CompetenciaForm => ({ clave: siguiente++, nombre, descripcion });
const indicador = (tipo: TipoIndicador): IndicadorForm => ({
  clave: siguiente++,
  tipo,
  nombre: tipo === 'personalizado' ? '' : TIPO_INDICADOR[tipo],
  unidad: '',
  peso: tipo === 'ventas' ? '30' : '20',
  metaCursos: tipo === 'capacitaciones' ? '2' : '',
  metaNota: tipo === 'notas_cursos' ? '5,5' : '',
  metaPct: tipo === 'asistencia' ? '95' : tipo === 'puntualidad' ? '90' : '',
});

/** Indicadores del formulario → lo que espera la API. */
const indicadoresParaApi = (indicadores: IndicadorForm[]) =>
  indicadores.map((i) => ({
    tipo: i.tipo,
    nombre: i.nombre.trim(),
    peso: Number(i.peso) || 0,
    ...(i.tipo === 'personalizado' && i.unidad.trim() ? { unidad: i.unidad.trim() } : {}),
    ...(i.tipo === 'capacitaciones' ? { metaCursos: Number(i.metaCursos) || 0 } : {}),
    ...(i.tipo === 'notas_cursos' ? { metaNota: Number(i.metaNota.replace(',', '.')) || 0 } : {}),
    ...(DE_MARCAJE.includes(i.tipo) ? { metaPct: Number(i.metaPct.replace(',', '.')) || 0 } : {}),
  }));

/** Editor de indicadores objetivos (al crear una evaluación y al cambiar los de una existente). */
function EditorIndicadores({ indicadores, setIndicadores, err, legend = 'Indicadores objetivos (opcional)' }: {
  indicadores: IndicadorForm[];
  setIndicadores: React.Dispatch<React.SetStateAction<IndicadorForm[]>>;
  err: Record<string, string>;
  legend?: string;
}) {
  const cambiarInd = (clave: number, cambios: Partial<IndicadorForm>) =>
    setIndicadores((is) => is.map((i) => (i.clave === clave ? { ...i, ...cambios } : i)));
  const pesoInd = indicadores.reduce((a, i) => a + (Number(i.peso) || 0), 0);
  return (
    <fieldset className="grupo">
      <legend>{legend}</legend>
      <p className="campo-ayuda">
        Cada indicador tiene un peso en el puntaje final; las competencias se quedan con el resto. Su cumplimiento (logro ÷ meta) se convierte a puntaje de 1 a 5.
      </p>
      {indicadores.length > 0 && (
        <ol className="enc-preguntas">
          {indicadores.map((ind, i) => (
            <li key={ind.clave} className="enc-pregunta">
              <div className="enc-pregunta-cabeza">
                <span className="eyebrow">{TIPO_INDICADOR[ind.tipo]}</span>
                <button type="button" className="btn-texto-peligro" onClick={() => setIndicadores((is) => is.filter((x) => x.clave !== ind.clave))}>
                  Quitar
                </button>
              </div>
              <div className="grilla-2">
                <Campo etiqueta="Nombre" error={err[`indicadores.${i}.nombre`]}>
                  <input
                    type="text"
                    value={ind.nombre}
                    onChange={(e) => cambiarInd(ind.clave, { nombre: e.target.value })}
                    maxLength={80}
                    placeholder={ind.tipo === 'personalizado' ? 'Ej.: Atenciones a clientes, NPS' : undefined}
                  />
                </Campo>
                <Campo etiqueta="Peso (%)" error={err[`indicadores.${i}.peso`]}>
                  <input type="text" inputMode="numeric" maxLength={3} value={ind.peso} onChange={(e) => cambiarInd(ind.clave, { peso: e.target.value.replace(/\D/g, '') })} />
                </Campo>
              </div>
              {ind.tipo === 'personalizado' && (
                <Campo etiqueta="Unidad (opcional)" error={err[`indicadores.${i}.unidad`]} ayuda="Ej.: atenciones, puntos, proyectos">
                  <input type="text" value={ind.unidad} onChange={(e) => cambiarInd(ind.clave, { unidad: e.target.value })} maxLength={40} />
                </Campo>
              )}
              {ind.tipo === 'capacitaciones' && (
                <Campo etiqueta="Cursos a completar en el período" error={err[`indicadores.${i}.metaCursos`]} ayuda="Se cuentan solos desde el módulo de Capacitaciones.">
                  <input type="text" inputMode="numeric" maxLength={2} value={ind.metaCursos} onChange={(e) => cambiarInd(ind.clave, { metaCursos: e.target.value.replace(/\D/g, '') })} />
                </Campo>
              )}
              {ind.tipo === 'notas_cursos' && (
                <Campo etiqueta="Nota promedio esperada (1,0 a 7,0)" error={err[`indicadores.${i}.metaNota`]}
                  ayuda="Se compara con el promedio de las notas que RRHH registra en los cursos completados del período.">
                  <input type="text" inputMode="decimal" maxLength={3} value={ind.metaNota} onChange={(e) => cambiarInd(ind.clave, { metaNota: e.target.value.replace(/[^\d,.]/g, '') })} />
                </Campo>
              )}
              {DE_MARCAJE.includes(ind.tipo) && (
                <Campo etiqueta={`${ind.tipo === 'asistencia' ? 'Asistencia' : 'Puntualidad'} esperada (%)`} error={err[`indicadores.${i}.metaPct`]}
                  ayuda={ind.tipo === 'asistencia'
                    ? 'Se calcula sola desde el marcaje: días con marcaje de entrada sobre los días laborales de su jornada (sin feriados, vacaciones ni permisos aprobados).'
                    : 'Se calcula sola desde el marcaje: días en que llegó a la hora (5 minutos de tolerancia) sobre los días que asistió.'}>
                  <input type="text" inputMode="decimal" maxLength={5} value={ind.metaPct} onChange={(e) => cambiarInd(ind.clave, { metaPct: e.target.value.replace(/[^\d,.]/g, '') })} />
                </Campo>
              )}
              {ind.tipo === 'ventas' && <p className="campo-ayuda">RRHH ingresa la meta y el logro en pesos de cada persona.</p>}
              {ind.tipo === 'personalizado' && <p className="campo-ayuda">RRHH ingresa la meta y el logro de cada persona.</p>}
            </li>
          ))}
        </ol>
      )}
      <div className="acciones">
        {(['ventas', 'capacitaciones', 'notas_cursos', 'asistencia', 'puntualidad', 'personalizado'] as const).map((t) => (
          <button
            key={t}
            type="button"
            className="btn btn-sec btn-sm"
            disabled={indicadores.length >= 6 || (t !== 'personalizado' && indicadores.some((i) => i.tipo === t))}
            onClick={() => setIndicadores((is) => [...is, indicador(t)])}
          >
            + {TIPO_INDICADOR[t]}
          </button>
        ))}
      </div>
      {indicadores.length > 0 && (
        <p className={pesoInd > 100 ? 'campo-msg-error' : 'texto-marca'} aria-live="polite">
          <strong>
            {pesoInd > 100
              ? `Los indicadores suman ${pesoInd} %: deben sumar 100 % o menos.`
              : reparto(100 - pesoInd, indicadores.map((i) => ({ nombre: i.nombre.trim() || TIPO_INDICADOR[i.tipo], peso: Number(i.peso) || 0 })))}
          </strong>
        </p>
      )}
      {err.indicadores && <p className="campo-msg-error">{err.indicadores}</p>}
      {indicadores.length > 0 && <TablaCumplimiento />}
    </fieldset>
  );
}

/** Cambiar los indicadores de una evaluación ya creada (mientras no tenga resultados publicados). */
function EditarIndicadores({ ciclo, onCerrar, onGuardado }: { ciclo: CicloFila; onCerrar: () => void; onGuardado: (msg: string) => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['desempeno', ciclo.id, 'config-indicadores'],
    queryFn: () => api<{ fecha_desde: string | null; fecha_hasta: string | null; indicadores: Indicador[] }>(`/admin/desempeno/${ciclo.id}/participantes`),
  });
  const [indicadores, setIndicadores] = useState<IndicadorForm[] | null>(null);
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  // Carga inicial desde lo que ya tiene el ciclo.
  if (q.data && indicadores === null) {
    const [d, h] = semestre();
    setFechaDesde(q.data.fecha_desde ?? d);
    setFechaHasta(q.data.fecha_hasta ?? h);
    setIndicadores(q.data.indicadores.map((i) => ({
      clave: siguiente++, tipo: i.tipo, nombre: i.nombre, unidad: i.unidad ?? '', peso: String(i.peso),
      metaCursos: i.meta_cursos ? String(i.meta_cursos) : '', metaNota: i.meta_nota ? String(i.meta_nota).replace('.', ',') : '', metaPct: i.meta_pct ? String(i.meta_pct).replace('.', ',') : '',
    })));
  }
  const guardar = useMutation({
    mutationFn: () => api(`/admin/desempeno/${ciclo.id}/indicadores`, {
      method: 'PUT',
      body: { indicadores: indicadoresParaApi(indicadores ?? []), ...(fechaDesde ? { fechaDesde } : {}), ...(fechaHasta ? { fechaHasta } : {}) },
    }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['desempeno'] });
      onGuardado(`Indicadores de “${ciclo.titulo}” actualizados. El puntaje final de cada persona ya los considera.`);
      onCerrar();
    },
  });
  const err = erroresPorCampo(guardar.error);

  return (
    <PanelLateral titulo="Indicadores de la evaluación" etiqueta={ciclo.titulo} onCerrar={onCerrar}>
      {q.isPending || indicadores === null ? (
        <Cargando />
      ) : q.isError ? (
        <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
      ) : (
        <form className="pila" noValidate onSubmit={(e) => { e.preventDefault(); guardar.mutate(); }}>
          <ErrorFormulario error={guardar.error} camposVisibles={['indicadores', 'fechaDesde', 'fechaHasta']} />
          <p className="secundario">Puedes agregar o cambiar indicadores mientras no hayas publicado resultados de esta evaluación. Las metas y logros ya ingresados se conservan si el indicador sigue igual.</p>
          <div className="grilla-2">
            <Campo etiqueta="Desde" error={err.fechaDesde}>
              <input type="date" value={fechaDesde} onChange={(e) => setFechaDesde(e.target.value)} />
            </Campo>
            <Campo etiqueta="Hasta" error={err.fechaHasta}>
              <input type="date" value={fechaHasta} min={fechaDesde || undefined} onChange={(e) => setFechaHasta(e.target.value)} />
            </Campo>
          </div>
          <p className="campo-ayuda">Los cursos completados (y sus notas) en este rango cuentan para los indicadores de capacitaciones.</p>
          <EditorIndicadores indicadores={indicadores} setIndicadores={setIndicadores as React.Dispatch<React.SetStateAction<IndicadorForm[]>>} err={err} legend="Indicadores objetivos" />
          <button type="submit" className="btn btn-grande" disabled={guardar.isPending || indicadores.reduce((a, i) => a + (Number(i.peso) || 0), 0) > 100}>
            {guardar.isPending ? 'Guardando…' : 'Guardar indicadores'}
          </button>
        </form>
      )}
    </PanelLateral>
  );
}

/** Competencias de partida, editables. */
const BASE = (): CompetenciaForm[] => [
  competencia('Calidad del trabajo', 'Hace su trabajo bien, con cuidado y pocos errores.'),
  competencia('Trabajo en equipo', 'Colabora con sus compañeros y aporta a los objetivos comunes.'),
  competencia('Compromiso', 'Muestra responsabilidad e interés por su trabajo y la empresa.'),
  competencia('Comunicación', 'Se expresa con claridad y escucha a los demás.'),
  competencia('Cumplimiento de plazos', 'Entrega lo comprometido a tiempo.'),
];

/** Semestre en curso: 1 de enero–30 de junio o 1 de julio–31 de diciembre. */
function semestre(): [string, string] {
  const [y, m] = hoyChile().split('-').map(Number);
  return m <= 6 ? [`${y}-01-01`, `${y}-06-30`] : [`${y}-07-01`, `${y}-12-31`];
}

function NuevoCiclo({ onCreado }: { onCreado: (msg: string) => void }) {
  const qc = useQueryClient();
  const d = useDestinatarios();
  const [titulo, setTitulo] = useState('Evaluación de desempeño 2026 – segundo semestre');
  const [descripcion, setDescripcion] = useState('');
  const [periodo, setPeriodo] = useState('Segundo semestre 2026');
  const [fechaDesde, setFechaDesde] = useState(() => semestre()[0]);
  const [fechaHasta, setFechaHasta] = useState(() => semestre()[1]);
  const [fechaLimite, setFechaLimite] = useState(hoyChile(21));
  const [competencias, setCompetencias] = useState<CompetenciaForm[]>(BASE);
  const [metas, setMetas] = useState<{ clave: number; texto: string }[]>([]);
  const [indicadores, setIndicadores] = useState<IndicadorForm[]>([]);

  const cambiar = (clave: number, cambios: Partial<CompetenciaForm>) =>
    setCompetencias((cs) => cs.map((c) => (c.clave === clave ? { ...c, ...cambios } : c)));
  const pesoInd = indicadores.reduce((a, i) => a + (Number(i.peso) || 0), 0);

  const crear = useMutation({
    mutationFn: () => {
      if (pesoInd > 100) throw new Error('Los pesos de los indicadores suman más de 100 %.');
      return api<{ id: string; participantes: number }>('/admin/desempeno', {
        method: 'POST',
        body: {
          titulo: titulo.trim(),
          ...(descripcion.trim() ? { descripcion: descripcion.trim() } : {}),
          ...(periodo.trim() ? { periodo: periodo.trim() } : {}),
          ...(fechaDesde ? { fechaDesde } : {}),
          ...(fechaHasta ? { fechaHasta } : {}),
          ...d.cuerpo(),
          ...(fechaLimite ? { fechaLimite } : {}),
          competencias: competencias.map((c) => ({ nombre: c.nombre.trim(), ...(c.descripcion.trim() ? { descripcion: c.descripcion.trim() } : {}) })),
          metas: metas.map((m) => ({ texto: m.texto.trim() })),
          indicadores: indicadoresParaApi(indicadores),
        },
      });
    },
    onSuccess: (r) => {
      onCreado(`“${titulo.trim()}” enviada a ${plural(r.participantes, 'persona', 'personas')}. Ya pueden hacer su autoevaluación desde el celular.`);
      void qc.invalidateQueries({ queryKey: ['desempeno'] });
      d.limpiar();
      setDescripcion('');
      setCompetencias(BASE());
      setMetas([]);
      setIndicadores([]);
    },
  });
  const err = erroresPorCampo(crear.error);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    crear.mutate();
  };

  return (
    <section className="tarjeta" aria-labelledby="t-nueva-evaluacion">
      <h2 id="t-nueva-evaluacion">Nueva evaluación</h2>
      <form onSubmit={submit} noValidate className="pila">
        <ErrorFormulario
          error={crear.error}
          camposVisibles={['titulo', 'descripcion', 'periodo', 'fechaDesde', 'fechaHasta', 'valorAlcance', 'fechaLimite', 'competencias', 'indicadores']}
        />
        <Campo etiqueta="Título" error={err.titulo}>
          <input type="text" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={150} />
        </Campo>
        <Campo etiqueta="Período" error={err.periodo} ayuda="Ej.: Segundo semestre 2026, Año 2026">
          <input type="text" value={periodo} onChange={(e) => setPeriodo(e.target.value)} maxLength={80} />
        </Campo>
        <div className="grilla-2">
          <Campo etiqueta="Desde" error={err.fechaDesde}>
            <input type="date" value={fechaDesde} onChange={(e) => setFechaDesde(e.target.value)} />
          </Campo>
          <Campo etiqueta="Hasta" error={err.fechaHasta}>
            <input type="date" value={fechaHasta} min={fechaDesde || undefined} onChange={(e) => setFechaHasta(e.target.value)} />
          </Campo>
        </div>
        <p className="campo-ayuda">Las capacitaciones completadas en este rango cuentan para el indicador de capacitaciones.</p>
        <Campo etiqueta="Mensaje para los colaboradores (opcional)" error={err.descripcion}>
          <textarea rows={2} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={2000} />
        </Campo>

        <fieldset className="grupo">
          <legend>Competencias (se evalúan de 1 a 5)</legend>
          {err.competencias && <p className="campo-msg-error">{err.competencias}</p>}
          <ol className="enc-preguntas">
            {competencias.map((c, i) => (
              <li key={c.clave} className="enc-pregunta">
                <div className="enc-pregunta-cabeza">
                  <span className="eyebrow">Competencia {i + 1}</span>
                  <button
                    type="button"
                    className="btn-texto-peligro"
                    onClick={() => setCompetencias((cs) => cs.filter((x) => x.clave !== c.clave))}
                    disabled={competencias.length === 1}
                  >
                    Quitar
                  </button>
                </div>
                <Campo etiqueta="Nombre" error={err[`competencias.${i}.nombre`]}>
                  <input type="text" value={c.nombre} onChange={(e) => cambiar(c.clave, { nombre: e.target.value })} maxLength={80} />
                </Campo>
                <Campo etiqueta="Qué se evalúa (opcional)" error={err[`competencias.${i}.descripcion`]}>
                  <input type="text" value={c.descripcion} onChange={(e) => cambiar(c.clave, { descripcion: e.target.value })} maxLength={300} />
                </Campo>
              </li>
            ))}
          </ol>
          <button type="button" className="btn btn-sec" onClick={() => setCompetencias((cs) => [...cs, competencia()])} disabled={competencias.length >= 15}>
            Agregar competencia
          </button>
        </fieldset>

        <EditorIndicadores indicadores={indicadores} setIndicadores={setIndicadores} err={err} />

        <fieldset className="grupo">
          <legend>Metas u objetivos (opcional, hasta 3)</legend>
          <p className="campo-ayuda">Metas cualitativas: la persona y el evaluador indican un % de cumplimiento. Son referenciales, no suman al puntaje final.</p>
          {metas.length > 0 && (
            <ol className="enc-preguntas">
              {metas.map((m, i) => (
                <li key={m.clave} className="enc-pregunta">
                  <div className="enc-pregunta-cabeza">
                    <span className="eyebrow">Meta {i + 1}</span>
                    <button type="button" className="btn-texto-peligro" onClick={() => setMetas((ms) => ms.filter((x) => x.clave !== m.clave))}>
                      Quitar
                    </button>
                  </div>
                  <Campo etiqueta="Meta" error={err[`metas.${i}.texto`]}>
                    <input
                      type="text"
                      value={m.texto}
                      onChange={(e) => setMetas((ms) => ms.map((x) => (x.clave === m.clave ? { ...x, texto: e.target.value } : x)))}
                      placeholder="Ej.: Ordenar el proceso de despacho de la bodega"
                      maxLength={300}
                    />
                  </Campo>
                </li>
              ))}
            </ol>
          )}
          <button type="button" className="btn btn-sec" onClick={() => setMetas((ms) => [...ms, { clave: siguiente++, texto: '' }])} disabled={metas.length >= 3}>
            Agregar meta
          </button>
        </fieldset>

        <Destinatarios d={d} error={err.valorAlcance} verbo="Se evaluará a" />
        <Campo etiqueta="Plazo para la autoevaluación (opcional)" error={err.fechaLimite} ayuda="Después de esa fecha ya no se puede enviar la autoevaluación.">
          <input type="date" value={fechaLimite} min={hoyChile()} onChange={(e) => setFechaLimite(e.target.value)} />
        </Campo>
        <button type="submit" className="btn btn-grande" disabled={crear.isPending || pesoInd > 100}>
          {crear.isPending ? 'Enviando…' : 'Iniciar evaluación'}
        </button>
      </form>
    </section>
  );
}
