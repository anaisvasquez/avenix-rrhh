/** Respuestas de la API que usa la vista de celular (ver docs/02-api.md). */

export interface Perfil {
  codigo: string;
  rut: string;
  nombres: string;
  apellidos: string;
  email: string;
  telefono: string | null;
  fecha_nacimiento: string | null;
  tipo_contrato: 'indefinido' | 'plazo_fijo';
  fecha_ingreso: string;
  fecha_termino: string | null;
  situacion: string;
  cargo: string | null;
  area: string | null;
  sucursal: string | null;
  afp: string | null;
  salud: string | null;
  rol: string;
  color_tema: string;
  url_foto: string | null;
}

export interface Saldos {
  vacaciones: { devengados: number; inicial: number; aprobados: number; pendientes: number; disponibles: number; aniosServicio: number; cumpleAnio: string };
  administrativos: { anuales: number; usados: number; pendientes: number; disponibles: number };
  solicitudesPendientes: number;
}

export interface InicioDatos {
  hoy: string;
  saldos: Saldos;
  documentosPorFirmar: number;
  liquidacionesPorFirmar: number;
  mensajesSinLeer: number;
  jornadaHoy: { entrada: string; salida: string; minutos_colacion: number } | null;
  feriadoHoy: string | null;
  cumpleanios: { nombre: string; cargo: string | null; dia: number; esHoy: boolean; foto: string | null }[];
}

export interface RegistroMarcaje {
  id: string;
  tipo: 'entrada' | 'salida';
  registrado_en: string;
  distancia_m: number | null;
  dentro_geocerca: boolean;
}

export interface MarcajeHoy {
  hoy: string;
  sede: { nombre: string; direccion: string | null; latitud: number; longitud: number; radio_m: number } | null;
  jornada: { entrada: string; salida: string; minutos_colacion: number } | null;
  registros: RegistroMarcaje[];
  siguiente: 'entrada' | 'salida';
}

export interface DocumentoMio {
  id: string;
  tipo: string;
  titulo: string;
  periodo: string | null;
  requiere_firma: boolean;
  fecha_limite: string | null;
  enviado_en: string;
  archivo_url: string | null;
  /** PDF personal generado por AVENIX (se abre con la sesión). */
  tiene_archivo: boolean;
  estado: 'pendiente' | 'visto' | 'firmado';
  visto_en: string | null;
  firmado_en: string | null;
  representante: string | null;
  representante_rut: string | null;
}

export interface SolicitudMia {
  id: string;
  tipo: string;
  tipo_nombre: string;
  fecha_inicio: string;
  fecha_fin: string;
  dias_habiles: number;
  dias_corridos: number;
  comentario: string | null;
  estado: 'pendiente' | 'aprobada' | 'rechazada' | 'anulada';
  motivo_rechazo: string | null;
  creado_en: string;
}

export interface LiquidacionMia {
  id: string;
  periodo: string;
  sueldo_base: number;
  horas_extra: number;
  monto_horas_extra: number;
  bonos: number;
  gratificacion: number;
  total_imponible: number;
  no_imponibles: number;
  asignacion_familiar: number;
  total_haberes: number;
  descuento_afp: number;
  descuento_salud: number;
  descuento_afc: number;
  impuesto: number;
  otros_descuentos: number;
  total_descuentos: number;
  liquido: number;
  estado_pago: 'pendiente' | 'pagado';
  fecha_pago: string | null;
  publicada_en: string;
  recibida_en: string | null;
}
