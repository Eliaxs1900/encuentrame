/**
 * Lo que se parecen dos claves (de calle o de población), de 0 a 1, para las erratas: por cómo suenan, por sus
 * trigramas y, en nombres cortos, por la distancia de edición. Solo para ofrecer parecidas: nunca para casar.
 */

/** Por encima de esto, ya no es una errata: se mira contra miles de nombres y es lo que cuesta. */
const LARGO_MAXIMO_PARA_EDICION = 30;
/** Cuántas formas se guardan antes de empezar de cero: las de los municipios y las calles que se van mirando. */
const FORMAS_GUARDADAS = 300_000;

/**
 * Cómo suena, para comparar erratas y lenguas: x/j/g suave («Xàtiva» ~ «Játiva»), v/b, h muda, ll/y, z/ce/ci, qu/k/c
 * dura, ñ/ny/nh, y sin letras dobles.
 */
export function comoSuena(clave: string): string {
  return clave
    .replace(/h/g, '')
    .replace(/ll/g, 'y')
    .replace(/ny|nh/g, 'n')
    .replace(/x/g, 'j')
    .replace(/g([ei])/g, 'j$1')
    .replace(/v/g, 'b')
    .replace(/z/g, 's')
    .replace(/c([ei])/g, 's$1')
    .replace(/qu|k/g, 'c')
    .replace(/(.)\1/g, '$1');
}

/** Los trigramas de una clave, con sus bordes: «_ar», «are», «ren», «ena», «nal», «al_». */
function trigramas(clave: string): Set<string> {
  const conBordes = `_${clave.replace(/ /g, '_')}_`;
  const trozos = new Set<string>();
  for (let i = 0; i + 3 <= conBordes.length; i++) trozos.add(conBordes.slice(i, i + 3));
  return trozos;
}

/** Lo que hace falta de una clave para compararla deprisa (se calcula una vez y se guarda). */
type Forma = { sonido: string; trigramas: Set<string>; palabras: string[] };
const formas = new Map<string, Forma>();

function formaDe(clave: string): Forma {
  const guardada = formas.get(clave);
  if (guardada) return guardada;
  const sonido = comoSuena(clave);
  const forma = { sonido, trigramas: trigramas(sonido), palabras: sonido.split(' ') };
  if (formas.size > FORMAS_GUARDADAS) formas.clear();
  formas.set(clave, forma);
  return forma;
}

/**
 * De 0 a 1: el coeficiente de Dice de los trigramas de cómo suenan; 0,9 o más si cada palabra escrita empieza una
 * palabra de la otra («francisco san» ~ «gran via san francisco»); y, entre nombres cortos de largo parecido, la
 * distancia de edición («getfe» ~ «getafe»), si da más.
 */
export function parecido(escrita: string, otra: string): number {
  const a = formaDe(escrita);
  const b = formaDe(otra);
  if (!a.sonido || !b.sonido) return 0;
  const dice = coeficienteDeDice(a.trigramas, b.trigramas);
  // Cada palabra escrita empieza una palabra de la otra: casi seguro; entre varias así, la más parecida entera primero.
  if (a.palabras.every((p) => p.length >= 3 && b.palabras.some((o) => o.startsWith(p)))) return 0.9 + 0.1 * dice;
  const masLarga = Math.max(a.sonido.length, b.sonido.length);
  const merecePorEdicion =
    a.sonido.length >= 4 &&
    masLarga <= LARGO_MAXIMO_PARA_EDICION &&
    Math.abs(a.sonido.length - b.sonido.length) <= 2 &&
    dice >= 0.2;
  if (!merecePorEdicion) return dice;
  return Math.max(dice, 1 - distanciaDeEdicion(a.sonido, b.sonido) / masLarga);
}

function coeficienteDeDice(a: Set<string>, b: Set<string>): number {
  let comunes = 0;
  for (const trozo of a) if (b.has(trozo)) comunes++;
  return (2 * comunes) / (a.size + b.size);
}

/** Distancia de edición con trasposiciones (OSA): «getfe» → «getafe», 1; «lgeanes» → «leganes», 1. */
export function distanciaDeEdicion(a: string, b: string): number {
  const filas = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  const celda = (i: number, j: number) => filas[i]?.[j] ?? 0;
  for (let j = 1; j <= b.length; j++) (filas[0] as number[])[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const fila = filas[i] as number[];
    for (let j = 1; j <= b.length; j++) {
      const coste = a[i - 1] === b[j - 1] ? 0 : 1;
      fila[j] = Math.min(celda(i - 1, j) + 1, celda(i, j - 1) + 1, celda(i - 1, j - 1) + coste);
      const traspuestas = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      if (traspuestas) fila[j] = Math.min(celda(i, j), celda(i - 2, j - 2) + 1);
    }
  }
  return celda(a.length, b.length);
}
