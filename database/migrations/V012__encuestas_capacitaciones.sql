-- V012 · Encuestas (clima laboral, anónimas por defecto) y capacitaciones.

CREATE TABLE encuesta (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo         text NOT NULL,
  descripcion    text,
  anonima        boolean NOT NULL DEFAULT true,
  alcance        text NOT NULL CHECK (alcance IN ('todos', 'area', 'sucursal', 'persona')),
  valor_alcance  uuid,
  fecha_cierre   date,
  estado         text NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta', 'cerrada')),
  creada_por     uuid REFERENCES usuario(id),
  creada_en      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE encuesta_pregunta (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encuesta_id  uuid NOT NULL REFERENCES encuesta(id),
  orden        int NOT NULL,
  texto        text NOT NULL,
  tipo         text NOT NULL CHECK (tipo IN ('escala', 'opcion', 'texto')),   -- escala = 1 a 5
  opciones     jsonb,                                                          -- solo para 'opcion': ["Sí", "No", ...]
  obligatoria  boolean NOT NULL DEFAULT true,
  UNIQUE (encuesta_id, orden)
);

-- Quién debe responder y si ya lo hizo. No guarda qué respondió.
CREATE TABLE encuesta_destinatario (
  encuesta_id    uuid NOT NULL REFERENCES encuesta(id),
  empleado_id    uuid NOT NULL REFERENCES empleado(id),
  respondida_en  timestamptz,
  PRIMARY KEY (encuesta_id, empleado_id)
);

-- En encuestas anónimas empleado_id queda en NULL y creada_en se guarda solo con el día,
-- para que las respuestas no se puedan cruzar con la persona ni con la hora en que respondió.
CREATE TABLE encuesta_respuesta (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encuesta_id   uuid NOT NULL REFERENCES encuesta(id),
  pregunta_id   uuid NOT NULL REFERENCES encuesta_pregunta(id),
  empleado_id   uuid REFERENCES empleado(id),
  valor_numero  int CHECK (valor_numero BETWEEN 1 AND 5),
  valor_texto   text,
  creada_en     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX encuesta_respuesta_pregunta_idx ON encuesta_respuesta (pregunta_id);

CREATE TABLE capacitacion (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo          text NOT NULL,
  descripcion     text,
  modalidad       text NOT NULL CHECK (modalidad IN ('online', 'presencial')),
  enlace          text,
  lugar           text,
  fecha           date,
  duracion_horas  numeric(5,1),
  obligatoria     boolean NOT NULL DEFAULT false,
  alcance         text NOT NULL CHECK (alcance IN ('todos', 'area', 'sucursal', 'persona')),
  valor_alcance   uuid,
  fecha_limite    date,
  creada_por      uuid REFERENCES usuario(id),
  creada_en       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE capacitacion_participante (
  capacitacion_id  uuid NOT NULL REFERENCES capacitacion(id),
  empleado_id      uuid NOT NULL REFERENCES empleado(id),
  estado           text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'inscrito', 'completada')),
  inscrito_en      timestamptz,
  completada_en    timestamptz,
  PRIMARY KEY (capacitacion_id, empleado_id)
);
CREATE INDEX capacitacion_participante_empleado_idx ON capacitacion_participante (empleado_id);
CREATE INDEX encuesta_destinatario_empleado_idx ON encuesta_destinatario (empleado_id);
