import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../api';
import { plural } from '../format';
import type { Dashboard, EmpleadoFila } from '../types';
import { useCatalogos } from '../pages/Empleados';
import { Campo, Cargando, useDebounce } from './ui';

export type Alcance = 'todos' | 'area' | 'sucursal' | 'persona';

export const ALCANCE: Record<Alcance, string> = {
  todos: 'Toda la empresa',
  area: 'Un área',
  sucursal: 'Una sede',
  persona: 'Una persona',
};

/** Estado del selector de destinatarios (alcance + área/sede elegida o persona buscada). */
export function useDestinatarios() {
  const [alcance, setAlcance] = useState<Alcance>('todos');
  const [valor, setValor] = useState('');
  const [persona, setPersona] = useState<EmpleadoFila | null>(null);
  const [busqueda, setBusqueda] = useState('');
  return {
    alcance, valor, persona, busqueda, setValor, setPersona, setBusqueda,
    cambiarAlcance(a: Alcance) {
      setAlcance(a);
      setValor('');
      setPersona(null);
      setBusqueda('');
    },
    limpiar() {
      setValor('');
      setPersona(null);
      setBusqueda('');
    },
    /** Campos para la API: { alcance, valorAlcance? }. */
    cuerpo(): { alcance: Alcance; valorAlcance?: string } {
      if (alcance === 'persona' && persona) return { alcance, valorAlcance: persona.id };
      if (alcance !== 'todos' && valor) return { alcance, valorAlcance: valor };
      return { alcance };
    },
  };
}
export type EstadoDestinatarios = ReturnType<typeof useDestinatarios>;

/** Selector Todos / Área / Sede / Persona, igual al de Documentos, con el alcance estimado. */
export function Destinatarios({ d, error, verbo = 'Llegará a' }: { d: EstadoDestinatarios; error?: string; verbo?: string }) {
  const catalogos = useCatalogos();
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/admin/dashboard') });
  const bq = useDebounce(d.busqueda.trim(), 300);
  const resultados = useQuery({
    queryKey: ['empleados', { q: bq, limite: 8 }],
    queryFn: () => api<{ total: number; filas: EmpleadoFila[] }>(`/admin/empleados${qs({ q: bq, limite: 8 })}`),
    enabled: d.alcance === 'persona' && bq.length >= 2 && !d.persona,
  });

  // Alcance estimado con la dotación del dashboard (por nombre de sede/área).
  const estimado = (() => {
    if (!dash.data || !catalogos.data) return null;
    if (d.alcance === 'todos') return dash.data.dotacion.total;
    if (d.alcance === 'persona') return d.persona ? 1 : null;
    const lista = d.alcance === 'area' ? catalogos.data.areas : catalogos.data.sucursales;
    const nombre = lista.find((x) => x.id === d.valor)?.nombre;
    const conteo = d.alcance === 'area' ? dash.data.porArea : dash.data.porSucursal;
    return nombre ? conteo.find((c) => c.nombre === nombre)?.n ?? 0 : null;
  })();

  return (
    <fieldset className="grupo">
      <legend>Destinatarios</legend>
      <div className="opciones-2">
        {(Object.keys(ALCANCE) as Alcance[]).map((a) => (
          <label key={a} className="opcion">
            <input type="radio" name="alcance" value={a} checked={d.alcance === a} onChange={() => d.cambiarAlcance(a)} />
            <span>{{ todos: 'Todos', area: 'Área', sucursal: 'Sede', persona: 'Persona' }[a]}</span>
          </label>
        ))}
      </div>

      {d.alcance === 'area' && (
        <Campo etiqueta="Área" error={error}>
          <select value={d.valor} onChange={(e) => d.setValor(e.target.value)}>
            <option value="">Elige un área</option>
            {catalogos.data?.areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </select>
        </Campo>
      )}
      {d.alcance === 'sucursal' && (
        <Campo etiqueta="Sede" error={error}>
          <select value={d.valor} onChange={(e) => d.setValor(e.target.value)}>
            <option value="">Elige una sede</option>
            {catalogos.data?.sucursales.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        </Campo>
      )}
      {d.alcance === 'persona' &&
        (d.persona ? (
          <div className="persona-elegida">
            <span>
              <strong>
                {d.persona.nombres} {d.persona.apellidos}
              </strong>
              <span className="secundario"> · {d.persona.rut}</span>
            </span>
            <button type="button" className="btn btn-sec btn-sm" onClick={() => d.setPersona(null)}>
              Cambiar
            </button>
          </div>
        ) : (
          <>
            <Campo etiqueta="Buscar persona" error={error} ayuda="Escribe al menos 2 letras del nombre, cargo o RUT.">
              <input type="search" value={d.busqueda} onChange={(e) => d.setBusqueda(e.target.value)} autoComplete="off" />
            </Campo>
            {resultados.isFetching && <Cargando texto="Buscando…" />}
            {resultados.data && (
              <ul className="resultados" aria-label="Resultados de la búsqueda">
                {resultados.data.filas.length === 0 && <li className="secundario">Sin resultados.</li>}
                {resultados.data.filas.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => d.setPersona(p)}>
                      <strong>
                        {p.nombres} {p.apellidos}
                      </strong>
                      <span className="secundario">
                        {p.rut} · {p.cargo ?? 'Sin cargo'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ))}
      {estimado !== null && (
        <p className="texto-marca" aria-live="polite">
          <strong>
            {verbo} {plural(estimado, 'persona', 'personas')}
          </strong>
        </p>
      )}
    </fieldset>
  );
}
