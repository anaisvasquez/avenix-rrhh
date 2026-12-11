import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../api';
import { clp, CONTRATO, fecha, hoyChile, iniciales, numero, ROL, SITUACION } from '../format';
import type { Catalogos, EmpleadoFila, Ficha } from '../types';
import {
  Avatar, Badge, Campo, Cargando, Confirmar, Datos, Encabezado, ErrorFormulario, ErrorMsg, erroresPorCampo, Exito, PanelLateral,
  useDebounce, Vacio, type Tono,
} from '../components/ui';
import { IconBuscar } from '../components/Icons';
import { formatearRut } from './Login';

const POR_PAGINA = 25;
const TONO_SITUACION: Record<string, Tono> = { trabajando: 'ok', vacaciones: 'alerta', licencia: 'peligro' };

export function useCatalogos() {
  return useQuery({ queryKey: ['catalogos'], queryFn: () => api<Catalogos>('/catalogos'), staleTime: 10 * 60_000 });
}

export function Empleados() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [texto, setTexto] = useState(params.get('q') ?? '');
  const q = useDebounce(texto.trim(), 350);
  const sucursalId = params.get('sucursal') ?? '';
  const pagina = Math.max(0, Number(params.get('pagina') ?? 0) || 0);
  const [formAbierto, setFormAbierto] = useState(false);
  const [creado, setCreado] = useState<{ codigo: string; mensaje: string } | null>(null);

  const catalogos = useCatalogos();
  const lista = useQuery({
    queryKey: ['empleados', { q, sucursalId, pagina }],
    queryFn: () => api<{ total: number; filas: EmpleadoFila[] }>(`/admin/empleados${qs({ q, sucursalId, limite: POR_PAGINA, desde: pagina * POR_PAGINA })}`),
    placeholderData: keepPreviousData,
  });

  // Cambiar el texto de búsqueda vuelve a la primera página (y queda en la URL para compartirla).
  const actualizar = (cambios: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(cambios)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    setParams(p, { replace: true });
  };
  // Sincroniza la búsqueda (ya con debounce) con la URL.
  useEffect(() => {
    if ((params.get('q') ?? '') !== q) actualizar({ q: q || null, pagina: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const total = lista.data?.total ?? 0;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const sufijo = params.toString() ? `?${params.toString()}` : '';
  const abrir = (eid: string) => navigate(`/admin/empleados/${eid}${sufijo}`);
  const cerrar = () => navigate(`/admin/empleados${sufijo}`);

  const sucursalNombre = catalogos.data?.sucursales.find((s) => s.id === sucursalId)?.nombre;

  return (
    <div className="pagina">
      <Encabezado
        titulo="Empleados"
        bajada={
          catalogos.data
            ? `${numero(total)} colaboradores activos${sucursalNombre ? ` en ${sucursalNombre}` : ''}${q ? ` que coinciden con “${q}”` : ''} · ${catalogos.data.sucursales.length} sedes · ${catalogos.data.areas.length} áreas`
            : undefined
        }
      >
        <button type="button" className="btn" aria-expanded={formAbierto} aria-controls="alta" onClick={() => setFormAbierto((v) => !v)}>
          {formAbierto ? 'Cerrar formulario' : 'Nuevo colaborador'}
        </button>
      </Encabezado>

      {creado && (
        <Exito onCerrar={() => setCreado(null)}>
          <strong>Colaborador {creado.codigo} creado.</strong> {creado.mensaje}
        </Exito>
      )}

      {formAbierto && (
        <NuevoColaborador
          catalogos={catalogos.data}
          onCreado={(r) => {
            setCreado(r);
            setFormAbierto(false);
          }}
        />
      )}

      <section className="tarjeta">
        <div className="filtros">
          <div className="buscador">
            <IconBuscar />
            <label htmlFor="buscar-empleado" className="sr-only">
              Buscar por nombre, RUT o cargo
            </label>
            <input id="buscar-empleado" type="search" placeholder="Buscar por nombre, RUT o cargo" value={texto} onChange={(e) => setTexto(e.target.value)} />
          </div>
          <div className="chips" role="group" aria-label="Filtrar por sede">
            <button type="button" className="chip" aria-pressed={!sucursalId} onClick={() => actualizar({ sucursal: null, pagina: null })}>
              Todas
            </button>
            {catalogos.data?.sucursales.map((s) => (
              <button key={s.id} type="button" className="chip" aria-pressed={sucursalId === s.id} onClick={() => actualizar({ sucursal: s.id, pagina: null })}>
                {s.nombre}
              </button>
            ))}
          </div>
        </div>

        {lista.isPending ? (
          <Cargando />
        ) : lista.isError ? (
          <ErrorMsg error={lista.error} reintentar={() => void lista.refetch()} />
        ) : lista.data.filas.length === 0 ? (
          <Vacio>No encontramos colaboradores con esos filtros.</Vacio>
        ) : (
          <div className="tabla-scroll" aria-busy={lista.isFetching}>
            <table className="tabla tabla-clic">
              <caption className="sr-only">Colaboradores activos. Selecciona un nombre para ver su ficha.</caption>
              <thead>
                <tr>
                  <th scope="col">Colaborador</th>
                  <th scope="col">RUT</th>
                  <th scope="col">Cargo · Área</th>
                  <th scope="col">Sede</th>
                  <th scope="col">Contrato</th>
                  <th scope="col">Situación</th>
                </tr>
              </thead>
              <tbody>
                {lista.data.filas.map((e) => (
                  <tr key={e.id} onClick={() => abrir(e.id)} className={e.id === id ? 'fila-activa' : undefined}>
                    <td>
                      <div className="persona">
                        <Avatar texto={iniciales(e.nombres, e.apellidos)} />
                        <button type="button" className="enlace-fila" onClick={(ev) => { ev.stopPropagation(); abrir(e.id); }}>
                          {e.nombres} {e.apellidos}
                        </button>
                      </div>
                    </td>
                    <td className="nowrap">{e.rut}</td>
                    <td>
                      {e.cargo ?? '—'}
                      <br />
                      <span className="secundario">{e.area ?? '—'}</span>
                    </td>
                    <td>{e.sucursal ?? '—'}</td>
                    <td>{CONTRATO[e.tipo_contrato] ?? e.tipo_contrato}</td>
                    <td>
                      <Badge tono={TONO_SITUACION[e.situacion] ?? 'neutro'}>{SITUACION[e.situacion] ?? e.situacion}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {lista.data && total > 0 && (
          <nav className="paginacion" aria-label="Paginación de empleados">
            <span className="secundario">
              Mostrando {numero(pagina * POR_PAGINA + 1)}–{numero(Math.min(total, (pagina + 1) * POR_PAGINA))} de {numero(total)}
            </span>
            <div className="acciones">
              <button type="button" className="btn btn-sec btn-sm" disabled={pagina === 0} onClick={() => actualizar({ pagina: pagina - 1 ? String(pagina - 1) : null })}>
                Anterior
              </button>
              <span aria-current="page">
                Página {pagina + 1} de {paginas}
              </span>
              <button type="button" className="btn btn-sec btn-sm" disabled={pagina + 1 >= paginas} onClick={() => actualizar({ pagina: String(pagina + 1) })}>
                Siguiente
              </button>
            </div>
          </nav>
        )}
      </section>

      {id && <FichaPanel id={id} onCerrar={cerrar} />}
    </div>
  );
}

// ---------------------------------------------------------------------
// Ficha del colaborador (panel lateral)
// ---------------------------------------------------------------------
function FichaPanel({ id, onCerrar }: { id: string; onCerrar: () => void }) {
  const qc = useQueryClient();
  const ficha = useQuery({ queryKey: ['empleado', id], queryFn: () => api<Ficha>(`/admin/empleados/${id}`) });
  const [confirmar, setConfirmar] = useState(false);
  const reiniciar = useMutation({
    mutationFn: () => api<{ mensaje: string }>(`/admin/empleados/${id}/reiniciar-clave`, { method: 'POST' }),
    onSettled: () => {
      setConfirmar(false);
      void qc.invalidateQueries({ queryKey: ['empleado', id] });
    },
  });

  const f = ficha.data;
  const nombre = f ? `${f.nombres} ${f.apellidos}` : 'Ficha del colaborador';
  const sal = f?.saldos;

  return (
    <PanelLateral titulo={nombre} etiqueta={f ? `${f.codigo} · ${f.cargo ?? 'Sin cargo'}` : 'Ficha'} onCerrar={onCerrar}>
      {ficha.isPending ? (
        <Cargando />
      ) : ficha.isError ? (
        <ErrorMsg error={ficha.error} reintentar={() => void ficha.refetch()} />
      ) : (
        f && (
          <>
            <div className="acciones">
              <Badge tono={TONO_SITUACION[f.situacion] ?? 'neutro'}>{SITUACION[f.situacion] ?? f.situacion}</Badge>
              <Badge tono="info">{CONTRATO[f.tipo_contrato] ?? f.tipo_contrato}</Badge>
            </div>
            <section className="bloque">
              <h3>Datos personales</h3>
              <Datos
                filas={[
                  ['RUT', f.rut],
                  ['Correo', f.email],
                  ['Teléfono', f.telefono],
                  ['Nacimiento', f.fecha_nacimiento ? fecha(f.fecha_nacimiento) : null],
                  ['Nacionalidad', f.nacionalidad],
                  ['Dirección', f.direccion],
                ]}
              />
            </section>
            <section className="bloque">
              <h3>Contrato</h3>
              <Datos
                filas={[
                  ['Cargo', f.cargo],
                  ['Área', f.area],
                  ['Sede', f.sucursal],
                  ['Jefatura', f.supervisor],
                  ['Tipo', CONTRATO[f.tipo_contrato] ?? f.tipo_contrato],
                  ['Ingreso', fecha(f.fecha_ingreso)],
                  ['Término', f.fecha_termino ? fecha(f.fecha_termino) : 'Sin fecha de término'],
                  ['Sueldo base', clp(f.sueldo_base)],
                  ['Jornada', `${numero(Number(f.horas_semanales), 1)} horas semanales`],
                ]}
              />
            </section>
            <section className="bloque">
              <h3>Previsión</h3>
              <Datos
                filas={[
                  ['AFP', f.afp],
                  ['Salud', f.salud],
                  ['Plan Isapre', f.plan_isapre_uf != null ? `${numero(Number(f.plan_isapre_uf), 2)} UF` : null],
                  ['Cargas familiares', numero(f.cargas_familiares)],
                ]}
              />
            </section>
            {sal && (
              <section className="bloque">
                <h3>Saldos</h3>
                <Datos
                  filas={[
                    ['Vacaciones devengadas', `${numero(sal.vacaciones.devengados, 2)} días`],
                    ['Saldo inicial cargado', `${numero(sal.vacaciones.inicial, 2)} días`],
                    ['Aprobadas', `${numero(sal.vacaciones.aprobados, 2)} días`],
                    ['Pendientes de aprobar', `${numero(sal.vacaciones.pendientes, 2)} días`],
                    [
                      'Disponibles',
                      <strong key="d" className={sal.vacaciones.disponibles < 0 ? 'texto-peligro' : 'texto-marca'}>
                        {numero(sal.vacaciones.disponibles, 2)} días
                      </strong>,
                    ],
                    ['Años de servicio', numero(sal.vacaciones.aniosServicio)],
                    ['Días administrativos', `${numero(sal.administrativos.disponibles)} de ${numero(sal.administrativos.anuales)} disponibles`],
                  ]}
                />
              </section>
            )}
            <section className="bloque">
              <h3>Acceso</h3>
              <Datos
                filas={[
                  ['Usuario', f.usuario_codigo],
                  ['Rol', f.rol ? ROL[f.rol] ?? f.rol : null],
                  ['Estado', f.estado_acceso],
                ]}
              />
              {reiniciar.isSuccess && <Exito>{reiniciar.data.mensaje}</Exito>}
              {reiniciar.isError && <ErrorMsg error={reiniciar.error} />}
              <div className="acciones">
                <button type="button" className="btn btn-sec" onClick={() => { reiniciar.reset(); setConfirmar(true); }}>
                  Reiniciar clave
                </button>
              </div>
            </section>
            <Confirmar
              abierto={confirmar}
              titulo={`¿Reiniciar la clave de ${f.nombres.split(' ')[0]} ${f.apellidos.split(' ')[0]}?`}
              textoConfirmar="Sí, reiniciar clave"
              peligro
              ocupado={reiniciar.isPending}
              onConfirmar={() => reiniciar.mutate()}
              onCancelar={() => setConfirmar(false)}
            >
              <p>
                Volverá a su clave inicial (vence en 72 horas), se cerrarán sus sesiones abiertas y deberá crear una nueva contraseña al ingresar.
              </p>
            </Confirmar>
          </>
        )
      )}
    </PanelLateral>
  );
}

// ---------------------------------------------------------------------
// Alta de colaborador
// ---------------------------------------------------------------------
interface Form {
  rut: string;
  nombres: string;
  apellidos: string;
  email: string;
  telefono: string;
  fechaNacimiento: string;
  cargo: string;
  areaId: string;
  sucursalId: string;
  tipoContrato: 'indefinido' | 'plazo_fijo';
  fechaIngreso: string;
  fechaTermino: string;
  sueldoBase: string;
  horasSemanales: string;
  afp: string;
  salud: string;
  planIsapreUf: string;
  rol: 'colaborador' | 'jefatura' | 'rrhh' | 'administrador';
}

const VACIO: Form = {
  rut: '', nombres: '', apellidos: '', email: '', telefono: '', fechaNacimiento: '', cargo: '', areaId: '', sucursalId: '',
  tipoContrato: 'indefinido', fechaIngreso: hoyChile(), fechaTermino: '', sueldoBase: '', horasSemanales: '42', afp: '', salud: '',
  planIsapreUf: '', rol: 'colaborador',
};

const CAMPOS = Object.keys(VACIO);

function NuevoColaborador({ catalogos, onCreado }: { catalogos?: Catalogos; onCreado: (r: { codigo: string; mensaje: string }) => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Form>(VACIO);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const esIsapre = catalogos?.salud.find((s) => s.codigo === f.salud)?.tipo === 'isapre';

  const crear = useMutation({
    mutationFn: () => {
      const sueldo = Number(f.sueldoBase.replace(/\D/g, ''));
      const cuerpo: Record<string, unknown> = {
        rut: f.rut, nombres: f.nombres.trim(), apellidos: f.apellidos.trim(), email: f.email.trim(), cargo: f.cargo.trim(),
        areaId: f.areaId, sucursalId: f.sucursalId, tipoContrato: f.tipoContrato, fechaIngreso: f.fechaIngreso,
        sueldoBase: sueldo, horasSemanales: Number(f.horasSemanales.replace(',', '.')), afp: f.afp, salud: f.salud, rol: f.rol,
      };
      if (f.telefono.trim()) cuerpo.telefono = f.telefono.trim();
      if (f.fechaNacimiento) cuerpo.fechaNacimiento = f.fechaNacimiento;
      if (f.tipoContrato === 'plazo_fijo' && f.fechaTermino) cuerpo.fechaTermino = f.fechaTermino;
      if (esIsapre && f.planIsapreUf) cuerpo.planIsapreUf = Number(f.planIsapreUf.replace(',', '.'));
      return api<{ id: string; codigo: string; mensaje: string }>('/admin/empleados', { method: 'POST', body: cuerpo });
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['empleados'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      setF(VACIO);
      onCreado(r);
    },
  });

  const err = erroresPorCampo(crear.error);
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    crear.mutate();
  };

  if (!catalogos) return <Cargando texto="Cargando catálogos…" />;

  return (
    <section id="alta" className="tarjeta" aria-labelledby="t-alta">
      <h2 id="t-alta">Nuevo colaborador</h2>
      <form onSubmit={enviar} noValidate className="pila">
        <ErrorFormulario error={crear.error} camposVisibles={CAMPOS} />
        <div className="grilla-form">
          <Campo etiqueta="RUT" error={err.rut}>
            <input type="text" placeholder="12.345.678-9" value={f.rut} onChange={(e) => set('rut', formatearRut(e.target.value))} required />
          </Campo>
          <Campo etiqueta="Nombres" error={err.nombres}>
            <input type="text" autoComplete="off" value={f.nombres} onChange={(e) => set('nombres', e.target.value)} required />
          </Campo>
          <Campo etiqueta="Apellidos" error={err.apellidos}>
            <input type="text" autoComplete="off" value={f.apellidos} onChange={(e) => set('apellidos', e.target.value)} required />
          </Campo>
          <Campo etiqueta="Correo" error={err.email}>
            <input type="email" autoComplete="off" value={f.email} onChange={(e) => set('email', e.target.value)} required />
          </Campo>
          <Campo etiqueta="Teléfono (opcional)" error={err.telefono}>
            <input type="tel" placeholder="+56 9 1234 5678" value={f.telefono} onChange={(e) => set('telefono', e.target.value)} />
          </Campo>
          <Campo etiqueta="Fecha de nacimiento (opcional)" error={err.fechaNacimiento}>
            <input type="date" value={f.fechaNacimiento} onChange={(e) => set('fechaNacimiento', e.target.value)} />
          </Campo>
          <Campo etiqueta="Cargo" error={err.cargo}>
            <input type="text" value={f.cargo} onChange={(e) => set('cargo', e.target.value)} required />
          </Campo>
          <Campo etiqueta="Área" error={err.areaId}>
            <select value={f.areaId} onChange={(e) => set('areaId', e.target.value)} required>
              <option value="">Elige un área</option>
              {catalogos.areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Sede" error={err.sucursalId}>
            <select value={f.sucursalId} onChange={(e) => set('sucursalId', e.target.value)} required>
              <option value="">Elige una sede</option>
              {catalogos.sucursales.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Tipo de contrato" error={err.tipoContrato}>
            <select value={f.tipoContrato} onChange={(e) => set('tipoContrato', e.target.value as Form['tipoContrato'])}>
              <option value="indefinido">Indefinido</option>
              <option value="plazo_fijo">Plazo fijo</option>
            </select>
          </Campo>
          <Campo etiqueta="Fecha de ingreso" error={err.fechaIngreso}>
            <input type="date" value={f.fechaIngreso} onChange={(e) => set('fechaIngreso', e.target.value)} required />
          </Campo>
          {f.tipoContrato === 'plazo_fijo' && (
            <Campo etiqueta="Fecha de término" error={err.fechaTermino}>
              <input type="date" value={f.fechaTermino} onChange={(e) => set('fechaTermino', e.target.value)} required />
            </Campo>
          )}
          <Campo etiqueta="Sueldo base (CLP)" error={err.sueldoBase}>
            <input
              type="text"
              inputMode="numeric"
              placeholder="$"
              value={f.sueldoBase ? clp(Number(f.sueldoBase.replace(/\D/g, ''))) : ''}
              onChange={(e) => set('sueldoBase', e.target.value.replace(/\D/g, ''))}
              required
            />
          </Campo>
          <Campo etiqueta="Horas semanales" error={err.horasSemanales}>
            <input type="number" min={1} max={42} step={0.5} value={f.horasSemanales} onChange={(e) => set('horasSemanales', e.target.value)} />
          </Campo>
          <Campo etiqueta="AFP" error={err.afp}>
            <select value={f.afp} onChange={(e) => set('afp', e.target.value)} required>
              <option value="">Elige una AFP</option>
              {catalogos.afp.map((a) => (
                <option key={a.codigo} value={a.codigo}>
                  {a.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Salud" error={err.salud}>
            <select value={f.salud} onChange={(e) => set('salud', e.target.value)} required>
              <option value="">Elige Fonasa o Isapre</option>
              {catalogos.salud.map((s) => (
                <option key={s.codigo} value={s.codigo}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </Campo>
          {esIsapre && (
            <Campo etiqueta="Plan Isapre (UF)" error={err.planIsapreUf}>
              <input type="text" inputMode="decimal" placeholder="3,9" value={f.planIsapreUf} onChange={(e) => set('planIsapreUf', e.target.value)} />
            </Campo>
          )}
          <Campo etiqueta="Rol en AVENIX" error={err.rol}>
            <select value={f.rol} onChange={(e) => set('rol', e.target.value as Form['rol'])}>
              {Object.entries(ROL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Campo>
        </div>
        <div className="acciones">
          <button type="submit" className="btn" disabled={crear.isPending}>
            {crear.isPending ? 'Guardando…' : 'Guardar y crear acceso'}
          </button>
          <span className="secundario">Se crea su usuario con clave temporal (vence en 72 h) y cambio obligatorio al primer ingreso.</span>
        </div>
      </form>
    </section>
  );
}
