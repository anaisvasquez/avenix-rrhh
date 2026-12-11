# AVENIX

Gestión de RRHH para Chile, **todo como página web**:

- **Panel de escritorio** para el empleador (RRHH y administración): `/admin`.
- **Vista de celular** para el empleado: `/app`. Se abre desde el navegador del teléfono y se puede instalar en la pantalla de inicio (PWA); desde esa misma web se genera el **APK gratuito para Android**.

| Carpeta | Qué es |
|---|---|
| `apps/api` | API REST (NestJS + PostgreSQL). Ver [docs/02-api.md](docs/02-api.md) |
| `apps/web` | Aplicación web (React + Vite): panel del empleador (`/admin`) y vista de celular del empleado (`/app`), instalable |
| `apps/landing` | Página de descarga: APK para Android, instrucciones para iPhone y link a la app. Enlaces en `config.js` |
| `packages/payroll-cl` | Motor de remuneraciones chilenas (AFP, salud, AFC, impuesto único) con pruebas |
| `database/migrations` | Esquema SQL versionado (formato Flyway) |
| `assets/` | Logo vectorial: `logo-avenix.svg` (completo), `-isotipo.svg` (solo la "A"), `-blanco.svg` (fondos oscuros) |
| `docs/` | Arquitectura y API |
| `prd_sistema_de_gesti_n_de_rrhh_chileno.md` | Requerimientos del producto |

## Levantar en tu computador

Requisitos: Node.js 22. No necesitas instalar PostgreSQL: en desarrollo se usa PGlite (PostgreSQL embebido) y los datos quedan en `.data/`.

```bash
npm install
npm run db:seed      # crea las tablas y carga la planilla "app rrhh corregida.xlsx"
npm run dev:api      # API en http://localhost:3000/api
npm run dev:web      # web en http://localhost:5173  (empleado: /app · empleador: /login)
```

Para volver a los datos iniciales: `npm run db:reset`. Detén la API con Ctrl+C (no cierres la ventana de golpe): así la base local se cierra bien.

### Ingresar con los datos de prueba

Tras la carga inicial, todas las cuentas tienen la **clave inicial del PRD**. Al ingresar se recomienda cambiarla, con la opción **"Más tarde"** (el cambio no es obligatorio; también se puede hacer desde Configuración):

- Vista de celular (`/app`): RUT sin dígito verificador + ID de empleado. Ej.: Cristóbal López (`12.000.004-7`, `EMP0004`) → `12000004EMP0004`.
- Panel de escritorio (`/login`, solo RRHH y Administrador): el ID de empleado. Ej.: María Espinoza, RRHH (`12.000.012-8`) → `EMP0012`.

Esta regla es predecible: sirve para desarrollo, pero antes de producción conviene reemplazarla por una clave temporal aleatoria enviada por correo (ver docs/01, sección 4.3).

## APK gratis para Android

La vista de celular es una PWA (manifiesto, íconos y service worker en `apps/web/public`). Una vez publicada con HTTPS:

1. Entra a [pwabuilder.com](https://www.pwabuilder.com) (gratis), pega la dirección de la app (por ejemplo `https://tu-dominio/app`) y elige **Android → Generate package**.
2. Descarga el `.apk` y súbelo junto a la página de descarga (`apps/landing/descargas/`).
3. Pon su ruta en `apps/landing/config.js` (`apkUrl`).

El GPS del marcaje solo funciona con HTTPS (o en `localhost`).

## Conectar a PostgreSQL en Azure

Cambia `DATABASE_URL` en `apps/api/.env` (ver `.env.example`):

```
DATABASE_URL=postgres://usuario:clave@servidor.postgres.database.azure.com:5432/avenix?sslmode=require
```

La API aplica las migraciones al arrancar. El SQL es el mismo en local y en Azure.

## Pruebas

```bash
npm test
```
