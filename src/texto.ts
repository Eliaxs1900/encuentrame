/**
 * Utilidades de texto que usan los demás módulos. No dependen de Node: funcionan también en el navegador.
 */

/** Las marcas de las tildes, una vez separadas de su letra (`normalize('NFD')`). */
const MARCAS_DE_TILDE = /[̀-ͯ]/g;

/** Sin tildes, en minúsculas y con los espacios justos: «Passeig  de Gràcia» → «passeig de gracia». */
export const plegar = (texto: string): string =>
  texto.normalize('NFD').replace(MARCAS_DE_TILDE, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** ¿Lleva alguna tilde? */
export const llevaTildes = (texto: string): boolean => /[̀-ͯ]/.test(texto.normalize('NFD'));

/** Para meter un texto tal cual dentro de una expresión regular. */
export const escaparRegex = (texto: string): string => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Cuántas letras tiene (sin cifras ni signos). */
export const contarLetras = (texto: string): number => texto.replace(/[^\p{L}]/gu, '').length;

/** Cuántas letras y cifras tiene (sin signos ni espacios). */
export const contarLetrasYCifras = (texto: string): number => texto.replace(/[^\p{L}\p{N}]/gu, '').length;

/** Un código postal con sus cinco cifras: 8001 → «08001». */
export const codigoPostalConCeros = (codigo: number): string => String(codigo).padStart(5, '0');

/** ¿Es un código postal de cinco cifras escrito tal cual («28013»)? */
export const esCincoCifras = (texto: string): boolean => /^\d{5}$/.test(texto);
