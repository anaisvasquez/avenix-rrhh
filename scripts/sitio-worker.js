// Un mismo despliegue sirve los dos sitios de Cloudflare:
//   avenix-app.<cuenta>.workers.dev → panel de RRHH y app del colaborador (React, con rutas /login, /admin, /app)
//   avenix.<cuenta>.workers.dev     → página de inicio y de descarga
const SEGURIDAD = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
};

const tieneExtension = (ruta) => /\.[a-z0-9]+$/i.test(ruta);

async function archivo(env, req, ruta) {
  return env.ASSETS.fetch(new Request(new URL(ruta, req.url), { method: req.method, headers: req.headers }));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const esApp = url.hostname.startsWith('avenix-app');
    const base = esApp ? '/app-web' : '/inicio';

    let ruta = url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname;
    let r = await archivo(env, req, base + ruta);
    // /descargar → descargar.html
    if (r.status === 404 && !tieneExtension(ruta)) r = await archivo(env, req, `${base}${ruta}.html`);
    // Panel y app: las rutas de React (/login, /admin/..., /app/...) entregan index.html.
    if (r.status === 404 && esApp && !tieneExtension(ruta)) r = await archivo(env, req, `${base}/index.html`);

    const res = new Response(r.body, r);
    for (const [k, v] of Object.entries(SEGURIDAD)) res.headers.set(k, v);
    if (url.pathname === '/sw.js') res.headers.set('Cache-Control', 'no-cache');
    if (url.pathname.endsWith('.webmanifest')) res.headers.set('Content-Type', 'application/manifest+json');
    if (url.pathname.endsWith('.apk')) {
      res.headers.set('Content-Type', 'application/vnd.android.package-archive');
      res.headers.set('Content-Disposition', 'attachment');
    }
    return res;
  },
};
