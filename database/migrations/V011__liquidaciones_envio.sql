-- Envío de liquidaciones al celular y acuse de recibo del trabajador.
ALTER TABLE liquidacion ADD COLUMN publicada_en timestamptz;
ALTER TABLE liquidacion ADD COLUMN publicada_por uuid REFERENCES usuario(id);
ALTER TABLE liquidacion ADD COLUMN recibida_en timestamptz;
ALTER TABLE liquidacion ADD COLUMN recibida_ip text;
ALTER TABLE liquidacion ADD COLUMN recibida_dispositivo text;

-- Los meses anteriores ya estaban visibles en la app: quedan como enviados (sin acuse).
-- El último período queda por enviar, para que RRHH lo envíe desde el panel cuando esté revisado.
UPDATE liquidacion SET publicada_en = calculado_en
 WHERE periodo < (SELECT max(periodo) FROM liquidacion);
