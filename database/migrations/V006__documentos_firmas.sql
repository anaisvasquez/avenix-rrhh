-- V006 · Documentos y firma electrónica simple (Ley 19.799).

CREATE TABLE documento (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo             text NOT NULL,
  titulo           text NOT NULL,
  periodo          text,
  alcance          text NOT NULL CHECK (alcance IN ('todos', 'area', 'sucursal', 'persona')),
  valor_alcance    text,
  requiere_firma   boolean NOT NULL DEFAULT true,
  fecha_limite     date,
  archivo_url      text,
  enviado_por      uuid REFERENCES usuario(id),
  creado_en        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE documento_destinatario (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  documento_id     uuid NOT NULL REFERENCES documento(id),
  empleado_id      uuid NOT NULL REFERENCES empleado(id),
  archivo_url      text,                                      -- archivo personal (ej. liquidación)
  estado           text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'visto', 'firmado')),
  visto_en         timestamptz,
  UNIQUE (documento_id, empleado_id)
);

-- Evidencia de la firma: se inserta una vez y no se modifica.
CREATE TABLE firma (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  destinatario_id    uuid NOT NULL UNIQUE REFERENCES documento_destinatario(id),
  firmado_en         timestamptz NOT NULL DEFAULT now(),
  ip                 text,
  dispositivo        text,
  latitud            double precision,
  longitud           double precision,
  hash_documento     text,
  texto_aceptado     text NOT NULL,
  hash_evidencia     text NOT NULL
);
CREATE TRIGGER firma_inmutable BEFORE UPDATE OR DELETE ON firma
  FOR EACH ROW EXECUTE FUNCTION bloquear_cambios();
