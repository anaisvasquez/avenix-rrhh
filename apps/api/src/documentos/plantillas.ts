import { b, Bloque, p } from './pdf';

/** Datos con que se completa cada documento: la empresa, quien firma por ella y el trabajador. */
export interface Contexto {
  empresa: { nombre: string; rut: string | null; direccion: string | null; comuna: string | null };
  representante: { nombre: string; rut: string };
  trabajador: {
    nombre: string; rut: string; domicilio: string | null; jornada: Jornada[];
    cargo: string | null; fechaIngreso: string | null; tipoContrato: string | null; fechaTermino: string | null;
    sueldoBase: number | null; nacionalidad: string | null; fechaNacimiento: string | null;
    afp: string | null; salud: string | null; horasSemanales: number | null;
  };
  parametros: Record<string, string>;
  fecha: string; // AAAA-MM-DD de emisión
}

export interface Jornada {
  dia_semana: number;
  entrada: string; // HH:MM
  salida: string;
  minutos_colacion: number;
}

export interface Plantilla {
  codigo: string;
  tipo: string;
  titulo: string;
  descripcion: string;
  parametros: { campo: string; etiqueta: string; tipo: 'texto' | 'fecha'; requerido: boolean; ayuda?: string; defecto?: string }[];
  validar?: (parametros: Record<string, string>) => string | null;
  bloques: (c: Contexto) => Bloque[];
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

export function fechaLarga(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} de ${MESES[m - 1]} de ${y}`;
}

const rutEmpresa = (c: Contexto) => c.empresa.rut ?? '[RUT por completar]';
const domicilioEmpresa = (c: Contexto) => [c.empresa.direccion, c.empresa.comuna].filter(Boolean).join(', ') || '[domicilio por completar]';
const minutos = (h: string) => {
  const [hh, mm] = h.split(':').map(Number);
  return hh * 60 + mm;
};
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** "de lunes a jueves, de 08:30 a 18:00 horas, y el viernes, de 08:30 a 17:30 horas" a partir de la jornada del trabajador. */
export function describirJornada(j: Jornada[]): { texto: string; colacion: string; semanal: string; salidaUnica: string | null } {
  const dias = [...j].sort((a, b) => a.dia_semana - b.dia_semana);
  if (!dias.length) return { texto: 'según lo establecido en su contrato de trabajo', colacion: '', semanal: '', salidaUnica: null };
  const grupos: { desde: number; hasta: number; entrada: string; salida: string }[] = [];
  for (const d of dias) {
    const g = grupos[grupos.length - 1];
    if (g && g.entrada === d.entrada && g.salida === d.salida && d.dia_semana === g.hasta + 1) g.hasta = d.dia_semana;
    else grupos.push({ desde: d.dia_semana, hasta: d.dia_semana, entrada: d.entrada, salida: d.salida });
  }
  const tramo = (g: (typeof grupos)[number]) =>
    `${g.desde === g.hasta ? `el ${DIAS[g.desde]}` : `de ${DIAS[g.desde]} a ${DIAS[g.hasta]}`}, de ${g.entrada} a ${g.salida} horas`;
  const texto = grupos.length === 1 ? tramo(grupos[0]) : grupos.slice(0, -1).map(tramo).join('; ') + ', y ' + tramo(grupos[grupos.length - 1]);
  const colaciones = [...new Set(dias.map((d) => d.minutos_colacion))];
  const total = dias.reduce((s, d) => s + minutos(d.salida) - minutos(d.entrada) - d.minutos_colacion, 0);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return {
    texto,
    colacion: colaciones.length === 1 ? `${colaciones[0]} minutos de colación no imputables a la jornada` : 'el tiempo de colación indicado en su contrato, no imputable a la jornada',
    semanal: m ? `${h} horas y ${m} minutos semanales` : `${h} horas semanales`,
    salidaUnica: grupos.length === 1 ? grupos[0].salida : null,
  };
}

const comparecencia = (c: Contexto, final: string): Bloque => p(
  `En Santiago, a ${fechaLarga(c.fecha)}, entre ${c.empresa.nombre}, RUT ${rutEmpresa(c)}, representada por ${c.representante.nombre}, `
  + `RUT ${c.representante.rut}, ambos domiciliados en ${domicilioEmpresa(c)}, ${final}; y `,
  b(c.trabajador.nombre), `, RUT `, b(c.trabajador.rut), `, domiciliado/a en ${c.trabajador.domicilio ?? '[domicilio por completar]'}, `
  + `en adelante “el trabajador”, se acuerda lo siguiente:`,
);

export const PLANTILLAS: Record<string, Plantilla> = {
  ley_karin: {
    codigo: 'ley_karin',
    tipo: 'Protocolo Ley Karin',
    titulo: 'Constancia de recepción e información — Ley Karin N.º 21.643',
    descripcion: 'Constancia de que el trabajador recibió el protocolo de prevención del acoso y los canales de denuncia.',
    parametros: [
      { campo: 'responsable', etiqueta: 'Responsable o unidad receptora de denuncias', tipo: 'texto', requerido: true, defecto: 'Valeria Zapata' },
      { campo: 'correo', etiqueta: 'Correo o plataforma de denuncias', tipo: 'texto', requerido: true, defecto: 'denuncias@empresa.cl' },
      { campo: 'mutual', etiqueta: 'Organismo administrador Ley 16.744', tipo: 'texto', requerido: true, defecto: 'ACHS' },
    ],
    bloques: (c) => [
      { t: 'titulo', texto: 'CONSTANCIA DE RECEPCIÓN E INFORMACIÓN — LEY KARIN N.º 21.643' },
      comparecencia(c, '“el empleador”'),
      { t: 'subtitulo', texto: 'Primero: Información recibida' },
      p('He recibido información sobre la Ley N.º 21.643, conocida como “Ley Karin”, relativa a la prevención, investigación y sanción del acoso sexual, acoso laboral y violencia en el trabajo, incluida aquella ejercida por terceros ajenos a la relación laboral.'),
      p('Se me ha informado sobre el derecho a un ambiente laboral libre de acoso y violencia y sobre las medidas preventivas adoptadas por la empresa.'),
      { t: 'subtitulo', texto: 'Segundo: Documentos entregados' },
      p(`Con fecha ${fechaLarga(c.fecha)}, he recibido los siguientes documentos mediante la app ${c.empresa.nombre}:`),
      { t: 'lista', items: [
        [{ texto: `Protocolo de prevención del acoso sexual, laboral y violencia en el trabajo, versión ${MESES[Number(c.fecha.slice(5, 7)) - 1]} ${c.fecha.slice(0, 4)}.` }],
        [{ texto: 'Procedimiento de denuncia, investigación y sanción, versión 1.' }],
      ] },
      p(`Estos documentos se encuentran disponibles para consulta en el portal del trabajador ${c.empresa.nombre} y en la oficina de RR.HH.`),
      { t: 'subtitulo', texto: 'Tercero: Canales de denuncia y orientación' },
      p('Se me han informado los siguientes canales:'),
      { t: 'lista', items: [
        [b('Responsable o unidad receptora: '), { texto: c.parametros.responsable }],
        [b('Correo o plataforma interna: '), { texto: c.parametros.correo }],
        [b('Recepción presencial: '), { texto: domicilioEmpresa(c) }],
        [b('Organismo administrador de la Ley N.º 16.744: '), { texto: c.parametros.mutual }],
        [b('Canal de orientación y acceso a prestaciones: '), { texto: c.parametros.correo }],
      ] },
      p('También se me ha informado que puedo presentar una denuncia ante la Dirección del Trabajo, mediante sus canales habilitados, sin que sea obligatorio utilizar previamente el canal interno de la empresa.'),
      { t: 'subtitulo', texto: 'Cuarto: Resguardo y tratamiento de las denuncias' },
      p('He recibido información sobre las medidas de resguardo que pueden adoptarse y sobre los principios de confidencialidad, imparcialidad, celeridad y perspectiva de género que rigen las investigaciones.'),
      p('Asimismo, se me ha informado sobre la protección frente a represalias por ejercer los derechos establecidos en la normativa laboral.'),
      { t: 'subtitulo', texto: 'Quinto: Alcance de la constancia' },
      p('La firma de este documento acredita la recepción de los documentos y de la información aquí individualizados. No implica renuncia a derechos, aceptación de hechos ni declaración de inexistencia de situaciones de acoso o violencia.'),
      p('Esta constancia no reemplaza las obligaciones del empleador de prevenir, informar, proteger e investigar conforme a la normativa vigente.'),
      p('Se entrega una copia de esta constancia al trabajador.'),
      { t: 'firmas', bloques: [
        { titulo: 'Firma del trabajador', nombre: c.trabajador.nombre, rut: c.trabajador.rut },
        { titulo: 'Firma del representante del empleador', nombre: c.representante.nombre, rut: c.representante.rut },
      ] },
    ],
  },

  pacto_horas_extras: {
    codigo: 'pacto_horas_extras',
    tipo: 'Pacto de horas extraordinarias',
    titulo: 'Pacto de horas extraordinarias',
    descripcion: 'Acuerdo temporal (máximo tres meses) para trabajar hasta dos horas extraordinarias diarias.',
    parametros: [
      { campo: 'finalidad', etiqueta: 'Necesidad temporal de la empresa', tipo: 'texto', requerido: true, ayuda: 'Ej.: Segundo semestre 2026' },
      { campo: 'fechaInicio', etiqueta: 'Vigente desde', tipo: 'fecha', requerido: true },
      { campo: 'fechaTermino', etiqueta: 'Vigente hasta', tipo: 'fecha', requerido: true, ayuda: 'No puede exceder tres meses (art. 32 del Código del Trabajo).' },
    ],
    validar: (x) => {
      if (!x.fechaInicio || !x.fechaTermino) return 'Indica la vigencia del pacto.';
      if (x.fechaTermino < x.fechaInicio) return 'La fecha de término debe ser posterior a la de inicio.';
      const [y, m, d] = x.fechaInicio.split('-').map(Number);
      const limite = new Date(Date.UTC(y, m - 1 + 3, d)).toISOString().slice(0, 10);
      if (x.fechaTermino > limite) return 'El pacto no puede exceder de tres meses (art. 32 del Código del Trabajo).';
      return null;
    },
    bloques: (c) => {
      const j = describirJornada(c.trabajador.jornada);
      const extras = j.salidaUnica
        ? `después de las ${j.salidaUnica} y hasta las ${hhmm(minutos(j.salidaUnica) + 120)} horas como máximo`
        : 'a continuación del término de su jornada ordinaria de cada día, con un máximo de dos horas';
      return [
        { t: 'titulo', texto: 'PACTO DE HORAS EXTRAORDINARIAS' },
        comparecencia(c, 'en adelante “el empleador”'),
        { t: 'subtitulo', texto: 'Primero: Finalidad' },
        p('Las partes acuerdan la realización de horas extraordinarias para atender la siguiente necesidad temporal de la empresa:'),
        p(c.parametros.finalidad),
        { t: 'subtitulo', texto: 'Segundo: Jornada y límites' },
        p(`La jornada ordinaria del trabajador se distribuye ${j.texto}${j.colacion ? `, con ${j.colacion}` : ''}${j.semanal ? `, equivalentes a ${j.semanal}` : ''}.`),
        p('Durante la vigencia de este pacto, podrán realizarse hasta ', b('dos horas extraordinarias diarias'), `, en los días de su jornada ordinaria, ${extras}, según la necesidad temporal señalada y previa coordinación con el empleador.`),
        p('Estas labores solo procederán cuando, por su naturaleza, no perjudiquen la salud del trabajador. El pacto no implica la realización permanente de horas extraordinarias.'),
        { t: 'subtitulo', texto: 'Tercero: Vigencia' },
        p(`El presente pacto regirá desde el ${fechaLarga(c.parametros.fechaInicio)} hasta el ${fechaLarga(c.parametros.fechaTermino)}, por un período que `, b('no podrá exceder de tres meses'), '.'),
        p('Podrá renovarse mediante acuerdo escrito de las partes si persiste la necesidad temporal que lo justifica.'),
        { t: 'subtitulo', texto: 'Cuarto: Registro y pago' },
        p('Las horas extraordinarias efectivamente trabajadas se registrarán en el sistema de control de asistencia del empleador.'),
        p('Se pagarán con un ', b('recargo del 50 % sobre el sueldo convenido para la jornada ordinaria'), ', o con el recargo superior que corresponda conforme a un acuerdo vigente. Su liquidación y pago se efectuarán conjuntamente con las remuneraciones ordinarias del respectivo período.'),
        p('La falta de autorización previa no excluirá el pago de aquellas horas que legalmente deban considerarse extraordinarias por haberse trabajado en exceso de la jornada pactada con conocimiento del empleador.'),
        { t: 'subtitulo', texto: 'Quinto: Otras estipulaciones' },
        p('Las demás condiciones del contrato de trabajo y sus anexos se mantienen vigentes.'),
        p('Las partes firman en dos ejemplares de igual contenido, quedando uno en poder de cada parte.'),
        { t: 'firmas', bloques: [
          { titulo: 'Firma del empleador o representante', nombre: c.representante.nombre, rut: c.representante.rut },
          { titulo: 'Firma del trabajador', nombre: c.trabajador.nombre, rut: c.trabajador.rut },
        ] },
      ];
    },
  },

  certificado_antiguedad: {
    codigo: 'certificado_antiguedad',
    tipo: 'Certificado de antigüedad laboral',
    titulo: 'Certificado de antigüedad laboral',
    descripcion: 'Certifica desde cuándo trabaja la persona, su cargo y tipo de contrato. El trabajador firma como recibido.',
    parametros: [
      { campo: 'finalidad', etiqueta: 'Para qué se emite', tipo: 'texto', requerido: false, defecto: 'para los fines que el interesado estime conveniente', ayuda: 'Ej.: para ser presentado ante una institución bancaria.' },
    ],
    bloques: (c) => {
      const t = c.trabajador;
      const contrato = t.tipoContrato === 'plazo_fijo'
        ? `a plazo fijo${t.fechaTermino ? `, con vencimiento el ${fechaLarga(t.fechaTermino)}` : ''}`
        : 'indefinido';
      return [
        { t: 'titulo', texto: 'CERTIFICADO DE ANTIGÜEDAD LABORAL' },
        p(`${c.empresa.nombre}, RUT ${rutEmpresa(c)}, con domicilio en ${domicilioEmpresa(c)}, representada por ${c.representante.nombre}, RUT ${c.representante.rut}, certifica que:`),
        p(b(t.nombre), ', RUT ', b(t.rut), `, presta servicios en esta empresa${t.cargo ? ` desempeñando el cargo de ${t.cargo}` : ''}, `
          + `desde el ${t.fechaIngreso ? fechaLarga(t.fechaIngreso) : '[fecha de ingreso por completar]'} hasta la fecha, `
          + `lo que equivale a una antigüedad de `, b(antiguedad(t.fechaIngreso, c.fecha)), '.'),
        p(`Su contrato de trabajo es de carácter ${contrato}, y su jornada se distribuye ${describirJornada(t.jornada).texto}.`),
        p(`Se extiende el presente certificado a solicitud del interesado, ${c.parametros.finalidad || 'para los fines que el interesado estime conveniente'}.`),
        p(`En Santiago, a ${fechaLarga(c.fecha)}.`),
        { t: 'firmas', bloques: [
          { titulo: 'Firma del representante del empleador', nombre: c.representante.nombre, rut: c.representante.rut },
          { titulo: 'Recibí conforme (trabajador)', nombre: t.nombre, rut: t.rut },
        ] },
      ];
    },
  },

  recepcion_riohs: {
    codigo: 'recepcion_riohs',
    tipo: 'Reglamento Interno (RIOHS)',
    titulo: 'Constancia de recepción del Reglamento Interno de Orden, Higiene y Seguridad',
    descripcion: 'Acredita que el trabajador recibió gratuitamente el Reglamento Interno (art. 156 del Código del Trabajo).',
    parametros: [
      { campo: 'version', etiqueta: 'Versión del reglamento', tipo: 'texto', requerido: true, defecto: 'octubre 2026' },
    ],
    bloques: (c) => [
      { t: 'titulo', texto: 'CONSTANCIA DE RECEPCIÓN DEL REGLAMENTO INTERNO DE ORDEN, HIGIENE Y SEGURIDAD' },
      comparecencia(c, 'en adelante “el empleador”'),
      { t: 'subtitulo', texto: 'Primero: Entrega del reglamento' },
      p(`El trabajador declara haber recibido, en forma gratuita y a través de la app ${c.empresa.nombre}, un ejemplar del Reglamento Interno de Orden, Higiene y Seguridad de la empresa, versión ${c.parametros.version}, conforme al artículo 156 del Código del Trabajo.`),
      { t: 'subtitulo', texto: 'Segundo: Contenido' },
      p('El reglamento contiene, entre otras materias, las obligaciones y prohibiciones a que están sujetos los trabajadores, las normas de higiene y seguridad, el procedimiento de reclamos, las sanciones aplicables y el procedimiento de investigación y sanción del acoso sexual, laboral y la violencia en el trabajo.'),
      { t: 'subtitulo', texto: 'Tercero: Compromiso' },
      p('El trabajador se compromete a leerlo y a cumplir sus disposiciones. Podrá consultarlo en cualquier momento en el portal del trabajador y solicitar a RR.HH. las aclaraciones que estime necesarias.'),
      p('La firma de esta constancia acredita la recepción del reglamento y no implica renuncia a derechos.'),
      { t: 'firmas', bloques: [
        { titulo: 'Firma del trabajador', nombre: c.trabajador.nombre, rut: c.trabajador.rut },
        { titulo: 'Firma del representante del empleador', nombre: c.representante.nombre, rut: c.representante.rut },
      ] },
    ],
  },

  informacion_riesgos: {
    codigo: 'informacion_riesgos',
    tipo: 'Información de riesgos laborales',
    titulo: 'Información de riesgos laborales (obligación de informar)',
    descripcion: 'Informa los riesgos del puesto y las medidas preventivas (art. 184 del Código del Trabajo y D.S. N.º 44, de 2024).',
    parametros: [
      { campo: 'riesgos', etiqueta: 'Riesgos del puesto (separados por punto y coma)', tipo: 'texto', requerido: true,
        defecto: 'Trastornos musculoesqueléticos por posturas prolongadas frente al computador; Fatiga visual por uso de pantallas; Caídas al mismo nivel; Riesgos psicosociales por carga de trabajo; Contacto eléctrico por equipos en mal estado' },
      { campo: 'medidas', etiqueta: 'Medidas preventivas (separadas por punto y coma)', tipo: 'texto', requerido: true,
        defecto: 'Ajustar silla, escritorio y pantalla y hacer pausas activas; Mantener iluminación adecuada y descansar la vista cada hora; Mantener pasillos despejados y usar pasamanos; Informar a la jefatura cuando la carga de trabajo sea excesiva; No manipular instalaciones eléctricas y reportar equipos dañados' },
    ],
    bloques: (c) => {
      const lista = (s: string) => s.split(';').map((x) => x.trim()).filter(Boolean).map((x) => [{ texto: x }]);
      return [
        { t: 'titulo', texto: 'INFORMACIÓN DE RIESGOS LABORALES' },
        comparecencia(c, 'en adelante “el empleador”'),
        { t: 'subtitulo', texto: 'Primero: Objeto' },
        p(`En cumplimiento del artículo 184 del Código del Trabajo y del Decreto Supremo N.º 44, de 2024, del Ministerio del Trabajo y Previsión Social, el empleador informa al trabajador los riesgos asociados a sus labores${c.trabajador.cargo ? ` como ${c.trabajador.cargo}` : ''}, las medidas preventivas y los métodos de trabajo correctos.`),
        { t: 'subtitulo', texto: 'Segundo: Riesgos identificados' },
        { t: 'lista', items: lista(c.parametros.riesgos) },
        { t: 'subtitulo', texto: 'Tercero: Medidas preventivas' },
        { t: 'lista', items: lista(c.parametros.medidas) },
        { t: 'subtitulo', texto: 'Cuarto: Accidentes y emergencias' },
        p('Todo accidente del trabajo o de trayecto debe informarse de inmediato a la jefatura y a RR.HH. para su denuncia ante el organismo administrador del seguro de la Ley N.º 16.744. El trabajador declara conocer las vías de evacuación y el procedimiento de emergencia de su lugar de trabajo.'),
        p('El trabajador declara haber recibido y comprendido esta información y se compromete a cumplir las medidas preventivas indicadas.'),
        { t: 'firmas', bloques: [
          { titulo: 'Firma del trabajador', nombre: c.trabajador.nombre, rut: c.trabajador.rut },
          { titulo: 'Firma del representante del empleador', nombre: c.representante.nombre, rut: c.representante.rut },
        ] },
      ];
    },
  },

  anexo_teletrabajo: {
    codigo: 'anexo_teletrabajo',
    tipo: 'Anexo de contrato',
    titulo: 'Anexo de contrato: modalidad mixta de teletrabajo',
    descripcion: 'Acuerda trabajar algunos días a distancia (Ley N.º 21.220), con derecho a desconexión y equipos a cargo del empleador.',
    parametros: [
      { campo: 'diasRemotos', etiqueta: 'Días de teletrabajo', tipo: 'texto', requerido: true, defecto: 'lunes y viernes' },
      { campo: 'lugar', etiqueta: 'Lugar desde donde trabajará', tipo: 'texto', requerido: true, defecto: 'el domicilio del trabajador' },
      { campo: 'equipos', etiqueta: 'Equipos que entrega el empleador', tipo: 'texto', requerido: true, defecto: 'computador portátil, audífonos y acceso a internet' },
      { campo: 'fechaInicio', etiqueta: 'Desde', tipo: 'fecha', requerido: true },
    ],
    bloques: (c) => [
      { t: 'titulo', texto: 'ANEXO DE CONTRATO DE TRABAJO — MODALIDAD MIXTA DE TELETRABAJO' },
      comparecencia(c, 'en adelante “el empleador”'),
      { t: 'subtitulo', texto: 'Primero: Modalidad' },
      p(`A contar del ${fechaLarga(c.parametros.fechaInicio)}, el trabajador prestará servicios bajo modalidad mixta, conforme a la Ley N.º 21.220: los días `, b(c.parametros.diasRemotos),
        ` trabajará a distancia desde ${c.parametros.lugar}, y los demás días en las dependencias del empleador ubicadas en ${domicilioEmpresa(c)}.`),
      { t: 'subtitulo', texto: 'Segundo: Jornada y desconexión' },
      p(`Se mantiene la jornada pactada, que se distribuye ${describirJornada(c.trabajador.jornada).texto}. El trabajador tendrá derecho a desconectarse al menos doce horas continuas en un período de veinticuatro horas, sin estar obligado a responder comunicaciones, órdenes u otros requerimientos.`),
      { t: 'subtitulo', texto: 'Tercero: Equipos y costos' },
      p(`El empleador proporcionará ${c.parametros.equipos}, y asumirá los costos de operación, funcionamiento, mantenimiento y reparación de dichos equipos.`),
      { t: 'subtitulo', texto: 'Cuarto: Seguridad y reversibilidad' },
      p('El empleador informará por escrito los riesgos del puesto a distancia y las medidas de seguridad. Cualquiera de las partes podrá volver a las condiciones originales del contrato con un aviso previo por escrito de al menos treinta días, cuando la relación laboral se haya iniciado de forma presencial.'),
      p('Las demás condiciones del contrato de trabajo se mantienen vigentes. Se firma en dos ejemplares, quedando uno en poder de cada parte.'),
      { t: 'firmas', bloques: [
        { titulo: 'Firma del empleador o representante', nombre: c.representante.nombre, rut: c.representante.rut },
        { titulo: 'Firma del trabajador', nombre: c.trabajador.nombre, rut: c.trabajador.rut },
      ] },
    ],
  },

  comprobante_feriado: {
    codigo: 'comprobante_feriado',
    tipo: 'Comprobante de feriado legal',
    titulo: 'Comprobante de feriado legal (vacaciones)',
    descripcion: 'Deja constancia de los días de vacaciones que tomará el trabajador (art. 67 y siguientes del Código del Trabajo).',
    parametros: [
      { campo: 'fechaInicio', etiqueta: 'Primer día de vacaciones', tipo: 'fecha', requerido: true },
      { campo: 'fechaTermino', etiqueta: 'Último día de vacaciones', tipo: 'fecha', requerido: true },
      { campo: 'diasHabiles', etiqueta: 'Días hábiles', tipo: 'texto', requerido: true, ayuda: 'Ej.: 10' },
      { campo: 'regreso', etiqueta: 'Fecha de regreso', tipo: 'fecha', requerido: true },
    ],
    validar: (x) => {
      if (x.fechaTermino && x.fechaInicio && x.fechaTermino < x.fechaInicio) return 'El último día debe ser posterior al primero.';
      if (x.regreso && x.fechaTermino && x.regreso <= x.fechaTermino) return 'La fecha de regreso debe ser posterior al último día de vacaciones.';
      if (x.diasHabiles && !/^\d+([.,]5)?$/.test(x.diasHabiles)) return 'Indica los días hábiles como número (por ejemplo, 10 o 2,5).';
      return null;
    },
    bloques: (c) => [
      { t: 'titulo', texto: 'COMPROBANTE DE FERIADO LEGAL' },
      comparecencia(c, 'en adelante “el empleador”'),
      { t: 'subtitulo', texto: 'Primero: Días otorgados' },
      p('El empleador otorga al trabajador ', b(`${c.parametros.diasHabiles} días hábiles`), ` de feriado legal, desde el ${fechaLarga(c.parametros.fechaInicio)} hasta el ${fechaLarga(c.parametros.fechaTermino)}, ambos inclusive. El trabajador deberá reincorporarse a sus labores el ${fechaLarga(c.parametros.regreso)}.`),
      { t: 'subtitulo', texto: 'Segundo: Remuneración' },
      p('Durante el feriado, el trabajador percibirá su remuneración íntegra, conforme al artículo 71 del Código del Trabajo. Los días sábado se consideran inhábiles para el cómputo del feriado.'),
      p('El saldo de vacaciones actualizado puede consultarse en la app.'),
      { t: 'firmas', bloques: [
        { titulo: 'Firma del trabajador', nombre: c.trabajador.nombre, rut: c.trabajador.rut },
        { titulo: 'Firma del representante del empleador', nombre: c.representante.nombre, rut: c.representante.rut },
      ] },
    ],
  },
};

const clp = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`;
const listaDe = (s: string) => s.split(';').map((x) => x.trim()).filter(Boolean).map((x) => [{ texto: x }]);

/** Documentos principales que entrega la empresa (contrato, protocolo, confidencialidad, entrega de equipos). */
Object.assign(PLANTILLAS, {
  contrato_trabajo: {
    codigo: 'contrato_trabajo',
    tipo: 'Contrato de trabajo',
    titulo: 'Contrato individual de trabajo',
    descripcion: 'Contrato con las menciones del art. 10 del Código del Trabajo, completado con la ficha de cada persona (cargo, sueldo, jornada, previsión).',
    parametros: [
      { campo: 'funciones', etiqueta: 'Funciones principales', tipo: 'texto', requerido: true, defecto: 'las propias de su cargo, conforme a las instrucciones de su jefatura directa' },
      { campo: 'lugar', etiqueta: 'Lugar de trabajo', tipo: 'texto', requerido: true, defecto: 'Espoz 3150, Vitacura, Santiago de Chile' },
      { campo: 'pago', etiqueta: 'Forma y fecha de pago', tipo: 'texto', requerido: true, defecto: 'por transferencia electrónica a la cuenta que indique el trabajador, el último día hábil de cada mes' },
    ],
    bloques: (c: Contexto) => {
      const t = c.trabajador;
      const j = describirJornada(t.jornada);
      return [
        { t: 'titulo', texto: 'CONTRATO INDIVIDUAL DE TRABAJO' },
        p(`En Santiago, a ${fechaLarga(c.fecha)}, entre ${c.empresa.nombre}, RUT ${rutEmpresa(c)}, representada por ${c.representante.nombre}, RUT ${c.representante.rut}, ambos domiciliados en ${domicilioEmpresa(c)}, en adelante “el empleador”; y `,
          b(t.nombre), ', RUT ', b(t.rut), `, de nacionalidad ${(t.nacionalidad ?? 'chilena').toLowerCase()}${t.fechaNacimiento ? `, nacido/a el ${fechaLarga(t.fechaNacimiento)}` : ''}, domiciliado/a en ${t.domicilio ?? '[domicilio por completar]'}, en adelante “el trabajador”, se celebra el siguiente contrato de trabajo:`),
        { t: 'subtitulo', texto: 'Primero: Cargo y funciones' },
        p(`El trabajador se desempeñará como `, b(t.cargo ?? '[cargo por completar]'), `, realizando ${c.parametros.funciones}. Prestará sus servicios en ${c.parametros.lugar}, sin perjuicio de las modalidades de trabajo a distancia que las partes acuerden por escrito.`),
        { t: 'subtitulo', texto: 'Segundo: Jornada de trabajo' },
        p(`La jornada ordinaria será de ${t.horasSemanales ? `${String(t.horasSemanales).replace('.', ',')} horas semanales` : j.semanal || 'la jornada legal'}, distribuida ${j.texto}${j.colacion ? `, con ${j.colacion}` : ''}. La asistencia se registrará en el sistema de control de asistencia de la app ${c.empresa.nombre}.`),
        { t: 'subtitulo', texto: 'Tercero: Remuneración' },
        p('El trabajador percibirá un ', b(`sueldo base mensual de ${t.sueldoBase ? clp(t.sueldoBase) : '[monto por completar]'}`),
          `, más una gratificación legal conforme al artículo 50 del Código del Trabajo (25 % de lo devengado en el año, con tope de 4,75 ingresos mínimos mensuales), pagada mensualmente. La remuneración se pagará ${c.parametros.pago}, y de ella se descontarán las cotizaciones previsionales, de salud e impuestos que correspondan.`),
        { t: 'subtitulo', texto: 'Cuarto: Previsión y salud' },
        p(`El trabajador declara estar afiliado a ${t.afp ? `AFP ${t.afp}` : '[AFP por completar]'} y a ${t.salud ?? '[sistema de salud por completar]'}, y se obliga a informar cualquier cambio.`),
        { t: 'subtitulo', texto: 'Quinto: Obligaciones del trabajador' },
        p('El trabajador se obliga a cumplir con diligencia sus funciones, respetar el Reglamento Interno de Orden, Higiene y Seguridad, el protocolo de prevención del acoso sexual, laboral y la violencia en el trabajo, y a guardar reserva de la información confidencial de la empresa.'),
        { t: 'subtitulo', texto: 'Sexto: Duración' },
        p(t.tipoContrato === 'plazo_fijo'
          ? `El presente contrato es a plazo fijo y durará hasta el ${t.fechaTermino ? fechaLarga(t.fechaTermino) : '[fecha por completar]'}.`
          : 'El presente contrato es de duración indefinida.',
          ` El trabajador ingresó a prestar servicios el ${t.fechaIngreso ? fechaLarga(t.fechaIngreso) : '[fecha por completar]'}.`),
        { t: 'subtitulo', texto: 'Séptimo: Ejemplares' },
        p('El presente contrato se firma en dos ejemplares de igual tenor, quedando uno en poder de cada parte. El trabajador declara haber recibido su ejemplar.'),
        { t: 'firmas', bloques: [
          { titulo: 'Firma del empleador o representante', nombre: c.representante.nombre, rut: c.representante.rut },
          { titulo: 'Firma del trabajador', nombre: t.nombre, rut: t.rut },
        ] },
      ];
    },
  },

  protocolo_prevencion: {
    codigo: 'protocolo_prevencion',
    tipo: 'Protocolo Ley Karin',
    titulo: 'Protocolo de prevención del acoso laboral, sexual y violencia en el trabajo',
    descripcion: 'Protocolo completo exigido por la Ley N.º 21.643 (art. 211-A del Código del Trabajo). El trabajador firma su toma de conocimiento.',
    parametros: [
      { campo: 'responsable', etiqueta: 'Responsable de recibir denuncias', tipo: 'texto', requerido: true, defecto: 'Valeria Zapata' },
      { campo: 'correo', etiqueta: 'Correo de denuncias', tipo: 'texto', requerido: true, defecto: 'denuncias@empresa.cl' },
      { campo: 'mutual', etiqueta: 'Organismo administrador Ley 16.744', tipo: 'texto', requerido: true, defecto: 'ACHS' },
    ],
    bloques: (c: Contexto) => [
      { t: 'titulo', texto: 'PROTOCOLO DE PREVENCIÓN DEL ACOSO SEXUAL, LABORAL Y LA VIOLENCIA EN EL TRABAJO' },
      p(`${c.empresa.nombre}, RUT ${rutEmpresa(c)}, en cumplimiento de la Ley N.º 21.643 y del artículo 211-A del Código del Trabajo, establece el siguiente protocolo, aplicable a todas las personas que trabajan en la empresa, cualquiera sea su cargo o modalidad de trabajo.`),
      { t: 'subtitulo', texto: '1. Objetivo' },
      p('Prevenir, identificar y abordar el acoso sexual, el acoso laboral y la violencia en el trabajo, promoviendo un ambiente laboral basado en el respeto, la dignidad y la perspectiva de género.'),
      { t: 'subtitulo', texto: '2. Definiciones' },
      { t: 'lista', items: [
        [b('Acoso sexual: '), { texto: 'requerimientos de carácter sexual, no consentidos por quien los recibe, que amenacen o perjudiquen su situación laboral o sus oportunidades en el empleo.' }],
        [b('Acoso laboral: '), { texto: 'toda conducta que constituya agresión u hostigamiento, ejercida por el empleador o por uno o más trabajadores, por cualquier medio, ya sea que se manifieste una sola vez o de manera reiterada, y que tenga como resultado el menoscabo, maltrato o humillación, o que amenace o perjudique la situación laboral o las oportunidades en el empleo.' }],
        [b('Violencia en el trabajo: '), { texto: 'conductas que afecten a las trabajadoras y trabajadores con ocasión de la prestación de servicios, ejercidas por terceros ajenos a la relación laboral, como clientes, proveedores o usuarios.' }],
      ] },
      { t: 'subtitulo', texto: '3. Principios' },
      p('Las acciones de prevención e investigación se rigen por los principios de confidencialidad, imparcialidad, celeridad, perspectiva de género, no revictimización, colaboración y prohibición de represalias.'),
      { t: 'subtitulo', texto: '4. Medidas de prevención' },
      { t: 'lista', items: [
        [{ texto: 'Identificación y evaluación periódica de los riesgos psicosociales, incluidos los de acoso y violencia.' }],
        [{ texto: 'Capacitación anual a todo el personal sobre este protocolo y sobre buen trato laboral.' }],
        [{ texto: 'Difusión del protocolo y de los canales de denuncia en la app y en el Reglamento Interno.' }],
        [{ texto: 'Seguimiento de las medidas adoptadas e informe anual de resultados.' }],
      ] },
      { t: 'subtitulo', texto: '5. Canales de denuncia' },
      { t: 'lista', items: [
        [b('Responsable: '), { texto: c.parametros.responsable }],
        [b('Correo: '), { texto: c.parametros.correo }],
        [b('Presencial: '), { texto: domicilioEmpresa(c) }],
        [b('Dirección del Trabajo: '), { texto: 'la denuncia también puede presentarse directamente ante la Inspección del Trabajo, sin necesidad de usar antes el canal interno.' }],
        [b('Orientación y asistencia psicológica: '), { texto: `${c.parametros.mutual}, organismo administrador de la Ley N.º 16.744.` }],
      ] },
      { t: 'subtitulo', texto: '6. Procedimiento' },
      p('Recibida la denuncia, la empresa adoptará de inmediato medidas de resguardo, como la separación de espacios o la redistribución de jornadas, considerando la gravedad de los hechos y las posibilidades de la empresa. La investigación interna constará por escrito, garantizará que ambas partes sean oídas y puedan presentar pruebas, y deberá concluir en un plazo máximo de 30 días. Si la empresa no realiza la investigación, deberá remitir la denuncia a la Inspección del Trabajo dentro de tercero día hábil.'),
      p('Las conclusiones se enviarán a la Inspección del Trabajo. Una vez conocido su pronunciamiento, o vencido el plazo para emitirlo, la empresa aplicará las medidas y sanciones que correspondan dentro de 15 días corridos.'),
      { t: 'subtitulo', texto: '7. Sanciones y represalias' },
      p('Las conductas acreditadas serán sancionadas conforme al Reglamento Interno y la ley, pudiendo constituir causal de despido. Se prohíbe cualquier represalia contra quien denuncie o participe como testigo.'),
      { t: 'subtitulo', texto: '8. Toma de conocimiento' },
      p('Con su firma, el trabajador declara haber recibido y leído este protocolo y conocer los canales de denuncia.'),
      { t: 'firmas', bloques: [
        { titulo: 'Firma del trabajador', nombre: c.trabajador.nombre, rut: c.trabajador.rut },
        { titulo: 'Firma del representante del empleador', nombre: c.representante.nombre, rut: c.representante.rut },
      ] },
    ],
  },

  confidencialidad: {
    codigo: 'confidencialidad',
    tipo: 'Acuerdo de confidencialidad',
    titulo: 'Acuerdo de confidencialidad y protección de datos personales',
    descripcion: 'Compromiso de reserva de la información de la empresa y de los datos personales que el trabajador maneje.',
    parametros: [
      { campo: 'vigenciaAnios', etiqueta: 'Años de reserva después del término del contrato', tipo: 'texto', requerido: true, defecto: '2' },
    ],
    validar: (x: Record<string, string>) => (/^\d{1,2}$/.test(x.vigenciaAnios ?? '') ? null : 'Indica los años de reserva como número (por ejemplo, 2).'),
    bloques: (c: Contexto) => [
      { t: 'titulo', texto: 'ACUERDO DE CONFIDENCIALIDAD Y PROTECCIÓN DE DATOS PERSONALES' },
      comparecencia(c, 'en adelante “el empleador”'),
      { t: 'subtitulo', texto: 'Primero: Información confidencial' },
      p('Se considera información confidencial toda información técnica, comercial, financiera o estratégica de la empresa, de sus clientes y proveedores, y los datos personales de trabajadores, clientes y terceros a los que el trabajador acceda con ocasión de sus funciones.'),
      { t: 'subtitulo', texto: 'Segundo: Obligaciones' },
      { t: 'lista', items: [
        [{ texto: 'Usar la información solo para cumplir sus funciones.' }],
        [{ texto: 'No divulgarla, copiarla ni enviarla a cuentas o dispositivos personales sin autorización.' }],
        [{ texto: 'Tratar los datos personales conforme a la normativa vigente sobre protección de datos personales y a las políticas de la empresa.' }],
        [{ texto: 'Informar de inmediato cualquier pérdida, acceso indebido o filtración de información.' }],
        [{ texto: 'Devolver o eliminar la información y los equipos al término de la relación laboral.' }],
      ] },
      { t: 'subtitulo', texto: 'Tercero: Vigencia' },
      p(`Estas obligaciones rigen durante la relación laboral y por ${c.parametros.vigenciaAnios} años después de su término, salvo respecto de los datos personales, cuya reserva es permanente.`),
      { t: 'subtitulo', texto: 'Cuarto: Incumplimiento' },
      p('El incumplimiento de este acuerdo podrá ser sancionado conforme al Reglamento Interno y a la ley, sin perjuicio de las acciones civiles y penales que correspondan.'),
      { t: 'firmas', bloques: [
        { titulo: 'Firma del trabajador', nombre: c.trabajador.nombre, rut: c.trabajador.rut },
        { titulo: 'Firma del representante del empleador', nombre: c.representante.nombre, rut: c.representante.rut },
      ] },
    ],
  },

  entrega_equipos: {
    codigo: 'entrega_equipos',
    tipo: 'Acta de entrega de equipos',
    titulo: 'Acta de entrega de equipos y elementos de trabajo',
    descripcion: 'Registra los equipos que recibe el trabajador y su compromiso de cuidarlos y devolverlos.',
    parametros: [
      { campo: 'equipos', etiqueta: 'Equipos entregados (separados por punto y coma)', tipo: 'texto', requerido: true, defecto: 'Computador portátil con cargador; Mouse inalámbrico; Audífonos con micrófono; Credencial de acceso' },
    ],
    bloques: (c: Contexto) => [
      { t: 'titulo', texto: 'ACTA DE ENTREGA DE EQUIPOS Y ELEMENTOS DE TRABAJO' },
      comparecencia(c, 'en adelante “el empleador”'),
      { t: 'subtitulo', texto: 'Primero: Equipos entregados' },
      p(`Con fecha ${fechaLarga(c.fecha)}, el empleador entrega al trabajador, en buen estado de funcionamiento, los siguientes equipos y elementos para el desempeño de sus funciones:`),
      { t: 'lista', items: listaDe(c.parametros.equipos) },
      { t: 'subtitulo', texto: 'Segundo: Compromisos' },
      p('El trabajador se compromete a usar los equipos exclusivamente para sus labores, cuidarlos con diligencia, no instalar programas no autorizados, informar de inmediato cualquier daño, pérdida o robo, y devolverlos al término de la relación laboral o cuando el empleador lo solicite.'),
      p('Los equipos son de propiedad del empleador. El desgaste natural por el uso normal no será de cargo del trabajador.'),
      { t: 'firmas', bloques: [
        { titulo: 'Recibe conforme (trabajador)', nombre: c.trabajador.nombre, rut: c.trabajador.rut },
        { titulo: 'Entrega (representante del empleador)', nombre: c.representante.nombre, rut: c.representante.rut },
      ] },
    ],
  },
} satisfies Record<string, Plantilla>);

/** "3 años y 2 meses" entre la fecha de ingreso y la de emisión. */
function antiguedad(ingreso: string | null, hasta: string): string {
  if (!ingreso) return '[por completar]';
  const [y1, m1, d1] = ingreso.split('-').map(Number);
  const [y2, m2, d2] = hasta.split('-').map(Number);
  let meses = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  if (meses < 0) meses = 0;
  const a = Math.floor(meses / 12);
  const m = meses % 12;
  const parte = (n: number, s: string, pl: string) => `${n} ${n === 1 ? s : pl}`;
  if (!a && !m) return 'menos de un mes';
  if (!a) return parte(m, 'mes', 'meses');
  return m ? `${parte(a, 'año', 'años')} y ${parte(m, 'mes', 'meses')}` : parte(a, 'año', 'años');
}
