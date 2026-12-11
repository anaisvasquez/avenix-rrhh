/** Foto de perfil de la persona o, si no tiene, sus iniciales. */
export function Avatar({ nombre, foto, className = '' }: { nombre: string; foto?: string | null; className?: string }) {
  const iniciales = nombre
    .split(' ')
    .filter(Boolean)
    .map((x) => x[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <span className={`m-avatar ${className}`} aria-hidden="true">
      {foto ? <img src={foto} alt="" /> : iniciales}
    </span>
  );
}

/**
 * Prepara la foto elegida: la recorta al centro en un cuadrado de 320 px y la comprime como JPEG,
 * para que pese unos 20–40 KB y se pueda guardar en la cuenta.
 */
export async function prepararFoto(archivo: File): Promise<string> {
  if (!archivo.type.startsWith('image/')) throw new Error('Elige una imagen (JPG, PNG o similar).');
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('No pudimos leer esa imagen. Prueba con otra.'));
      i.src = url;
    });
    const lado = Math.min(img.naturalWidth, img.naturalHeight);
    const TAM = 320;
    const lienzo = document.createElement('canvas');
    lienzo.width = TAM;
    lienzo.height = TAM;
    const ctx = lienzo.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, TAM, TAM);
    ctx.drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, TAM, TAM);
    return lienzo.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}
