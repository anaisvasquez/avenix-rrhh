-- "Eliminar" un envío equivocado: desaparece del panel y de la app de cada persona, pero no se borra de la base.
-- Las firmas y respuestas ya registradas son evidencia legal y se conservan junto con quién lo eliminó, cuándo y por qué.
ALTER TABLE documento ADD COLUMN eliminado_en timestamptz;
ALTER TABLE documento ADD COLUMN eliminado_por uuid REFERENCES usuario(id);
ALTER TABLE documento ADD COLUMN motivo_eliminacion text;

ALTER TABLE encuesta ADD COLUMN eliminado_en timestamptz;
ALTER TABLE encuesta ADD COLUMN eliminado_por uuid REFERENCES usuario(id);
ALTER TABLE encuesta ADD COLUMN motivo_eliminacion text;

ALTER TABLE capacitacion ADD COLUMN eliminado_en timestamptz;
ALTER TABLE capacitacion ADD COLUMN eliminado_por uuid REFERENCES usuario(id);
ALTER TABLE capacitacion ADD COLUMN motivo_eliminacion text;
