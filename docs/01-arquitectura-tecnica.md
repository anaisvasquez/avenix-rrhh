# 01 · Arquitectura Técnica General

**AVENIX** · Sistema de Gestión de RRHH (Chile) · App Móvil (empleados) + App de Escritorio (empleador) · 100 % Azure + GitHub Actions

---

## 1. Vista general

```mermaid
flowchart LR
    subgraph Clientes
        M["📱 App Móvil<br/>React Native (Expo)<br/>iOS / Android"]
        D["🖥️ App Escritorio<br/>React + Vite (SPA)<br/>+ empaquetado Tauri opcional"]
    end

    subgraph Edge["Azure Front Door Premium + WAF"]
        FD[("api.dominio.cl<br/>app.dominio.cl")]
    end

    subgraph Azure["Azure (Chile Central / Brazil South)"]
        SWA["Azure Static Web Apps<br/>(frontend escritorio)"]

        subgraph VNET["VNet privada"]
            subgraph ACA["Azure Container Apps Environment"]
                API["API REST<br/>NestJS · Node 22<br/>(2-10 réplicas)"]
                WRK["Worker<br/>(cola Service Bus)<br/>PDFs, envíos masivos, push"]
                JOBS["Container Apps Jobs (cron)<br/>indicadores previsionales,<br/>devengo vacaciones, encuestas,<br/>resumen asistencia"]
                MIG["Job db-migrate<br/>(Flyway)"]
            end
            PG[("PostgreSQL 16<br/>Flexible Server<br/>+ PostGIS · HA zonal")]
            SB[["Service Bus"]]
            BLOB[("Blob Storage<br/>documentos (WORM)<br/>avatares")]
            KV["Key Vault<br/>llaves JWT, secretos"]
        end

        NH["Notification Hubs<br/>(APNs / FCM)"]
        ACS["Communication Services<br/>(email)"]
        ACR["Container Registry"]
        AI["Application Insights<br/>+ Log Analytics"]
    end

    GH["GitHub Actions<br/>(OIDC → Entra ID)"]

    M -->|HTTPS + JWT| FD
    D -->|HTTPS + JWT| FD
    FD --> SWA
    FD --> API
    API --> PG
    API --> BLOB
    API --> SB --> WRK
    WRK --> PG & BLOB & NH & ACS
    JOBS --> PG
    MIG --> PG
    API & WRK & JOBS -.->|Managed Identity| KV
    API & WRK -.-> AI
    GH -->|build & push| ACR -->|deploy| ACA
    GH --> SWA
```

**Principio rector:** una sola API y una sola base de datos; los dos clientes se diferencian por el *ámbito* del token (`movil` / `escritorio`) y por los roles del usuario.

---

## 2. Stack tecnológico y justificación

| Capa | Tecnología | Servicio Azure | Por qué |
|---|---|---|---|
| **App móvil** | React Native + Expo (TypeScript) | — (build en GitHub Actions, publicación a App Store / Google Play) | Un solo código iOS/Android; GPS, biometría y push nativos. Comparte tipos con la API. |
| **App escritorio** | React 18 + Vite + TanStack Query + MUI/Ant Design | **Azure Static Web Apps** (Standard) | SPA servida por CDN global, entornos de *preview* por Pull Request, dominio propio y TLS gratis. Si se necesita instalable, se empaqueta con **Tauri** y se publica en GitHub Releases. |
| **API** | NestJS (Node 22 LTS, TypeScript), Kysely (query builder SQL-first), Zod/class-validator, Argon2id | **Azure Container Apps** | Escala horizontal automática (KEDA), revisiones con *traffic splitting* (blue/green), red privada, *jobs* cron en el mismo entorno. *Alternativa equivalente:* App Service for Containers con *deployment slots*. |
| **Procesos asíncronos** | Worker NestJS consumiendo colas | **Service Bus** + Container Apps | Generación de PDFs de liquidaciones, envíos masivos de documentos, notificaciones push y emails sin bloquear la API. |
| **Tareas programadas** | Contenedores *one-shot* | **Container Apps Jobs** (cron) | Carga mensual de indicadores (UF, UTM, topes, tasas AFP), devengo de vacaciones, apertura de ciclos de encuestas semanales, consolidación de asistencia diaria. |
| **Base de datos** | PostgreSQL 16 + **PostGIS** + btree_gist + citext | **Azure Database for PostgreSQL – Flexible Server** (General Purpose D2ds_v5+, HA *zone-redundant* en prod) | Relacional, transaccional, cálculos geoespaciales nativos (geocercas), *exclusion constraints* (sin traslapes de vacaciones/contratos), RLS multi-empresa, PITR 35 días. |
| **Migraciones** | Flyway (SQL versionado) | Container Apps Job dentro de la VNet | La BD no se expone a internet; el *runner* de GitHub dispara el job que migra desde dentro de la red. |
| **Archivos** | PDFs, imágenes | **Blob Storage** (versionado + política de inmutabilidad para documentos firmados) | Documentos firmados no pueden alterarse (evidencia legal). Acceso solo vía SAS de corta duración emitidas por la API. |
| **Secretos** | Llaves RSA del JWT, credenciales APNs/FCM | **Key Vault** + **Managed Identity** | Cero secretos en código o en variables de GitHub. La API se autentica a PostgreSQL con Entra ID (sin password). |
| **Push** | — | **Notification Hubs** | Un solo punto para APNs (iOS) y FCM (Android). |
| **Email** | — | **Azure Communication Services – Email** | Comprobantes de marcaje, recuperación de contraseña, avisos de documentos. |
| **Borde / seguridad** | — | **Front Door Premium + WAF** | TLS, OWASP rules, *rate limiting* por IP en `/auth/*`, enrutamiento a SWA y API. |
| **Observabilidad** | OpenTelemetry | **Application Insights + Log Analytics** | Trazas distribuidas API→BD→cola, alertas, dashboards. |
| **Infraestructura como código** | **Bicep** | Azure Resource Manager | Entornos `dev`, `staging`, `prod` idénticos y reproducibles desde GitHub Actions. |
| **CI/CD** | GitHub Actions | OIDC federado con Entra ID | Sin *client secrets*: GitHub obtiene tokens de corta duración. |

### Región
Preferir **Chile Central** (residencia de datos local, menor latencia) verificando que PostgreSQL Flexible Server, Container Apps y Notification Hubs estén disponibles en esa región al momento de aprovisionar; en caso contrario, **Brazil South** como región primaria y **East US 2** como respaldo geográfico.

---

## 3. Estructura del repositorio (monorepo)

```
avenix/
├── apps/
│   ├── api/              # NestJS – API REST + worker (mismo código, distinto entrypoint)
│   ├── web-admin/        # React + Vite – App de escritorio (empleador)
│   └── mobile/           # Expo – App móvil (empleados)
├── packages/
│   ├── contracts/        # Tipos y esquemas Zod compartidos (DTOs de la API)
│   └── payroll-cl/       # Motor de cálculo de remuneraciones chilenas (puro, 100 % testeado)
├── database/
│   └── migrations/       # V001__… V011__ + R__catalogos (Flyway)
├── infra/
│   └── bicep/            # main.bicep + módulos por servicio + parámetros por entorno
├── docs/
└── .github/workflows/    # CI/CD (paso 4)
```

El **motor de remuneraciones** vive en un paquete aislado y sin dependencias de infraestructura: recibe contrato + novedades + indicadores del período y devuelve la liquidación línea a línea. Así se prueba exhaustivamente con casos reales (y se versiona) antes de tocar la BD.

---

## 4. Seguridad y autenticación

### 4.1 Modelo de identidad (doble rol)
- **`usuario`** = persona que inicia sesión (identificada por **RUT**, único global).
- **`credencial`** = una por *ámbito*: `movil` y `escritorio`. Un administrador tiene **dos credenciales independientes** (tal como pide el PRD), un empleado solo la de `movil`.
- **`usuario_rol`** = roles por empresa: `empleado`, `jefatura`, `admin`. La API **solo emite tokens de ámbito `escritorio` a usuarios con rol `admin`** (o `jefatura`, si se habilita).
- **`empleado`** = ficha laboral de la persona en una empresa (preparado para multi-empresa / SaaS).

### 4.2 Tokens
| Token | Formato | Vida | Almacenamiento cliente |
|---|---|---|---|
| Access | JWT **RS256** (llave privada en Key Vault, rotación con `kid`) | 15 min | Memoria |
| Refresh | Opaco aleatorio de 256 bits; en BD solo su SHA-256 | 30 días móvil / 12 h escritorio, **rotación en cada uso** con detección de reutilización por familia | Keychain / Keystore (móvil), cookie `HttpOnly; Secure; SameSite=Strict` (escritorio) |

Claims: `sub` (usuario), `emp` (empresa), `eid` (empleado), `roles`, `aud` (`movil`|`escritorio`), `pwd` (`true` si debe cambiar contraseña → el token solo sirve para `POST /auth/cambiar-password`).

### 4.3 Observaciones al PRD (importante)
La contraseña inicial definida en el PRD (`RUT sin DV + ID empleado`, y para admin solo el `ID empleado`) es **predecible**: cualquier persona que conozca el RUT y el correlativo puede entrar antes que el titular. El modelo de datos la soporta, pero se recomienda mitigarlo así:

1. Credencial inicial marcada `es_temporal = true`, `debe_cambiar = true` y **`expira_en` a 72 h**.
2. Con credencial temporal solo se obtiene un token restringido (`pwd=true`) — **cambio obligatorio, no "sugerido"**.
3. Bloqueo progresivo tras 5 intentos fallidos + *rate limit* en WAF.
4. *(Recomendado)* Reemplazar por **contraseña temporal aleatoria enviada por email/SMS** o código de activación de un solo uso. Es un cambio de una línea en la API.
5. Hash **Argon2id**; historial de las últimas 5 contraseñas para impedir reutilización.

### 4.4 Defensa en profundidad en la BD
- **Row Level Security** por `empresa_id` (la API hace `SET LOCAL app.empresa_id` en cada transacción).
- Rol de aplicación `rrhh_app` **sin** permisos DDL, sin `UPDATE/DELETE` sobre marcajes y firmas.
- Marcajes y firmas **inmutables** (triggers) y con **cadena de hashes SHA-256** verificable.
- Auditoría automática (`auditoria.evento`) de cambios en fichas, contratos, solicitudes, documentos y remuneraciones.

---

## 5. Cumplimiento normativo chileno incorporado al diseño

| Requisito | Cómo lo resuelve la arquitectura |
|---|---|
| **Registro electrónico de asistencia (Dirección del Trabajo)** | Marcajes inmutables con hora de servidor, cadena de hashes, geolocalización, comprobante al trabajador (`comprobante_enviado_en`), correcciones solo vía `marcaje_correccion` con aprobación y conformidad del trabajador. *Para uso como sistema oficial de asistencia se requiere certificación ante la DT.* |
| **Firma electrónica simple (Ley 19.799)** | Evidencia por firma: hash del PDF al firmar, fecha/hora, IP, dispositivo, GPS, método de verificación, texto aceptado y hash de la evidencia. PDF original en Blob inmutable. |
| **Libro de Remuneraciones Electrónico (LRE)** | Cada concepto de remuneración tiene `codigo_lre` para exportar el archivo mensual a la DT. |
| **Previred / leyes sociales** | Indicadores por período (UF, UTM, IMM, topes imponibles, SIS, AFC, tasas por AFP) cargados mensualmente por un job; nada hardcodeado. |
| **Reforma previsional (Ley 21.735)** | Tasa de aporte del empleador parametrizada por período (aumenta gradualmente). |
| **Ley 40 horas (Ley 21.561)** | Jornada semanal por contrato (`horas_semanales`), 42 h vigentes desde abr-2026, 40 h desde abr-2028. |
| **Ley Karin (Ley 21.643)** | Tipo de documento `protocolo_ley_karin` con firma de toma de conocimiento y trazabilidad. *El canal de denuncias debe ser un módulo aparte con confidencialidad reforzada (no el buzón de sugerencias).* |
| **Protección de datos (Ley 19.628 → Ley 21.719)** | Minimización (cumpleaños sin año), encuestas anónimas sin vínculo al empleado, cifrado en reposo/tránsito, auditoría de accesos, residencia de datos preferente en Chile. |

---

## 6. Entornos

| Entorno | Disparador | BD | Notas |
|---|---|---|---|
| `dev` | push a `develop` | Burstable B2s, sin HA | Datos sintéticos |
| `staging` | push a `main` | General Purpose, sin HA | Réplica de prod para QA y certificación |
| `prod` | *release* con tag `v*` + aprobación manual (GitHub Environments) | General Purpose, **HA zonal**, PITR 35 días, réplica de lectura para reportes | Cambio de tráfico gradual en Container Apps |

---

## 7. Modelo de datos

Ver [`database/migrations`](../database/migrations). Resumen de módulos:

| Migración | Contenido |
|---|---|
| `V001__fundamentos.sql` | Extensiones, esquemas, enums, validación de RUT (módulo 11), triggers utilitarios |
| `V002__organizacion_personas.sql` | Catálogos (regiones, AFP, Isapres, mutuales, CCAF, bancos), empresa, sucursales con geocerca, áreas, cargos, empleados, cargas familiares, contratos |
| `V003__autenticacion.sql` | Usuarios, roles por empresa, credenciales por ámbito, refresh tokens, dispositivos, intentos de acceso |
| `V004__asistencia.sql` | Feriados, turnos, marcajes GPS inmutables con cadena de hash, correcciones, resumen diario |
| `V005__solicitudes.sql` | Tipos de solicitud, solicitudes sin traslapes, libro de saldos (vacaciones/administrativos) |
| `V006__documentos_firmas.sql` | Envíos masivos/segmentados, documentos, destinatarios, firmas con evidencia |
| `V007__encuestas.sql` | Encuestas recurrentes, ciclos, respuestas anónimas, buzón |
| `V008__capacitacion_desempeno.sql` | Cursos, ediciones, inscripciones y notas; ciclos de evaluación, metas, competencias |
| `V009__remuneraciones.sql` | Indicadores previsionales, tasas AFP, tabla de impuesto único, conceptos, novedades, procesos, liquidaciones |
| `V010__seguridad_auditoria.sql` | Auditoría, roles de BD, Row Level Security |
| `V011__vistas.sql` | Cumpleaños del mes, saldos, estado de firmas, monitoreo de marcajes, KPIs |
| `R__catalogos_base.sql` | Datos semilla (regiones, AFP, Isapres, tramos de impuesto, tipos por defecto) |
