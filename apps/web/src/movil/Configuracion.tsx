import { useState, type CSSProperties } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useAuth } from '../auth';
import { Cargando, ErrorMsg } from '../components/ui';
import { CONTRATO, fecha } from '../format';
import { COLOR_AVENIX, contrasteConBlanco, GAMAS, nombreColor } from './colores';
import type { Perfil } from './tipos';
import { Avatar, prepararFoto } from './Avatar';

export function Configuracion() {
  const { pedirCambio } = useAuth();
  const qc = useQueryClient();
  const perfil = useQuery({ queryKey: ['movil', 'me'], queryFn: () => api<Perfil>('/me') });
  const [gama, setGama] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);

  const guardar = useMutation({
    mutationFn: (colorTema: string) => api<{ color_tema: string }>('/me/configuracion', { method: 'PUT', body: { colorTema } }),
    onMutate: async (colorTema) => {
      // Se aplica al instante; si la API lo rechaza, se vuelve al anterior.
      const anterior = qc.getQueryData<Perfil>(['movil', 'me']);
      if (anterior) qc.setQueryData(['movil', 'me'], { ...anterior, color_tema: colorTema });
      return { anterior };
    },
    onError: (_e, _c, ctx) => ctx?.anterior && qc.setQueryData(['movil', 'me'], ctx.anterior),
    onSuccess: () => setAviso('Guardado en tu cuenta. Solo cambia para ti.'),
  });

  const foto = useMutation({
    mutationFn: async (archivo: File | null) => {
      const urlFoto = archivo ? await prepararFoto(archivo) : null;
      return api<{ url_foto: string | null }>('/me/configuracion', { method: 'PUT', body: { urlFoto } });
    },
    onSuccess: (r) => {
      const anterior = qc.getQueryData<Perfil>(['movil', 'me']);
      if (anterior) qc.setQueryData(['movil', 'me'], { ...anterior, url_foto: r.url_foto });
      void qc.invalidateQueries({ queryKey: ['movil', 'inicio'] });
    },
  });

  if (perfil.isPending) return <Cargando />;
  if (perfil.isError) return <ErrorMsg error={perfil.error} reintentar={() => void perfil.refetch()} />;
  const p = perfil.data;
  const color = p.color_tema;

  function elegir(hex: string) {
    setAviso(null);
    if (contrasteConBlanco(hex) < 4.5) {
      setAviso('Ese color es muy claro: el texto blanco no se leería. Elige uno más oscuro.');
      return;
    }
    guardar.mutate(hex.toUpperCase());
  }

  return (
    <>
      <section className="m-tarjeta" aria-labelledby="titulo-foto">
        <div className="m-foto">
          <Avatar nombre={`${p.nombres} ${p.apellidos}`} foto={p.url_foto} className="m-avatar-xl" />
          <div>
            <strong id="titulo-foto">Foto de perfil</strong>
            <span className="m-chico">Se ve en tu menú, en el inicio y en los cumpleaños del equipo.</span>
          </div>
        </div>
        <div className="m-foto-acciones">
          <label className="m-boton-sec m-boton-archivo">
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                const archivo = e.target.files?.[0];
                e.target.value = '';
                if (archivo) foto.mutate(archivo);
              }}
              disabled={foto.isPending}
            />
            {foto.isPending ? 'Guardando…' : p.url_foto ? 'Cambiar foto' : 'Subir foto'}
          </label>
          {p.url_foto && (
            <button type="button" className="m-enlace-boton" onClick={() => foto.mutate(null)} disabled={foto.isPending}>
              Quitar foto
            </button>
          )}
        </div>
        {foto.isError && <ErrorMsg error={foto.error} />}
      </section>

      <section className="m-tarjeta" aria-labelledby="titulo-color">
        <h2 id="titulo-color">Color de mi app</h2>
        <p className="m-chico">Solo cambia en tu cuenta; el resto del equipo mantiene el suyo.</p>
        <div className="m-vista-previa" aria-hidden="true" style={{ '--tema': color } as CSSProperties}>
          <div>
            <span>Hola, {p.nombres.split(' ')[0]}</span>
            <span>AVENIX</span>
          </div>
          <div>
            <span className="m-vista-boton">Marcar entrada</span>
            <span>Vista previa</span>
          </div>
        </div>
        <div className="m-gamas" role="tablist" aria-label="Gama de colores">
          {GAMAS.map((g, i) => (
            <button key={g.nombre} type="button" role="tab" aria-selected={i === gama} className={i === gama ? 'activa' : ''} onClick={() => setGama(i)}>
              <span style={{ background: g.tonos[0][0] }} aria-hidden="true" />
              {g.nombre}
            </button>
          ))}
        </div>
        <div className="m-tonos" role="radiogroup" aria-label={GAMAS[gama].nombre}>
          {GAMAS[gama].tonos.map(([hex, nombre]) => (
            <button
              key={hex}
              type="button"
              role="radio"
              aria-checked={hex.toLowerCase() === color.toLowerCase()}
              aria-label={nombre}
              className={hex.toLowerCase() === color.toLowerCase() ? 'activo' : ''}
              style={{ background: hex }}
              onClick={() => elegir(hex)}
            />
          ))}
        </div>
        <label className="m-color-libre">
          <input type="color" value={color} onChange={(e) => elegir(e.target.value)} />
          Otro color personalizado
        </label>
        <p className="m-chico">
          <strong>{nombreColor(color)}</strong> · {color} · contraste {contrasteConBlanco(color).toFixed(1).replace('.', ',')}:1
        </p>
        {aviso && <div className={aviso.startsWith('Guardado') ? 'aviso aviso-ok' : 'aviso aviso-error'} role="status">{aviso}</div>}
        {guardar.isError && <ErrorMsg error={guardar.error} />}
        <button type="button" className="m-boton-sec" onClick={() => elegir(COLOR_AVENIX)}>
          Volver al azul AVENIX
        </button>
      </section>

      <section className="m-tarjeta" aria-labelledby="titulo-datos">
        <div className="m-tarjeta-titulo">
          <h2 id="titulo-datos">Mis datos</h2>
          <span>Solo lectura</span>
        </div>
        <dl className="m-datos">
          <dt>RUT</dt><dd>{p.rut}</dd>
          <dt>Correo</dt><dd>{p.email}</dd>
          <dt>Teléfono</dt><dd>{p.telefono ?? '—'}</dd>
          <dt>Cargo</dt><dd>{p.cargo ?? '—'}</dd>
          <dt>Contrato</dt><dd>{CONTRATO[p.tipo_contrato]} · desde {fecha(p.fecha_ingreso)}</dd>
          <dt>Sede</dt><dd>{p.sucursal ?? '—'}</dd>
          <dt>Previsión</dt><dd>{[p.afp && `AFP ${p.afp}`, p.salud].filter(Boolean).join(' · ') || '—'}</dd>
        </dl>
        <p className="m-chico">¿Algún dato está mal? Avísale a RRHH.</p>
      </section>

      <section className="m-tarjeta" aria-labelledby="titulo-seguridad">
        <h2 id="titulo-seguridad">Seguridad</h2>
        <p className="m-chico">Si aún usas la clave inicial que te dio RRHH, cámbiala por una propia.</p>
        <button type="button" className="m-boton-sec" onClick={pedirCambio}>
          Cambiar mi contraseña
        </button>
      </section>

      <section className="m-tarjeta" aria-labelledby="titulo-contacto">
        <h2 id="titulo-contacto">Contactar a RRHH</h2>
        <p className="m-chico">El chat con RRHH llegará pronto. Mientras tanto, escríbenos por correo.</p>
        <a className="m-boton" href="mailto:rrhh@empresa.cl?subject=Consulta%20desde%20AVENIX">Escribir a RRHH</a>
      </section>
    </>
  );
}
