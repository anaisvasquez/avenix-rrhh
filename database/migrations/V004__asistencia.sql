-- V004 · Marcajes GPS inmutables con cadena de hashes (registro de asistencia).

CREATE TABLE marcaje (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empleado_id     uuid NOT NULL REFERENCES empleado(id),
  tipo            text NOT NULL CHECK (tipo IN ('entrada', 'salida')),
  registrado_en   timestamptz NOT NULL DEFAULT now(),       -- hora del servidor, no del teléfono
  latitud         double precision NOT NULL CHECK (latitud BETWEEN -90 AND 90),
  longitud        double precision NOT NULL CHECK (longitud BETWEEN -180 AND 180),
  precision_m     numeric(8,1),
  direccion       text,
  sucursal_id     uuid REFERENCES sucursal(id),
  distancia_m     int,
  dentro_geocerca boolean NOT NULL,
  dispositivo     text,
  ip              text,
  hash_anterior   text,
  hash            text NOT NULL,
  comprobante_enviado_en timestamptz
);
CREATE INDEX marcaje_empleado_fecha_idx ON marcaje (empleado_id, registrado_en DESC);
CREATE TRIGGER marcaje_inmutable BEFORE UPDATE OR DELETE ON marcaje
  FOR EACH ROW EXECUTE FUNCTION bloquear_cambios();

-- Las correcciones nunca tocan el marcaje original (requisito de la Dirección del Trabajo).
CREATE TABLE marcaje_correccion (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  marcaje_id             uuid REFERENCES marcaje(id),
  empleado_id            uuid NOT NULL REFERENCES empleado(id),
  tipo                   text NOT NULL CHECK (tipo IN ('entrada', 'salida')),
  hora_propuesta         timestamptz NOT NULL,
  motivo                 text NOT NULL,
  estado                 text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobada', 'rechazada')),
  solicitado_por         uuid REFERENCES usuario(id),
  aprobado_por           uuid REFERENCES usuario(id),
  conformidad_trabajador boolean,
  creado_en              timestamptz NOT NULL DEFAULT now()
);
