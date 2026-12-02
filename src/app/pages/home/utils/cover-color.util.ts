/**
 * Cálculo del color de una barra de la línea de tiempo a partir de la portada de la lectura.
 *
 * - `extractCoverColor` reduce la portada en un canvas, agrupa los píxeles por tono y se queda con
 *   el grupo más "vivo" (saturado y ni muy oscuro ni muy claro). Si el servidor de la imagen no
 *   permite leer sus píxeles (CORS) o la imagen no carga, devuelve `null`.
 * - `fallbackCoverColor` genera un color estable a partir de un texto (el título) para esos casos.
 */

export interface CoverColor {
  /** Color de fondo de la barra (CSS). */
  background: string;
  /** Color del texto sobre ese fondo (CSS), elegido por contraste. */
  foreground: string;
}

const SAMPLE_WIDTH = 32;
const SAMPLE_HEIGHT = 48;
const HUE_BUCKETS = 24;
const LOAD_TIMEOUT_MS = 8_000;

const DARK_TEXT = '#15110a';
const LIGHT_TEXT = '#f7f2e4';

/** Una promesa por URL: cada portada se analiza una sola vez. */
const cache = new Map<string, Promise<CoverColor | null>>();

interface Hsl {
  h: number; // 0-360
  s: number; // 0-1
  l: number; // 0-1
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rgbToHsl(r: number, g: number, b: number): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { h: 0, s: 0, l };

  const s = delta / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rn) h = ((gn - bn) / delta) % 6;
  else if (max === gn) h = (bn - rn) / delta + 2;
  else h = (rn - gn) / delta + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

function hslToRgb({ h, s, l }: Hsl): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (value: number) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: number, b: number): number {
  const [light, dark] = a > b ? [a, b] : [b, a];
  return (light + 0.05) / (dark + 0.05);
}

/** Color final de la barra: tono tomado de la portada, con saturación y luminosidad acotadas. */
function toBarColor(hsl: Hsl): CoverColor {
  const normalized: Hsl = {
    h: hsl.h,
    // Las portadas casi grises se mantienen grises: no se les inventa un tono.
    s: hsl.s < 0.12 ? hsl.s : clamp(hsl.s, 0.35, 0.8),
    l: clamp(hsl.l, 0.3, 0.6),
  };
  const rgb = hslToRgb(normalized);
  const luminance = relativeLuminance(rgb);
  const darkTextLuminance = relativeLuminance([0x15, 0x11, 0x0a]);
  const lightTextLuminance = relativeLuminance([0xf7, 0xf2, 0xe4]);
  const useDarkText =
    contrast(luminance, darkTextLuminance) >= contrast(luminance, lightTextLuminance);

  return {
    background: `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`,
    foreground: useDarkText ? DARK_TEXT : LIGHT_TEXT,
  };
}

/** Color estable derivado de un texto (se usa cuando no se puede leer la portada). */
export function fallbackCoverColor(seed: string): CoverColor {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return toBarColor({ h: hash % 360, s: 0.45, l: 0.38 });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    // Sin esto el canvas queda "contaminado" y `getImageData` lanza una excepción de seguridad.
    image.crossOrigin = 'anonymous';
    const timer = setTimeout(
      () => reject(new Error('Timeout cargando la portada')),
      LOAD_TIMEOUT_MS,
    );
    image.onload = () => {
      clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      clearTimeout(timer);
      reject(new Error('No se pudo cargar la portada'));
    };
    image.src = url;
  });
}

async function computeCoverColor(url: string): Promise<CoverColor | null> {
  try {
    const image = await loadImage(url);

    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_WIDTH;
    canvas.height = SAMPLE_HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(image, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    const { data } = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);

    const buckets = Array.from({ length: HUE_BUCKETS }, () => ({
      weight: 0,
      r: 0,
      g: 0,
      b: 0,
    }));

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 200) continue; // transparente
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const { h, s, l } = rgbToHsl(r, g, b);
      if (l < 0.1 || l > 0.93) continue; // casi negro o casi blanco: no aportan color

      // Pesa más lo saturado y de luminosidad media; el pequeño término fijo permite que las
      // portadas en escala de grises también tengan un resultado.
      const weight = s * (1 - Math.abs(2 * l - 1)) + 0.02;
      const bucket = buckets[Math.min(HUE_BUCKETS - 1, Math.floor((h / 360) * HUE_BUCKETS))];
      bucket.weight += weight;
      bucket.r += r * weight;
      bucket.g += g * weight;
      bucket.b += b * weight;
    }

    let best = buckets[0];
    for (const bucket of buckets) {
      if (bucket.weight > best.weight) best = bucket;
    }
    if (best.weight <= 0) return null;

    return toBarColor(rgbToHsl(best.r / best.weight, best.g / best.weight, best.b / best.weight));
  } catch {
    // CORS, imagen no decodificable, timeout…
    return null;
  }
}

/** Color dominante de la portada, o `null` si no se ha podido calcular. */
export function extractCoverColor(url: string): Promise<CoverColor | null> {
  let result = cache.get(url);
  if (!result) {
    result = computeCoverColor(url);
    cache.set(url, result);
  }
  return result;
}
