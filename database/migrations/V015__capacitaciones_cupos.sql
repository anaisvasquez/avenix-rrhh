-- Cursos voluntarios con cupos y postulación.
-- seleccion = 'orden_llegada': se inscribe quien postula mientras haya cupos; después queda en lista de espera.
-- seleccion = 'rrhh': las postulaciones esperan que RRHH las acepte o rechace (hasta llenar los cupos).
ALTER TABLE capacitacion ADD COLUMN cupos int CHECK (cupos IS NULL OR cupos > 0);
ALTER TABLE capacitacion ADD COLUMN seleccion text NOT NULL DEFAULT 'orden_llegada' CHECK (seleccion IN ('orden_llegada', 'rrhh'));
ALTER TABLE capacitacion ADD COLUMN categoria text;

ALTER TABLE capacitacion_participante DROP CONSTRAINT capacitacion_participante_estado_check;
ALTER TABLE capacitacion_participante ADD CONSTRAINT capacitacion_participante_estado_check
  CHECK (estado IN ('pendiente', 'postulado', 'lista_espera', 'inscrito', 'rechazado', 'completada'));
ALTER TABLE capacitacion_participante ADD COLUMN postulado_en timestamptz;
