import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api';
import { Cargando, Campo, ErrorFormulario, ErrorMsg, erroresPorCampo } from '../components/ui';
import { fechaCorta, hoyChile, numero } from '../format';
import type { Saldos, SolicitudMia } from './tipos';

const TIPOS = [
  ['vacaciones', 'Vacaciones'],
  ['administrativo', 'Día administrativo'],
  ['permiso_con_goce', 'Permiso con goce'],
  ['permiso_sin_goce', 'Permiso sin goce'],
  ['llegada_tarde', 'Aviso de llegada tarde'],
] as const;
type Tipo = (typeof TIPOS)[number][0];

const ESTADO: Record<SolicitudMia['estado'], [string, string]> = {
  pendiente: ['Pendiente', 'badge-alerta'],
  aprobada: ['Aprobada', 'badge-ok'],
  rechazada: ['Rechazada', 'badge-peligro'],
  anulada: ['Anulada', 'badge-neutro'],
};

export function SolicitudesMovil() {
  const qc = useQueryClient();
  const mias = useQuery({ queryKey: ['movil', 'solicitudes'], queryFn: () => api<SolicitudMia[]>('/solicitudes') });
  const [tipo, setTipo] = useState<Tipo>('vacaciones');
  const [desde, setDesde] = useState(hoyChile(7));
  const [hasta, setHasta] = useState(hoyChile(7));
  const [comentario, setComentario] = useState('');
  const [enviada, setEnviada] = useState(false);
  const unDia = tipo === 'llegada_tarde';
  const fin = unDia ? desde : hasta;

  // Vista previa en vivo: días hábiles y saldo, calculados por la API con los feriados oficiales.
  const simulacion = useQuery({
    queryKey: ['movil', 'simular', tipo, desde, fin],
    queryFn: () => api<{ diasHabiles: number; diasCorridos: number; saldos: Saldos }>('/solicitudes/simular', { method: 'POST', body: { tipo, fechaInicio: desde, fechaFin: fin } }),
    enabled: !!desde && !!fin && fin >= desde,
    retry: false,
  });

  useEffect(() => setEnviada(false), [tipo, desde, hasta]);

  const crear = useMutation({
    mutationFn: () => api('/solicitudes', { method: 'POST', body: { tipo, fechaInicio: desde, fechaFin: fin, comentario: comentario.trim() || undefined } }),
    onSuccess: () => {
      setEnviada(true);
      setComentario('');
      void qc.invalidateQueries({ queryKey: ['movil'] });
    },
  });
  const anular = useMutation({
    mutationFn: (id: string) => api(`/solicitudes/${id}/anular`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['movil'] }),
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    crear.mutate();
  }

  const s = simulacion.data;
  const saldo = tipo === 'vacaciones' ? s?.saldos.vacaciones.disponibles : tipo === 'administrativo' ? s?.saldos.administrativos.disponibles : undefined;
  const excede = saldo !== undefined && s && s.diasHabiles > saldo;
  const rangoMalo = fin < desde;
  const campos = erroresPorCampo(crear.error);

  return (
    <>
      <form className="m-tarjeta m-form" onSubmit={enviar} noValidate>
        <h2>Nueva solicitud</h2>
        <fieldset className="m-tipos">
          <legend className="sr-only">Tipo de solicitud</legend>
          {TIPOS.map(([id, nombre]) => (
            <label key={id} className={tipo === id ? 'm-tipo activo' : 'm-tipo'}>
              <input type="radio" name="tipo" value={id} checked={tipo === id} onChange={() => setTipo(id)} className="sr-only" />
              {nombre}
            </label>
          ))}
        </fieldset>
        <div className={unDia ? 'm-fechas m-fechas-una' : 'm-fechas'}>
          <Campo etiqueta={unDia ? 'Fecha' : 'Desde'} error={campos.fechaInicio}>
            <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
          </Campo>
          {!unDia && (
            <Campo etiqueta="Hasta" error={campos.fechaFin}>
              <input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} />
            </Campo>
          )}
        </div>
        <div className="m-resumen" aria-live="polite">
          {rangoMalo ? (
            <span>La fecha de término debe ser igual o posterior a la de inicio.</span>
          ) : simulacion.isFetching && !s ? (
            <span>Calculando…</span>
          ) : simulacion.isError ? (
            <span>{simulacion.error instanceof ApiError ? simulacion.error.message : 'No pudimos calcular los días.'}</span>
          ) : s && !unDia ? (
            <>
              <strong>{s.diasHabiles} {s.diasHabiles === 1 ? 'día hábil' : 'días hábiles'}</strong>
              <span>
                {s.diasCorridos} {s.diasCorridos === 1 ? 'día corrido' : 'días corridos'}; no se cuentan sábados, domingos ni feriados.
                {saldo !== undefined && (excede ? ` Supera tu saldo de ${numero(saldo, 2)} días.` : ` Te quedarían ${numero(saldo - s.diasHabiles, 2)} días.`)}
              </span>
            </>
          ) : (
            <span>Avisa a tu jefatura si llegarás tarde ese día.</span>
          )}
        </div>
        <Campo etiqueta="Comentario (opcional)">
          <textarea rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="Ej.: viaje familiar" maxLength={500} />
        </Campo>
        <ErrorFormulario error={crear.error} camposVisibles={['fechaInicio', 'fechaFin']} />
        {enviada && <div className="aviso aviso-ok" role="status">Solicitud enviada. Te avisaremos cuando RRHH la revise.</div>}
        <button type="submit" className="m-boton" disabled={crear.isPending || rangoMalo || !!excede}>
          {crear.isPending ? 'Enviando…' : unDia ? 'Enviar aviso' : 'Enviar a aprobación'}
        </button>
      </form>

      <section aria-labelledby="titulo-mias">
        <h2 id="titulo-mias" className="m-subtitulo">Mis solicitudes</h2>
        {mias.isPending && <Cargando />}
        {mias.isError && <ErrorMsg error={mias.error} reintentar={() => void mias.refetch()} />}
        {mias.data?.length === 0 && <p className="m-vacio">Aún no tienes solicitudes.</p>}
        <ul className="m-lista">
          {mias.data?.map((x) => (
            <li key={x.id} className="m-tarjeta m-solicitud">
              <div>
                <strong>{x.tipo_nombre}</strong>
                <span>
                  {x.fecha_inicio === x.fecha_fin ? fechaCorta(x.fecha_inicio) : `${fechaCorta(x.fecha_inicio)} al ${fechaCorta(x.fecha_fin)}`}
                  {x.dias_habiles > 0 ? ` · ${numero(x.dias_habiles, 1)} días hábiles` : ''}
                </span>
                {x.motivo_rechazo && <span className="m-texto-error">Motivo: {x.motivo_rechazo}</span>}
              </div>
              <div className="m-solicitud-lado">
                <span className={`badge ${ESTADO[x.estado][1]}`}>{ESTADO[x.estado][0]}</span>
                {x.estado === 'pendiente' && (
                  <button type="button" className="m-enlace-boton" onClick={() => anular.mutate(x.id)} disabled={anular.isPending}>
                    Anular
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
