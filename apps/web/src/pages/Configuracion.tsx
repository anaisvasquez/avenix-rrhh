import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useAuth } from '../auth';
import { Cargando, Encabezado, ErrorMsg } from '../components/ui';
import { ROL } from '../format';
import { COLOR_AVENIX, contrasteConBlanco, GAMAS, nombreColor } from '../movil/colores';
import './configuracion.css';

interface Yo {
  nombres: string;
  apellidos: string;
  rut: string;
  email: string;
  cargo: string | null;
  rol: string;
  color_tema: string;
  color_panel: string | null;
}

/** Configuración del panel: color del panel (solo para esta cuenta) y cambio de contraseña. */
export function Configuracion() {
  const { pedirCambio } = useAuth();
  const qc = useQueryClient();
  const yo = useQuery({ queryKey: ['panel', 'me'], queryFn: () => api<Yo>('/me') });
  const [gama, setGama] = useState(0);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  const guardar = useMutation({
    mutationFn: (colorPanel: string | null) => api<{ color_panel: string | null }>('/me/configuracion', { method: 'PUT', body: { colorPanel } }),
    onMutate: (colorPanel) => {
      // Se aplica al instante; si la API lo rechaza, vuelve al anterior.
      const anterior = qc.getQueryData<Yo>(['panel', 'me']);
      if (anterior) qc.setQueryData(['panel', 'me'], { ...anterior, color_panel: colorPanel });
      return { anterior };
    },
    onError: (_e, _c, ctx) => ctx?.anterior && qc.setQueryData(['panel', 'me'], ctx.anterior),
    onSuccess: () => setAviso({ ok: true, texto: 'Guardado. El nuevo color solo se ve en tu cuenta.' }),
  });

  if (yo.isPending) return <Cargando />;
  if (yo.isError) return <ErrorMsg error={yo.error} reintentar={() => void yo.refetch()} />;
  const p = yo.data;
  const color = p.color_panel ?? COLOR_AVENIX;

  function elegir(hex: string) {
    setAviso(null);
    if (contrasteConBlanco(hex) < 4.5) {
      setAviso({ ok: false, texto: 'Ese color es muy claro: el texto blanco no se leería. Elige uno más oscuro.' });
      return;
    }
    guardar.mutate(hex.toUpperCase() === COLOR_AVENIX ? null : hex.toUpperCase());
  }

  return (
    <div className="pagina">
      <Encabezado titulo="Configuración" bajada="Preferencias de tu cuenta en el panel. No afectan a otras personas." />
      <div className="config-grilla">
        <section className="tarjeta" aria-labelledby="t-color">
          <h2 id="t-color">Color del panel</h2>
          <p className="secundario">Cambia el color del menú, los botones y los destacados del panel. El color de tu app del celular se elige desde el celular.</p>
          <div className="config-vista" aria-hidden="true" style={{ '--c': color } as React.CSSProperties}>
            <div className="config-vista-menu">
              <span className="config-vista-item activo">Dashboard</span>
              <span className="config-vista-item">Empleados</span>
              <span className="config-vista-item">Mensajes</span>
            </div>
            <div className="config-vista-cuerpo">
              <strong>Vista previa</strong>
              <span className="config-vista-boton">Enviar a firma</span>
            </div>
          </div>
          <div className="config-gamas" role="tablist" aria-label="Gama de colores">
            {GAMAS.map((g, i) => (
              <button key={g.nombre} type="button" role="tab" aria-selected={i === gama} className={i === gama ? 'chip activo' : 'chip'} onClick={() => setGama(i)}>
                <span className="config-punto" style={{ background: g.tonos[0][0] }} aria-hidden="true" />
                {g.nombre}
              </button>
            ))}
          </div>
          <div className="config-tonos" role="radiogroup" aria-label={GAMAS[gama].nombre}>
            {GAMAS[gama].tonos.map(([hex, nombre]) => {
              const activo = hex.toLowerCase() === color.toLowerCase();
              return (
                <button key={hex} type="button" role="radio" aria-checked={activo} aria-label={nombre} title={nombre}
                  className={activo ? 'config-tono activo' : 'config-tono'} style={{ background: hex }} onClick={() => elegir(hex)} />
              );
            })}
          </div>
          <label className="config-libre">
            <input type="color" value={color} onChange={(e) => elegir(e.target.value)} />
            Otro color personalizado
          </label>
          <p className="secundario">
            <strong>{nombreColor(color)}</strong> · {color} · contraste {contrasteConBlanco(color).toFixed(1).replace('.', ',')}:1
          </p>
          {aviso && (
            <div className={aviso.ok ? 'aviso aviso-ok' : 'aviso aviso-error'} role="status">
              {aviso.texto}
            </div>
          )}
          {guardar.isError && <ErrorMsg error={guardar.error} />}
          <div className="acciones">
            <button type="button" className="btn btn-sec" onClick={() => elegir(COLOR_AVENIX)} disabled={!p.color_panel}>
              Volver al azul AVENIX
            </button>
          </div>
        </section>

        <div className="pila">
          <section className="tarjeta" aria-labelledby="t-cuenta">
            <h2 id="t-cuenta">Mi cuenta</h2>
            <dl className="lineas">
              <div className="linea"><dt>Nombre</dt><dd>{p.nombres} {p.apellidos}</dd></div>
              <div className="linea"><dt>RUT</dt><dd>{p.rut}</dd></div>
              <div className="linea"><dt>Correo</dt><dd>{p.email}</dd></div>
              <div className="linea"><dt>Cargo</dt><dd>{p.cargo ?? '—'}</dd></div>
              <div className="linea"><dt>Perfil en el panel</dt><dd>{ROL[p.rol] ?? p.rol}</dd></div>
            </dl>
          </section>
          <section className="tarjeta" aria-labelledby="t-seguridad">
            <h2 id="t-seguridad">Seguridad</h2>
            <p className="secundario">
              Cambia la contraseña con la que entras al panel. Si aún usas la clave inicial (tu ID de empleado), te recomendamos cambiarla por una propia.
              La contraseña de la app del celular es distinta y se cambia desde el celular.
            </p>
            <div className="acciones">
              <button type="button" className="btn" onClick={pedirCambio}>
                Cambiar mi contraseña
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
