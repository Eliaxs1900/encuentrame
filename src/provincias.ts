/**
 * Las provincias de España: el nombre por las dos primeras cifras del código postal (o del código del municipio) y el
 * código por el nombre, también con los de uso corriente («Vizcaya», «La Coruña», «Gerona»…).
 */
import { plegar } from './texto.ts';

/** Provincia por las dos primeras cifras del código postal: «01» Araba/Álava… «52» Melilla. */
export const PROVINCIAS: Readonly<Record<string, string>> = {
  '01': 'Araba/Álava',
  '02': 'Albacete',
  '03': 'Alicante',
  '04': 'Almería',
  '05': 'Ávila',
  '06': 'Badajoz',
  '07': 'Illes Balears',
  '08': 'Barcelona',
  '09': 'Burgos',
  '10': 'Cáceres',
  '11': 'Cádiz',
  '12': 'Castellón',
  '13': 'Ciudad Real',
  '14': 'Córdoba',
  '15': 'A Coruña',
  '16': 'Cuenca',
  '17': 'Girona',
  '18': 'Granada',
  '19': 'Guadalajara',
  '20': 'Gipuzkoa',
  '21': 'Huelva',
  '22': 'Huesca',
  '23': 'Jaén',
  '24': 'León',
  '25': 'Lleida',
  '26': 'La Rioja',
  '27': 'Lugo',
  '28': 'Madrid',
  '29': 'Málaga',
  '30': 'Murcia',
  '31': 'Navarra',
  '32': 'Ourense',
  '33': 'Asturias',
  '34': 'Palencia',
  '35': 'Las Palmas',
  '36': 'Pontevedra',
  '37': 'Salamanca',
  '38': 'Santa Cruz de Tenerife',
  '39': 'Cantabria',
  '40': 'Segovia',
  '41': 'Sevilla',
  '42': 'Soria',
  '43': 'Tarragona',
  '44': 'Teruel',
  '45': 'Toledo',
  '46': 'Valencia',
  '47': 'Valladolid',
  '48': 'Bizkaia',
  '49': 'Zamora',
  '50': 'Zaragoza',
  '51': 'Ceuta',
  '52': 'Melilla',
};

/** Nombres de uso corriente que no son el oficial de `PROVINCIAS`. */
const NOMBRES_DE_USO_CORRIENTE: Readonly<Record<string, string>> = {
  alava: 'Araba/Álava',
  baleares: 'Illes Balears',
  'islas baleares': 'Illes Balears',
  'la coruna': 'A Coruña',
  coruna: 'A Coruña',
  gerona: 'Girona',
  lerida: 'Lleida',
  orense: 'Ourense',
  vizcaya: 'Bizkaia',
  guipuzcoa: 'Gipuzkoa',
  'castellon de la plana': 'Castellón',
  castello: 'Castellón',
  alacant: 'Alicante',
  rioja: 'La Rioja',
  tenerife: 'Santa Cruz de Tenerife',
  'gran canaria': 'Las Palmas',
};

/**
 * Cada forma de escribir una provincia (plegada) con su nombre oficial: el nombre, cada pieza de los bilingües
 * («Araba/Álava») y los de uso corriente. De más larga a más corta: «Santa Cruz de Tenerife» antes que «Tenerife».
 */
const FORMAS_DE_PROVINCIA: readonly (readonly [forma: string, provincia: string])[] = (() => {
  const formas = new Map<string, string>();
  for (const nombre of Object.values(PROVINCIAS)) {
    formas.set(plegar(nombre), nombre);
    for (const pieza of nombre.split('/')) formas.set(plegar(pieza), nombre);
  }
  for (const [forma, nombre] of Object.entries(NOMBRES_DE_USO_CORRIENTE)) formas.set(forma, nombre);
  return [...formas].sort((a, b) => b[0].length - a[0].length);
})();

/** Lo que queda de un texto al separarle la provincia del final, y esa provincia si la había. */
export type TextoSinProvincia = { resto: string; provincia?: string };

/**
 * Si el texto acaba en el nombre de una provincia (oficial o de uso corriente), la separa.
 *
 * @param texto - Lo escrito: «pozuelo de alarcon madrid».
 * @returns Lo de delante y la provincia con su nombre oficial: «pozuelo de alarcon» y «Madrid».
 */
export function separarProvincia(texto: string): TextoSinProvincia {
  const plegado = plegar(texto);
  for (const [forma, provincia] of FORMAS_DE_PROVINCIA) {
    if (plegado === forma) return { resto: '', provincia };
    if (plegado.endsWith(` ${forma}`))
      return { resto: quitarUltimasPalabras(texto, forma.split(' ').length), provincia };
  }
  return { resto: texto.trim() };
}

/** El texto sin sus `cuantas` últimas palabras, ni los signos que se quedan colgando al final. */
function quitarUltimasPalabras(texto: string, cuantas: number): string {
  return texto
    .trim()
    .split(/\s+/)
    .slice(0, -cuantas)
    .join(' ')
    .replace(/[\s,(-]+$/, '');
}

/**
 * El código de una provincia por su nombre, oficial o de uso corriente.
 *
 * @param nombre - El nombre como venga: «La Coruña», «Orense», «madrid».
 * @returns El código de dos cifras («28»), o `undefined` si no es una provincia.
 */
export function codigoDeProvincia(nombre: string): string | undefined {
  const { resto, provincia } = separarProvincia(nombre);
  if (!provincia || resto) return undefined;
  return Object.entries(PROVINCIAS).find(([, oficial]) => oficial === provincia)?.[0];
}

/**
 * El nombre oficial de una provincia escrita de cualquier forma.
 *
 * @param texto - La provincia como venga: «madrid», «Vizcaya».
 * @returns El nombre oficial («Madrid», «Bizkaia»), o `undefined` si no es una provincia.
 */
export function nombreDeProvincia(texto: string): string | undefined {
  const codigo = codigoDeProvincia(texto);
  return codigo ? PROVINCIAS[codigo] : undefined;
}

/**
 * La provincia de un municipio por su código del INE (provincia × 1000 + municipio).
 *
 * @param municipio - El código del municipio: 28079.
 * @returns El nombre oficial de su provincia («Madrid»), o '' si no hay tal provincia.
 */
export const provinciaDelMunicipio = (municipio: number): string =>
  PROVINCIAS[String(numeroDeProvincia(municipio)).padStart(2, '0')] ?? '';

/** El código del INE de un municipio es su provincia × 1000 + su número en ella. */
const MUNICIPIOS_POR_PROVINCIA = 1000;

/**
 * El número de provincia de un municipio por su código del INE.
 *
 * @param municipio - El código del municipio: 28079.
 * @returns El número de su provincia: 28.
 */
export function numeroDeProvincia(municipio: number): number {
  return Math.floor(municipio / MUNICIPIOS_POR_PROVINCIA);
}
