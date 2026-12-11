-- V007 · Remuneraciones: indicadores por período y liquidaciones.
-- Nada está fijo en el código: cada mes se cargan los indicadores de Previred y la tabla del SII.

CREATE TABLE indicador_periodo (
  periodo             text PRIMARY KEY CHECK (periodo ~ '^[0-9]{4}-[0-9]{2}$'),
  uf                  numeric(10,2) NOT NULL,
  utm                 int NOT NULL,
  imm                 int NOT NULL,                          -- ingreso mínimo mensual
  tope_afp_uf         numeric(6,1) NOT NULL DEFAULT 90,
  tope_afc_uf         numeric(6,1) NOT NULL DEFAULT 135.2,
  sis                 numeric(6,4) NOT NULL,
  rentabilidad_prot   numeric(6,4) NOT NULL,
  expectativa_vida    numeric(6,4) NOT NULL,
  mutual              numeric(6,4) NOT NULL,
  afc                 jsonb NOT NULL,                        -- {"indefinido":{"empleador":0.024,"trabajador":0.006},...}
  tramos_impuesto     jsonb NOT NULL,                        -- [{"hastaUtm":13.5,"factor":0,"rebajaUtm":0},...]
  asignacion_familiar jsonb NOT NULL,
  fuente              text
);

CREATE TABLE tasa_afp (
  periodo          text NOT NULL REFERENCES indicador_periodo(periodo),
  afp_codigo       text NOT NULL REFERENCES afp(codigo),
  tasa_trabajador  numeric(6,4) NOT NULL,
  tasa_empleador   numeric(6,4) NOT NULL,
  PRIMARY KEY (periodo, afp_codigo)
);

CREATE TABLE liquidacion (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo                 text UNIQUE,                         -- REM0001
  empleado_id            uuid NOT NULL REFERENCES empleado(id),
  periodo                text NOT NULL REFERENCES indicador_periodo(periodo),
  sueldo_base            int NOT NULL,
  horas_extra            numeric(5,1) NOT NULL DEFAULT 0,
  monto_horas_extra      int NOT NULL DEFAULT 0,
  bonos                  int NOT NULL DEFAULT 0,
  gratificacion          int NOT NULL DEFAULT 0,
  total_imponible        int NOT NULL,
  no_imponibles          int NOT NULL DEFAULT 0,
  asignacion_familiar    int NOT NULL DEFAULT 0,
  total_haberes          int NOT NULL,
  descuento_afp          int NOT NULL,
  descuento_salud        int NOT NULL,
  descuento_afc          int NOT NULL,
  base_tributable        int NOT NULL,
  impuesto               int NOT NULL,
  otros_descuentos       int NOT NULL DEFAULT 0,
  total_descuentos       int NOT NULL,
  liquido                int NOT NULL,
  aporte_afp_empleador   int NOT NULL DEFAULT 0,
  seguro_social_empleador int NOT NULL DEFAULT 0,
  sis_empleador          int NOT NULL DEFAULT 0,
  afc_empleador          int NOT NULL DEFAULT 0,
  mutual_empleador       int NOT NULL DEFAULT 0,
  costo_empresa          int NOT NULL,
  estado_pago            text NOT NULL DEFAULT 'pendiente' CHECK (estado_pago IN ('pendiente', 'pagado')),
  fecha_pago             date,
  calculado_en           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empleado_id, periodo),
  CHECK (liquido = total_haberes - total_descuentos)
);
