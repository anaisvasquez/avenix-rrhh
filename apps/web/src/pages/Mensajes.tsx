import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../api';
import { fechaHora, numero } from '../format';
import { Badge, Cargando, Encabezado, ErrorMsg, useDebounce, Vacio } from '../components/ui';
import { CATEGORIAS, type Categoria } from '../movil/MensajesMovil';
import './mensajes.css';

type EstadoHilo = 'abierto' | 'respondido' | 'cerrado';
type Filtro = 'sin_leer' | EstadoHilo | 'todos';

interface HiloPanel {
  id: string;
  asunto: string;
  categoria: Categoria;
  estado: EstadoHilo;
  sin_leer_rrhh: boolean;
  actualizado_en: string;
  empleado_id: string;
  nombres: string;
  apellidos: string;
  rut: string;
  cargo: string | null;
  ultimo_texto: string | null;
  ultimo_de_rrhh: boolean | null;
  cantidad: number;
}
interface ConversacionPanel extends HiloPanel {
  creado_en: string;
  mensajes: { id: string; texto: string; de_rrhh: boolean; creado_en: string; autor: string }[];
}
interface Contadores { sin_leer: number; abiertos: number; respondidos: number; cerrados: number; todos: number }

const FILTROS: [Filtro, string, keyof Contadores][] = [
  ['sin_leer', 'Sin leer', 'sin_leer'],
  ['abierto', 'Por responder', 'abiertos'],
  ['respondido', 'Respondidos', 'respondidos'],
  ['cerrado', 'Cerrados', 'cerrados'],
  ['todos', 'Todos', 'todos'],
];
const ESTADO: Record<EstadoHilo, [string, 'alerta' | 'ok' | 'neutro']> = {
  abierto: ['Por responder', 'alerta'],
  respondido: ['Respondido', 'ok'],
  cerrado: ['Cerrado', 'neutro'],
};

/** Bandeja de mensajes: las preguntas que los trabajadores envían desde su celular a RRHH. */
export function Mensajes() {
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [busqueda, setBusqueda] = useState('');
  const b = useDebounce(busqueda.trim(), 300);
  const [sel, setSel] = useState<string | null>(null);
  const contadores = useQuery({ queryKey: ['mensajes', 'contadores'], queryFn: () => api<Contadores>('/admin/mensajes/resumen/contadores'), refetchInterval: 60_000 });
  const bandeja = useQuery({
    queryKey: ['mensajes', 'bandeja', filtro, b],
    queryFn: () => api<HiloPanel[]>(`/admin/mensajes${qs({ estado: filtro === 'todos' ? undefined : filtro, q: b })}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

  return (
    <div className="pagina">
      <Encabezado titulo="Mensajes" bajada="Preguntas que los trabajadores envían a RRHH desde su celular. Respóndelas aquí y les llegará a su app." />
      <div className="grilla-detalle mensajes-grilla">
        <section className="tarjeta" aria-labelledby="t-bandeja">
          <h2 id="t-bandeja">Bandeja</h2>
          <div className="filtro-firma" role="group" aria-label="Filtrar mensajes">
            {FILTROS.map(([k, texto, campo]) => (
              <button key={k} type="button" className={filtro === k ? 'chip activo' : 'chip'} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>
                {texto} <span>{numero(contadores.data?.[campo] ?? 0)}</span>
              </button>
            ))}
          </div>
          <div className="buscador buscador-bloque">
            <label htmlFor="buscar-mensajes" className="sr-only">
              Buscar por nombre, RUT o asunto
            </label>
            <input id="buscar-mensajes" type="search" placeholder="Buscar por nombre, RUT o asunto" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
          </div>
          {bandeja.isPending ? (
            <Cargando />
          ) : bandeja.isError ? (
            <ErrorMsg error={bandeja.error} reintentar={() => void bandeja.refetch()} />
          ) : bandeja.data.length === 0 ? (
            <Vacio>{b ? `Nada coincide con “${b}”.` : filtro === 'sin_leer' ? 'No hay mensajes nuevos.' : 'No hay mensajes en esta bandeja.'}</Vacio>
          ) : (
            <ul className="bandeja" aria-busy={bandeja.isFetching}>
              {bandeja.data.map((h) => (
                <li key={h.id}>
                  <button type="button" className={`bandeja-item${h.id === sel ? ' activo' : ''}${h.sin_leer_rrhh ? ' nuevo' : ''}`} aria-pressed={h.id === sel} onClick={() => setSel(h.id)}>
                    <span className="bandeja-fila">
                      <strong>
                        {h.nombres.split(' ')[0]} {h.apellidos}
                      </strong>
                      <span className="secundario">{fechaHora(h.actualizado_en).slice(0, 10)}</span>
                    </span>
                    <span className="bandeja-asunto">{h.asunto}</span>
                    <span className="secundario bandeja-resumen">
                      {h.ultimo_de_rrhh ? 'RRHH: ' : ''}
                      {h.ultimo_texto}
                    </span>
                    <span className="bandeja-fila">
                      <span className="eyebrow">{CATEGORIAS[h.categoria]}</span>
                      {h.sin_leer_rrhh ? <Badge tono="info">Nuevo</Badge> : <Badge tono={ESTADO[h.estado][1]}>{ESTADO[h.estado][0]}</Badge>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="tarjeta detalle-lateral" aria-labelledby="t-conversacion" aria-live="polite">
          {sel ? (
            <Conversacion id={sel} />
          ) : (
            <>
              <h2 id="t-conversacion">Conversación</h2>
              <Vacio>Selecciona un mensaje de la bandeja para leerlo y responder.</Vacio>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function Conversacion({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['mensajes', 'hilo', id], queryFn: () => api<ConversacionPanel>(`/admin/mensajes/${id}`) });
  const [texto, setTexto] = useState('');
  const fin = useRef<HTMLDivElement>(null);
  const refrescar = () => {
    void qc.invalidateQueries({ queryKey: ['mensajes', 'bandeja'] });
    void qc.invalidateQueries({ queryKey: ['mensajes', 'contadores'] });
  };
  // Al abrirla queda leída: se actualizan la bandeja y el contador del menú.
  useEffect(() => {
    if (q.isSuccess) refrescar();
  }, [q.isSuccess, id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Llaves: en navegadores nuevos scrollIntoView devuelve una promesa y React no acepta que el efecto devuelva algo.
  useEffect(() => {
    void fin.current?.scrollIntoView({ block: 'end' });
  }, [q.data?.mensajes.length]);
  useEffect(() => {
    setTexto('');
  }, [id]);

  const responder = useMutation({
    mutationFn: () => api<ConversacionPanel>(`/admin/mensajes/${id}`, { method: 'POST', body: { texto: texto.trim() } }),
    onSuccess: (c) => {
      setTexto('');
      qc.setQueryData(['mensajes', 'hilo', id], c);
      refrescar();
    },
  });
  const cambiarEstado = useMutation({
    mutationFn: (accion: 'cerrar' | 'reabrir') => api(`/admin/mensajes/${id}/${accion}`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['mensajes', 'hilo', id] });
      refrescar();
    },
  });

  if (q.isPending) return <Cargando />;
  if (q.isError) return <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />;
  const c = q.data;

  return (
    <>
      <span className="eyebrow">{CATEGORIAS[c.categoria]}</span>
      <h2 id="t-conversacion">{c.asunto}</h2>
      <p className="secundario">
        {c.nombres} {c.apellidos} · {c.rut}
        {c.cargo ? ` · ${c.cargo}` : ''}
      </p>
      <div className="acciones">
        <Badge tono={ESTADO[c.estado][1]}>{ESTADO[c.estado][0]}</Badge>
        {c.estado === 'cerrado' ? (
          <button type="button" className="btn btn-sec btn-sm" disabled={cambiarEstado.isPending} onClick={() => cambiarEstado.mutate('reabrir')}>
            Reabrir
          </button>
        ) : (
          <button type="button" className="btn btn-sec btn-sm" disabled={cambiarEstado.isPending} onClick={() => cambiarEstado.mutate('cerrar')}>
            Cerrar conversación
          </button>
        )}
      </div>
      {cambiarEstado.isError && <ErrorMsg error={cambiarEstado.error} />}
      <div className="chat" aria-label="Mensajes">
        {c.mensajes.map((m) => (
          <div key={m.id} className={m.de_rrhh ? 'burbuja burbuja-rrhh' : 'burbuja burbuja-trabajador'}>
            <span className="burbuja-autor">{m.de_rrhh ? `RRHH · ${m.autor}` : m.autor}</span>
            <p>{m.texto}</p>
            <span className="burbuja-hora">{fechaHora(m.creado_en)}</span>
          </div>
        ))}
        <div ref={fin} />
      </div>
      <form
        className="pila responder"
        onSubmit={(e) => {
          e.preventDefault();
          if (texto.trim()) responder.mutate();
        }}
      >
        <label htmlFor="respuesta" className="sr-only">
          Escribe tu respuesta
        </label>
        <textarea id="respuesta" rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={`Responder a ${c.nombres.split(' ')[0]}…`} maxLength={4000} />
        {responder.isError && <ErrorMsg error={responder.error} />}
        <button type="submit" className="btn" disabled={!texto.trim() || responder.isPending}>
          {responder.isPending ? 'Enviando…' : c.estado === 'cerrado' ? 'Responder y reabrir' : 'Enviar respuesta'}
        </button>
      </form>
    </>
  );
}
