/**
 * Utilidades de texto que usan los demás módulos. No dependen de Node: funcionan también en el navegador.
 */

/** Las marcas de las tildes, una vez separadas de su letra (`normalize('NFD')`). */
const MARCAS_DE_TILDE = /[̀-ͯ]/g;

/**
 * Para comparar: sin tildes, en minúsculas y con los espacios justos («Passeig  de Gràcia» → «passeig de gracia»).
 * Además:
 * - la ele geminada catalana y la asturiana, como sea que se escriba, es «ll» («Brussel·les», «BRUSSEL.LES» del INE,
 *   «brusselles»; «L.LAMA»); el guion no, que separa («Vall-llobrega»);
 * - las siglas, sin puntos (la RAE las escribe así: «O.N.C.E.» es «ONCE»).
 */
export const plegar = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(MARCAS_DE_TILDE, '')
    .toLowerCase()
    .replace(/l[.·•‧]l|ŀl/g, 'll')
    .replace(/(?<![\p{L}\p{N}])(?:\p{L}\.){2,}/gu, (sigla) => sigla.replaceAll('.', ''))
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Lo escrito, con los signos de cada cosa en su forma, antes de trocearlo:
 * - el apóstrofo, como se haya escrito (’ ´ `: en el teclado español la tilde suelta sale a menudo por él), «'»:
 *   «L´Hospitalet» es «L'Hospitalet»;
 * - el punto volado catalán (·, •, ‧, «ŀl»), como el INE lo escribe a menudo, «l.l»: si no, el troceado parte la
 *   palabra («Brussel·les» → «Brussel» «les»). La coma sigue separando.
 */
export function conLosSignosEnSuForma(texto: string): string {
  return texto
    .replace(/(\p{L})[’´`](?=\p{L})/gu, "$1'")
    .replace(/l[·•‧]l/gi, (geminada) => `${geminada[0]}.${geminada[2]}`)
    .replace(/ŀl/g, 'l.l')
    .replace(/Ŀl|ĿL/g, (geminada) => `L.${geminada[1]}`);
}

/** ¿Lleva punto, barra o «º»? Entonces es una abreviatura y no puede ser parte del nombre: «Avda.», «C/», «Pº». */
export const llevaMarcaDeAbreviatura = (texto: string): boolean => /[./\\º]/.test(texto);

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

/**
 * Una palabra de piso, puerta, escalera… («2º», «2ºB», «bajo», «izq.», «pta», «esc», «local») o una letra. Entera:
 * «escalona» o «derio» no son «esc» ni «der». La comparten `separarCalle` (calle.ts) y el troceado de lo escrito (trocear.ts).
 */
export const PALABRA_DE_PISO =
  /^(\d+\s*[ºª°o]\S*|bajo|bj\.?|entlo\.?|entresuelo|[áa]tico|piso|planta|pl\.|puerta|pta\.?|esc\.?|escalera|izq(da)?\.?|izquierda|izda\.?|dcha\.?|derecha|der\.?|drcha\.?|local|bis|portal|bloque|blq\.?|[a-z])$/i;
