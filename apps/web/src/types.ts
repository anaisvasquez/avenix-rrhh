// Formas de las respuestas de la API (ver docs/02-api.md y apps/api/src/admin/admin.ts).

export interface Saldos {
  vacaciones: { devengados: number; inicial: number; aprobados: number; pendientes: number; disponibles: number; aniosServicio: number; cumpleAnio: string };
  administrativos: { anuales: number; usados: number; pendientes: number; disponibles: number };
  solicitudesPendientes: number;
}

export interface Dashboard {
  hoy: string;
  dotacion: { total: number; indefinidos: number; plazo_fijo: number; vacaciones: number; licencia: number };
  porSucursal: { nombre: string; n: number }[];
  porArea: { nombre: string; n: number }[];
  solicitudesPendientes: { n: number; dias: number | string };
  firmasPendientes: { pendientes: number; documentos: number };
  remuneraciones: { periodo: string; costo: number | string; liquido: number | string; n: number; pendientes_pago: number } | null;
  alertas: { nivel: 'alta' | 'media'; titulo: string; detalle: string; seccion: string }[];
  cumpleanios: { nombres: string; apellidos: string; cargo: string | null; dia: number }[];
}

export interface Catalogos {
  sucursales: { id: string; codigo: string; nombre: string; comuna: string; latitud: number; longitud: number; radio_m: number }[];
  areas: { id: string; nombre: string }[];
  afp: { codigo: string; nombre: string }[];
  salud: { codigo: string; nombre: string; tipo: string }[];
  tiposSolicitud: { codigo: string; nombre: string }[];
  feriados: { fecha: string; nombre: string }[];
}

export interface EmpleadoFila {
  id: string;
  codigo: string;
  rut: string;
  nombres: string;
  apellidos: string;
  email: string;
  tipo_contrato: string;
  fecha_ingreso: string;
  situacion: string;
  cargo: string | null;
  area: string | null;
  sucursal: string | null;
  rol: string | null;
}

export interface Ficha extends EmpleadoFila {
  telefono: string | null;
  fecha_nacimiento: string | null;
  direccion: string | null;
  fecha_termino: string | null;
  sueldo_base: number;
  horas_semanales: number | string;
  afp: string | null;
  salud: string | null;
  plan_isapre_uf: number | string | null;
  cargas_familiares: number;
  nacionalidad: string | null;
  supervisor: string | null;
  usuario_codigo: string | null;
  estado_acceso: string | null;
  observaciones: string | null;
  saldo_vacaciones_inicial: number | string;
  saldos: Saldos;
}

export interface Marcaje {
  id: string;
  tipo: 'entrada' | 'salida';
  registrado_en: string;
  latitud: number;
  longitud: number;
  precision_m: number | string | null;
  direccion: string | null;
  distancia_m: number | null;
  dentro_geocerca: boolean;
  dispositivo: string | null;
  empleado_id: string;
  nombres: string;
  apellidos: string;
  sucursal: string | null;
  sede_latitud: number | null;
  sede_longitud: number | null;
}

export interface Solicitud {
  id: string;
  tipo: string;
  tipo_nombre: string;
  fecha_inicio: string;
  fecha_fin: string;
  dias_habiles: number | string;
  dias_corridos: number | string;
  comentario: string | null;
  estado: string;
  motivo_rechazo: string | null;
  resuelto_en: string | null;
  creado_en: string;
  empleado_id: string;
  empleado_codigo: string;
  nombres: string;
  apellidos: string;
  fecha_ingreso: string;
  cargo: string | null;
  saldos: Saldos;
  avisos: string[];
}

export interface Envio {
  id: string;
  tipo: string;
  titulo: string;
  periodo: string | null;
  alcance: 'todos' | 'area' | 'sucursal' | 'persona';
  requiere_firma: boolean;
  fecha_limite: string | null;
  creado_en: string;
  total: number;
  firmados: number;
  plantilla: string | null;
  representante: string | null;
  representante_rut: string | null;
}

export interface DestinatarioDoc {
  id: string;
  empleado_id: string;
  nombres: string;
  apellidos: string;
  rut: string;
  email: string;
  cargo: string | null;
  estado: 'pendiente' | 'visto' | 'firmado';
  visto_en: string | null;
  firmado_en: string | null;
  tiene_archivo: boolean;
}

export interface Plantilla {
  codigo: string;
  tipo: string;
  titulo: string;
  descripcion: string;
  parametros: { campo: string; etiqueta: string; tipo: 'texto' | 'fecha'; requerido: boolean; ayuda?: string; defecto?: string }[];
}

export interface Representante {
  id: string;
  nombres: string;
  apellidos: string;
  rut: string;
  rol: string;
}

export interface PendienteFirma {
  id: string;
  nombres: string;
  apellidos: string;
  email: string;
  sucursal: string | null;
  estado: 'pendiente' | 'visto';
  visto_en: string | null;
}

export interface LiquidacionFila {
  id: string;
  codigo: string;
  periodo: string;
  total_imponible: number;
  descuento_afp: number;
  descuento_salud: number;
  descuento_afc: number;
  impuesto: number;
  total_haberes: number;
  total_descuentos: number;
  liquido: number;
  costo_empresa: number;
  estado_pago: 'pendiente' | 'pagado';
  fecha_pago: string | null;
  empleado_id: string;
  nombres: string;
  apellidos: string;
  rut: string;
  cargo: string | null;
  publicada_en: string | null;
  recibida_en: string | null;
}

export interface Liquidaciones {
  periodo: string | null;
  indicadores: { periodo: string; uf: number | string; utm: number; imm: number; tope_afp_uf: number | string } | null;
  totales: { imponible: number; liquido: number; costo: number; pendientes: number; cantidad: number; enviadas: number; recibidas: number };
  filas: LiquidacionFila[];
}

export interface LiquidacionDetalle extends LiquidacionFila {
  sueldo_base: number;
  horas_extra: number | string;
  monto_horas_extra: number;
  bonos: number;
  gratificacion: number;
  no_imponibles: number;
  asignacion_familiar: number;
  base_tributable: number;
  otros_descuentos: number;
  aporte_afp_empleador: number;
  seguro_social_empleador: number;
  sis_empleador: number;
  afc_empleador: number;
  mutual_empleador: number;
  tipo_contrato: string;
  afp: string | null;
  salud: string | null;
  plan_isapre_uf: number | string | null;
  tasa_afp: number | string | null;
  calculado_en: string;
  recibida_ip: string | null;
  recibida_dispositivo: string | null;
  firma_hash_evidencia: string | null;
}

export interface PeriodoLiquidaciones {
  periodo: string;
  cantidad: number;
  enviadas: number;
  firmadas: number;
  liquido: number | string;
  provisorio: boolean | null;
}
