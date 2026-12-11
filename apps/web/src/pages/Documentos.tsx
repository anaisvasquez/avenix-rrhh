import { useMemo, useState, type FormEvent } from 'react';
import { EliminarEnvio } from '../components/EliminarEnvio';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { abrirPdf, api, qs } from '../api';
import { fecha, fechaHora, numero, periodo, plural } from '../format';
import type { Dashboard, DestinatarioDoc, EmpleadoFila, Envio, Plantilla, Representante } from '../types';
import {
  Badge, Campo, Cargando, Encabezado, ErrorFormulario, ErrorMsg, erroresPorCampo, Exito, PanelLateral, useDebounce, Vacio,
} from '../components/ui';
import { useCatalogos } from './Empleados';

const ALCANCE: Record<Envio['alcance'], string> = {
  todos: 'Toda la empresa',
  area: 'Un área',
  sucursal: 'Una sede',
  persona: 'Una persona',
};

const TIPOS = [
  'Protocolo Ley Karin',
  'Pacto de horas extraordinarias',
  'Reglamento Interno (RIOHS)',
  'Anexo de contrato',
  'Liquidación de sueldo',
  'Comunicado interno',
];

export function Documentos() {
  const q = useQuery({ queryKey: ['documentos'], queryFn: () => api<Envio[]>('/admin/documentos') });
  const [verFaltan, setVerFaltan] = useState<Envio | null>(null);
  const [enviado, setEnviado] = useState<string | null>(null);
  const qc = useQueryClient();
  const eliminado = (msg: string) => {
    setEnviado(msg);
    void qc.invalidateQueries({ queryKey: ['documentos'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  return (
    <div className="pagina">
      <Encabezado titulo="Documentos y firmas" bajada="Firma electrónica simple (Ley 19.799) con registro de fecha, IP, dispositivo y ubicación" />
      {enviado && <Exito onCerrar={() => setEnviado(null)}>{enviado}</Exito>}
      <div className="grilla-detalle">
        <section className="tarjeta" aria-labelledby="t-envios">
          <h2 id="t-envios">Envíos</h2>
          {q.isPending ? (
            <Cargando />
          ) : q.isError ? (
            <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
          ) : q.data.length === 0 ? (
            <Vacio>Aún no hay documentos enviados.</Vacio>
          ) : (
            <ul className="lista-envios">
              {q.data.map((e) => {
                const pct = e.total ? Math.round((100 * e.firmados) / e.total) : 0;
                const faltan = e.total - e.firmados;
                return (
                  <li key={e.id} className="envio">
                    <div className="envio-cabecera">
                      <div>
                        <span className="eyebrow">{e.tipo}</span>
                        <strong className="destacado">{e.titulo}</strong>
                        <p className="secundario">
                          {ALCANCE[e.alcance]}
                          {e.periodo ? ` · período ${periodo(e.periodo)}` : ''} · enviado el {fechaHora(e.creado_en).slice(0, 10)}
                          {e.fecha_limite ? ` · vence el ${fecha(e.fecha_limite)}` : ''}
                        </p>
                        {e.representante && (
                          <p className="secundario">
                            Por el empleador: {e.representante}, RUT {e.representante_rut}
                          </p>
                        )}
                      </div>
                      {e.requiere_firma ? (
                        <div className="envio-cifra">
                          <strong>
                            {numero(e.firmados)} / {numero(e.total)}
                          </strong>
                          <span className="secundario">firmados</span>
                        </div>
                      ) : (
                        <Badge tono="info">Informativo · {plural(e.total, 'destinatario', 'destinatarios')}</Badge>
                      )}
                    </div>
                    {e.requiere_firma && (
                      <>
                        <div
                          className="progreso"
                          role="progressbar"
                          aria-label={`Avance de firmas: ${e.titulo}`}
                          aria-valuemin={0}
                          aria-valuemax={e.total}
                          aria-valuenow={e.firmados}
                          aria-valuetext={`${e.firmados} de ${e.total} firmados (${pct} %)`}
                        >
                          <span style={{ width: `${pct}%` }} />
                        </div>
                        <div className="acciones">
                          <button type="button" className="btn btn-sec btn-sm" onClick={() => setVerFaltan(e)}>
                            Ver firmas: {numero(e.firmados)} firmaron · {numero(faltan)} faltan
                          </button>
                          {faltan === 0 && <Badge tono="ok">Todos firmaron</Badge>}
                          <EliminarEnvio
                            ruta={`/admin/documentos/${e.id}/eliminar`}
                            nombre={e.titulo}
                            tipo="documento"
                            hechos={e.firmados ? `${plural(e.firmados, 'persona ya lo firmó', 'personas ya lo firmaron')}` : null}
                            onEliminado={eliminado}
                          />
                        </div>
                      </>
                    )}
                    {!e.requiere_firma && (
                      <div className="acciones">
                        <EliminarEnvio ruta={`/admin/documentos/${e.id}/eliminar`} nombre={e.titulo} tipo="documento" onEliminado={eliminado} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <NuevoEnvio onEnviado={setEnviado} />
      </div>
      {verFaltan && <Firmas envio={verFaltan} onCerrar={() => setVerFaltan(null)} />}
    </div>
  );
}

type FiltroFirma = 'todos' | 'firmado' | 'visto' | 'pendiente';
const FILTROS_FIRMA: [FiltroFirma, string][] = [['todos', 'Todos'], ['firmado', 'Firmaron'], ['visto', 'Vieron sin firmar'], ['pendiente', 'Sin abrir']];

/** Destinatarios de un envío con filtros por estado de firma y búsqueda por nombre o RUT. */
function Firmas({ envio, onCerrar }: { envio: Envio; onCerrar: () => void }) {
  const q = useQuery({ queryKey: ['documentos', envio.id, 'destinatarios'], queryFn: () => api<DestinatarioDoc[]>(`/admin/documentos/${envio.id}/destinatarios`) });
  const [filtro, setFiltro] = useState<FiltroFirma>(envio.firmados < envio.total ? 'pendiente' : 'todos');
  const [busqueda, setBusqueda] = useState('');
  const plano = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const conteo = useMemo(() => {
    const c: Record<FiltroFirma, number> = { todos: 0, firmado: 0, visto: 0, pendiente: 0 };
    for (const d of q.data ?? []) {
      c.todos++;
      c[d.estado]++;
    }
    return c;
  }, [q.data]);
  const lista = useMemo(() => {
    const t = plano(busqueda.trim());
    return (q.data ?? [])
      .filter((d) => filtro === 'todos' || d.estado === filtro)
      .filter((d) => !t || plano(`${d.nombres} ${d.apellidos} ${d.rut}`).includes(t) || d.rut.replace(/\./g, '').includes(t.replace(/\./g, '')));
  }, [q.data, filtro, busqueda]);

  return (
    <PanelLateral titulo="Firmas del documento" etiqueta={envio.titulo} onCerrar={onCerrar}>
      {q.isPending ? (
        <Cargando />
      ) : q.isError ? (
        <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
      ) : (
        <>
          <div className="filtro-firma" role="group" aria-label="Filtrar por estado de firma">
            {FILTROS_FIRMA.map(([k, texto]) => (
              <button key={k} type="button" className={filtro === k ? 'chip activo' : 'chip'} aria-pressed={filtro === k} onClick={() => setFiltro(k)}>
                {texto} <span>{numero(conteo[k])}</span>
              </button>
            ))}
          </div>
          <div className="buscador buscador-bloque">
            <label htmlFor="buscar-firmas" className="sr-only">
              Buscar por nombre o RUT
            </label>
            <input id="buscar-firmas" type="search" placeholder="Buscar por nombre o RUT" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
          </div>
          {lista.length === 0 ? (
            <Vacio>{busqueda.trim() ? `Nadie coincide con “${busqueda}”.` : filtro === 'firmado' ? 'Aún nadie ha firmado.' : 'No hay personas en este estado.'}</Vacio>
          ) : (
            <ul className="lista-personas">
              {lista.map((d) => (
                <li key={d.id}>
                  <div>
                    <strong>
                      {d.nombres} {d.apellidos}
                    </strong>
                    <span className="secundario">
                      {d.rut}
                      {d.cargo ? ` · ${d.cargo}` : ''}
                    </span>
                  </div>
                  <div className="persona-estado">
                    {d.estado === 'firmado' ? (
                      <Badge tono="ok">Firmó{d.firmado_en ? ` ${fechaHora(d.firmado_en).slice(0, 10)}` : ''}</Badge>
                    ) : d.estado === 'visto' ? (
                      <Badge tono="info">Visto{d.visto_en ? ` ${fechaHora(d.visto_en).slice(0, 10)}` : ''}</Badge>
                    ) : (
                      <Badge tono="alerta">Sin abrir</Badge>
                    )}
                    {d.tiene_archivo && (
                      <button type="button" className="btn btn-sec btn-sm" onClick={() => void abrirPdf(`/admin/documentos/destinatarios/${d.id}/archivo`)}>
                        {d.estado === 'firmado' ? 'PDF firmado' : 'PDF'}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </PanelLateral>
  );
}

// ---------------------------------------------------------------------
// Nuevo envío
// ---------------------------------------------------------------------
function NuevoEnvio({ onEnviado }: { onEnviado: (msg: string) => void }) {
  const qc = useQueryClient();
  const catalogos = useCatalogos();
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/admin/dashboard') });
  const [tipo, setTipo] = useState(TIPOS[0]);
  const [titulo, setTitulo] = useState('');
  const [alcance, setAlcance] = useState<Envio['alcance']>('todos');
  const [valor, setValor] = useState('');
  const [persona, setPersona] = useState<EmpleadoFila | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const bq = useDebounce(busqueda.trim(), 300);
  const [fechaLimite, setFechaLimite] = useState('');
  const [requiereFirma, setRequiereFirma] = useState(true);
  const [archivoUrl, setArchivoUrl] = useState('');
  const plantillas = useQuery({ queryKey: ['plantillas'], queryFn: () => api<Plantilla[]>('/admin/plantillas') });
  const representantes = useQuery({ queryKey: ['representantes'], queryFn: () => api<Representante[]>('/admin/representantes') });
  const [codigo, setCodigo] = useState('');
  const [parametros, setParametros] = useState<Record<string, string>>({});
  const [representanteId, setRepresentanteId] = useState('');
  const plantilla = plantillas.data?.find((p) => p.codigo === codigo) ?? null;

  const elegirPlantilla = (c: string) => {
    setCodigo(c);
    const p = plantillas.data?.find((x) => x.codigo === c);
    setParametros(Object.fromEntries((p?.parametros ?? []).map((x) => [x.campo, x.defecto ?? ''])));
  };
  const cuerpoPlantilla = () => ({ parametros, ...(representanteId ? { representanteId } : {}) });
  const vistaPrevia = useMutation({
    // Con destinatario "Una persona", la vista previa usa sus datos; si no, los de la primera persona activa.
    mutationFn: () => abrirPdf(`/admin/plantillas/${codigo}/vista-previa`, {
      method: 'POST',
      body: { ...cuerpoPlantilla(), ...(alcance === 'persona' && persona ? { empleadoId: persona.id } : {}) },
    }),
  });

  const resultados = useQuery({
    queryKey: ['empleados', { q: bq, limite: 8 }],
    queryFn: () => api<{ total: number; filas: EmpleadoFila[] }>(`/admin/empleados${qs({ q: bq, limite: 8 })}`),
    enabled: alcance === 'persona' && bq.length >= 2 && !persona,
  });

  const enviar = useMutation({
    mutationFn: () => {
      const cuerpo: Record<string, unknown> = plantilla
        ? { plantilla: plantilla.codigo, ...cuerpoPlantilla(), alcance, requiereFirma, ...(titulo.trim() ? { titulo: titulo.trim() } : {}) }
        : { tipo, titulo: titulo.trim() || tipo, alcance, requiereFirma };
      if (alcance === 'persona' && persona) cuerpo.valorAlcance = persona.id;
      else if (alcance !== 'todos' && valor) cuerpo.valorAlcance = valor;
      if (fechaLimite) cuerpo.fechaLimite = fechaLimite;
      if (!plantilla && archivoUrl.trim()) cuerpo.archivoUrl = archivoUrl.trim();
      return api<{ id: string; destinatarios: number }>('/admin/documentos', { method: 'POST', body: cuerpo });
    },
    onSuccess: (r) => {
      const nombre = titulo.trim() || plantilla?.titulo || tipo;
      onEnviado(`“${nombre}” enviado a ${plural(r.destinatarios, 'persona', 'personas')}${plantilla ? ', cada una con su PDF personal' : ''}.`);
      void qc.invalidateQueries({ queryKey: ['documentos'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      setTitulo('');
      setValor('');
      setPersona(null);
      setBusqueda('');
      setFechaLimite('');
      setArchivoUrl('');
    },
  });
  const err = erroresPorCampo(enviar.error);

  const cambiarAlcance = (a: Envio['alcance']) => {
    setAlcance(a);
    setValor('');
    setPersona(null);
    setBusqueda('');
  };

  // Alcance estimado con la dotación del dashboard (por nombre de sede/área).
  const alcanceEstimado = (() => {
    if (!dash.data || !catalogos.data) return null;
    if (alcance === 'todos') return dash.data.dotacion.total;
    if (alcance === 'persona') return persona ? 1 : null;
    const lista = alcance === 'area' ? catalogos.data.areas : catalogos.data.sucursales;
    const nombre = lista.find((x) => x.id === valor)?.nombre;
    const conteo = alcance === 'area' ? dash.data.porArea : dash.data.porSucursal;
    return nombre ? conteo.find((c) => c.nombre === nombre)?.n ?? 0 : null;
  })();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    enviar.mutate();
  };

  return (
    <section className="tarjeta" aria-labelledby="t-nuevo-envio">
      <h2 id="t-nuevo-envio">Nuevo envío</h2>
      <form onSubmit={submit} noValidate className="pila">
        <ErrorFormulario error={enviar.error} camposVisibles={['tipo', 'titulo', 'valorAlcance', 'fechaLimite', 'archivoUrl']} />
        <Campo etiqueta="Plantilla" ayuda={plantilla ? plantilla.descripcion : 'Con plantilla, AVENIX genera un PDF con el logo y los datos de cada persona.'}>
          <select value={codigo} onChange={(e) => elegirPlantilla(e.target.value)}>
            <option value="">Sin plantilla (enlace a un PDF)</option>
            {plantillas.data?.map((p) => (
              <option key={p.codigo} value={p.codigo}>
                {p.titulo}
              </option>
            ))}
          </select>
        </Campo>
        {plantilla ? (
          <fieldset className="grupo">
            <legend>Datos del documento</legend>
            {plantilla.parametros.map((prm) => (
              <Campo key={prm.campo} etiqueta={prm.etiqueta + (prm.requerido ? '' : ' (opcional)')} ayuda={prm.ayuda}>
                <input
                  type={prm.tipo === 'fecha' ? 'date' : 'text'}
                  value={parametros[prm.campo] ?? ''}
                  onChange={(e) => setParametros({ ...parametros, [prm.campo]: e.target.value })}
                />
              </Campo>
            ))}
            <Campo etiqueta="Firma por el empleador" ayuda="Su nombre y RUT aparecen en el documento como representante del empleador.">
              <select value={representanteId} onChange={(e) => setRepresentanteId(e.target.value)}>
                <option value="">Yo (quien envía)</option>
                {representantes.data?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nombres} {r.apellidos} · {r.rut}
                  </option>
                ))}
              </select>
            </Campo>
            <button type="button" className="btn btn-sec" disabled={vistaPrevia.isPending} onClick={() => vistaPrevia.mutate()}>
              {vistaPrevia.isPending ? 'Generando…' : 'Ver vista previa'}
            </button>
            {vistaPrevia.isError && <ErrorMsg error={vistaPrevia.error} />}
          </fieldset>
        ) : (
          <>
            <Campo etiqueta="Tipo de documento" error={err.tipo}>
              <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
                {TIPOS.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </Campo>
            <Campo etiqueta="Título" error={err.titulo} ayuda={!titulo ? `Si lo dejas vacío se usará “${tipo}”.` : undefined}>
              <input type="text" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={tipo} />
            </Campo>
          </>
        )}

        <fieldset className="grupo">
          <legend>Destinatarios</legend>
          <div className="opciones-2">
            {(Object.keys(ALCANCE) as Envio['alcance'][]).map((a) => (
              <label key={a} className="opcion">
                <input type="radio" name="alcance" value={a} checked={alcance === a} onChange={() => cambiarAlcance(a)} />
                <span>{{ todos: 'Todos', area: 'Área', sucursal: 'Sede', persona: 'Persona' }[a]}</span>
              </label>
            ))}
          </div>

          {alcance === 'area' && (
            <Campo etiqueta="Área" error={err.valorAlcance}>
              <select value={valor} onChange={(e) => setValor(e.target.value)}>
                <option value="">Elige un área</option>
                {catalogos.data?.areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nombre}
                  </option>
                ))}
              </select>
            </Campo>
          )}
          {alcance === 'sucursal' && (
            <Campo etiqueta="Sede" error={err.valorAlcance}>
              <select value={valor} onChange={(e) => setValor(e.target.value)}>
                <option value="">Elige una sede</option>
                {catalogos.data?.sucursales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </Campo>
          )}
          {alcance === 'persona' &&
            (persona ? (
              <div className="persona-elegida">
                <span>
                  <strong>
                    {persona.nombres} {persona.apellidos}
                  </strong>
                  <span className="secundario"> · {persona.rut}</span>
                </span>
                <button type="button" className="btn btn-sec btn-sm" onClick={() => setPersona(null)}>
                  Cambiar
                </button>
              </div>
            ) : (
              <>
                <Campo etiqueta="Buscar persona" error={err.valorAlcance} ayuda="Escribe al menos 2 letras del nombre, cargo o RUT.">
                  <input type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} autoComplete="off" />
                </Campo>
                {resultados.isFetching && <Cargando texto="Buscando…" />}
                {resultados.data && (
                  <ul className="resultados" aria-label="Resultados de la búsqueda">
                    {resultados.data.filas.length === 0 && <li className="secundario">Sin resultados.</li>}
                    {resultados.data.filas.map((p) => (
                      <li key={p.id}>
                        <button type="button" onClick={() => setPersona(p)}>
                          <strong>
                            {p.nombres} {p.apellidos}
                          </strong>
                          <span className="secundario">
                            {p.rut} · {p.cargo ?? 'Sin cargo'}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ))}
          {alcanceEstimado !== null && (
            <p className="texto-marca" aria-live="polite">
              <strong>Llegará a {plural(alcanceEstimado, 'persona', 'personas')}</strong>
            </p>
          )}
        </fieldset>

        {!plantilla && (
          <Campo etiqueta="Enlace al archivo PDF (opcional)" error={err.archivoUrl} ayuda="La carga directa de archivos se habilitará más adelante.">
            <input type="url" placeholder="https://" value={archivoUrl} onChange={(e) => setArchivoUrl(e.target.value)} />
          </Campo>
        )}
        <Campo etiqueta="Fecha límite de firma (opcional)" error={err.fechaLimite}>
          <input type="date" value={fechaLimite} onChange={(e) => setFechaLimite(e.target.value)} />
        </Campo>
        <label className="interruptor">
          <input type="checkbox" checked={requiereFirma} onChange={(e) => setRequiereFirma(e.target.checked)} />
          <span>Requiere firma del colaborador</span>
        </label>
        <button type="submit" className="btn btn-grande" disabled={enviar.isPending}>
          {enviar.isPending ? 'Enviando…' : requiereFirma ? 'Enviar a firma' : 'Enviar documento'}
        </button>
      </form>
    </section>
  );
}
