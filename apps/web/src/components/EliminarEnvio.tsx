import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api';
import { Confirmar, ErrorMsg } from './ui';

/**
 * Botón "Eliminar" para un envío equivocado (documento, encuesta, capacitación o evaluación de desempeño). Pide confirmación y un motivo
 * opcional. El envío deja de verse en el panel y en el celular; lo ya firmado o respondido se conserva como respaldo.
 */
export function EliminarEnvio({ ruta, nombre, tipo, hechos, onEliminado }: {
  /** Ruta de la API, p. ej. `/admin/documentos/ID/eliminar`. */
  ruta: string;
  nombre: string;
  tipo: 'documento' | 'encuesta' | 'capacitación' | 'evaluación';
  /** Texto de lo que ya hicieron las personas, p. ej. "3 personas ya lo firmaron". */
  hechos?: string | null;
  onEliminado: (mensaje: string) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState('');
  const eliminar = useMutation({
    mutationFn: () => api(ruta, { method: 'POST', body: motivo.trim() ? { motivo: motivo.trim() } : {} }),
    onSuccess: () => {
      setAbierto(false);
      setMotivo('');
      onEliminado(`Se eliminó “${nombre}”. Ya no aparece en el celular de nadie.`);
    },
  });
  const articulo = { documento: 'este documento', encuesta: 'esta encuesta', capacitación: 'esta capacitación', evaluación: 'esta evaluación' }[tipo];

  return (
    <>
      <button type="button" className="btn btn-peligro-sec btn-sm" onClick={() => { eliminar.reset(); setAbierto(true); }}>
        Eliminar
      </button>
      <Confirmar
        abierto={abierto}
        titulo={`¿Eliminar ${articulo}?`}
        textoConfirmar="Sí, eliminar"
        peligro
        ocupado={eliminar.isPending}
        onConfirmar={() => eliminar.mutate()}
        onCancelar={() => setAbierto(false)}
      >
        <p>
          <strong>{nombre}</strong> dejará de verse en el panel y en el celular de todas las personas a quienes se envió.
        </p>
        {hechos && (
          <p>
            {hechos}. Esa información no se borra: queda guardada como respaldo legal, junto con quién eliminó el envío y cuándo.
          </p>
        )}
        <label className="campo">
          <span>Motivo (opcional)</span>
          <input type="text" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: se envió a las personas equivocadas" maxLength={300} />
        </label>
        {eliminar.isError && <ErrorMsg error={eliminar.error} />}
      </Confirmar>
    </>
  );
}
