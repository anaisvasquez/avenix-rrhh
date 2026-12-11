-- V002 · Organización, catálogos previsionales y personas.

CREATE TABLE empresa (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rut             text NOT NULL UNIQUE CHECK (rut_valido(rut)),
  razon_social    text NOT NULL,
  nombre_fantasia text,
  creado_en       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sucursal (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresa(id),
  codigo     text NOT NULL,
  nombre     text NOT NULL,
  comuna     text,
  direccion  text,
  latitud    double precision NOT NULL CHECK (latitud BETWEEN -90 AND 90),
  longitud   double precision NOT NULL CHECK (longitud BETWEEN -180 AND 180),
  radio_m    int NOT NULL DEFAULT 150 CHECK (radio_m > 0),
  UNIQUE (empresa_id, codigo)
);

CREATE TABLE area (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresa(id),
  nombre     text NOT NULL,
  UNIQUE (empresa_id, nombre)
);

CREATE TABLE cargo (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES empresa(id),
  area_id    uuid REFERENCES area(id),
  nombre     text NOT NULL,
  UNIQUE (empresa_id, nombre)
);

CREATE TABLE afp (
  codigo          text PRIMARY KEY,
  nombre          text NOT NULL
);

CREATE TABLE institucion_salud (
  codigo text PRIMARY KEY,
  nombre text NOT NULL,
  tipo   text NOT NULL CHECK (tipo IN ('fonasa', 'isapre'))
);

CREATE TABLE empleado (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id                 uuid NOT NULL REFERENCES empresa(id),
  codigo                     text NOT NULL,                 -- ID visible: EMP0001
  rut                        text NOT NULL UNIQUE CHECK (rut_valido(rut)),
  nombres                    text NOT NULL,
  apellidos                  text NOT NULL,
  email                      text NOT NULL,
  telefono                   text,
  fecha_nacimiento           date,
  direccion                  text,
  cargo_id                   uuid REFERENCES cargo(id),
  area_id                    uuid REFERENCES area(id),
  sucursal_id                uuid REFERENCES sucursal(id),
  supervisor_id              uuid REFERENCES empleado(id),
  tipo_contrato              text NOT NULL CHECK (tipo_contrato IN ('indefinido', 'plazo_fijo')),
  fecha_ingreso              date NOT NULL,
  fecha_termino              date,
  estado                     text NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'desvinculado')),
  situacion                  text NOT NULL DEFAULT 'trabajando' CHECK (situacion IN ('trabajando', 'vacaciones', 'licencia')),
  sueldo_base                int NOT NULL CHECK (sueldo_base >= 0),
  horas_semanales            numeric(4,1) NOT NULL DEFAULT 42,
  afp_codigo                 text REFERENCES afp(codigo),
  salud_codigo               text REFERENCES institucion_salud(codigo),
  plan_isapre_uf             numeric(6,2),
  cargas_familiares          int NOT NULL DEFAULT 0,
  nacionalidad               text,
  banco                      text,
  tipo_cuenta                text,
  numero_cuenta              text,
  contacto_emergencia        text,
  saldo_vacaciones_inicial   numeric(5,2) NOT NULL DEFAULT 0,
  observaciones              text,
  creado_en                  timestamptz NOT NULL DEFAULT now(),
  actualizado_en             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, codigo),
  CHECK (tipo_contrato = 'indefinido' OR fecha_termino IS NOT NULL)
);
CREATE INDEX empleado_sucursal_idx ON empleado (sucursal_id);
CREATE INDEX empleado_cumple_idx ON empleado (extract(month FROM fecha_nacimiento), extract(day FROM fecha_nacimiento));
CREATE TRIGGER empleado_actualizado BEFORE UPDATE ON empleado
  FOR EACH ROW EXECUTE FUNCTION tocar_actualizado_en();

CREATE TABLE feriado (
  fecha  date PRIMARY KEY,
  nombre text NOT NULL
);

CREATE TABLE jornada (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empleado_id      uuid NOT NULL REFERENCES empleado(id),
  dia_semana       int NOT NULL CHECK (dia_semana BETWEEN 1 AND 7),  -- 1 = lunes
  hora_entrada     time NOT NULL,
  hora_salida      time NOT NULL,
  minutos_colacion int NOT NULL DEFAULT 60,
  vigente_desde    date NOT NULL,
  vigente_hasta    date
);
CREATE INDEX jornada_empleado_idx ON jornada (empleado_id, dia_semana);
