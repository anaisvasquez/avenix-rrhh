# Documento de Requerimientos de Producto (PRD)
## AVENIX — Sistema Integral de Gestión de RRHH (App Móvil para Empleados + App de Escritorio para Empleador)

---

## 0. Identidad de marca

* **Nombre del producto:** AVENIX (mismo nombre en la app móvil y la de escritorio).
* **Logo:** `assets/logo-avenix.jpg`. Pendiente: versión vectorial (SVG) o PNG con fondo transparente, y un ícono simplificado (solo la "A") para tamaños pequeños.
* **Paleta:**

| Rol | Color | Uso |
|---|---|---|
| Primario | `#1F3E6D` (azul marino) | Encabezados, botones principales, color por defecto de la app |
| Secundario | `#2B70AB` (azul) | Enlaces, estados activos |
| Acento | `#289BB0` (turquesa) | Destacados, gráficos |
| Neutro | `#7F8BA3` (gris azulado) | Texto secundario sobre fondos claros, bordes |

---

## 1. Visión General del Producto y Objetivos

### 1.1. Contexto e Inspiración
El mercado chileno de recursos humanos cuenta con referentes consolidados como **Buk** y **Talana**. Este proyecto busca replicar esa experiencia de valor, centralizando la autogestión de los colaboradores a través de una aplicación móvil intuitiva y dotando al empleador/administrador de una potente aplicación de escritorio para el control y cumplimiento normativo (legislación laboral chilena, Ley Karin, remuneraciones, asistencia por GPS, etc.).

### 1.2. Objetivos del Producto
* **Autonomía del Colaborador:** Facilitar el acceso rápido a liquidaciones, marcaje de asistencia, solicitudes de vacaciones y capacitaciones desde el celular.
* **Control y Eficiencia Administrativa:** Brindar al empleador un panel de control centralizado (Escritorio) con métricas en tiempo real, gestión de nómina (remuneraciones con descuentos legales) y trazabilidad de documentos y firmas electrónicas simples.
* **Seguridad y Cumplimiento:** Asegurar el acceso mediante credenciales robustas basadas en RUT e ID de empleado, permitiendo cambios seguros de contraseña y diferenciación estricta de roles.

---

## 2. Arquitectura de Usuarios y Autenticación

### 2.1. Perfiles de Usuario
1. **Colaborador / Empleado:** Acceso exclusivo mediante App Móvil.
2. **Empleador / Administrador:** Acceso dual (puede iniciar sesión con perfil de empleado para la app móvil o con perfil administrativo para la app de escritorio).

### 2.2. Flujo de Autenticación y Credenciales
* **Empleados:**
  * **Usuario:** RUT.
  * **Contraseña Inicial:** `RUT_sin_DV + ID_empleado`.
  * **Seguridad Obligatoria:** Al primer inicio de sesión, el sistema emitirá una alerta y un formulario obligatorio/sugerido para cambiar la contraseña por motivos de seguridad.
* **Administradores:**
  * **Credenciales de Empleado:** Abre la interfaz móvil estándar.
  * **Credenciales de Administrador:** 
    * **Usuario:** RUT del administrador.
    * **Contraseña:** `ID_empleado` administrativo.
    * **Seguridad Obligatoria:** Al igual que los empleados, se solicita cambio de contraseña de seguridad en el primer acceso.

---

## 3. Módulos y Requerimientos Funcionales - App Móvil (Empleados)

### 3.1. Pantalla de Inicio (Home)
* **Cabecera de Perfil:** 
  * Nombre y apellido del colaborador.
  * Cargo actual debajo del nombre.
  * Imagen de avatar predeterminada generada automáticamente con las iniciales del nombre y apellido, personalizable en configuración.
* **Módulo de Cumpleaños:**
  * Sección interactiva que lista a todos los colaboradores de la empresa que están de cumpleaños en el mes en curso (nombre, apellido y cargo).
  * **Lógica temporal:** Se actualiza automáticamente el día 1 de cada mes y elimina de la vista a los cumpleañeros cuya fecha ya transcurrió.
* **Resumen de Saldos:**
  * Visualización rápida de días de vacaciones acumulados, días administrativos disponibles y solicitudes pendientes.

### 3.2. Módulo de Configuración
* Cambio de imagen de perfil (avatar).
* Selector de color personalizado para la interfaz de la app propia de cada usuario:
  * Seis gamas (azules, verdes, morados, rojos, naranjos y grises) con seis tonos cada una, más un color libre.
  * Solo se aceptan colores con contraste mínimo de 4,5:1 con texto blanco (accesibilidad WCAG AA).
  * La preferencia es **por cuenta**: se guarda en `Configuracion_App.Color_Tema` del `ID_Usuario`, acompaña a la persona en cualquier dispositivo y no cambia la app de nadie más. Por defecto: azul marino AVENIX `#1F3E6D`.
* Visualización de datos personales entregados a la empresa (solo lectura).
* Canal de soporte/contacto: Enlace inferior de correo electrónico o chat interno para enviar consultas directamente al empleador.

### 3.3. Menú Lateral Izquierdo (Módulos Operativos)
1. **Marcaje (Asistencia GPS):**
   * Botón de registro de entrada y salida.
   * Captura automática de geolocalización (latitud y longitud) enviada en tiempo real al servidor para que el empleador verifique el lugar exacto de marcaje.
2. **Documentos y Firmas:**
   * Recepción de documentos pendientes de firma simple (liquidaciones de sueldo, horas extras, normativas internas como Ley Karin, etc.).
   * Estado visual de documentos firmados vs. pendientes.
3. **Solicitudes:**
   * Ingreso y seguimiento de solicitudes de vacaciones, permisos especiales y avisos de llegada tarde.
4. **Encuestas:**
   * Cuestionarios de clima laboral, satisfacción y buzón de comentarios de mejora continua.
5. **Capacitaciones:**
   * Listado de capacitaciones obligatorias e inscribibles.
   * Historial de puntajes y calificaciones obtenidas al finalizar los cursos.

---

## 4. Módulos y Requerimientos Funcionales - App de Escritorio (Empleador)

### 4.1. Panel de Control General
* **Menú Lateral Izquierdo:**
  1. **Dashboard:** Vista ejecutiva con estadísticas generales de asistencia, rotación, solicitudes pendientes y alertas de cumplimiento.
  2. **Empleados:** Directorio general de colaboradores, visualización de fichas individuales y opción de alta (creación) de nuevos empleados.
  3. **Marcaje:** Monitoreo en tiempo real de los registros de entrada y salida con visualización de coordenadas GPS.
  4. **Vacaciones:** Bandeja de aprobación o rechazo de solicitudes de días libres de los colaboradores.
  5. **Documentos y Firmas:** Panel de control de documentos subidos. Permite enviar archivos de forma masiva o segmentada por persona, área o sucursal, haciendo seguimiento de quién ha firmado y quién no.
  6. **Encuestas:** Creación y programación de envíos semanales de encuestas a los empleados.
  7. **Capacitaciones:** Gestión de catálogo de cursos, asignación de capacitaciones obligatorias y control de notas/realización.
  8. **Desempeño:** Evaluación integral del desempeño laboral (puntualidad basada en marcajes, cumplimiento de capacitaciones, metas y logros).
  9. **Remuneraciones (Nómina Chilena):** Cálculo detallado de sueldos imponibles y líquidos con aplicación de descuentos legales vigentes en Chile (AFP, Salud [Fonasa / Isapre], Seguro de Cesantía AFC, impuestos, etc.).

---

## 5. Criterios de Éxito y Validación (DoD)

* **Seguridad:** Autenticación JWT validando roles (`empleado` vs `admin`) y forzando el cambio de contraseña inicial.
* **Precisión Geográfica:** El módulo de marcaje debe registrar coordenadas GPS válidas y almacenarlas correctamente en la base de datos relacional.
* **Cumplimiento Normativo:** Estructura de remuneraciones y documentos adaptada a los estándares de la legislación laboral chilena (similares a Buk/Talana).
