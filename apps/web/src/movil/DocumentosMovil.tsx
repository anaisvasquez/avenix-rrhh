import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { VisorPdf } from './VisorPdf';
import { Cargando, ErrorMsg } from '../components/ui';
import { IconCheck, IconDocumentos } from '../components/Icons';
import { fecha, fechaHora } from '../format';
import type { DocumentoMio } from './tipos';

export function DocumentosMovil() {
  const docs = useQuery({ queryKey: ['movil', 'documentos'], queryFn: () => api<DocumentoMio[]>('/documentos') });
  const [pestana, setPestana] = useState<'pendientes' | 'firmados'>('pendientes');

  if (docs.isPending) return <Cargando />;
  if (docs.isError) return <ErrorMsg error={docs.error} reintentar={() => void docs.refetch()} />;

  const pendientes = docs.data.filter((d) => d.requiere_firma && d.estado !== 'firmado');
  const firmados = docs.data.filter((d) => d.estado === 'firmado' || !d.requiere_firma);
  const lista = pestana === 'pendientes' ? pendientes : firmados;

  return (
    <>
      <div className="m-pestanas" role="tablist" aria-label="Documentos">
        <button type="button" role="tab" aria-selected={pestana === 'pendientes'} className={pestana === 'pendientes' ? 'activa' : ''} onClick={() => setPestana('pendientes')}>
          Por firmar ({pendientes.length})
        </button>
        <button type="button" role="tab" aria-selected={pestana === 'firmados'} className={pestana === 'firmados' ? 'activa' : ''} onClick={() => setPestana('firmados')}>
          Firmados ({firmados.length})
        </button>
      </div>
      {lista.length === 0 && <p className="m-vacio m-vacio-grande">{pestana === 'pendientes' ? 'No tienes documentos pendientes.' : 'Aún no has firmado documentos.'}</p>}
      {lista.map((d) => (
        <Documento key={d.id} d={d} />
      ))}
      <PedirCertificado onListo={() => setPestana('firmados')} />
    </>
  );
}

/** El trabajador genera al instante su certificado de antigüedad, firmado por la representante del empleador. */
function PedirCertificado({ onListo }: { onListo: () => void }) {
  const qc = useQueryClient();
  const [finalidad, setFinalidad] = useState('');
  const [abierto, setAbierto] = useState<{ id: string; titulo: string } | null>(null);
  const pedir = useMutation({
    mutationFn: () => api<{ destinatarioId: string; titulo: string }>('/certificados/antiguedad', { method: 'POST', body: finalidad.trim() ? { finalidad: finalidad.trim() } : {} }),
    onSuccess: (r) => {
      setAbierto({ id: r.destinatarioId, titulo: r.titulo });
      setFinalidad('');
      onListo();
      void qc.invalidateQueries({ queryKey: ['movil', 'documentos'] });
    },
  });
  const cargar = useCallback(() => api<Blob>(`/documentos/${abierto?.id}/archivo`, { archivo: true }), [abierto?.id]);
  const cerrar = useCallback(() => setAbierto(null), []);

  return (
    <section className="m-tarjeta m-pedir" aria-labelledby="titulo-certificado">
      <h2 id="titulo-certificado">Certificado de antigüedad</h2>
      <p className="m-chico">Descárgalo al instante, con tu cargo, fecha de ingreso y la firma del empleador.</p>
      <label className="campo">
        <span>¿Para qué lo necesitas? (opcional)</span>
        <input type="text" value={finalidad} onChange={(e) => setFinalidad(e.target.value)} placeholder="Ej.: para presentar en el banco" maxLength={200} />
      </label>
      <button type="button" className="m-boton" disabled={pedir.isPending} onClick={() => pedir.mutate()}>
        {pedir.isPending ? 'Generando…' : 'Generar certificado'}
      </button>
      {pedir.isError && <ErrorMsg error={pedir.error} />}
      {abierto && <VisorPdf titulo={abierto.titulo} cargar={cargar} onCerrar={cerrar} />}
    </section>
  );
}

function Documento({ d }: { d: DocumentoMio }) {
  const qc = useQueryClient();
  const [acepto, setAcepto] = useState(false);
  const pendiente = d.requiere_firma && d.estado !== 'firmado';

  const visto = useMutation({ mutationFn: () => api(`/documentos/${d.id}/visto`, { method: 'POST' }) });
  // Abrir el PDF también lo marca como visto en la API.
  const [viendo, setViendo] = useState(false);
  const cargarPdf = useCallback(() => api<Blob>(`/documentos/${d.id}/archivo`, { archivo: true }), [d.id]);
  const cerrarVisor = useCallback(() => {
    setViendo(false);
    void qc.invalidateQueries({ queryKey: ['movil', 'documentos'] });
  }, [qc]);
  const firmar = useMutation({
    mutationFn: async () => {
      // La ubicación es opcional en la firma: se agrega solo si el navegador ya tiene permiso.
      const pos = await new Promise<GeolocationPosition | null>((resolve) => {
        if (!('geolocation' in navigator) || !navigator.permissions) return resolve(null);
        navigator.permissions.query({ name: 'geolocation' }).then(
          (p) => (p.state === 'granted' ? navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), { timeout: 5000 }) : resolve(null)),
          () => resolve(null),
        );
      });
      return api(`/documentos/${d.id}/firmar`, {
        method: 'POST',
        body: { acepto: true, latitud: pos?.coords.latitude, longitud: pos?.coords.longitude, dispositivo: navigator.userAgent.slice(0, 200) },
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['movil', 'documentos'] });
      void qc.invalidateQueries({ queryKey: ['movil', 'inicio'] });
    },
  });

  return (
    <article className="m-tarjeta m-documento" onFocus={() => pendiente && d.estado === 'pendiente' && !visto.isSuccess && visto.mutate()}>
      <div className="m-documento-cabeza">
        <span className="m-documento-icono">
          <IconDocumentos />
        </span>
        <div>
          <span className="m-eyebrow">{d.tipo}</span>
          <h2>{d.titulo}</h2>
          <span className="m-chico">
            Enviado el {fechaHora(d.enviado_en).slice(0, 10)}
            {d.fecha_limite && pendiente ? ` · Firmar antes del ${fecha(d.fecha_limite)}` : ''}
          </span>
        </div>
      </div>
      {d.representante && (
        <p className="m-chico m-documento-de">
          De: {d.representante}, RUT {d.representante_rut}, en representación del empleador
        </p>
      )}
      {d.tiene_archivo ? (
        <>
          <button type="button" className="m-enlace" onClick={() => setViendo(true)}>
            {d.estado === 'firmado' ? 'Ver documento firmado' : 'Ver documento'}
          </button>
          {viendo && <VisorPdf titulo={d.titulo} cargar={cargarPdf} onCerrar={cerrarVisor} />}
        </>
      ) : d.archivo_url ? (
        <a className="m-enlace" href={d.archivo_url} target="_blank" rel="noreferrer" onClick={() => visto.mutate()}>
          Ver documento
        </a>
      ) : /liquidaci/i.test(d.tipo) ? (
        <Link className="m-enlace" to="/app/liquidaciones">
          Ver en Mis liquidaciones
        </Link>
      ) : (
        <p className="m-chico">Este documento aún no tiene archivo para revisar. RRHH lo adjuntará pronto.</p>
      )}
      {pendiente && (d.tiene_archivo || d.archivo_url) && (
        <>
          {/* Primero se revisa el documento: abrirlo lo marca como visto y habilita la firma. */}
          {d.tiene_archivo && d.estado === 'pendiente' && <p className="m-chico">Abre el documento para revisarlo antes de firmar.</p>}
          <label className="m-check">
            <input type="checkbox" checked={acepto} disabled={d.tiene_archivo && d.estado === 'pendiente'} onChange={(e) => setAcepto(e.target.checked)} />
            Declaro haber leído el documento y lo firmo con firma electrónica simple.
          </label>
          <button type="button" className="m-boton" disabled={!acepto || firmar.isPending} onClick={() => firmar.mutate()}>
            {firmar.isPending ? 'Firmando…' : 'Firmar documento'}
          </button>
          {firmar.isError && <ErrorMsg error={firmar.error} />}
        </>
      )}
      {d.estado === 'firmado' && d.firmado_en && (
        <p className="m-firmado">
          <IconCheck /> Firmado el {fechaHora(d.firmado_en)}
        </p>
      )}
    </article>
  );
}
