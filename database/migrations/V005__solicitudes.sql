-- V005 · Solicitudes: vacaciones, días administrativos, permisos y avisos.

CREATE TABLE tipo_solicitud (
  codigo           text PRIMARY KEY,
  nombre           text NOT NULL,
  requiere_aprob   boolean NOT NULL DEFAULT true,
  descuenta        text NOT NULL CHECK (descuenta IN ('vacaciones', 'administrativos', 'sueldo', 'nada'))
);

CREATE TABLE solicitud (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empleado_id      uuid NOT NULL REFERENCES empleado(id),
  tipo             text NOT NULL REFERENCES tipo_solicitud(codigo),
  fecha_inicio     date NOT NULL,
  fecha_fin        date NOT NULL,
  dias_habiles     numeric(5,1) NOT NULL,
  dias_corridos    int NOT NULL,
  comentario       text,
  estado           text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobada', 'rechazada', 'anulada')),
  resuelto_por     uuid REFERENCES usuario(id),
  resuelto_en      timestamptz,
  motivo_rechazo   text,
  creado_en        timestamptz NOT NULL DEFAULT now(),
  CHECK (fecha_fin >= fecha_inicio),
  CHECK (estado <> 'rechazada' OR motivo_rechazo IS NOT NULL)
);
CREATE INDEX solicitud_empleado_idx ON solicitud (empleado_id, fecha_inicio);
CREATE INDEX solicitud_estado_idx ON solicitud (estado);
