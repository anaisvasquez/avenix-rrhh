-- V018 · Evaluación de desempeño: ciclos con competencias (escala 1 a 5) y metas (% de cumplimiento).
-- Cada persona hace su autoevaluación en el celular; RRHH o la jefatura completa la evaluación en el panel,
-- la publica y la persona confirma que tomó conocimiento.

CREATE TABLE evaluacion_ciclo (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo              text NOT NULL,
  descripcion         text,
  periodo             text,                                   -- texto libre: "Segundo semestre 2026"
  alcance             text NOT NULL CHECK (alcance IN ('todos', 'area', 'sucursal', 'persona')),
  valor_alcance       uuid,
  fecha_limite        date,                                   -- plazo de la autoevaluación
  creada_por          uuid REFERENCES usuario(id),
  creada_en           timestamptz NOT NULL DEFAULT now(),
  -- Eliminar un ciclo creado por error: se oculta, no se borra (igual que documentos, encuestas y capacitaciones).
  eliminado_en        timestamptz,
  eliminado_por       uuid REFERENCES usuario(id),
  motivo_eliminacion  text
);

CREATE TABLE evaluacion_competencia (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ciclo_id     uuid NOT NULL REFERENCES evaluacion_ciclo(id),
  orden        int NOT NULL,
  nombre       text NOT NULL,
  descripcion  text,
  UNIQUE (ciclo_id, orden)
);

CREATE TABLE evaluacion_meta (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ciclo_id  uuid NOT NULL REFERENCES evaluacion_ciclo(id),
  orden     int NOT NULL,
  texto     text NOT NULL,
  UNIQUE (ciclo_id, orden)
);

-- Una fila por persona evaluada. Los promedios se guardan con un decimal y la categoría sale del promedio del evaluador.
CREATE TABLE evaluacion_participante (
  ciclo_id              uuid NOT NULL REFERENCES evaluacion_ciclo(id),
  empleado_id           uuid NOT NULL REFERENCES empleado(id),
  autoevaluacion_en     timestamptz,
  comentario_auto       text,
  promedio_auto         numeric(2,1) CHECK (promedio_auto BETWEEN 1 AND 5),
  evaluacion_en         timestamptz,
  evaluador_id          uuid REFERENCES usuario(id),
  comentario_evaluador  text,
  promedio_evaluador    numeric(2,1) CHECK (promedio_evaluador BETWEEN 1 AND 5),
  categoria             text CHECK (categoria IN ('destacado', 'cumple', 'en_desarrollo', 'bajo')),
  publicada_en          timestamptz,
  publicada_por         uuid REFERENCES usuario(id),
  conocimiento_en       timestamptz,
  PRIMARY KEY (ciclo_id, empleado_id),
  CHECK (publicada_en IS NULL OR evaluacion_en IS NOT NULL),
  CHECK (conocimiento_en IS NULL OR publicada_en IS NOT NULL)
);
CREATE INDEX evaluacion_participante_empleado_idx ON evaluacion_participante (empleado_id);

-- Puntaje de cada competencia: el de la persona (auto) y el del evaluador, lado a lado.
CREATE TABLE evaluacion_puntaje (
  ciclo_id              uuid NOT NULL,
  empleado_id           uuid NOT NULL,
  competencia_id        uuid NOT NULL REFERENCES evaluacion_competencia(id),
  puntaje_auto          int CHECK (puntaje_auto BETWEEN 1 AND 5),
  comentario_auto       text,
  puntaje_evaluador     int CHECK (puntaje_evaluador BETWEEN 1 AND 5),
  comentario_evaluador  text,
  PRIMARY KEY (ciclo_id, empleado_id, competencia_id),
  FOREIGN KEY (ciclo_id, empleado_id) REFERENCES evaluacion_participante (ciclo_id, empleado_id)
);

-- % de cumplimiento de cada meta, según la persona y según el evaluador.
CREATE TABLE evaluacion_meta_resultado (
  ciclo_id                uuid NOT NULL,
  empleado_id             uuid NOT NULL,
  meta_id                 uuid NOT NULL REFERENCES evaluacion_meta(id),
  cumplimiento_auto       int CHECK (cumplimiento_auto BETWEEN 0 AND 100),
  cumplimiento_evaluador  int CHECK (cumplimiento_evaluador BETWEEN 0 AND 100),
  PRIMARY KEY (ciclo_id, empleado_id, meta_id),
  FOREIGN KEY (ciclo_id, empleado_id) REFERENCES evaluacion_participante (ciclo_id, empleado_id)
);
