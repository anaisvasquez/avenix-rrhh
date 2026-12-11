import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { clp, clpCorto, fechaLarga, nombreCorto, nombreMes, numero, periodo, plural } from '../format';
import type { Dashboard as DatosDashboard } from '../types';
import { Cargando, Encabezado, ErrorMsg, Kpi, Vacio } from '../components/ui';

/** Sección de la API → ruta del panel. */
const RUTAS: Record<string, { a: string; accion: string }> = {
  marcajes: { a: '/admin/marcajes', accion: 'Revisar' },
  empleados: { a: '/admin/empleados', accion: 'Ver' },
  remuneraciones: { a: '/admin/liquidaciones', accion: 'Ver' },
  solicitudes: { a: '/admin/solicitudes?estado=pendiente', accion: 'Revisar' },
  documentos: { a: '/admin/documentos', accion: 'Ver' },
};

export function Dashboard() {
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api<DatosDashboard>('/admin/dashboard') });
  const [grupo, setGrupo] = useState<'sede' | 'area'>('sede');

  if (q.isPending) return <Cargando />;
  if (q.isError) return <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />;
  const d = q.data;
  const rem = d.remuneraciones;
  const barras = grupo === 'sede' ? d.porSucursal : d.porArea;
  const max = Math.max(1, ...barras.map((b) => b.n));
  const [, mesHoy, diaHoy] = d.hoy.split('-').map(Number);

  // Cumpleaños agrupados por día.
  const porDia = new Map<number, typeof d.cumpleanios>();
  for (const c of d.cumpleanios) porDia.set(c.dia, [...(porDia.get(c.dia) ?? []), c]);

  return (
    <div className="pagina">
      <Encabezado antes={fechaLarga(d.hoy)} titulo="Resumen general" />

      <section aria-label="Indicadores" className="grilla-kpi">
        <Kpi
          etiqueta="Dotación"
          valor={numero(d.dotacion.total)}
          detalle={`${numero(d.dotacion.indefinidos)} indefinidos · ${numero(d.dotacion.plazo_fijo)} plazo fijo`}
          a="/admin/empleados"
        />
        <Kpi
          etiqueta="Ausentes hoy"
          valor={numero(d.dotacion.vacaciones + d.dotacion.licencia)}
          detalle={`${numero(d.dotacion.vacaciones)} vacaciones · ${numero(d.dotacion.licencia)} licencia médica`}
        />
        <Kpi
          etiqueta="Solicitudes por aprobar"
          valor={numero(d.solicitudesPendientes.n)}
          detalle={`${numero(Number(d.solicitudesPendientes.dias), 2)} días hábiles en total`}
          a="/admin/solicitudes?estado=pendiente"
        />
        <Kpi
          etiqueta="Firmas pendientes"
          valor={numero(d.firmasPendientes.pendientes)}
          detalle={plural(d.firmasPendientes.documentos, 'envío con firmas pendientes', 'envíos con firmas pendientes')}
          a="/admin/documentos"
        />
        {rem ? (
          <Kpi
            etiqueta={`Costo empresa · ${nombreMes(Number(rem.periodo.slice(5, 7)))}`}
            valor={clpCorto(rem.costo)}
            detalle={`Líquido ${clpCorto(rem.liquido)} · ${plural(rem.n, 'liquidación', 'liquidaciones')}`}
            a="/admin/liquidaciones"
          />
        ) : (
          <Kpi etiqueta="Costo empresa" valor="—" detalle="Aún no hay liquidaciones calculadas" />
        )}
      </section>

      <div className="grilla-2">
        <section className="tarjeta" aria-labelledby="t-alertas">
          <h2 id="t-alertas">Alertas de cumplimiento</h2>
          {d.alertas.length === 0 ? (
            <Vacio>Sin alertas por ahora.</Vacio>
          ) : (
            <ul className="lista-alertas">
              {d.alertas.map((a, i) => {
                const ruta = RUTAS[a.seccion];
                return (
                  <li key={i} className={`alerta alerta-${a.nivel}`}>
                    <span className="alerta-punto" aria-hidden="true" />
                    <div className="alerta-texto">
                      <span className="alerta-titulo">
                        <span className="sr-only">{a.nivel === 'alta' ? 'Prioridad alta: ' : 'Prioridad media: '}</span>
                        {a.titulo}
                      </span>
                      <span className="alerta-detalle">{a.seccion === 'remuneraciones' ? a.detalle.replace(/\d{4}-\d{2}/, (p) => periodo(p)) : a.detalle}</span>
                    </div>
                    {ruta && (
                      <Link to={ruta.a} className="alerta-accion">
                        {ruta.accion}
                        <span className="sr-only">: {a.titulo}</span>
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="tarjeta" aria-labelledby="t-dotacion">
          <div className="fila-titulo">
            <h2 id="t-dotacion">Dotación por {grupo === 'sede' ? 'sede' : 'área'}</h2>
            <div className="segmentado" role="group" aria-label="Agrupar dotación por">
              <button type="button" aria-pressed={grupo === 'sede'} onClick={() => setGrupo('sede')}>
                Sede
              </button>
              <button type="button" aria-pressed={grupo === 'area'} onClick={() => setGrupo('area')}>
                Área
              </button>
            </div>
          </div>
          <ul className="barras">
            {barras.map((b) => (
              <li key={b.nombre} className="barra">
                <span className="barra-etiqueta">{b.nombre}</span>
                <span className="barra-pista" aria-hidden="true">
                  <span className="barra-relleno" style={{ width: `${Math.round((100 * b.n) / max)}%` }} />
                </span>
                <span className="barra-valor">
                  {numero(b.n)}
                  <span className="sr-only"> personas</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="separado">
            <h3>Próximos cumpleaños</h3>
            {porDia.size === 0 ? (
              <Vacio>No hay más cumpleaños este mes.</Vacio>
            ) : (
              <ul className="lista-simple">
                {[...porDia.entries()].map(([dia, personas]) => (
                  <li key={dia}>
                    <strong>{dia === diaHoy ? 'Hoy' : `${dia} ${nombreMes(mesHoy).slice(0, 3)}`}</strong> ·{' '}
                    {personas.map((p, i) => (
                      <span key={i}>
                        {i > 0 && (i === personas.length - 1 ? ' y ' : ', ')}
                        {nombreCorto(p.nombres, p.apellidos)}
                        {personas.length === 1 && p.cargo ? `, ${p.cargo}` : ''}
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
      {rem && (
        <p className="nota-pie">
          Remuneraciones de {periodo(rem.periodo)}: costo empresa {clp(rem.costo)} · líquido {clp(rem.liquido)}
          {rem.pendientes_pago ? ` · ${plural(rem.pendientes_pago, 'liquidación pendiente', 'liquidaciones pendientes')} de pago` : ''}.
        </p>
      )}
    </div>
  );
}
