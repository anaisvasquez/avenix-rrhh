import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { Cargando, ErrorMsg } from '../components/ui';
import { IconDocumentos, IconMarcaje } from '../components/Icons';
import { nombreMes, numero } from '../format';
import type { InicioDatos, Perfil } from './tipos';
import { Avatar } from './Avatar';

export function Inicio() {
  const perfil = useQuery({ queryKey: ['movil', 'me'], queryFn: () => api<Perfil>('/me') });
  const inicio = useQuery({ queryKey: ['movil', 'inicio'], queryFn: () => api<InicioDatos>('/me/inicio') });
  const [todos, setTodos] = useState(false);

  if (perfil.isPending || inicio.isPending) return <Cargando />;
  if (perfil.isError || inicio.isError) return <ErrorMsg error={perfil.error ?? inicio.error} reintentar={() => { void perfil.refetch(); void inicio.refetch(); }} />;

  const p = perfil.data;
  const d = inicio.data;
  const cumple = todos ? d.cumpleanios : d.cumpleanios.slice(0, 5);
  const mes = nombreMes(Number(d.hoy.slice(5, 7)));

  return (
    <>
      <section className="m-saludo" aria-label="Tu perfil">
        <Avatar nombre={`${p.nombres} ${p.apellidos}`} foto={p.url_foto} className="m-avatar-lg" />
        <div>
          <span className="m-saludo-hola">Hola,</span>
          <strong className="m-saludo-nombre">{`${p.nombres.split(' ')[0]} ${p.apellidos.split(' ')[0]}`}</strong>
          <span className="m-saludo-cargo">{[p.cargo, p.sucursal].filter(Boolean).join(' · ')}</span>
        </div>
      </section>

      <section className="m-saldos" aria-label="Tus saldos">
        <div className="m-saldo">
          <strong>{numero(d.saldos.vacaciones.disponibles, 2)}</strong>
          <span>días de vacaciones</span>
        </div>
        <div className="m-saldo">
          <strong>{numero(d.saldos.administrativos.disponibles, 1)}</strong>
          <span>días administrativos</span>
        </div>
        <div className="m-saldo">
          <strong>{d.saldos.solicitudesPendientes}</strong>
          <span>solicitudes pendientes</span>
        </div>
      </section>

      <section className="m-accesos" aria-label="Accesos rápidos">
        <Link to="/app/marcaje" className="m-acceso m-acceso-principal">
          <IconMarcaje />
          <strong>Marcar asistencia</strong>
          <span>{d.feriadoHoy ? `Feriado: ${d.feriadoHoy}` : d.jornadaHoy ? `Jornada ${d.jornadaHoy.entrada} – ${d.jornadaHoy.salida}` : 'Sin jornada hoy'}</span>
        </Link>
        <Link to="/app/documentos" className="m-acceso">
          <IconDocumentos />
          <strong>{d.documentosPorFirmar} por firmar</strong>
          <span>{d.documentosPorFirmar ? 'Revisa y firma tus documentos' : 'Estás al día'}</span>
        </Link>
      </section>
      {d.liquidacionesPorFirmar > 0 && (
        <Link to="/app/liquidaciones" className="m-aviso-suave m-aviso-enlace">
          Tienes {d.liquidacionesPorFirmar === 1 ? '1 liquidación' : `${d.liquidacionesPorFirmar} liquidaciones`} por firmar →
        </Link>
      )}

      <section className="m-tarjeta" aria-labelledby="titulo-cumple">
        <div className="m-tarjeta-titulo">
          <h2 id="titulo-cumple">Cumpleaños de {mes}</h2>
          <span>{d.cumpleanios.length} por celebrar</span>
        </div>
        {d.cumpleanios.length === 0 && <p className="m-vacio">No quedan cumpleaños este mes.</p>}
        <ul className="m-lista">
          {cumple.map((c, i) => (
            <li key={i} className="m-persona">
              <Avatar nombre={c.nombre} foto={c.foto} className="m-avatar-suave" />
              <div>
                <strong>{c.nombre}</strong>
                <span>{c.cargo}</span>
              </div>
              <span className={c.esHoy ? 'm-dia m-dia-hoy' : 'm-dia'}>{c.esHoy ? '¡Hoy!' : `${c.dia} ${mes.slice(0, 3)}`}</span>
            </li>
          ))}
        </ul>
        {d.cumpleanios.length > 5 && (
          <button type="button" className="m-boton-sec" onClick={() => setTodos(!todos)}>
            {todos ? 'Ver menos' : `Ver los ${d.cumpleanios.length} cumpleaños`}
          </button>
        )}
      </section>
    </>
  );
}
