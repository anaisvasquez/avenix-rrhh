-- Nota de cada persona en un curso (escala chilena 1,0 a 7,0), que RRHH registra al completarlo.
ALTER TABLE capacitacion_participante ADD COLUMN nota numeric(2,1) CHECK (nota IS NULL OR nota BETWEEN 1.0 AND 7.0);

-- Nuevo indicador de desempeño: promedio de notas en los cursos completados del período, contra una nota meta.
ALTER TABLE evaluacion_indicador DROP CONSTRAINT evaluacion_indicador_tipo_check;
ALTER TABLE evaluacion_indicador ADD CONSTRAINT evaluacion_indicador_tipo_check
  CHECK (tipo IN ('ventas', 'capacitaciones', 'notas_cursos', 'personalizado'));
ALTER TABLE evaluacion_indicador ADD COLUMN meta_nota numeric(2,1) CHECK (meta_nota IS NULL OR meta_nota BETWEEN 1.0 AND 7.0);
ALTER TABLE evaluacion_indicador ADD CONSTRAINT evaluacion_indicador_meta_nota CHECK (tipo <> 'notas_cursos' OR meta_nota IS NOT NULL);
