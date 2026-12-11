import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { abrirPdf, api, qs } from '../api';
import { clp, CONTRATO, fecha, fechaHora, numero, periodo, plural } from '../format';
import type { LiquidacionDetalle, Liquidaciones, PeriodoLiquidaciones } from '../types';
import { Badge, Campo, Cargando, Confirmar, Encabezado, ErrorMsg, erroresPorCampo, Exito, Kpi, Vacio } from '../components/ui';

const pct = (t: number | string | null | undefined) =>
  t == null ? '' : ` ${(Number(t) * 100).toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;

type EstadoFirma = 'todas' | 'firmadas' | 'sin_firmar' | 'sin_enviar';
const ESTADOS_FIRMA: [EstadoFirma, string][] = [['todas', 'Todas'], ['firmadas', 'Firmadas'], ['sin_firmar', 'Sin firmar'], ['sin_enviar', 'Sin enviar']];
const estadoDeFirma = (f: { recibida_en: string | null; publicada_en: string | null }): Exclude<EstadoFirma, 'todas'> =>
  f.recibida_en ? 'firmadas' : f.publicada_en ? 'sin_firmar' : 'sin_enviar';

export function Remuneraciones() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const pedido = params.get('periodo') ?? '';
  const [sel, setSel] = useState<string | null>(null);
  const [filtro, setFiltro] = useState('');
  const [confirmar, setConfirmar] = useState(false);

  const q = useQuery({
    queryKey: ['liquidaciones', pedido || 'ultimo'],
    queryFn: () => api<Liquidaciones>(`/admin/liquidaciones${qs({ periodo: pedido })}`),
    placeholderData: keepPreviousData,
  });
  const p = q.data?.periodo ?? null;

  const recalcular = useMutation({
    mutationFn: () => api<{ periodo: string; liquidaciones: number }>('/admin/liquidaciones/recalcular', { method: 'POST', body: { periodo: p } }),
    onSettled: () => {
      setConfirmar(false);
      void qc.invalidateQueries({ queryKey: ['liquidaciones'] });
      void qc.invalidateQueries({ queryKey: ['liquidacion'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const periodos = useQuery({ queryKey: ['liquidaciones', 'periodos'], queryFn: () => api<PeriodoLiquidaciones[]>('/admin/liquidaciones/periodos/resumen') });
  const [nuevoMes, setNuevoMes] = useState('');
  const generar = useMutation({
    mutationFn: (periodo: string) => api<{ periodo: string; generadas: number; provisorio: boolean }>('/admin/liquidaciones/generar', { method: 'POST', body: { periodo } }),
    onSuccess: (r) => {
      setNuevoMes('');
      setSel(null);
      setParams({ periodo: r.periodo }, { replace: true });
      void qc.invalidateQueries({ queryKey: ['liquidaciones'] });
    },
  });
  const [confirmarEnvio, setConfirmarEnvio] = useState(false);
  const enviar = useMutation({
    mutationFn: () => api<{ periodo: string; enviadas: number }>('/admin/liquidaciones/enviar', { method: 'POST', body: { periodo: p } }),
    onSettled: () => {
      setConfirmarEnvio(false);
      void qc.invalidateQueries({ queryKey: ['liquidaciones'] });
    },
  });

  const [estadoFirma, setEstadoFirma] = useState<EstadoFirma>('todas');
  const filas = useMemo(() => {
    const t = filtro.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (!q.data) return [];
    return q.data.filas
      .filter((f) => estadoFirma === 'todas' || estadoDeFirma(f) === estadoFirma)
      .filter((f) => !t || `${f.nombres} ${f.apellidos} ${f.rut}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(t));
  }, [q.data, filtro, estadoFirma]);
  const conteoFirma = useMemo(() => {
    const c: Record<EstadoFirma, number> = { todas: 0, firmadas: 0, sin_firmar: 0, sin_enviar: 0 };
    for (const f of q.data?.filas ?? []) {
      c.todas++;
      c[estadoDeFirma(f)]++;
    }
    return c;
  }, [q.data]);

  const elegir = (id: string) => {
    setSel(id);
    if (window.matchMedia('(max-width: 1099px)').matches) requestAnimationFrame(() => document.getElementById('t-liq')?.scrollIntoView({ behavior: 'smooth' }));
  };

  const ind = q.data?.indicadores;
  const tot = q.data?.totales;

  return (
    <div className="pagina">
      <Encabezado
        titulo={p ? `Liquidaciones de sueldo · ${periodo(p)}` : 'Liquidaciones de sueldo'}
        bajada={
          ind
            ? `Indicadores Previred: UF $${Number(ind.uf).toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · UTM ${clp(ind.utm)} · ingreso mínimo ${clp(ind.imm)} · tope imponible ${numero(Number(ind.tope_afp_uf), 1)} UF`
            : q.data && p
              ? 'No hay indicadores Previred cargados para este período.'
              : undefined
        }
      >
        <Campo etiqueta="Período" className="campo-linea">
          <input
            type="month"
            value={pedido || p || ''}
            onChange={(e) => {
              setSel(null);
              setParams(e.target.value ? { periodo: e.target.value } : {}, { replace: true });
            }}
          />
        </Campo>
        <button type="button" className="btn btn-sec" disabled={!p || !q.data?.filas.length} onClick={() => { recalcular.reset(); setConfirmar(true); }}>
          Recalcular período
        </button>
        {tot && tot.enviadas < tot.cantidad && (
          <button type="button" className="btn" disabled={enviar.isPending} onClick={() => { enviar.reset(); setConfirmarEnvio(true); }}>
            Enviar al celular ({numero(tot.cantidad - tot.enviadas)})
          </button>
        )}
      </Encabezado>

      <section className="tarjeta meses" aria-labelledby="t-meses">
        <div className="fila-titulo">
          <h2 id="t-meses">Meses</h2>
          <form
            className="generar-mes"
            onSubmit={(e) => {
              e.preventDefault();
              if (nuevoMes) generar.mutate(nuevoMes);
            }}
          >
            <label htmlFor="nuevo-mes" className="sr-only">
              Mes a generar
            </label>
            <input id="nuevo-mes" type="month" value={nuevoMes} onChange={(e) => setNuevoMes(e.target.value)} />
            <button type="submit" className="btn btn-sec" disabled={!nuevoMes || generar.isPending}>
              {generar.isPending ? 'Generando…' : 'Generar liquidaciones del mes'}
            </button>
          </form>
        </div>
        {generar.isError && <ErrorMsg error={generar.error} />}
        {generar.isSuccess && (
          <Exito onCerrar={() => generar.reset()}>
            Se generaron {plural(generar.data.generadas, 'liquidación', 'liquidaciones')} de {periodo(generar.data.periodo)}.
            {generar.data.provisorio && ' Se calcularon con los indicadores Previred del mes anterior (provisorios) hasta que cargues los del mes.'}
            {' '}Revisa las novedades de cada persona y luego envíalas al celular.
          </Exito>
        )}
        <ul className="lista-meses">
          {periodos.data?.map((m) => (
            <li key={m.periodo}>
              <button type="button" className={m.periodo === p ? 'mes activo' : 'mes'} aria-pressed={m.periodo === p} onClick={() => { setSel(null); setParams({ periodo: m.periodo }, { replace: true }); }}>
                <strong>{periodo(m.periodo)}</strong>
                <span>{m.enviadas === 0 ? 'Sin enviar' : `${numero(m.firmadas)} de ${numero(m.cantidad)} firmadas`}</span>
                {m.provisorio && <Badge tono="alerta">Indicadores provisorios</Badge>}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {enviar.isSuccess && (
        <Exito onCerrar={() => enviar.reset()}>
          Se enviaron {plural(enviar.data.enviadas, 'liquidación', 'liquidaciones')} de {periodo(enviar.data.periodo)}. Cada persona la verá en “Mis liquidaciones” y deberá firmarla.
        </Exito>
      )}
      {enviar.isError && <ErrorMsg error={enviar.error} />}

      {recalcular.isSuccess && (
        <Exito onCerrar={() => recalcular.reset()}>
          Se recalcularon {plural(recalcular.data.liquidaciones, 'liquidación', 'liquidaciones')} de {periodo(recalcular.data.periodo)}.
        </Exito>
      )}
      {recalcular.isError && <ErrorMsg error={recalcular.error} />}

      {q.isPending ? (
        <Cargando />
      ) : q.isError ? (
        <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
      ) : !p || q.data.filas.length === 0 ? (
        <Vacio>{p ? `No hay liquidaciones para ${periodo(p)}.` : 'Aún no hay liquidaciones calculadas.'}</Vacio>
      ) : (
        <>
          {tot && (
            <section aria-label="Totales del período" className="grilla-kpi">
              <Kpi etiqueta="Total imponible" valor={clp(tot.imponible)} chico />
              <Kpi etiqueta="Total líquido" valor={clp(tot.liquido)} chico />
              <Kpi etiqueta="Costo total empresa" valor={clp(tot.costo)} chico />
              <Kpi
                etiqueta="Liquidaciones"
                valor={numero(tot.cantidad)}
                detalle={`${numero(tot.cantidad - tot.pendientes)} pagadas · ${numero(tot.pendientes)} pendientes`}
                chico
              />
              <Kpi
                etiqueta="Firmadas por el trabajador"
                valor={`${numero(tot.recibidas)} / ${numero(tot.enviadas)}`}
                detalle={tot.enviadas ? `${numero(tot.enviadas - tot.recibidas)} sin firmar · ${numero(tot.cantidad - tot.enviadas)} sin enviar` : 'Aún no se envían al celular'}
                chico
              />
            </section>
          )}
          <div className="grilla-detalle">
            <section className="tarjeta" aria-labelledby="t-tabla-liq">
              <div className="fila-titulo">
                <h2 id="t-tabla-liq">Liquidaciones ({numero(filas.length)})</h2>
                <div className="buscador buscador-chico">
                  <label htmlFor="filtro-liq" className="sr-only">
                    Filtrar por nombre o RUT
                  </label>
                  <input id="filtro-liq" type="search" placeholder="Filtrar por nombre o RUT" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
                </div>
              </div>
              <div className="filtro-firma" role="group" aria-label="Filtrar por estado de firma">
                {ESTADOS_FIRMA.map(([k, texto]) => (
                  <button key={k} type="button" className={estadoFirma === k ? 'chip activo' : 'chip'} aria-pressed={estadoFirma === k} onClick={() => setEstadoFirma(k)}>
                    {texto} <span>{numero(conteoFirma[k])}</span>
                  </button>
                ))}
              </div>
              <div className="tabla-scroll tabla-alta" aria-busy={q.isFetching}>
                <table className="tabla tabla-clic">
                  <caption className="sr-only">Liquidaciones del período. Selecciona un nombre para ver el detalle.</caption>
                  <thead>
                    <tr>
                      <th scope="col">Colaborador</th>
                      <th scope="col" className="num">Imponible</th>
                      <th scope="col" className="num">AFP</th>
                      <th scope="col" className="num">Salud</th>
                      <th scope="col" className="num">AFC</th>
                      <th scope="col" className="num">Impuesto</th>
                      <th scope="col" className="num">Líquido</th>
                      <th scope="col">Pago</th>
                      <th scope="col">Firma</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((f) => (
                      <tr key={f.id} onClick={() => elegir(f.id)} className={f.id === sel ? 'fila-activa' : undefined}>
                        <td>
                          <button type="button" className="enlace-fila" aria-pressed={f.id === sel} onClick={(e) => { e.stopPropagation(); elegir(f.id); }}>
                            {f.nombres.split(' ')[0]} {f.apellidos}
                          </button>
                        </td>
                        <td className="num">{clp(f.total_imponible)}</td>
                        <td className="num">{clp(f.descuento_afp)}</td>
                        <td className="num">{clp(f.descuento_salud)}</td>
                        <td className="num">{clp(f.descuento_afc)}</td>
                        <td className="num">{clp(f.impuesto)}</td>
                        <td className="num fuerte">{clp(f.liquido)}</td>
                        <td>{f.estado_pago === 'pagado' ? <Badge tono="ok">Pagada</Badge> : <Badge tono="alerta">Pendiente</Badge>}</td>
                        <td>
                          {f.recibida_en ? (
                            <Badge tono="ok">Firmada {fechaHora(f.recibida_en).slice(0, 10)}</Badge>
                          ) : f.publicada_en ? (
                            <Badge tono="info">Enviada, sin firmar</Badge>
                          ) : (
                            <Badge tono="alerta">Sin enviar</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filas.length === 0 && (
                  <Vacio>{filtro.trim() ? `Nadie coincide con “${filtro}”.` : 'No hay liquidaciones con este estado de firma.'}</Vacio>
                )}
              </div>
            </section>
            <aside className="tarjeta detalle-lateral" aria-labelledby="t-liq" aria-live="polite">
              {sel ? <DetalleLiquidacion id={sel} /> : (
                <>
                  <h2 id="t-liq">Detalle de la liquidación</h2>
                  <Vacio>Selecciona a un colaborador de la tabla para ver sus haberes, descuentos y el costo empresa.</Vacio>
                </>
              )}
            </aside>
          </div>
        </>
      )}

      <Confirmar
        abierto={confirmarEnvio}
        titulo={p ? `¿Enviar las liquidaciones de ${periodo(p)}?` : 'Enviar liquidaciones'}
        textoConfirmar="Sí, enviar"
        ocupado={enviar.isPending}
        onConfirmar={() => enviar.mutate()}
        onCancelar={() => setConfirmarEnvio(false)}
      >
        <p>
          Cada persona recibirá su liquidación en “Mis liquidaciones” del celular, con el detalle de haberes y descuentos y el PDF, y deberá firmarla
          con firma electrónica simple. Revisa que el período esté bien calculado antes de enviarlo.
        </p>
      </Confirmar>

      <Confirmar
        abierto={confirmar}
        titulo={p ? `¿Recalcular ${periodo(p)}?` : 'Recalcular período'}
        textoConfirmar="Sí, recalcular"
        ocupado={recalcular.isPending}
        onConfirmar={() => recalcular.mutate()}
        onCancelar={() => setConfirmar(false)}
      >
        <p>
          Se volverán a calcular las {numero(q.data?.filas.length ?? 0)} liquidaciones del período con los indicadores Previred cargados y los datos
          actuales de cada ficha (sueldo, AFP, salud, cargas). Las novedades del mes (horas extra, bonos y descuentos) se conservan, y las
          liquidaciones que el trabajador ya firmó no se modifican.
        </p>
      </Confirmar>
    </div>
  );
}

function Linea({ k, v, fuerte }: { k: string; v: number; fuerte?: boolean }) {
  return (
    <div className={fuerte ? 'linea linea-total' : 'linea'}>
      <dt>{k}</dt>
      <dd>{clp(v)}</dd>
    </div>
  );
}

function DetalleLiquidacion({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['liquidacion', id], queryFn: () => api<LiquidacionDetalle>(`/admin/liquidaciones/${id}`) });
  if (q.isPending)
    return (
      <>
        <h2 id="t-liq">Detalle de la liquidación</h2>
        <Cargando />
      </>
    );
  if (q.isError)
    return (
      <>
        <h2 id="t-liq">Detalle de la liquidación</h2>
        <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
      </>
    );
  const l = q.data;
  const hx = Number(l.horas_extra);
  const aportes = [
    ['Aporte empleador AFP', l.aporte_afp_empleador],
    ['Seguro social (empleador)', l.seguro_social_empleador],
    ['SIS (seguro de invalidez y sobrevivencia)', l.sis_empleador],
    ['Seguro de cesantía (empleador)', l.afc_empleador],
    ['Mutual de seguridad', l.mutual_empleador],
  ] as const;

  return (
    <>
      <span className="eyebrow">Liquidación {l.codigo} · {periodo(l.periodo)}</span>
      <h2 id="t-liq">
        {l.nombres} {l.apellidos}
      </h2>
      <p className="secundario">
        {l.rut} · {l.cargo ?? 'Sin cargo'} · contrato {(CONTRATO[l.tipo_contrato] ?? l.tipo_contrato).toLowerCase()}
      </p>
      <div className="acciones">
        {l.estado_pago === 'pagado' ? (
          <Badge tono="ok">Pagada{l.fecha_pago ? ` el ${fecha(l.fecha_pago)}` : ''}</Badge>
        ) : (
          <Badge tono="alerta">Pago pendiente</Badge>
        )}
        <button type="button" className="btn btn-sec btn-sm" onClick={() => void abrirPdf(`/admin/liquidaciones/${l.id}/pdf`)}>
          Ver PDF
        </button>
      </div>

      <h3>Haberes</h3>
      <dl className="lineas">
        <Linea k="Sueldo base" v={l.sueldo_base} />
        {l.monto_horas_extra > 0 && <Linea k={`Horas extra (${numero(hx, 1)} h, recargo 50 %)`} v={l.monto_horas_extra} />}
        {l.bonos > 0 && <Linea k="Bonos y comisiones" v={l.bonos} />}
        <Linea k="Gratificación legal (art. 50)" v={l.gratificacion} />
        <Linea k="Total imponible" v={l.total_imponible} fuerte />
        {l.asignacion_familiar > 0 && <Linea k="Asignación familiar" v={l.asignacion_familiar} />}
        {l.no_imponibles > 0 && <Linea k="No imponibles (colación y movilización)" v={l.no_imponibles} />}
        <Linea k="Total haberes" v={l.total_haberes} fuerte />
      </dl>

      <h3>Descuentos</h3>
      <dl className="lineas">
        <Linea k={`AFP ${l.afp ?? ''}${pct(l.tasa_afp)}`} v={l.descuento_afp} />
        <Linea k={`Salud · ${l.salud ?? '—'}${l.plan_isapre_uf != null ? ` (plan ${numero(Number(l.plan_isapre_uf), 2)} UF)` : ''}`} v={l.descuento_salud} />
        <Linea k="Seguro de cesantía" v={l.descuento_afc} />
        <Linea k={`Impuesto único (base ${clp(l.base_tributable)})`} v={l.impuesto} />
        {l.otros_descuentos > 0 && <Linea k="Otros descuentos" v={l.otros_descuentos} />}
        <Linea k="Total descuentos" v={l.total_descuentos} fuerte />
      </dl>

      <div className="liquido">
        <span>Líquido a pagar</span>
        <strong>{clp(l.liquido)}</strong>
      </div>

      <h3>Costo empresa</h3>
      <dl className="lineas">
        <Linea k="Total haberes" v={l.total_haberes} />
        {aportes.filter(([, v]) => v > 0).map(([k, v]) => (
          <Linea key={k} k={k} v={v} />
        ))}
        <Linea k="Costo total empresa" v={l.costo_empresa} fuerte />
      </dl>
      <p className="nota">Calculada el {fechaHora(l.calculado_en)}</p>

      <h3>Firma del trabajador</h3>
      {l.recibida_en ? (
        <p className="secundario">
          Firmada el {fechaHora(l.recibida_en)} desde la IP {l.recibida_ip ?? '—'}. Huella de la evidencia:{' '}
          <code className="huella">{l.firma_hash_evidencia?.slice(0, 16)}…</code>
        </p>
      ) : (
        <p className="secundario">{l.publicada_en ? 'Enviada al celular, aún sin firmar.' : 'Aún no se envía al celular.'}</p>
      )}

      <Novedades l={l} />
    </>
  );
}

/** Novedades del mes: lo que cambia de un mes a otro (horas extra, bonos, colación/movilización, otros descuentos). */
function Novedades({ l }: { l: LiquidacionDetalle }) {
  const qc = useQueryClient();
  const inicial = () => ({
    horasExtra: String(Number(l.horas_extra)).replace('.', ','),
    bonos: String(l.bonos),
    noImponibles: String(l.no_imponibles),
    otrosDescuentos: String(l.otros_descuentos),
  });
  const [v, setV] = useState(inicial);
  useEffect(() => setV(inicial()), [l.id, l.calculado_en]); // eslint-disable-line react-hooks/exhaustive-deps
  const guardar = useMutation({
    mutationFn: () =>
      api(`/admin/liquidaciones/${l.id}/novedades`, {
        method: 'PUT',
        body: {
          horasExtra: Number(v.horasExtra.replace(',', '.')) || 0,
          bonos: Number(v.bonos.replace(/\./g, '')) || 0,
          noImponibles: Number(v.noImponibles.replace(/\./g, '')) || 0,
          otrosDescuentos: Number(v.otrosDescuentos.replace(/\./g, '')) || 0,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['liquidacion', l.id] });
      void qc.invalidateQueries({ queryKey: ['liquidaciones'] });
    },
  });
  const err = erroresPorCampo(guardar.error);
  const bloqueada = !!l.recibida_en;
  const campo = (k: keyof ReturnType<typeof inicial>, etiqueta: string, ayuda?: string) => (
    <Campo etiqueta={etiqueta} error={err[k]} ayuda={ayuda}>
      <input type="text" inputMode="decimal" value={v[k]} disabled={bloqueada} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
    </Campo>
  );

  return (
    <form
      className="pila novedades"
      onSubmit={(e) => {
        e.preventDefault();
        guardar.mutate();
      }}
    >
      <h3>Novedades del mes</h3>
      {bloqueada ? (
        <p className="secundario">El trabajador ya firmó esta liquidación; no se puede modificar.</p>
      ) : (
        <p className="secundario">Al guardar se recalcula la liquidación (gratificación, cotizaciones e impuesto).</p>
      )}
      <div className="grilla-form">
        {campo('horasExtra', 'Horas extra', 'Recargo del 50 %')}
        {campo('bonos', 'Bonos y comisiones ($)', 'Imponibles')}
        {campo('noImponibles', 'Colación y movilización ($)', 'No imponibles')}
        {campo('otrosDescuentos', 'Otros descuentos ($)', 'Anticipos, préstamos, etc.')}
      </div>
      {guardar.isError && <ErrorMsg error={guardar.error} />}
      {guardar.isSuccess && <p className="texto-ok">Guardado y recalculado.</p>}
      {!bloqueada && (
        <button type="submit" className="btn" disabled={guardar.isPending}>
          {guardar.isPending ? 'Recalculando…' : 'Guardar y recalcular'}
        </button>
      )}
    </form>
  );
}
