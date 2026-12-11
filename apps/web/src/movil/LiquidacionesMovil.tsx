import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Cargando, ErrorMsg } from '../components/ui';
import { IconCheck } from '../components/Icons';
import { clp, fecha, fechaHora, periodo } from '../format';
import type { LiquidacionMia } from './tipos';
import { VisorPdf } from './VisorPdf';

/** Mis liquidaciones: una por mes, con su detalle, el PDF y la firma electrónica del trabajador. */
export function LiquidacionesMovil() {
  const q = useQuery({ queryKey: ['movil', 'liquidaciones'], queryFn: () => api<LiquidacionMia[]>('/liquidaciones') });
  const [abierta, setAbierta] = useState<string | null>(null);
  const [pestana, setPestana] = useState<'pendientes' | 'firmadas'>('pendientes');

  if (q.isPending) return <Cargando />;
  if (q.isError) return <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />;
  if (q.data.length === 0) return <p className="m-vacio m-vacio-grande">Aún no tienes liquidaciones. Aparecerán aquí cada mes cuando RRHH las envíe.</p>;

  const pendientes = q.data.filter((l) => !l.recibida_en);
  const firmadas = q.data.filter((l) => l.recibida_en);
  const lista = pestana === 'pendientes' ? pendientes : firmadas;
  // Agrupadas por año, del mes más reciente al más antiguo.
  const anios = [...new Set(lista.map((l) => l.periodo.slice(0, 4)))];

  return (
    <>
      <div className="m-pestanas" role="tablist" aria-label="Liquidaciones">
        <button type="button" role="tab" aria-selected={pestana === 'pendientes'} className={pestana === 'pendientes' ? 'activa' : ''} onClick={() => setPestana('pendientes')}>
          Por firmar ({pendientes.length})
        </button>
        <button type="button" role="tab" aria-selected={pestana === 'firmadas'} className={pestana === 'firmadas' ? 'activa' : ''} onClick={() => setPestana('firmadas')}>
          Firmadas ({firmadas.length})
        </button>
      </div>
      {lista.length === 0 && (
        <p className="m-vacio m-vacio-grande">{pestana === 'pendientes' ? 'Estás al día: no tienes liquidaciones por firmar.' : 'Aún no has firmado liquidaciones.'}</p>
      )}
      {anios.map((anio) => (
        <section key={anio} className="m-grupo-anio" aria-label={`Liquidaciones ${anio}`}>
          <h2 className="m-anio">{anio}</h2>
          {lista
            .filter((l) => l.periodo.startsWith(anio))
            .map((l, i) => (
              <Liquidacion key={l.id} l={l} abierta={abierta === l.id || (abierta === null && anio === anios[0] && i === 0)} onAlternar={(v) => setAbierta(v ? l.id : '')} />
            ))}
        </section>
      ))}
    </>
  );
}

function Liquidacion({ l, abierta, onAlternar }: { l: LiquidacionMia; abierta: boolean; onAlternar: (abrir: boolean) => void }) {
  const qc = useQueryClient();
  const [pdf, setPdf] = useState(false);
  const [acepto, setAcepto] = useState(false);
  const cargarPdf = useCallback(() => api<Blob>(`/liquidaciones/${l.id}/pdf`, { archivo: true }), [l.id]);
  const cerrarPdf = useCallback(() => setPdf(false), []);

  const firmar = useMutation({
    mutationFn: async () => {
      // La ubicación es opcional: se agrega solo si el navegador ya tiene permiso.
      const pos = await new Promise<GeolocationPosition | null>((resolve) => {
        if (!('geolocation' in navigator) || !navigator.permissions) return resolve(null);
        navigator.permissions.query({ name: 'geolocation' }).then(
          (p) => (p.state === 'granted' ? navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { timeout: 5000 }) : resolve(null)),
          () => resolve(null),
        );
      });
      return api(`/liquidaciones/${l.id}/firmar`, {
        method: 'POST',
        body: { acepto: true, latitud: pos?.coords.latitude, longitud: pos?.coords.longitude, dispositivo: navigator.userAgent.slice(0, 200) },
      });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['movil', 'liquidaciones'] }),
  });

  return (
    <article className="m-tarjeta m-liquidacion">
      <button type="button" className="m-liquidacion-cabeza" aria-expanded={abierta} onClick={() => onAlternar(!abierta)}>
        <div>
          <span className="m-eyebrow">Liquidación</span>
          <strong>{periodo(l.periodo)}</strong>
        </div>
        <div className="m-liquidacion-monto">
          <strong>{clp(l.liquido)}</strong>
          <span className={l.estado_pago === 'pagado' ? 'badge badge-ok' : 'badge badge-alerta'}>{l.estado_pago === 'pagado' ? `Pagada ${fecha(l.fecha_pago)}` : 'Pago pendiente'}</span>
        </div>
      </button>
      {abierta && (
        <div className="m-lineas">
          <h3>Haberes</h3>
          <Linea k="Sueldo base" v={l.sueldo_base} />
          {l.monto_horas_extra > 0 && <Linea k={`Horas extra (${String(l.horas_extra).replace('.', ',')} h)`} v={l.monto_horas_extra} />}
          {l.bonos > 0 && <Linea k="Bonos y comisiones" v={l.bonos} />}
          <Linea k="Gratificación" v={l.gratificacion} />
          <Linea k="Total imponible" v={l.total_imponible} fuerte />
          {l.no_imponibles > 0 && <Linea k="Colación y movilización" v={l.no_imponibles} />}
          {l.asignacion_familiar > 0 && <Linea k="Asignación familiar" v={l.asignacion_familiar} />}
          <Linea k="Total haberes" v={l.total_haberes} fuerte />
          <h3>Descuentos</h3>
          <Linea k="AFP" v={l.descuento_afp} />
          <Linea k="Salud" v={l.descuento_salud} />
          <Linea k="Seguro de cesantía" v={l.descuento_afc} />
          <Linea k="Impuesto único" v={l.impuesto} />
          {l.otros_descuentos > 0 && <Linea k="Otros descuentos" v={l.otros_descuentos} />}
          <Linea k="Total descuentos" v={l.total_descuentos} fuerte />
          <div className="m-liquido">
            <span>Líquido a pagar</span>
            <strong>{clp(l.liquido)}</strong>
          </div>
        </div>
      )}
      <div className="m-liquidacion-acciones">
        <button type="button" className="m-enlace" onClick={() => setPdf(true)}>
          {l.recibida_en ? 'Ver liquidación firmada (PDF)' : 'Ver liquidación en PDF'}
        </button>
        {pdf && <VisorPdf titulo={`Liquidación ${periodo(l.periodo)}`} cargar={cargarPdf} onCerrar={cerrarPdf} />}
        {l.recibida_en ? (
          <p className="m-firmado">
            <IconCheck /> Firmada el {fechaHora(l.recibida_en)}
          </p>
        ) : (
          <>
            <label className="m-check">
              <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} />
              Declaro haber recibido y revisado mi liquidación y la firmo con firma electrónica simple.
            </label>
            <button type="button" className="m-boton" disabled={!acepto || firmar.isPending} onClick={() => firmar.mutate()}>
              {firmar.isPending ? 'Firmando…' : 'Firmar liquidación'}
            </button>
            {firmar.isError && <ErrorMsg error={firmar.error} />}
          </>
        )}
      </div>
    </article>
  );
}

function Linea({ k, v, fuerte }: { k: string; v: number; fuerte?: boolean }) {
  return (
    <div className={fuerte ? 'm-linea m-linea-fuerte' : 'm-linea'}>
      <span>{k}</span>
      <span>{clp(v)}</span>
    </div>
  );
}
