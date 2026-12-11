-- Mensajes entre cada trabajador y RRHH: conversaciones (hilos) con un asunto y sus mensajes.
CREATE TABLE mensaje_hilo (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empleado_id        uuid NOT NULL REFERENCES empleado(id),
  asunto             text NOT NULL,
  categoria          text NOT NULL DEFAULT 'consulta'
                     CHECK (categoria IN ('consulta', 'remuneraciones', 'vacaciones', 'documentos', 'asistencia', 'otro')),
  estado             text NOT NULL DEFAULT 'abierto' CHECK (estado IN ('abierto', 'respondido', 'cerrado')),
  sin_leer_rrhh      boolean NOT NULL DEFAULT true,   -- hay un mensaje del trabajador que RRHH no ha abierto
  sin_leer_empleado  boolean NOT NULL DEFAULT false,  -- hay una respuesta de RRHH que el trabajador no ha abierto
  creado_en          timestamptz NOT NULL DEFAULT now(),
  actualizado_en     timestamptz NOT NULL DEFAULT now(),
  cerrado_por        uuid REFERENCES usuario(id),
  cerrado_en         timestamptz
);
CREATE INDEX mensaje_hilo_empleado_idx ON mensaje_hilo (empleado_id, actualizado_en DESC);
CREATE INDEX mensaje_hilo_estado_idx ON mensaje_hilo (estado, actualizado_en DESC);

CREATE TABLE mensaje (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hilo_id     uuid NOT NULL REFERENCES mensaje_hilo(id),
  autor_id    uuid NOT NULL REFERENCES usuario(id),
  de_rrhh     boolean NOT NULL,
  texto       text NOT NULL CHECK (length(texto) BETWEEN 1 AND 4000),
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mensaje_hilo_idx ON mensaje (hilo_id, creado_en);
