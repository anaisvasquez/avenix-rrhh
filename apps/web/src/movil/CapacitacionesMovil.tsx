import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { Cargando, ErrorMsg } from '../components/ui';
import { IconCapacitaciones, IconCheck } from '../components/Icons';
import { fecha, fechaHora, numero } from '../format';
import './encuestas-movil.css';

export type EstadoCapacitacion = 'pendiente' | 'postulado' | 'lista_espera' | 'inscrito' | 'rechazado' | 'completada';

export interface CapacitacionMia {
  id: string;
  titulo: string;
  descripcion: string | null;
  categoria: string | null;
  modalidad: 'online' | 'presencial';
  enlace: string | null;
  lugar: string | null;
  fecha: string | null;
  duracion_horas: number | null;
  obligatoria: boolean;
  fecha_limite: string | null;
  cupos: number | null;
  seleccion: 'orden_llegada' | 'rrhh';
  ocupados: number;
  creada_en: string;
  estado: EstadoCapacitacion;
  inscrito_en: string | null;
  completada_en: string | null;
  postulado_en: string | null;
  lugar_espera: number | null;
  /** Nota del curso (1,0 a 7,0) si RRHH la registró. */
  nota: number | null;
}

export const CLAVE_CAPACITACIONES = ['movil', 'capacitaciones'];
export const useMisCapacitaciones = () => useQuery({ queryKey: CLAVE_CAPACITACIONES, queryFn: () => api<CapacitacionMia[]>('/capacitaciones') });

type Pestana = 'mios' | 'postular' | 'postulaciones' | 'completados';

/** Resultado de una postulación a un curso voluntario, como lo ve la persona. */
const RESULTADO: Partial<Record<EstadoCapacitacion, [string, string, string]>> = {
  postulado: ['En revisión', 'badge badge-alerta', 'RRHH está revisando las postulaciones. Te avisaremos aquí el resultado.'],
  lista_espera: ['Lista de espera', 'badge badge-alerta', 'Los cupos están completos. Si alguien se retira, quedarás inscrito/a automáticamente.'],
  inscrito: ['Aceptado/a', 'badge badge-ok', 'Tienes un cupo en este curso.'],
  completada: ['Aceptado/a · completado', 'badge badge-ok', 'Participaste y completaste el curso.'],
  rechazado: ['No seleccionado/a', 'badge', 'No quedaste esta vez por cupos. Podrás postular a próximos cursos.'],
};

export function CapacitacionesMovil() {
  const q = useMisCapacitaciones();
  const [pestana, setPestana] = useState<Pestana>('mios');

  if (q.isPending) return <Cargando />;
  if (q.isError) return <ErrorMsg error={q.error} reintentar={() => void q.refetch()} />;

  const grupos: Record<Pestana, CapacitacionMia[]> = {
    mios: q.data.filter((c) => c.estado === 'inscrito'),
    postular: q.data.filter((c) => c.estado === 'pendiente'),
    // Cursos voluntarios a los que postuló, con su resultado (los obligatorios no se postulan).
    postulaciones: q.data
      .filter((c) => !c.obligatoria && c.postulado_en && c.estado !== 'pendiente')
      .sort((a, b) => (b.postulado_en ?? '').localeCompare(a.postulado_en ?? '')),
    completados: q.data.filter((c) => c.estado === 'completada'),
  };
  const lista = grupos[pestana];
  const vacio: Record<Pestana, string> = {
    mios: 'No tienes cursos en curso. Revisa “Para postular”.',
    postular: 'No hay cursos abiertos para postular.',
    postulaciones: 'Aún no postulas a cursos voluntarios.',
    completados: 'Aún no completas cursos.',
  };
  const enRevision = grupos.postulaciones.filter((c) => c.estado === 'postulado' || c.estado === 'lista_espera').length;

  return (
    <>
      <div className="m-pestanas" role="tablist" aria-label="Capacitaciones">
        {([['mios', 'Mis cursos'], ['postular', 'Para postular'], ['postulaciones', 'Mis postulaciones'], ['completados', 'Completados']] as const).map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={pestana === k} className={pestana === k ? 'activa' : ''} onClick={() => setPestana(k)}>
            {t} ({grupos[k].length})
          </button>
        ))}
      </div>
      {pestana === 'postulaciones' && grupos.postulaciones.length > 0 && (
        <p className="m-aviso-suave">
          {enRevision ? `${enRevision === 1 ? '1 postulación' : `${enRevision} postulaciones`} en espera de resultado.` : 'Todas tus postulaciones tienen resultado.'}
        </p>
      )}
      {lista.length === 0 && <p className="m-vacio m-vacio-grande">{vacio[pestana]}</p>}
      {pestana === 'postulaciones'
        ? lista.map((c) => <Postulacion key={c.id} c={c} />)
        : lista.map((c) => <Capacitacion key={c.id} c={c} />)}
    </>
  );
}

/** Tarjeta compacta de "Mis postulaciones": curso, fecha de postulación y si quedó o no. */
function Postulacion({ c }: { c: CapacitacionMia }) {
  const qc = useQueryClient();
  const [texto, clase, detalle] = RESULTADO[c.estado] ?? ['—', 'badge', ''];
  const [confirmar, setConfirmar] = useState(false);
  const retirar = useMutation({
    mutationFn: () => api(`/capacitaciones/${c.id}/retirar`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: CLAVE_CAPACITACIONES }),
  });
  const puedeRetirar = c.estado === 'postulado' || c.estado === 'lista_espera';
  return (
    <article className="m-tarjeta m-postulacion">
      <div className="m-msj-fila">
        <div>
          <span className="m-eyebrow">{c.categoria ?? (c.modalidad === 'online' ? 'Online' : 'Presencial')}</span>
          <h2>{c.titulo}</h2>
        </div>
        <span className={clase}>{texto}</span>
      </div>
      <p className="m-chico">
        Postulaste el {c.postulado_en ? fechaHora(c.postulado_en).slice(0, 10) : '—'}
        {c.fecha ? ` · el curso es el ${fecha(c.fecha)}` : ''}
        {c.cupos != null ? ` · ${c.cupos} cupos` : ''}
      </p>
      <p className="m-chico">
        {detalle}
        {c.estado === 'lista_espera' && c.lugar_espera ? ` Vas en el lugar ${c.lugar_espera}.` : ''}
      </p>
      {puedeRetirar &&
        (confirmar ? (
          <div className="m-enc-confirmar">
            <p className="m-chico">¿Retirar tu postulación?</p>
            <button type="button" className="m-boton" disabled={retirar.isPending} onClick={() => retirar.mutate()}>
              {retirar.isPending ? 'Retirando…' : 'Sí, retirarme'}
            </button>
            <button type="button" className="m-boton-sec" onClick={() => setConfirmar(false)}>
              No
            </button>
          </div>
        ) : (
          <button type="button" className="m-enlace-boton" onClick={() => setConfirmar(true)}>
            Retirar postulación
          </button>
        ))}
      {retirar.isError && <ErrorMsg error={retirar.error} />}
    </article>
  );
}

function Capacitacion({ c }: { c: CapacitacionMia }) {
  const qc = useQueryClient();
  const refrescar = () => void qc.invalidateQueries({ queryKey: CLAVE_CAPACITACIONES });
  const postular = useMutation({ mutationFn: () => api<{ estado: EstadoCapacitacion }>(`/capacitaciones/${c.id}/postular`, { method: 'POST' }), onSuccess: refrescar });
  const retirar = useMutation({ mutationFn: () => api(`/capacitaciones/${c.id}/retirar`, { method: 'POST' }), onSuccess: refrescar });
  const completar = useMutation({ mutationFn: () => api(`/capacitaciones/${c.id}/completar`, { method: 'POST' }), onSuccess: refrescar });
  const [confirmar, setConfirmar] = useState<'completar' | 'retirar' | null>(null);
  const disponibles = c.cupos == null ? null : Math.max(0, c.cupos - c.ocupados);
  const lleno = disponibles === 0;

  return (
    <article className="m-tarjeta">
      <div className="m-documento-cabeza">
        <span className="m-documento-icono">
          <IconCapacitaciones />
        </span>
        <div>
          <span className="m-eyebrow">
            {[c.categoria, c.modalidad === 'online' ? 'Online' : 'Presencial', c.obligatoria ? 'Obligatorio' : 'Voluntario'].filter(Boolean).join(' · ')}
          </span>
          <h2>{c.titulo}</h2>
          <span className="m-chico">
            {[
              c.fecha ? `El ${fecha(c.fecha)}` : null,
              c.duracion_horas ? `${numero(c.duracion_horas, 1)} ${c.duracion_horas === 1 ? 'hora' : 'horas'}` : null,
              c.fecha_limite && c.estado !== 'completada' ? `Plazo: ${fecha(c.fecha_limite)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
      </div>
      {c.descripcion && <p className="m-enc-descripcion">{c.descripcion}</p>}
      {c.modalidad === 'presencial' && c.lugar && <p className="m-chico">Lugar: {c.lugar}</p>}
      {!c.obligatoria && c.cupos != null && c.estado !== 'completada' && (
        <p className={lleno ? 'm-cupos m-cupos-lleno' : 'm-cupos'}>
          {lleno ? `Cupos completos (${c.cupos})` : `${disponibles} de ${c.cupos} cupos disponibles`}
          {c.seleccion === 'rrhh' ? ' · RRHH selecciona a los participantes' : ' · por orden de llegada'}
        </p>
      )}

      {/* Para postular */}
      {c.estado === 'pendiente' && (
        <button type="button" className="m-boton" disabled={postular.isPending} onClick={() => postular.mutate()}>
          {postular.isPending
            ? 'Enviando…'
            : c.seleccion === 'rrhh'
              ? 'Postular'
              : lleno
                ? 'Unirme a la lista de espera'
                : 'Inscribirme'}
        </button>
      )}
      {c.estado === 'rechazado' && <span className="badge badge-alerta m-enc-estado">No quedaste seleccionado/a en esta ocasión</span>}

      {/* Postulación en curso */}
      {c.estado === 'postulado' && (
        <p className="m-aviso-suave">Postulación enviada{c.postulado_en ? ` el ${fechaHora(c.postulado_en).slice(0, 10)}` : ''}. RRHH te avisará si quedas seleccionado/a.</p>
      )}
      {c.estado === 'lista_espera' && (
        <p className="m-aviso-suave">
          Estás en lista de espera{c.lugar_espera ? ` (lugar ${c.lugar_espera})` : ''}. Si se libera un cupo, quedarás inscrito/a automáticamente.
        </p>
      )}

      {c.estado === 'inscrito' && (
        <>
          <span className="badge badge-info m-enc-estado">Inscrito/a</span>
          {c.modalidad === 'online' && c.enlace && (
            <a className="m-boton" href={c.enlace} target="_blank" rel="noreferrer">
              Ir al curso
            </a>
          )}
          {c.modalidad === 'online' ? (
            confirmar === 'completar' ? (
              <div className="m-enc-confirmar">
                <p className="m-chico">¿Terminaste el curso completo? RRHH verá que lo marcaste como completado.</p>
                <button type="button" className="m-boton" disabled={completar.isPending} onClick={() => completar.mutate()}>
                  {completar.isPending ? 'Guardando…' : 'Sí, lo terminé'}
                </button>
                <button type="button" className="m-boton-sec" onClick={() => setConfirmar(null)}>
                  Todavía no
                </button>
              </div>
            ) : (
              <button type="button" className="m-boton-sec" onClick={() => setConfirmar('completar')}>
                Marcar como completado
              </button>
            )
          ) : (
            <p className="m-chico">RRHH registrará tu asistencia después de la actividad.</p>
          )}
        </>
      )}

      {/* Retirarse (solo voluntarios) */}
      {!c.obligatoria && ['inscrito', 'postulado', 'lista_espera'].includes(c.estado) && (
        confirmar === 'retirar' ? (
          <div className="m-enc-confirmar">
            <p className="m-chico">{c.estado === 'inscrito' ? '¿Liberar tu cupo? Lo tomará la siguiente persona en lista de espera.' : '¿Retirar tu postulación?'}</p>
            <button type="button" className="m-boton" disabled={retirar.isPending} onClick={() => retirar.mutate()}>
              {retirar.isPending ? 'Retirando…' : 'Sí, retirarme'}
            </button>
            <button type="button" className="m-boton-sec" onClick={() => setConfirmar(null)}>
              No
            </button>
          </div>
        ) : (
          <button type="button" className="m-enlace-boton" onClick={() => setConfirmar('retirar')}>
            {c.estado === 'inscrito' ? 'Retirarme del curso' : 'Retirar postulación'}
          </button>
        )
      )}

      {c.estado === 'completada' && c.completada_en && (
        <p className="m-firmado">
          <IconCheck /> Completado el {fechaHora(c.completada_en).slice(0, 10)}
          {c.nota != null ? ` · nota ${c.nota.toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}` : ''}
        </p>
      )}
      {postular.isError && <ErrorMsg error={postular.error} />}
      {retirar.isError && <ErrorMsg error={retirar.error} />}
      {completar.isError && <ErrorMsg error={completar.error} />}
    </article>
  );
}
