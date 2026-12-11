-- V001 · Fundamentos: funciones utilitarias, validación de RUT y auditoría.
-- Compatible con PostgreSQL 16+ (Azure Flexible Server) y PGlite (desarrollo local).

-- Valida un RUT chileno con formato 12.345.678-9 (módulo 11).
CREATE OR REPLACE FUNCTION rut_valido(rut text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  limpio text := upper(replace(replace(rut, '.', ''), '-', ''));
  cuerpo text;
  dv text;
  suma int := 0;
  mult int := 2;
  i int;
  resto int;
  esperado text;
BEGIN
  IF limpio !~ '^[0-9]{7,8}[0-9K]$' THEN
    RETURN false;
  END IF;
  cuerpo := left(limpio, length(limpio) - 1);
  dv := right(limpio, 1);
  FOR i IN REVERSE length(cuerpo)..1 LOOP
    suma := suma + substr(cuerpo, i, 1)::int * mult;
    mult := CASE WHEN mult = 7 THEN 2 ELSE mult + 1 END;
  END LOOP;
  resto := 11 - (suma % 11);
  esperado := CASE resto WHEN 11 THEN '0' WHEN 10 THEN 'K' ELSE resto::text END;
  RETURN dv = esperado;
END;
$$;

-- Mantiene actualizado el campo actualizado_en.
CREATE OR REPLACE FUNCTION tocar_actualizado_en() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.actualizado_en := now();
  RETURN NEW;
END;
$$;

-- Impide modificar o borrar registros con valor legal (marcajes, firmas, auditoría).
CREATE OR REPLACE FUNCTION bloquear_cambios() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Los registros de % son inmutables', TG_TABLE_NAME;
END;
$$;

CREATE TABLE auditoria (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id     uuid,
  fecha_hora     timestamptz NOT NULL DEFAULT now(),
  accion         text NOT NULL,
  entidad        text NOT NULL,
  registro_id    text,
  valor_anterior jsonb,
  valor_nuevo    jsonb,
  motivo         text,
  ip             text
);
CREATE INDEX auditoria_entidad_idx ON auditoria (entidad, registro_id);
CREATE TRIGGER auditoria_inmutable BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH ROW EXECUTE FUNCTION bloquear_cambios();
