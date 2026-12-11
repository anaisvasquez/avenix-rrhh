-- Las liquidaciones se firman con firma electrónica simple (como los documentos).
-- recibida_en / recibida_ip / recibida_dispositivo pasan a ser la fecha, IP y dispositivo de la firma.
ALTER TABLE liquidacion ADD COLUMN firma_latitud double precision;
ALTER TABLE liquidacion ADD COLUMN firma_longitud double precision;
ALTER TABLE liquidacion ADD COLUMN firma_hash_documento text;
ALTER TABLE liquidacion ADD COLUMN firma_hash_evidencia text;

-- Un mes nuevo puede calcularse con los indicadores del mes anterior mientras se publican los de Previred.
ALTER TABLE indicador_periodo ADD COLUMN provisorio boolean NOT NULL DEFAULT false;
