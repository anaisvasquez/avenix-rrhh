import { BadRequestException, Body, Controller, Get, Headers, Inject, InternalServerErrorException, Ip, NotFoundException, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { Db, Queryable } from '../db/db';
import { auditar, DB, UsuarioActual, Zod } from '../common/nest';
import { Sesion } from '../common/tokens';
import { sha256 } from '../common/util';
import { guardarArchivo, leerArchivo } from '../documentos/almacen';
import { agregarConstancia, bloquesConstancia, emitir, huella, plantillaDe, prepararParametros } from '../documentos/generar';
import { datosLiquidacion, enviarLiquidacionPdf, huellaLiquidacion } from '../documentos/liquidacion';

export const TEXTO_FIRMA = 'Declaro haber leído el documento y lo firmo con firma electrónica simple (Ley 19.799).';
export const TEXTO_FIRMA_LIQUIDACION = 'Declaro haber recibido y revisado mi liquidación de sueldo y la firmo con firma electrónica simple (Ley 19.799).';

const FirmaDto = z.object({
  acepto: z.literal(true, { errorMap: () => ({ message: 'Debes aceptar la declaración para firmar' }) }),
  latitud: z.number().min(-90).max(90).optional(),
  longitud: z.number().min(-180).max(180).optional(),
  dispositivo: z.string().max(200).optional(),
});

/** Envía un PDF guardado. Si existe la copia firmada, se entrega esa. */
export async function enviarPdf(q: Queryable, destinatarioId: string, res: Response, filtroEmpleado?: string) {
  const d = (await q.query(
    `SELECT dd.archivo_ruta, dd.archivo_firmado_ruta, d.titulo, e.apellidos
       FROM documento_destinatario dd JOIN documento d ON d.id = dd.documento_id JOIN empleado e ON e.id = dd.empleado_id
      WHERE dd.id = $1 ${filtroEmpleado ? 'AND dd.empleado_id = $2 AND d.eliminado_en IS NULL' : ''}`,
    filtroEmpleado ? [destinatarioId, filtroEmpleado] : [destinatarioId]))[0];
  if (!d) throw new NotFoundException('Documento no encontrado.');
  if (!d.archivo_ruta) throw new NotFoundException('Este documento no tiene un archivo adjunto.');
  const datos = await leerArchivo(q, d.archivo_firmado_ruta ?? d.archivo_ruta);
  const nombre = `${d.titulo} - ${d.apellidos}${d.archivo_firmado_ruta ? ' (firmado)' : ''}.pdf`.replace(/[^\p{L}\p{N} ().,-]/gu, '');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(nombre)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(datos);
}

@Controller('documentos')
export class DocumentosController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  async mios(@UsuarioActual() s: Sesion) {
    return this.db.query(
      `SELECT dd.id, d.tipo, d.titulo, d.periodo, d.requiere_firma, d.fecha_limite, d.creado_en enviado_en,
              COALESCE(dd.archivo_url, d.archivo_url) archivo_url, (dd.archivo_ruta IS NOT NULL) tiene_archivo,
              dd.estado, dd.visto_en, f.firmado_en,
              r.nombres || ' ' || r.apellidos representante, r.rut representante_rut
         FROM documento_destinatario dd JOIN documento d ON d.id = dd.documento_id
         LEFT JOIN firma f ON f.destinatario_id = dd.id
         LEFT JOIN empleado r ON r.id = d.representante_id
        WHERE dd.empleado_id = $1 AND d.eliminado_en IS NULL ORDER BY (dd.estado = 'firmado'), d.creado_en DESC`, [s.eid]);
  }

  @Get(':id/archivo')
  async archivo(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    await this.db.query(
      `UPDATE documento_destinatario SET estado = 'visto', visto_en = now() WHERE id = $1 AND empleado_id = $2 AND estado = 'pendiente'`, [id, s.eid]);
    await enviarPdf(this.db, id, res, s.eid);
  }

  @Post(':id/visto')
  async visto(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string) {
    await this.db.query(
      `UPDATE documento_destinatario SET estado = 'visto', visto_en = now() WHERE id = $1 AND empleado_id = $2 AND estado = 'pendiente'`, [id, s.eid]);
    return { ok: true };
  }

  /** Firma electrónica simple: guarda la evidencia (quién, cuándo, desde dónde y qué aceptó) y la copia firmada del PDF. */
  @Post(':id/firmar')
  async firmar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(FirmaDto)) dto: z.infer<typeof FirmaDto>,
    @Ip() ip: string, @Headers('user-agent') ua?: string) {
    return this.db.tx(async (q) => {
      const d = (await q.query(
        `SELECT dd.id, dd.estado, dd.archivo_ruta, dd.archivo_hash, d.requiere_firma, d.titulo, COALESCE(dd.archivo_url, d.archivo_url) archivo_url,
                e.nombres, e.apellidos, e.rut, em.razon_social
           FROM documento_destinatario dd JOIN documento d ON d.id = dd.documento_id JOIN empleado e ON e.id = dd.empleado_id
           JOIN empresa em ON em.id = e.empresa_id
          WHERE dd.id = $1 AND dd.empleado_id = $2 AND d.eliminado_en IS NULL`, [id, s.eid]))[0];
      if (!d) throw new NotFoundException('Documento no encontrado.');
      if (!d.requiere_firma) throw new BadRequestException('Este documento no requiere firma.');
      if (d.estado === 'firmado') throw new BadRequestException('Ya firmaste este documento.');

      // Con PDF propio, la huella es la del archivo exacto y se verifica que no haya cambiado desde que se emitió.
      let original: Buffer | null = null;
      let hashDocumento: string;
      if (d.archivo_ruta) {
        original = await leerArchivo(q, d.archivo_ruta);
        hashDocumento = huella(original);
        if (d.archivo_hash && d.archivo_hash !== hashDocumento) throw new InternalServerErrorException('El archivo no coincide con el emitido. No se puede firmar.');
      } else {
        hashDocumento = sha256(`${d.titulo}|${d.archivo_url ?? ''}`);
      }

      const firmadoEn = new Date();
      const dispositivo = dto.dispositivo ?? ua ?? null;
      const hashEvidencia = sha256([id, s.eid, firmadoEn.toISOString(), ip, dispositivo, dto.latitud ?? '', dto.longitud ?? '', hashDocumento, TEXTO_FIRMA].join('|'));
      const f = (await q.query(
        `INSERT INTO firma (destinatario_id, firmado_en, ip, dispositivo, latitud, longitud, hash_documento, texto_aceptado, hash_evidencia)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING firmado_en, hash_evidencia`,
        [id, firmadoEn, ip, dispositivo, dto.latitud ?? null, dto.longitud ?? null, hashDocumento, TEXTO_FIRMA, hashEvidencia]))[0];

      let rutaFirmada: string | null = null;
      if (original) {
        const firmado = await agregarConstancia(original, bloquesConstancia({
          nombre: `${d.nombres} ${d.apellidos}`, rut: d.rut, firmadoEn, ip, dispositivo,
          latitud: dto.latitud, longitud: dto.longitud, hashDocumento, hashEvidencia, texto: TEXTO_FIRMA,
        }), d.razon_social);
        const ruta: string = d.archivo_ruta.replace(/\.pdf$/, '.firmado.pdf');
        await guardarArchivo(q, ruta, firmado);
        rutaFirmada = ruta;
      }
      await q.query(`UPDATE documento_destinatario SET estado = 'firmado', visto_en = COALESCE(visto_en, now()), archivo_firmado_ruta = $2 WHERE id = $1`, [id, rutaFirmada]);
      await auditar(q, { usuarioId: s.sub, accion: 'FIRMAR_DOCUMENTO', entidad: 'documento_destinatario', registroId: id, ip, despues: { hashDocumento, hashEvidencia } });
      return f;
    });
  }
}

@Controller('liquidaciones')
export class MisLiquidacionesController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Solo las liquidaciones que RRHH ya envió. */
  @Get()
  async mias(@UsuarioActual() s: Sesion) {
    return this.db.query(
      `SELECT * FROM liquidacion WHERE empleado_id = $1 AND publicada_en IS NOT NULL ORDER BY periodo DESC`, [s.eid]);
  }

  @Get(':id/pdf')
  async pdf(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    await enviarLiquidacionPdf(this.db, id, res, s.eid);
  }

  /**
   * Firma electrónica simple de la liquidación: queda la huella del PDF que vio el trabajador, la fecha, IP,
   * dispositivo y ubicación (si la dio). Una vez firmada, la liquidación ya no se puede modificar.
   */
  @Post(':id/firmar')
  async firmar(@UsuarioActual() s: Sesion, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(FirmaDto)) dto: z.infer<typeof FirmaDto>,
    @Ip() ip: string, @Headers('user-agent') ua?: string) {
    return this.db.tx(async (q) => {
      const l = await datosLiquidacion(q, id, s.eid);
      if (l.recibida_en) throw new BadRequestException('Ya firmaste esta liquidación.');
      const hashDocumento = huellaLiquidacion(l);
      const firmadoEn = new Date();
      const dispositivo = (dto.dispositivo ?? ua ?? '').slice(0, 200) || null;
      const hashEvidencia = sha256([id, s.eid, firmadoEn.toISOString(), ip, dispositivo, dto.latitud ?? '', dto.longitud ?? '', hashDocumento, TEXTO_FIRMA_LIQUIDACION].join('|'));
      const r = (await q.query(
        `UPDATE liquidacion SET recibida_en = $3, recibida_ip = $4, recibida_dispositivo = $5, firma_latitud = $6, firma_longitud = $7,
                firma_hash_documento = $8, firma_hash_evidencia = $9
          WHERE id = $1 AND empleado_id = $2 AND recibida_en IS NULL RETURNING id, periodo, recibida_en`,
        [id, s.eid, firmadoEn, ip, dispositivo, dto.latitud ?? null, dto.longitud ?? null, hashDocumento, hashEvidencia]))[0];
      if (!r) throw new BadRequestException('Ya firmaste esta liquidación.');
      await auditar(q, { usuarioId: s.sub, accion: 'FIRMAR_LIQUIDACION', entidad: 'liquidacion', registroId: id, ip, despues: { periodo: r.periodo, hashDocumento, hashEvidencia } });
      return r;
    });
  }
}

/** Certificados que el trabajador puede pedir y descargar al instante desde la app. */
@Controller('certificados')
export class CertificadosController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Post('antiguedad')
  async antiguedad(@UsuarioActual() s: Sesion, @Body(new Zod(z.object({ finalidad: z.string().max(200).optional() }))) dto: { finalidad?: string }) {
    // Firma por el empleador la persona con rol administrador (la representante de la empresa).
    const rep = await this.db.one<{ empleado_id: string }>(
      `SELECT u.empleado_id FROM usuario u JOIN empleado e ON e.id = u.empleado_id
        WHERE u.rol = 'administrador' AND e.estado = 'activo' ORDER BY e.codigo LIMIT 1`);
    if (!rep) throw new BadRequestException('No hay un representante del empleador configurado. Avísale a RRHH.');
    const parametros = prepararParametros('certificado_antiguedad', dto.finalidad?.trim() ? { finalidad: dto.finalidad.trim() } : {});
    return this.db.tx(async (q) => {
      const pl = plantillaDe('certificado_antiguedad');
      const d = (await q.query<{ id: string }>(
        `INSERT INTO documento (tipo, titulo, alcance, valor_alcance, requiere_firma, enviado_por, plantilla, parametros, representante_id)
         VALUES ($1, $2, 'persona', $3, false, $4, $5, $6, $7) RETURNING id`,
        [pl.tipo, pl.titulo, s.eid, s.sub, pl.codigo, JSON.stringify(parametros), rep.empleado_id]))[0];
      const dest = (await q.query<{ id: string }>(
        `INSERT INTO documento_destinatario (documento_id, empleado_id, estado, visto_en) VALUES ($1, $2, 'visto', now()) RETURNING id`, [d.id, s.eid]))[0];
      await emitir(q, d.id, pl.codigo, parametros, rep.empleado_id);
      await auditar(q, { usuarioId: s.sub, accion: 'EMITIR_CERTIFICADO', entidad: 'documento', registroId: d.id, despues: { plantilla: pl.codigo } });
      return { destinatarioId: dest.id, titulo: pl.titulo };
    });
  }
}
