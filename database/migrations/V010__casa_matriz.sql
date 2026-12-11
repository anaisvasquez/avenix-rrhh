-- Todo el equipo marca asistencia en la casa matriz: Espoz 3150, Vitacura, Santiago de Chile.
-- Las sedes anteriores se conservan solo porque los marcajes ya registrados las referencian.
INSERT INTO sucursal (empresa_id, codigo, nombre, comuna, direccion, latitud, longitud, radio_m)
SELECT id, 'CM', 'Casa matriz', 'Vitacura', 'Espoz 3150, Vitacura, Santiago de Chile', -33.3972126, -70.5986698, 150
  FROM empresa
ON CONFLICT (empresa_id, codigo) DO UPDATE
  SET nombre = EXCLUDED.nombre, comuna = EXCLUDED.comuna, direccion = EXCLUDED.direccion,
      latitud = EXCLUDED.latitud, longitud = EXCLUDED.longitud;

UPDATE empleado e SET sucursal_id = s.id
  FROM sucursal s
 WHERE s.empresa_id = e.empresa_id AND s.codigo = 'CM';
