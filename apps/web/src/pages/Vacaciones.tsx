import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { fecha, fechaCorta, fechaHora, iniciales, numero } from '../format';
import type { Solicitud } from '../types';
import { Avatar, Badge, Campo, Cargando, Encabezado, ErrorFormulario, ErrorMsg, erroresPorCampo, Exito, Vacio } from '../components/ui';

const ESTADOS = [
  { valor: 'pendiente', etiqueta: 'Pendientes' },
  { valor: 'aprobada', etiqueta: 'Aprobadas' },
  { valor: 'rechazada', etiqueta: 'Rechazadas' },
] as const;

export function Vacaciones() {
  const [params, setParams] = useSearchParams();
  const estado = ESTADOS.some((e) => e.valor === params.get('estado')) ? params.get('estado')! : 'pendiente';
  const [aviso, setAviso] = useState<string | null>(null);

  // La clave ['solicitudes', 'pendiente'] es la misma del contador del menú: se actualiza junto.
  const q = useQuery({ queryKey: ['solicitudes', estado], queryFn: () => api<Solicitud[]>(`/admin/solicitudes?estado=${estado}`) });

  const elegir = (v: string) => {
    setAviso(null);
    setParams({ estado: v }, { replace: true });
  };

  return (
    <div className="pagina">
      <Encabezado titulo="Vacaciones y permisos" bajada="Bandeja de aprobación · días contados en hábiles (art. 69 del Código del Trabajo)" />

      <div className="pestanas" role="tablist" aria-label="Estado de las solicitudes">
        {ESTADOS.map((e) => (
          <button
            key={e.valor}
            type="button"
            role="tab"
            id={`tab-${e.valor}`}
            aria-selected={estado === e.valor}
            aria-controls="panel-solicitudes"
            tabIndex={estado === e.valor ? 0 : -1}
            onClick={() => elegir(e.valor)}
            onKeyDown={(ev) => {
              const i = ESTADOS.findIndex((x) => x.valor === estado);
              if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
                const sig = ESTADOS[(i + (ev.key === 'ArrowRight' ? 1 : ESTADOS.length - 1)) % ESTADOS.length];
                elegir(sig.valor);
                document.getElementById(`tab-${sig.valor}`)?.focus();
              }
            }}
          >
            {e.etiqueta}
            {e.valor === estado && q.data ? ` (${q.data.length})` : ''}
          </button>
        ))}
      </div>

      <section id="panel-solicitudes" role="tabpanel" aria-labelledby={`tab-${estado}`} className="pila">
        {aviso && <Exito onCerrar={() => setAviso(null)}>{aviso}</Exito>}
        {q.isPending ? (
          <Cargando />
        ) : q.isError ? (
          <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />
        ) : q.data.length === 0 ? (
          <Vacio>{estado === 'pendiente' ? 'No hay solicitudes pendientes.' : `No hay solicitudes ${estado === 'aprobada' ? 'aprobadas' : 'rechazadas'}.`}</Vacio>
        ) : (
          q.data.map((s) => <TarjetaSolicitud key={s.id} s={s} onResuelta={setAviso} />)
        )}
      </section>
    </div>
  );
}

function TarjetaSolicitud({ s, onResuelta }: { s: Solicitud; onResuelta: (msg: string) => void }) {
  const qc = useQueryClient();
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string | null>(null);
  const nombre = `${s.nombres.split(' ')[0]} ${s.apellidos.split(' ')[0]}`;

  const refrescar = () => {
    void qc.invalidateQueries({ queryKey: ['solicitudes'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    void qc.invalidateQueries({ queryKey: ['empleado', s.empleado_id] });
  };

  const aprobar = useMutation({
    mutationFn: () => api(`/admin/solicitudes/${s.id}/aprobar`, { method: 'POST' }),
    onSuccess: () => onResuelta(`Solicitud de ${nombre} aprobada.`),
    onSettled: refrescar,
  });
  const rechazar = useMutation({
    mutationFn: () => api(`/admin/solicitudes/${s.id}/rechazar`, { method: 'POST', body: { motivo: motivo.trim() } }),
    onSuccess: () => onResuelta(`Solicitud de ${nombre} rechazada. Verá el motivo en su app.`),
    onSettled: refrescar,
  });
  const ocupado = aprobar.isPending || rechazar.isPending;
  const error = aprobar.error ?? rechazar.error;

  const confirmarRechazo = () => {
    if (motivo.trim().length < 3) {
      setErrorMotivo('Indica el motivo del rechazo (al menos 3 caracteres).');
      return;
    }
    setErrorMotivo(null);
    rechazar.mutate();
  };

  const esVacaciones = s.tipo === 'vacaciones';
  const saldo = esVacaciones ? s.saldos.vacaciones.disponibles : s.tipo === 'administrativo' ? s.saldos.administrativos.disponibles : null;
  const diasHab = Number(s.dias_habiles);

  return (
    <article className="tarjeta solicitud" aria-labelledby={`sol-${s.id}`}>
      <div className="solicitud-cabecera">
        <div className="persona">
          <Avatar texto={iniciales(s.nombres, s.apellidos)} grande />
          <div>
            <strong id={`sol-${s.id}`} className="destacado">
              {s.nombres} {s.apellidos}
            </strong>
            <p className="secundario">
              {s.cargo ?? 'Sin cargo'} · solicitada el {fechaHora(s.creado_en).slice(0, 10)}
            </p>
          </div>
        </div>
        <div className="solicitud-rango">
          <span className="eyebrow">{s.tipo_nombre}</span>
          <strong>
            {fechaCorta(s.fecha_inicio)} al {fecha(s.fecha_fin)}
          </strong>
          <span className="secundario">
            {numero(diasHab, 2)} {diasHab === 1 ? 'día hábil' : 'días hábiles'} · {numero(Number(s.dias_corridos))} corridos
          </span>
        </div>
      </div>

      {s.comentario && (
        <blockquote className="comentario">
          <span className="sr-only">Comentario: </span>“{s.comentario}”
        </blockquote>
      )}

      {s.avisos.length > 0 && (
        <ul className="aviso aviso-alerta lista-avisos" aria-label="Advertencias">
          {s.avisos.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>
      )}

      <dl className="saldo-linea">
        {saldo !== null && (
          <div>
            <dt>{esVacaciones ? 'Saldo de vacaciones disponible' : 'Días administrativos disponibles'}</dt>
            <dd className={saldo < 0 ? 'texto-peligro' : 'texto-marca'}>{numero(saldo, 2)} días</dd>
          </div>
        )}
        {esVacaciones && (
          <div>
            <dt>Devengado · aprobado · pendiente</dt>
            <dd>
              {numero(s.saldos.vacaciones.devengados + s.saldos.vacaciones.inicial, 2)} · {numero(s.saldos.vacaciones.aprobados, 2)} ·{' '}
              {numero(s.saldos.vacaciones.pendientes, 2)}
            </dd>
          </div>
        )}
      </dl>

      {s.estado !== 'pendiente' && (
        <div className="acciones">
          <Badge tono={s.estado === 'aprobada' ? 'ok' : 'peligro'}>{s.estado === 'aprobada' ? 'Aprobada' : 'Rechazada'}</Badge>
          {s.resuelto_en && <span className="secundario">el {fechaHora(s.resuelto_en)}</span>}
          {s.motivo_rechazo && <span>Motivo: {s.motivo_rechazo}</span>}
        </div>
      )}

      {s.estado === 'pendiente' && (
        <>
          {error && <ErrorFormulario error={error} camposVisibles={['motivo']} />}
          {rechazando && (
            <Campo etiqueta={`Motivo del rechazo (lo verá ${s.nombres.split(' ')[0]})`} error={errorMotivo ?? erroresPorCampo(rechazar.error).motivo}>
              <textarea rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
            </Campo>
          )}
          <div className="acciones">
            {!rechazando && (
              <button type="button" className="btn" onClick={() => aprobar.mutate()} disabled={ocupado}>
                {aprobar.isPending ? 'Aprobando…' : 'Aprobar'}
              </button>
            )}
            <button type="button" className="btn btn-sec btn-texto-peligro" onClick={() => (rechazando ? confirmarRechazo() : setRechazando(true))} disabled={ocupado}>
              {rechazar.isPending ? 'Rechazando…' : rechazando ? 'Confirmar rechazo' : 'Rechazar'}
            </button>
            {rechazando && (
              <button
                type="button"
                className="btn btn-sec"
                onClick={() => {
                  setRechazando(false);
                  setErrorMotivo(null);
                }}
                disabled={ocupado}
              >
                Cancelar
              </button>
            )}
          </div>
        </>
      )}
    </article>
  );
}
