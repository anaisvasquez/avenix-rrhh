import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, qs } from '../api';
import { distancia, fecha, hoyChile, numero, soloFechaChile, soloHoraChile } from '../format';
import type { Marcaje as FilaMarcaje } from '../types';
import { Badge, Campo, Cargando, Datos, Encabezado, ErrorMsg, Vacio } from '../components/ui';

const coord = (n: number | null | undefined) =>
  n == null ? '—' : Number(n).toLocaleString('es-CL', { minimumFractionDigits: 5, maximumFractionDigits: 5 });

export function Marcaje() {
  const [desde, setDesde] = useState(() => hoyChile(-6));
  const [hasta, setHasta] = useState(() => hoyChile());
  const [soloFuera, setSoloFuera] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const rangoInvalido = !!desde && !!hasta && desde > hasta;

  const q = useQuery({
    queryKey: ['marcajes', { desde, hasta, soloFuera }],
    queryFn: () => api<FilaMarcaje[]>(`/admin/marcajes${qs({ desde, hasta, fueraGeocerca: soloFuera ? 'true' : undefined })}`),
    enabled: !!desde && !!hasta && !rangoInvalido,
    placeholderData: keepPreviousData,
  });

  // En pantallas angostas el detalle queda bajo la tabla: lo llevamos a la vista.
  const elegir = (id: string) => {
    setSel(id);
    if (window.matchMedia('(max-width: 1099px)').matches) requestAnimationFrame(() => document.getElementById('t-detalle')?.scrollIntoView({ behavior: 'smooth' }));
  };
  const filas = q.data ?? [];
  const elegido = filas.find((m) => m.id === sel) ?? null;
  const fuera = filas.filter((m) => !m.dentro_geocerca).length;

  return (
    <div className="pagina">
      <Encabezado
        titulo="Marcaje y asistencia"
        bajada="Registros con GPS validados contra la geocerca de cada sede. La hora la registra el servidor y se muestra en hora de Chile."
      />

      <section className="tarjeta">
        <div className="filtros filtros-abajo">
          <Campo etiqueta="Desde">
            <input type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} />
          </Campo>
          <Campo etiqueta="Hasta" error={rangoInvalido ? 'Debe ser igual o posterior a “Desde”.' : null}>
            <input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} />
          </Campo>
          <label className="interruptor">
            <input type="checkbox" checked={soloFuera} onChange={(e) => setSoloFuera(e.target.checked)} />
            <span>Solo fuera de geocerca</span>
          </label>
          {q.data && (
            <p className="secundario" role="status">
              {numero(filas.length)} registros{filas.length === 500 ? ' (máximo 500; acota el rango)' : ''} · {numero(fuera)} fuera de geocerca
            </p>
          )}
        </div>
      </section>

      <div className="grilla-detalle">
        <section className="tarjeta" aria-labelledby="t-registros">
          <h2 id="t-registros">
            Registros del {fecha(desde)} al {fecha(hasta)}
          </h2>
          {q.isPending && !rangoInvalido ? (
            <Cargando />
          ) : q.isError ? (
            <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
          ) : filas.length === 0 ? (
            <Vacio>No hay marcajes en ese rango{soloFuera ? ' fuera de la geocerca' : ''}.</Vacio>
          ) : (
            <div className="tabla-scroll" aria-busy={q.isFetching}>
              <table className="tabla tabla-clic">
                <caption className="sr-only">Marcajes. Selecciona uno para ver el detalle.</caption>
                <thead>
                  <tr>
                    <th scope="col">Fecha y hora</th>
                    <th scope="col">Colaborador</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Sede</th>
                    <th scope="col" className="num">
                      Distancia
                    </th>
                    <th scope="col">Geocerca</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((m) => (
                    <tr key={m.id} onClick={() => elegir(m.id)} className={m.id === sel ? 'fila-activa' : undefined}>
                      <td className="nowrap">
                        <button type="button" className="enlace-fila" aria-pressed={m.id === sel} onClick={(e) => { e.stopPropagation(); elegir(m.id); }}>
                          {soloFechaChile(m.registrado_en)} · {soloHoraChile(m.registrado_en)}
                        </button>
                      </td>
                      <td>
                        {m.nombres.split(' ')[0]} {m.apellidos}
                      </td>
                      <td>{m.tipo === 'entrada' ? 'Entrada' : 'Salida'}</td>
                      <td>{m.sucursal ?? '—'}</td>
                      <td className="num nowrap">{distancia(m.distancia_m)}</td>
                      <td>{m.dentro_geocerca ? <Badge tono="ok">Dentro</Badge> : <Badge tono="alerta">Fuera</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="tarjeta detalle-lateral" aria-labelledby="t-detalle" aria-live="polite">
          <h2 id="t-detalle">Detalle del marcaje</h2>
          {!elegido ? (
            <Vacio>Selecciona un registro de la tabla para ver su ubicación y dispositivo.</Vacio>
          ) : (
            <>
              <div>
                <strong className="destacado">
                  {elegido.nombres} {elegido.apellidos}
                </strong>
                <p className="secundario">
                  {elegido.tipo === 'entrada' ? 'Entrada' : 'Salida'} · {soloFechaChile(elegido.registrado_en)} a las {soloHoraChile(elegido.registrado_en)}
                </p>
              </div>
              {elegido.dentro_geocerca ? (
                <Badge tono="ok">Dentro de la geocerca</Badge>
              ) : (
                <p className="aviso aviso-alerta">Marcó a {distancia(elegido.distancia_m)} de su sede, fuera de la geocerca.</p>
              )}
              <Datos
                filas={[
                  ['Sede asignada', elegido.sucursal],
                  ['Coordenadas', `${coord(elegido.latitud)} · ${coord(elegido.longitud)}`],
                  ['Coordenadas de la sede', elegido.sede_latitud != null ? `${coord(elegido.sede_latitud)} · ${coord(elegido.sede_longitud)}` : null],
                  ['Distancia a la sede', distancia(elegido.distancia_m)],
                  ['Dirección', elegido.direccion ?? 'No informada'],
                  ['Dispositivo', elegido.dispositivo ?? 'No informado'],
                  ['Precisión GPS', elegido.precision_m != null ? `± ${numero(Number(elegido.precision_m))} m` : 'No informada'],
                ]}
              />
            </>
          )}
          <p className="nota">
            Los marcajes no se editan. Para corregir uno se crea una corrección que requiere aprobación y la conformidad del trabajador.
          </p>
        </aside>
      </div>
    </div>
  );
}
