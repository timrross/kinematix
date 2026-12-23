/** Reading and mirroring bike photos. All of it happens in the browser. */

/** Past this, extra pixels cost memory and add nothing you could click on. */
const MAX_SIDE = 4096;

export interface LoadedPhoto { src: string; width: number; height: number }

function decode(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('undecodable image'));
    img.src = src;
  });
}

async function redraw(img: HTMLImageElement, width: number, height: number, mirror: boolean): Promise<string> {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  if (!g) throw new Error('no canvas');
  if (mirror) { g.translate(width, 0); g.scale(-1, 1); }
  g.drawImage(img, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.92));
  if (!blob) throw new Error('could not re-encode');
  return URL.createObjectURL(blob);
}

export async function readPhoto(file: File): Promise<LoadedPhoto> {
  const src = URL.createObjectURL(file);
  const img = await decode(src);
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  if (k === 1) return { src, width: img.naturalWidth, height: img.naturalHeight };
  const width = Math.round(img.naturalWidth * k);
  const height = Math.round(img.naturalHeight * k);
  const small = await redraw(img, width, height, false);
  URL.revokeObjectURL(src);
  return { src: small, width, height };
}

/** A left-right mirrored copy, for bikes photographed facing left. */
export async function mirrorPhoto(src: string, width: number, height: number): Promise<string> {
  return redraw(await decode(src), width, height, true);
}
