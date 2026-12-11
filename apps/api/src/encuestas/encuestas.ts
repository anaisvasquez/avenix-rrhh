import { BadRequestException, Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { z } from 'zod';
import { Db } from '../db/db';
import { Admin, auditar, DB, UsuarioActual, Zod } from '../common/nest';
import { Sesion } from '../common/tokens';
import { hoyChile } from '../common/util';
import { Alcance, destinatarios, fecha, NOMBRE_ALCANCE } from './alcance';
import { EliminarDto } from '../admin/admin';

/** En encuestas anónimas no se muestran resultados hasta tener este mínimo de respuestas (con 1 o 2 se adivina quién fue). */
export const MINIMO_ANONIMA = 3;

const PreguntaDto = z.object({
  texto: z.string().trim().min(3, 'Escribe la pregunta').max(300),
  tipo: z.enum(['escala', 'opcion', 'texto']),
  opciones: z.array(z.string().trim().min(1).max(100)).max(10).optional(),
  obligatoria: z.boolean().default(true),
}).refine((p) => p.tipo !== 'opcion' || (p.opciones && p.opciones.length >= 2), { message: 'Agrega al menos 2 alternativas', path: ['opciones'] });

const EncuestaDto = z.object({
  titulo: z.string().trim().min(3, 'Escribe un título').max(150),
  descripcion: z.string().trim().max(1000).optional(),
  anonima: z.boolean().default(true),
  alcance: Alcance,
  valorAlcance: z.string().uuid().optional(),
  fechaCierre: fecha.optional(),
  preguntas: z.array(PreguntaDto).min(1, 'Agrega al menos una pregunta').max(30),
})
  .refine((d) => d.alcance === 'todos' || d.valorAlcance, { message: 'Elige a quién va dirigida', path: ['valorAlcance'] })
  .refine((d) => !d.fechaCierre || d.fechaCierre >= hoyChile(), { message: 'La fecha de cierre no puede ser anterior a hoy', path: ['fechaCierre'] });

const RespuestaDto = z.object({
  respuestas: z.array(z.object({
    preguntaId: z.string().uuid(),
    valor: z.union([z.number().int(), z.string().max(2000)]),
  })).max(30),
});

/** Abierta = no cerrada a mano y sin fecha de cierre vencida. */
const ABIERTA = `(en.estado = 'abierta' AND (en.fecha_cierre IS NULL OR en.fecha_cierre >= $HOY::date))`;
const abierta = (param: number) => ABIERTA.replace('$HOY', `$${param}`);

interface Pregunta { id: string; orden: number; texto: string; tipo: 'escala' | 'opcion' | 'texto'; opciones: string[] | null; obligatoria: boolean }

// =====================================================================
// Panel: crear, seguir y cerrar encuestas
// =====================================================================
@Controller('admin/encuestas')
@Admin()
export class AdminEncuestasController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async listar() {
    return this.db.query(
      `SELECT en.id, en.titulo, en.descripcion, en.anonima, en.alcance, ${NOMBRE_ALCANCE('en')} nombre_alcance, en.fecha_cierre, en.creada_en,
              CASE WHEN ${abierta(1)} THEN 'abierta' ELSE 'cerrada' END estado,
              (SELECT count(*)::int FROM encuesta_pregunta p WHERE p.encuesta_id = en.id) preguntas,
              count(d.empleado_id)::int total, count(d.respondida_en)::int respondidas
         FROM encuesta en LEFT JOIN encuesta_destinatario d ON d.encuesta_id = en.id
        WHERE en.eliminado_en IS NULL
        GROUP BY en.id ORDER BY en.creada_en DESC`, [hoyChile()]);
  }

  /** Elimina una encuesta enviada por error: deja de verse en el panel y en el celular (las respuestas se conservan). */
  @Post(':id/eliminar')
  async eliminar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(EliminarDto)) dto: z.infer<typeof EliminarDto>) {
    const r = await this.db.one(
      `UPDATE encuesta SET eliminado_en = now(), eliminado_por = $2, motivo_eliminacion = $3
        WHERE id = $1 AND eliminado_en IS NULL RETURNING titulo`, [id, s.sub, dto.motivo ?? null]);
    if (!r) throw new NotFoundException('La encuesta no existe o ya fue eliminada.');
    await auditar(this.db, { usuarioId: s.sub, accion: 'ELIMINAR_ENCUESTA', entidad: 'encuesta', registroId: id, motivo: dto.motivo, despues: r });
    return r;
  }

  @Post()
  async crear(@UsuarioActual() s: Sesion, @Body(new Zod(EncuestaDto)) dto: z.infer<typeof EncuestaDto>) {
    return this.db.tx(async (q) => {
      const e = (await q.query<{ id: string }>(
        `INSERT INTO encuesta (titulo, descripcion, anonima, alcance, valor_alcance, fecha_cierre, creada_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [dto.titulo, dto.descripcion || null, dto.anonima, dto.alcance, dto.alcance === 'todos' ? null : dto.valorAlcance,
          dto.fechaCierre ?? null, s.sub]))[0];
      for (const [i, p] of dto.preguntas.entries()) {
        await q.query(
          `INSERT INTO encuesta_pregunta (encuesta_id, orden, texto, tipo, opciones, obligatoria) VALUES ($1,$2,$3,$4,$5,$6)`,
          [e.id, i + 1, p.texto, p.tipo, p.tipo === 'opcion' ? JSON.stringify(p.opciones) : null, p.obligatoria]);
      }
      const dest = await destinatarios(q, dto.alcance, dto.valorAlcance);
      // Una sola consulta para todos (con la base remota, una por persona tarda minutos).
      await q.query(`INSERT INTO encuesta_destinatario (encuesta_id, empleado_id) SELECT $1, unnest($2::uuid[])`, [e.id, dest]);
      await auditar(q, { usuarioId: s.sub, accion: 'CREAR_ENCUESTA', entidad: 'encuesta', registroId: e.id, despues: { ...dto, destinatarios: dest.length } });
      return { id: e.id, destinatarios: dest.length };
    });
  }

  /**
   * Resultados agregados por pregunta. Nunca dice quién respondió qué: en las anónimas las respuestas
   * ni siquiera tienen empleado, y los textos se entregan ordenados alfabéticamente (no por hora).
   */
  @Get(':id/resultados')
  async resultados(@Param('id', ParseUUIDPipe) id: string) {
    const en = await this.db.one(
      `SELECT en.id, en.titulo, en.anonima, CASE WHEN ${abierta(2)} THEN 'abierta' ELSE 'cerrada' END estado,
              (SELECT count(*)::int FROM encuesta_destinatario d WHERE d.encuesta_id = en.id) total,
              (SELECT count(*)::int FROM encuesta_destinatario d WHERE d.encuesta_id = en.id AND d.respondida_en IS NOT NULL) respondidas
         FROM encuesta en WHERE en.id = $1`, [id, hoyChile()]);
    if (!en) throw new NotFoundException('No encontramos esa encuesta.');
    const preguntas = await this.db.query<Pregunta>(
      `SELECT id, orden, texto, tipo, opciones, obligatoria FROM encuesta_pregunta WHERE encuesta_id = $1 ORDER BY orden`, [id]);
    const oculto = en.anonima && en.respondidas < MINIMO_ANONIMA;
    if (oculto) return { ...en, oculto, minimo: MINIMO_ANONIMA, preguntas: preguntas.map((p) => ({ ...p, respuestas: 0 })) };

    const resp = await this.db.query<{ pregunta_id: string; valor_numero: number | null; valor_texto: string | null }>(
      `SELECT pregunta_id, valor_numero, valor_texto FROM encuesta_respuesta WHERE encuesta_id = $1 ORDER BY valor_texto, valor_numero`, [id]);
    return {
      ...en, oculto, minimo: MINIMO_ANONIMA,
      preguntas: preguntas.map((p) => {
        const r = resp.filter((x) => x.pregunta_id === p.id);
        if (p.tipo === 'escala') {
          const nums = r.map((x) => x.valor_numero!).filter((n) => n !== null);
          const distribucion = [1, 2, 3, 4, 5].map((v) => ({ valor: v, n: nums.filter((n) => n === v).length }));
          const promedio = nums.length ? Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10 : null;
          return { ...p, respuestas: nums.length, promedio, distribucion };
        }
        if (p.tipo === 'opcion') {
          const conteo = (p.opciones ?? []).map((o) => ({ opcion: o, n: r.filter((x) => x.valor_texto === o).length }));
          return { ...p, respuestas: r.length, conteo };
        }
        return { ...p, respuestas: r.length, textos: r.map((x) => x.valor_texto!).filter(Boolean) };
      }),
    };
  }

  @Post(':id/cerrar')
  async cerrar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.db.one(`UPDATE encuesta SET estado = 'cerrada' WHERE id = $1 AND estado = 'abierta' RETURNING id, estado`, [id]);
    if (!r) throw new NotFoundException('No encontramos una encuesta abierta con ese ID.');
    await auditar(this.db, { usuarioId: s.sub, accion: 'CERRAR_ENCUESTA', entidad: 'encuesta', registroId: id });
    return r;
  }
}

// =====================================================================
// Celular: mis encuestas y responder
// =====================================================================
@Controller('encuestas')
export class EncuestasController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async mias(@UsuarioActual() s: Sesion) {
    const encuestas = await this.db.query(
      `SELECT en.id, en.titulo, en.descripcion, en.anonima, en.fecha_cierre, en.creada_en, d.respondida_en,
              CASE WHEN d.respondida_en IS NOT NULL THEN 'respondida' WHEN ${abierta(2)} THEN 'pendiente' ELSE 'cerrada' END estado
         FROM encuesta_destinatario d JOIN encuesta en ON en.id = d.encuesta_id
        WHERE d.empleado_id = $1 AND en.eliminado_en IS NULL
        ORDER BY (d.respondida_en IS NULL AND ${abierta(2)}) DESC, en.creada_en DESC`, [s.eid, hoyChile()]);
    if (!encuestas.length) return [];
    const preguntas = await this.db.query<Pregunta & { encuesta_id: string }>(
      `SELECT p.encuesta_id, p.id, p.orden, p.texto, p.tipo, p.opciones, p.obligatoria
         FROM encuesta_pregunta p JOIN encuesta_destinatario d ON d.encuesta_id = p.encuesta_id AND d.empleado_id = $1
        ORDER BY p.orden`, [s.eid]);
    return encuestas.map((e) => ({
      ...e,
      preguntas: preguntas.filter((p) => p.encuesta_id === e.id).map(({ encuesta_id: _, ...p }) => p),
    }));
  }

  @Post(':id/responder')
  async responder(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(RespuestaDto)) dto: z.infer<typeof RespuestaDto>) {
    return this.db.tx(async (q) => {
      const en = (await q.query<{ anonima: boolean; abierta: boolean; respondida_en: string | null }>(
        `SELECT en.anonima, ${abierta(3)} abierta, d.respondida_en
           FROM encuesta en JOIN encuesta_destinatario d ON d.encuesta_id = en.id AND d.empleado_id = $2
          WHERE en.id = $1 AND en.eliminado_en IS NULL`, [id, s.eid, hoyChile()]))[0];
      if (!en) throw new NotFoundException('Esta encuesta no está dirigida a ti.');
      if (en.respondida_en) throw new ConflictException('Ya respondiste esta encuesta.');
      if (!en.abierta) throw new BadRequestException('Esta encuesta ya está cerrada.');

      const preguntas = await q.query<Pregunta>(`SELECT id, orden, texto, tipo, opciones, obligatoria FROM encuesta_pregunta WHERE encuesta_id = $1 ORDER BY orden`, [id]);
      const porId = new Map(dto.respuestas.map((r) => [r.preguntaId, r.valor]));
      if (porId.size !== dto.respuestas.length) throw new BadRequestException('Hay preguntas respondidas dos veces.');
      for (const r of dto.respuestas) {
        if (!preguntas.some((p) => p.id === r.preguntaId)) throw new BadRequestException('Una de las respuestas no corresponde a esta encuesta.');
      }

      const filas: { pregunta: string; numero: number | null; texto: string | null }[] = [];
      const errores: { campo: string; mensaje: string }[] = [];
      for (const p of preguntas) {
        const v = porId.get(p.id);
        const vacio = v === undefined || (typeof v === 'string' && !v.trim());
        if (vacio) {
          if (p.obligatoria) errores.push({ campo: p.id, mensaje: `Responde la pregunta ${p.orden}` });
          continue;
        }
        if (p.tipo === 'escala') {
          if (typeof v !== 'number' || v < 1 || v > 5) errores.push({ campo: p.id, mensaje: `La pregunta ${p.orden} va de 1 a 5` });
          else filas.push({ pregunta: p.id, numero: v, texto: null });
        } else if (p.tipo === 'opcion') {
          if (typeof v !== 'string' || !(p.opciones ?? []).includes(v)) errores.push({ campo: p.id, mensaje: `Elige una alternativa en la pregunta ${p.orden}` });
          else filas.push({ pregunta: p.id, numero: null, texto: v });
        } else {
          filas.push({ pregunta: p.id, numero: null, texto: String(v).trim() });
        }
      }
      if (errores.length) throw new BadRequestException({ message: 'Faltan respuestas o hay alguna inválida.', errores });

      // Primero se marca como respondida: si dos envíos llegan a la vez, solo uno logra el UPDATE.
      const marcada = await q.query(
        `UPDATE encuesta_destinatario SET respondida_en = now() WHERE encuesta_id = $1 AND empleado_id = $2 AND respondida_en IS NULL RETURNING 1`,
        [id, s.eid]);
      if (!marcada.length) throw new ConflictException('Ya respondiste esta encuesta.');

      // Anónima: sin empleado y solo con el día, para que no se pueda cruzar con respondida_en.
      for (const f of filas) {
        await q.query(
          `INSERT INTO encuesta_respuesta (encuesta_id, pregunta_id, empleado_id, valor_numero, valor_texto, creada_en)
           VALUES ($1, $2, $3, $4, $5, CASE WHEN $6::boolean THEN date_trunc('day', now()) ELSE now() END)`,
          [id, f.pregunta, en.anonima ? null : s.eid, f.numero, f.texto, en.anonima]);
      }
      // La auditoría registra que respondió, nunca qué respondió.
      await auditar(q, { usuarioId: s.sub, accion: 'RESPONDER_ENCUESTA', entidad: 'encuesta', registroId: id });
      return { ok: true, anonima: en.anonima };
    });
  }
}
