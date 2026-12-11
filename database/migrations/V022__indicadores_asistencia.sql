-- Indicadores de desempeño calculados desde el marcaje:
--   asistencia  = días con marcaje de entrada / días laborales de su jornada (sin feriados ni vacaciones o permisos aprobados)
--   puntualidad = días en que llegó a la hora (5 minutos de tolerancia) / días que asistió
-- meta_pct es el porcentaje esperado (p. ej. 95 %).
ALTER TABLE evaluacion_indicador DROP CONSTRAINT evaluacion_indicador_tipo_check;
ALTER TABLE evaluacion_indicador ADD CONSTRAINT evaluacion_indicador_tipo_check
  CHECK (tipo IN ('ventas', 'capacitaciones', 'notas_cursos', 'asistencia', 'puntualidad', 'personalizado'));
ALTER TABLE evaluacion_indicador ADD COLUMN meta_pct numeric(4,1) CHECK (meta_pct IS NULL OR (meta_pct > 0 AND meta_pct <= 100));
ALTER TABLE evaluacion_indicador ADD CONSTRAINT evaluacion_indicador_meta_pct CHECK (tipo NOT IN ('asistencia', 'puntualidad') OR meta_pct IS NOT NULL);
