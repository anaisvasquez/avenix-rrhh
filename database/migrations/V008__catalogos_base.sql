-- V008 · Catálogos base que no dependen de la empresa.

INSERT INTO afp (codigo, nombre) VALUES
  ('capital', 'Capital'), ('cuprum', 'Cuprum'), ('habitat', 'Habitat'), ('modelo', 'Modelo'),
  ('planvital', 'PlanVital'), ('provida', 'Provida'), ('uno', 'Uno');

INSERT INTO institucion_salud (codigo, nombre, tipo) VALUES
  ('fonasa', 'Fonasa', 'fonasa'),
  ('banmedica', 'Isapre Banmédica', 'isapre'),
  ('colmena', 'Isapre Colmena', 'isapre'),
  ('consalud', 'Isapre Consalud', 'isapre'),
  ('cruzblanca', 'Isapre Cruz Blanca', 'isapre');

INSERT INTO tipo_solicitud (codigo, nombre, requiere_aprob, descuenta) VALUES
  ('vacaciones', 'Vacaciones', true, 'vacaciones'),
  ('administrativo', 'Día administrativo', true, 'administrativos'),
  ('permiso_con_goce', 'Permiso con goce de sueldo', true, 'nada'),
  ('permiso_sin_goce', 'Permiso sin goce de sueldo', true, 'sueldo'),
  ('llegada_tarde', 'Aviso de llegada tarde', false, 'nada');

INSERT INTO feriado (fecha, nombre) VALUES
  ('2026-01-01', 'Año Nuevo'), ('2026-04-03', 'Viernes Santo'), ('2026-04-04', 'Sábado Santo'),
  ('2026-05-01', 'Día Nacional del Trabajo'), ('2026-05-21', 'Día de las Glorias Navales'),
  ('2026-06-21', 'Día Nacional de los Pueblos Indígenas'), ('2026-06-29', 'San Pedro y San Pablo'),
  ('2026-07-16', 'Día de la Virgen del Carmen'), ('2026-08-15', 'Asunción de la Virgen'),
  ('2026-09-18', 'Independencia Nacional'), ('2026-09-19', 'Día de las Glorias del Ejército'),
  ('2026-10-12', 'Encuentro de Dos Mundos'), ('2026-10-31', 'Día de las Iglesias Evangélicas y Protestantes'),
  ('2026-11-01', 'Día de Todos los Santos'), ('2026-12-08', 'Inmaculada Concepción'),
  ('2026-12-25', 'Navidad'), ('2027-01-01', 'Año Nuevo');

-- Indicadores Previred septiembre 2026 (remuneraciones pagadas en octubre).
INSERT INTO indicador_periodo (periodo, uf, utm, imm, sis, rentabilidad_prot, expectativa_vida, mutual, afc, tramos_impuesto, asignacion_familiar, fuente)
VALUES (
  '2026-09', 41057.20, 71721, 553553, 0.0178, 0.0090, 0.0072, 0.0093,
  '{"indefinido":{"empleador":0.024,"trabajador":0.006},"plazo_fijo":{"empleador":0.03,"trabajador":0}}',
  '[{"hastaUtm":13.5,"factor":0,"rebajaUtm":0},{"hastaUtm":30,"factor":0.04,"rebajaUtm":0.54},{"hastaUtm":50,"factor":0.08,"rebajaUtm":1.74},{"hastaUtm":70,"factor":0.135,"rebajaUtm":4.49},{"hastaUtm":90,"factor":0.23,"rebajaUtm":11.14},{"hastaUtm":120,"factor":0.304,"rebajaUtm":17.80},{"hastaUtm":310,"factor":0.35,"rebajaUtm":23.32},{"hastaUtm":null,"factor":0.40,"rebajaUtm":38.82}]',
  '[{"tramo":"A","monto":22601,"hasta":649039},{"tramo":"B","monto":13870,"hasta":947990},{"tramo":"C","monto":4382,"hasta":1478539},{"tramo":"D","monto":0,"hasta":null}]',
  'Previred, Indicadores Previsionales septiembre 2026; SII tabla impuesto único'
);

INSERT INTO tasa_afp (periodo, afp_codigo, tasa_trabajador, tasa_empleador) VALUES
  ('2026-09', 'capital', 0.1144, 0.001), ('2026-09', 'cuprum', 0.1144, 0.001),
  ('2026-09', 'habitat', 0.1127, 0.001), ('2026-09', 'planvital', 0.1116, 0.001),
  ('2026-09', 'provida', 0.1145, 0.001), ('2026-09', 'modelo', 0.1058, 0.001),
  ('2026-09', 'uno', 0.1046, 0.001);
