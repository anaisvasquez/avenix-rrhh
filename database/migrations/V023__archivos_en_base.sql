-- PDF de documentos y liquidaciones guardados en la base de datos.
-- En los servidores gratuitos el disco se borra en cada reinicio, así que el archivo vive junto a sus datos.
-- La ruta es la misma que se guarda en archivo_url; nunca se sobrescribe un archivo ya emitido.
CREATE TABLE archivo (
  ruta      text PRIMARY KEY,
  datos     bytea NOT NULL,
  creado_en timestamptz NOT NULL DEFAULT now()
);
