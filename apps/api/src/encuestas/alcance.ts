import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { Queryable } from '../db/db';

/** A quién va dirigido un envío: igual que en documentos (toda la empresa, un área, una sede o una persona). */
export const Alcance = z.enum(['todos', 'area', 'sucursal', 'persona']);
export type Alcance = z.infer<typeof Alcance>;

export const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Usa el formato AAAA-MM-DD');

/** Colaboradores activos que calzan con el alcance. Lanza error si no hay nadie. */
export async function destinatarios(q: Queryable, alcance: Alcance, valor?: string | null): Promise<string[]> {
  const filtro = { todos: 'TRUE', area: 'area_id = $1', sucursal: 'sucursal_id = $1', persona: 'id = $1' }[alcance];
  const filas = await q.query<{ id: string }>(`SELECT id FROM empleado WHERE estado = 'activo' AND ${filtro}`, alcance === 'todos' ? [] : [valor]);
  if (!filas.length) throw new BadRequestException('No hay colaboradores activos en ese destino.');
  return filas.map((f) => f.id);
}

/** Nombre legible del destino (área, sede o persona) para mostrar en los listados del panel. */
export const NOMBRE_ALCANCE = (t: string) => `
  CASE ${t}.alcance
    WHEN 'area' THEN (SELECT nombre FROM area WHERE id = ${t}.valor_alcance)
    WHEN 'sucursal' THEN (SELECT nombre FROM sucursal WHERE id = ${t}.valor_alcance)
    WHEN 'persona' THEN (SELECT nombres || ' ' || apellidos FROM empleado WHERE id = ${t}.valor_alcance)
  END`;
