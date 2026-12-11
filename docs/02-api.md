# 02 · API de AVENIX

Base: `http://localhost:3000/api` en desarrollo. Todas las respuestas son JSON; los errores traen `message` en español (y `errores[]` por campo cuando falla la validación).

## Autenticación

| Método | Ruta | Cuerpo | Respuesta |
|---|---|---|---|
| POST | `/auth/login` | `{ rut, password, ambito: "movil" \| "escritorio" }` | `{ cambioObligatorio: false, cambioSugerido, accessToken, refreshToken, expiraEnSegundos, usuario: { nombres, apellidos, rol, codigo } }` |
| POST | `/auth/cambiar-password` | `{ actual, nueva }` (acepta el token restringido) | `{ accessToken, refreshToken, expiraEnSegundos }` |
| POST | `/auth/refresh` | `{ refreshToken }` | `{ accessToken, refreshToken, expiraEnSegundos }` — el refresh se rota en cada uso; reutilizar uno ya usado cierra la sesión |
| POST | `/auth/logout` | — | 204 |

- Encabezado: `Authorization: Bearer <accessToken>` (vence en 15 min).
- Si `cambioSugerido` es `true` (todavía usa la clave inicial), la app sugiere cambiarla con la opción **"Más tarde"**: el cambio no es obligatorio y se vuelve a sugerir en cada ingreso. La clave temporal igual vence según `INITIAL_PASSWORD_TTL_HOURS`. (`cambioObligatorio` queda en `false`; se conserva por si se decide volver a exigirlo.)
- **Clave inicial (PRD 1.2):** móvil = RUT sin dígito verificador + ID de empleado (ej. `12000004EMP0004`); escritorio = ID de empleado (ej. `EMP0012`). Política de la nueva clave: ≥ 10 caracteres, letras y números, sin RUT ni ID.
- 5 intentos fallidos bloquean la credencial 15 minutos (HTTP 423).
- Rutas `/admin/*` exigen token de ámbito `escritorio` y rol `rrhh` o `administrador`.

## App móvil (colaborador)

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/me` | Datos personales (solo lectura) + `color_tema`, `url_foto`, `notificaciones` |
| PUT | `/me/configuracion` | `{ colorTema?: "#RRGGBB", urlFoto?, notificaciones? }` — rechaza colores con contraste < 4,5:1 con blanco. Solo afecta a la cuenta propia |
| GET | `/me/inicio` | `{ hoy, saldos: { vacaciones: { devengados, inicial, aprobados, pendientes, disponibles, aniosServicio, cumpleAnio }, administrativos: { anuales, usados, pendientes, disponibles }, solicitudesPendientes }, documentosPorFirmar, jornadaHoy: { entrada, salida, minutos_colacion } \| null, feriadoHoy, cumpleanios: [{ nombre, cargo, dia, esHoy }] }` |
| GET | `/marcajes/hoy` | `{ hoy, sede: { nombre, latitud, longitud, radio_m }, jornada, registros: [{ id, tipo, registrado_en, distancia_m, dentro_geocerca }], siguiente: "entrada" \| "salida" }` |
| POST | `/marcajes` | `{ latitud, longitud, precisionM?, direccion?, dispositivo? }` → `{ id, tipo, registrado_en, distancia_m, dentro_geocerca, aviso, comprobante }`. La hora la pone el servidor; entrada/salida se alterna sola |
| GET | `/solicitudes` | Mis solicitudes: `[{ id, tipo, tipo_nombre, fecha_inicio, fecha_fin, dias_habiles, dias_corridos, comentario, estado, motivo_rechazo, … }]` |
| POST | `/solicitudes/simular` | Igual que crear, sin guardar → `{ diasHabiles, diasCorridos, saldos }` |
| POST | `/solicitudes` | `{ tipo: "vacaciones" \| "administrativo" \| "permiso_con_goce" \| "permiso_sin_goce" \| "llegada_tarde", fechaInicio, fechaFin, comentario? }` (fechas `AAAA-MM-DD`). Valida saldo y choques |
| POST | `/solicitudes/:id/anular` | Anula una solicitud propia pendiente |
| GET | `/documentos` | `[{ id, tipo, titulo, periodo, requiere_firma, fecha_limite, enviado_en, archivo_url, estado: "pendiente" \| "visto" \| "firmado", visto_en, firmado_en }]` |
| POST | `/documentos/:id/visto` | Marca como visto |
| POST | `/documentos/:id/firmar` | `{ acepto: true, latitud?, longitud?, dispositivo? }` → `{ firmado_en, hash_evidencia }` |
| GET | `/liquidaciones` | Mis liquidaciones (todas las columnas de `liquidacion`) |
| GET | `/catalogos` | `{ sucursales, areas, afp, salud, tiposSolicitud, feriados }` |

## Panel de escritorio (`/admin`)

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/admin/dashboard` | `{ hoy, dotacion: { total, indefinidos, plazo_fijo, vacaciones, licencia }, porSucursal: [{ nombre, n }], porArea, solicitudesPendientes: { n, dias }, firmasPendientes: { pendientes, documentos }, remuneraciones: { periodo, costo, liquido, n, pendientes_pago }, alertas: [{ nivel, titulo, detalle, seccion }], cumpleanios }` |
| GET | `/admin/empleados?q=&sucursalId=&limite=&desde=` | `{ total, filas: [{ id, codigo, rut, nombres, apellidos, email, tipo_contrato, fecha_ingreso, situacion, cargo, area, sucursal, rol }] }` — `q` busca sin tildes por nombre, cargo o RUT |
| GET | `/admin/empleados/:id` | Ficha completa + `saldos` |
| POST | `/admin/empleados` | `{ rut, nombres, apellidos, email, telefono?, fechaNacimiento?, cargo, areaId, sucursalId, supervisorId?, tipoContrato, fechaIngreso, fechaTermino?, sueldoBase, horasSemanales?, afp, salud, planIsapreUf?, rol? }` → crea ficha, usuario y clave inicial temporal |
| POST | `/admin/empleados/:id/reiniciar-clave` | Vuelve a la clave inicial (72 h) y cierra sesiones |
| GET | `/admin/marcajes?desde=&hasta=&fueraGeocerca=true` | Marcajes con distancia a la sede |
| GET | `/admin/solicitudes?estado=pendiente` | Bandeja con `saldos` y `avisos` (anticipo, exceso de saldo) por fila |
| POST | `/admin/solicitudes/:id/aprobar` | — |
| POST | `/admin/solicitudes/:id/rechazar` | `{ motivo }` |
| GET | `/admin/documentos` | Envíos con `total` y `firmados` |
| GET | `/admin/documentos/:id/pendientes` | Quién falta por firmar |
| POST | `/admin/documentos` | `{ tipo, titulo, alcance: "todos" \| "area" \| "sucursal" \| "persona", valorAlcance? (uuid), requiereFirma?, fechaLimite?, archivoUrl? }` |
| GET | `/admin/liquidaciones?periodo=AAAA-MM` | `{ periodo, indicadores, totales: { imponible, liquido, costo, pendientes, cantidad }, filas }` |
| GET | `/admin/liquidaciones/:id` | Detalle línea a línea |
| POST | `/admin/liquidaciones/recalcular` | `{ periodo }` — recalcula con el motor `@avenix/payroll-cl` |

Valores en pesos: enteros. Fechas: `AAAA-MM-DD`; instantes: ISO 8601 UTC (mostrar en hora de Chile).
