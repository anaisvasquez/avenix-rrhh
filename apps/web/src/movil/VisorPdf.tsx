import { useEffect, useRef, useState } from 'react';
import { mensajeDe } from '../api';
import { Cargando } from '../components/ui';

/**
 * Visor de PDF dentro de la app. En la app instalada (APK o ícono en la pantalla de inicio) abrir una pestaña
 * nueva no es confiable, así que las páginas se dibujan aquí con pdf.js, que se carga solo al abrir un documento.
 */
export function VisorPdf({ titulo, cargar, onCerrar }: { titulo: string; cargar: () => Promise<Blob>; onCerrar: () => void }) {
  const contenedor = useRef<HTMLDivElement>(null);
  const [estado, setEstado] = useState<'cargando' | 'listo' | 'error'>('cargando');
  const [error, setError] = useState('');
  const [descarga, setDescarga] = useState<string | null>(null);

  useEffect(() => {
    let cancelado = false;
    let url: string | null = null;
    (async () => {
      try {
        const [blob, pdfjs] = await Promise.all([cargar(), import('pdfjs-dist')]);
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
        url = URL.createObjectURL(blob);
        if (cancelado) return;
        setDescarga(url);
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
        const caja = contenedor.current;
        if (!caja || cancelado) return;
        const ancho = caja.clientWidth;
        const ppp = Math.min(window.devicePixelRatio || 1, 2);
        for (let i = 1; i <= doc.numPages; i++) {
          const pagina = await doc.getPage(i);
          const escala = ancho / pagina.getViewport({ scale: 1 }).width;
          const vista = pagina.getViewport({ scale: escala * ppp });
          const lienzo = document.createElement('canvas');
          lienzo.width = vista.width;
          lienzo.height = vista.height;
          lienzo.style.width = `${ancho}px`;
          lienzo.setAttribute('role', 'img');
          lienzo.setAttribute('aria-label', `Página ${i} de ${doc.numPages}`);
          await pagina.render({ canvasContext: lienzo.getContext('2d')!, viewport: vista }).promise;
          if (cancelado) return;
          caja.appendChild(lienzo);
          if (i === 1) setEstado('listo');
        }
      } catch (e) {
        if (!cancelado) {
          setError(mensajeDe(e));
          setEstado('error');
        }
      }
    })();
    return () => {
      cancelado = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [cargar]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onCerrar]);

  return (
    <div className="m-visor" role="dialog" aria-modal="true" aria-label={titulo}>
      <header className="m-visor-barra">
        <button type="button" className="m-visor-cerrar" onClick={onCerrar} aria-label="Cerrar documento">
          ✕
        </button>
        <h2>{titulo}</h2>
        {descarga && (
          <a className="m-visor-descargar" href={descarga} download={`${titulo}.pdf`}>
            Descargar
          </a>
        )}
      </header>
      <div className="m-visor-cuerpo">
        {estado === 'cargando' && <Cargando texto="Abriendo documento…" />}
        {estado === 'error' && <p className="m-vacio">No se pudo abrir el documento: {error}</p>}
        <div ref={contenedor} className="m-visor-paginas" />
      </div>
    </div>
  );
}
