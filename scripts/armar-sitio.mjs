// Arma la carpeta "sitio" que publica Cloudflare: la página de inicio y el panel/app en subcarpetas.
// El worker (scripts/sitio-worker.js) elige cuál mostrar según la dirección: avenix-app → panel y app; avenix → inicio.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

// Copia manual: fs.cpSync falla en Windows con carpetas con tilde (p. ej. "Vásquez").
function copiar(origen, destino) {
  mkdirSync(destino, { recursive: true });
  for (const e of readdirSync(origen, { withFileTypes: true })) {
    const o = path.join(origen, e.name);
    const d = path.join(destino, e.name);
    if (e.isDirectory()) copiar(o, d);
    else copyFileSync(o, d);
  }
}

if (!existsSync('apps/web/dist/index.html')) throw new Error('Falta compilar la web: npm run build -w @avenix/web');
rmSync('sitio', { recursive: true, force: true });
copiar('apps/landing', 'sitio/inicio');
copiar('apps/web/dist', 'sitio/app-web');
console.log('Sitio armado en ./sitio (inicio + app-web)');
