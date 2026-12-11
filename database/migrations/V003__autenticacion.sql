-- V003 · Usuarios, credenciales por ámbito (móvil / escritorio) y sesiones.

CREATE TABLE usuario (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empleado_id       uuid NOT NULL UNIQUE REFERENCES empleado(id),
  codigo            text NOT NULL UNIQUE,                  -- USR0001
  email             text NOT NULL UNIQUE,
  rol               text NOT NULL CHECK (rol IN ('colaborador', 'jefatura', 'rrhh', 'administrador')),
  estado            text NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'pendiente', 'suspendido')),
  acceso_movil      boolean NOT NULL DEFAULT true,
  acceso_escritorio boolean NOT NULL DEFAULT false,
  creado_en         timestamptz NOT NULL DEFAULT now()
);

-- Un administrador tiene dos credenciales independientes (PRD 1.2).
CREATE TABLE credencial (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id        uuid NOT NULL REFERENCES usuario(id),
  ambito            text NOT NULL CHECK (ambito IN ('movil', 'escritorio')),
  password_hash     text,                                  -- Argon2id; null = pendiente de activación
  debe_cambiar      boolean NOT NULL DEFAULT true,
  es_temporal       boolean NOT NULL DEFAULT true,
  expira_en         timestamptz,
  intentos_fallidos int NOT NULL DEFAULT 0,
  bloqueado_hasta   timestamptz,
  ultimo_acceso     timestamptz,
  creado_en         timestamptz NOT NULL DEFAULT now(),
  actualizado_en    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, ambito)
);
CREATE TRIGGER credencial_actualizada BEFORE UPDATE ON credencial
  FOR EACH ROW EXECUTE FUNCTION tocar_actualizado_en();

CREATE TABLE refresh_token (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id  uuid NOT NULL REFERENCES usuario(id),
  ambito      text NOT NULL,
  token_hash  text NOT NULL UNIQUE,                         -- SHA-256 del token opaco
  familia     uuid NOT NULL,                                -- para detectar reutilización
  expira_en   timestamptz NOT NULL,
  usado_en    timestamptz,
  revocado_en timestamptz,
  creado_en   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_token_familia_idx ON refresh_token (familia);

CREATE TABLE configuracion_usuario (
  usuario_id     uuid PRIMARY KEY REFERENCES usuario(id),
  color_tema     text NOT NULL DEFAULT '#1F3E6D' CHECK (color_tema ~ '^#[0-9A-Fa-f]{6}$'),
  url_foto       text,
  notificaciones boolean NOT NULL DEFAULT true,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER configuracion_actualizada BEFORE UPDATE ON configuracion_usuario
  FOR EACH ROW EXECUTE FUNCTION tocar_actualizado_en();
