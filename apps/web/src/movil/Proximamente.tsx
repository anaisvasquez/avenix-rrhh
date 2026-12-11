import { Link } from 'react-router';

export function Proximamente({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <section className="m-tarjeta m-proximamente">
      <span className="badge badge-info">Próximamente</span>
      <h2>{titulo}</h2>
      <p>{texto}</p>
      <p className="m-chico">Estamos terminando esta sección. Te avisaremos cuando esté disponible.</p>
      <Link className="m-boton-sec" to="/app/inicio">Volver al inicio</Link>
    </section>
  );
}
