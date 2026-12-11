import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, mensajeDe } from '../api';
import { Cargando, ErrorMsg } from '../components/ui';
import { IconReloj } from '../components/Icons';
import { distancia, fechaLarga, soloHoraChile } from '../format';
import type { MarcajeHoy, RegistroMarcaje } from './tipos';

interface Posicion {
  latitud: number;
  longitud: number;
  precision: number;
}

/** Distancia en metros entre dos coordenadas (haversine), solo como vista previa: la API calcula la oficial. */
function metros(a: { latitud: number; longitud: number }, b: { latitud: number; longitud: number }) {
  const R = 6371000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const x = Math.sin(rad(b.latitud - a.latitud) / 2) ** 2 + Math.cos(rad(a.latitud)) * Math.cos(rad(b.latitud)) * Math.sin(rad(b.longitud - a.longitud) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function ubicar(): Promise<Posicion> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Tu navegador no permite obtener la ubicación.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitud: p.coords.latitude, longitud: p.coords.longitude, precision: p.coords.accuracy }),
      (e) =>
        reject(
          new Error(
            e.code === e.PERMISSION_DENIED
              ? 'Necesitamos tu ubicación para marcar. Actívala en los permisos del navegador para este sitio y vuelve a intentar.'
              : 'No pudimos obtener tu ubicación. Revisa que el GPS esté encendido e intenta de nuevo.',
          ),
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

export function MarcajeMovil() {
  const qc = useQueryClient();
  const hoy = useQuery({ queryKey: ['movil', 'marcajes-hoy'], queryFn: () => api<MarcajeHoy>('/marcajes/hoy') });
  const [ahora, setAhora] = useState(() => new Date());
  const [pos, setPos] = useState<Posicion | null>(null);
  const [errorGps, setErrorGps] = useState<string | null>(null);
  const [resultado, setResultado] = useState<(RegistroMarcaje & { aviso: string | null }) | null>(null);

  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Ubicación al abrir la pantalla, para mostrar si estás dentro del radio antes de marcar.
  useEffect(() => {
    ubicar().then(setPos, (e: Error) => setErrorGps(e.message));
  }, []);

  const marcar = useMutation({
    mutationFn: async () => {
      setErrorGps(null);
      const p = await ubicar().catch((e: Error) => {
        setErrorGps(e.message);
        throw e;
      });
      setPos(p);
      return api<RegistroMarcaje & { aviso: string | null }>('/marcajes', {
        method: 'POST',
        body: { latitud: p.latitud, longitud: p.longitud, precisionM: Math.round(p.precision), dispositivo: navigator.userAgent.slice(0, 200) },
      });
    },
    onSuccess: (r) => {
      setResultado(r);
      void qc.invalidateQueries({ queryKey: ['movil', 'marcajes-hoy'] });
    },
  });

  if (hoy.isPending) return <Cargando />;
  if (hoy.isError) return <ErrorMsg error={hoy.error} reintentar={() => void hoy.refetch()} />;
  const d = hoy.data;
  const dist = pos && d.sede ? Math.round(metros(pos, d.sede)) : null;
  const dentro = dist !== null && d.sede ? dist <= d.sede.radio_m : null;
  const hora = ahora.toLocaleTimeString('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit' });

  return (
    <>
      <section className="m-tarjeta m-reloj" aria-label="Hora actual">
        <span>{fechaLarga(d.hoy)}</span>
        <strong aria-live="off">{hora}</strong>
        <span>{d.jornada ? <>Tu jornada hoy: <b>{d.jornada.entrada} – {d.jornada.salida}</b> · {d.jornada.minutos_colacion} min colación</> : 'Hoy no tienes jornada asignada.'}</span>
      </section>

      <section className="m-tarjeta m-ubicacion" aria-label="Tu ubicación">
        <div className={dentro === false ? 'm-mapa m-mapa-fuera' : 'm-mapa'} aria-hidden="true">
          <span className="m-mapa-radio" />
          <span className="m-mapa-sede" />
          {pos && <span className="m-mapa-yo" />}
        </div>
        <div>
          <strong>{d.sede?.nombre ?? 'Sin sede asignada'}</strong>
          {d.sede?.direccion && <p className="m-chico">{d.sede.direccion}</p>}
          {errorGps && <p className="m-texto-error">{errorGps}</p>}
          {!errorGps && !pos && <p>Buscando tu ubicación…</p>}
          {!errorGps && pos && d.sede && (
            <p className={dentro ? 'm-texto-ok' : 'm-texto-alerta'}>
              {dentro ? 'Dentro del radio' : 'Fuera del radio'} ({distancia(dist)} de {distancia(d.sede.radio_m)})
            </p>
          )}
          {pos && <p className="m-chico">Precisión del GPS: ±{Math.round(pos.precision)} m</p>}
        </div>
      </section>

      <button type="button" className={d.siguiente === 'entrada' ? 'm-boton m-boton-grande' : 'm-boton m-boton-grande m-boton-teal'} onClick={() => marcar.mutate()} disabled={marcar.isPending}>
        <IconReloj />
        {marcar.isPending ? 'Registrando…' : d.siguiente === 'entrada' ? 'Marcar entrada' : 'Marcar salida'}
      </button>
      {marcar.isError && !errorGps && <ErrorMsg error={mensajeDe(marcar.error)} />}
      {resultado?.aviso && (
        <div className="aviso aviso-alerta" role="status">
          {resultado.aviso}
        </div>
      )}
      {resultado && !resultado.aviso && (
        <div className="aviso aviso-ok" role="status">
          {resultado.tipo === 'entrada' ? 'Entrada' : 'Salida'} registrada a las {soloHoraChile(resultado.registrado_en)}. Te enviaremos el comprobante a tu correo.
        </div>
      )}

      <section className="m-tarjeta" aria-labelledby="titulo-registros">
        <h2 id="titulo-registros">Registros de hoy</h2>
        {d.registros.length === 0 && <p className="m-vacio">Aún no registras tu entrada.</p>}
        <ul className="m-lista">
          {d.registros.map((r) => (
            <li key={r.id} className="m-registro">
              <strong>{r.tipo === 'entrada' ? 'Entrada' : 'Salida'}</strong>
              <span>{soloHoraChile(r.registrado_en)}</span>
              {!r.dentro_geocerca && <span className="badge badge-alerta">Fuera del radio</span>}
            </li>
          ))}
        </ul>
        {d.registros.length > 0 && <p className="m-chico">Los registros no se pueden modificar. Si hay un error, pide una corrección a RRHH.</p>}
      </section>
    </>
  );
}
