-- V020 · Desempeño con indicadores objetivos (ventas, capacitaciones completadas e indicadores personalizados).
-- Cada indicador tiene un peso (%); las competencias se quedan con el resto. El cumplimiento (logro / meta)
-- se convierte a puntaje 1 a 5 y el puntaje final es el promedio ponderado.

-- Rango de fechas del ciclo: define qué capacitaciones completadas cuentan.
ALTER TABLE evaluacion_ciclo ADD COLUMN fecha_desde date;
ALTER TABLE evaluacion_ciclo ADD COLUMN fecha_hasta date;
ALTER TABLE evaluacion_ciclo ADD CONSTRAINT evaluacion_ciclo_rango CHECK (fecha_desde IS NULL OR fecha_hasta IS NULL OR fecha_desde <= fecha_hasta);

CREATE TABLE evaluacion_indicador (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ciclo_id    uuid NOT NULL REFERENCES evaluacion_ciclo(id),
  orden       int NOT NULL,
  tipo        text NOT NULL CHECK (tipo IN ('ventas', 'capacitaciones', 'personalizado')),
  nombre      text NOT NULL,
  unidad      text,                                          -- solo personalizado: "atenciones", "puntos NPS"…
  peso        int NOT NULL CHECK (peso BETWEEN 1 AND 100),   -- % del puntaje final
  meta_cursos int CHECK (meta_cursos > 0),                   -- solo capacitaciones: cursos a completar en el período
  UNIQUE (ciclo_id, orden),
  CHECK (tipo <> 'capacitaciones' OR meta_cursos IS NOT NULL)
);

-- Meta y logro de cada persona. En ventas y personalizados los ingresa RRHH; en capacitaciones se calculan solos.
-- Al publicar se congela todo (también cumplimiento y puntaje) para que el resultado no cambie después.
CREATE TABLE evaluacion_indicador_valor (
  ciclo_id      uuid NOT NULL,
  empleado_id   uuid NOT NULL,
  indicador_id  uuid NOT NULL REFERENCES evaluacion_indicador(id),
  meta          numeric(14,2) CHECK (meta > 0),
  logro         numeric(14,2) CHECK (logro >= 0),
  cumplimiento  numeric(7,1),
  puntaje       int CHECK (puntaje BETWEEN 1 AND 5),
  PRIMARY KEY (ciclo_id, empleado_id, indicador_id),
  FOREIGN KEY (ciclo_id, empleado_id) REFERENCES evaluacion_participante (ciclo_id, empleado_id)
);

-- Puntaje final ponderado (con un decimal). La categoría ya existente pasa a calcularse desde este puntaje.
ALTER TABLE evaluacion_participante ADD COLUMN puntaje_final numeric(2,1) CHECK (puntaje_final BETWEEN 1 AND 5);
