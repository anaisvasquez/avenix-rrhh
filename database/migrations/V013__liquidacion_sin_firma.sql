-- Las liquidaciones tienen su propio acuse de recibo en "Mis liquidaciones"; los avisos de liquidación
-- importados como documento no deben quedar "por firmar" (no tienen archivo que revisar).
UPDATE documento SET requiere_firma = false
 WHERE plantilla IS NULL AND archivo_url IS NULL AND tipo ILIKE 'liquidaci%';
