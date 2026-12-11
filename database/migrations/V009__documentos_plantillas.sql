-- V009 · Documentos generados desde plantillas (un PDF personalizado por trabajador) y datos del empleador.

-- El RUT de la empresa puede quedar pendiente mientras se confirma; si existe, debe ser válido.
ALTER TABLE empresa ALTER COLUMN rut DROP NOT NULL;
ALTER TABLE empresa ADD COLUMN direccion text;
ALTER TABLE empresa ADD COLUMN comuna text;

-- Plantilla usada, sus parámetros (p. ej. vigencia del pacto) y quién firma por el empleador.
ALTER TABLE documento ADD COLUMN plantilla text;
ALTER TABLE documento ADD COLUMN parametros jsonb;
ALTER TABLE documento ADD COLUMN representante_id uuid REFERENCES empleado(id);

-- Archivo personal de cada destinatario: original inmutable y copia con la constancia de firma.
ALTER TABLE documento_destinatario ADD COLUMN archivo_ruta text;
ALTER TABLE documento_destinatario ADD COLUMN archivo_hash text;
ALTER TABLE documento_destinatario ADD COLUMN archivo_firmado_ruta text;
