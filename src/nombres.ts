/**
 * Los nombres de vía y de población: sus claves para compararlos sin que importen las tildes, las mayúsculas ni las
 * partículas («Calle del Arenal» = «ARENAL», «Carrer de l'Hospital» = «HOSPITAL (DE L')»), y cómo se escriben bien
 * para enseñarlos («calle del arenal» → «Calle del Arenal»). No depende de Node: vale también en el navegador.
 */
import { llevaTildes, plegar } from './texto.ts';

/**
 * Partículas de los nombres de vía en las lenguas de España (normas del IGN, Optimot y Euskaltzaindia): castellano (de,
 * del, la, los…), catalán y valenciano (dels, l', d', les, els, i, en/na: «Carrer d'en Robador»), gallego (do, da, dos,
 * das, a, o, os, as), asturiano (les) y aranés (era, eth, es, des, deth). El euskera no lleva preposiciones: el tipo va
 * detrás («Nagusia kalea»), y eso lo resuelve `separarCalle`.
 */
const PARTICULAS: ReadonlySet<string> = new Set(
  'dels les els na n era eth des deth al de del la las los el y e i da do das dos a o as os en d l'.split(' '),
);

/** ¿Es una partícula (artículo, preposición o conjunción) que no cuenta para comparar? «de», «los», «d'». */
export const esParticula = (palabra: string): boolean => PARTICULAS.has(plegar(palabra).replace(/['’]$/, ''));

/** Abreviaturas que se escriben en los nombres, con su palabra entera. */
const ABREVIATURAS: Readonly<Record<string, string>> = {
  sta: 'santa',
  sto: 'santo',
  sr: 'senor',
  sra: 'senora',
  ntra: 'nuestra',
  ntro: 'nuestro',
  dr: 'doctor',
  gral: 'general',
  pdte: 'presidente',
};

/** Las palabras que cuentan de un nombre, plegadas y sin partículas: «Puerta del Sol» → «puerta», «sol». */
function palabrasQueCuentan(nombre: string): string[] {
  return plegar(nombre)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[’'`´]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(Boolean)
    .map((palabra) => ABREVIATURAS[palabra] ?? palabra)
    .filter((palabra) => !PARTICULAS.has(palabra));
}

/**
 * La clave de un nombre de vía para compararlo: sin tildes, mayúsculas ni partículas.
 *
 * @param nombre - El nombre como venga, escrito o del INE.
 * @returns La clave: «Calle del Arenal» y «ARENAL» dan «arenal»; «Puerta del Sol», «puerta sol».
 */
export const claveDeCalle = (nombre: string): string => palabrasQueCuentan(nombre).join(' ');

/** Artículos con los que empieza el nombre de una población, que no cuentan para compararlo. */
const ARTICULO_DE_POBLACION = /^(a|o|as|os|la|el|los|las|les|l'|l’|es|sa|ses|s'|els|era|eth)\s*(?<=['’]|\s)/;

/**
 * Las claves de una población: plegada y sin el artículo del principio («A Coruña» = «La Coruña» = «coruna»). Con dos
 * nombres separados por barra («Alacant/Alicante»), una por cada uno.
 *
 * @param nombre - La población como venga.
 * @returns Sus claves, una por nombre.
 */
export function clavesDePoblacion(nombre: string): string[] {
  return nombre
    .split('/')
    .map((pieza) =>
      plegar(pieza)
        .replace(ARTICULO_DE_POBLACION, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim(),
    )
    .filter(Boolean);
}

/** Artículos que pueden ir delante del nombre de una vía o detrás, entre paréntesis, como los escribe el INE. */
const ARTICULOS_DE_CALLE: ReadonlySet<string> = new Set(
  "el la los las les els lo a o os as l' es sa ses s' era eth".split(' '),
);

/**
 * El artículo de un nombre de vía, para distinguir «Calle Las Huertas» de «Calle Huertas» cuando las dos existen: el
 * del principio («Las Huertas») o el del paréntesis final del INE («HUERTAS (LAS)»), o `undefined`. «l'Alba» → «l'».
 */
export function articuloDeCalle(nombre: string): string | undefined {
  const plegado = plegar(nombre).replace(/’/g, "'");
  const delParentesis = /\(([^)]+)\)\s*$/.exec(plegado)?.[1]?.trim();
  if (delParentesis && ARTICULOS_DE_CALLE.has(delParentesis)) return delParentesis;
  const delPrincipio = /^(l'|s'|[a-z]+)\s*/.exec(plegado)?.[1];
  const esArticulo = delPrincipio && ARTICULOS_DE_CALLE.has(delPrincipio) && plegado.length > delPrincipio.length + 1;
  return esArticulo ? delPrincipio : undefined;
}

/**
 * Las partículas que van en minúscula dentro de un nombre, de calle o de municipio, en todas las lenguas: «Puerta del
 * Sol», «Rúa da Fonte», «Carrer de Pi i Margall», «Sant Vicenç dels Horts», «Santa Eulària des Riu».
 */
const PARTICULAS_EN_MINUSCULA: ReadonlySet<string> = new Set(
  'de del la las los el y e i da do das dos a o en dels les els des es sa ses na'.split(' '),
);

/**
 * Artículos que, al principio del nombre, son parte de él y van con mayúscula: «Las Huertas», «O Castro», «Les Corts»,
 * «Sa Pobla».
 */
const ARTICULOS_CON_MAYUSCULA: ReadonlySet<string> = new Set('la las los el a o as os les els es sa ses'.split(' '));

/** Un número romano de dos o más letras (hasta el XXXIX): «Carlos III», «Juan XXIII», «Siglo XX». */
const NUMERO_ROMANO = /^(?=[ivx]{2,}$)x{0,3}(ix|iv|v?i{0,3})$/;

/** En minúsculas, con mayúscula al principio y detrás de guion, apóstrofo, barra o paréntesis: «PASSEIG» → «Passeig». */
export const conMayusculaInicial = (palabra: string): string =>
  palabra
    .toLowerCase()
    .replace(/(^|[-'’/(])(\p{Ll})/gu, (_, antes: string, letra: string) => antes + letra.toUpperCase());

/** De MAYÚSCULAS a nombre: «PUERTA DEL SOL» → «Puerta del Sol». */
export function enMayusculasIniciales(texto: string): string {
  return texto
    .toLowerCase()
    .split(' ')
    .map((palabra, i) =>
      i > 0 && PARTICULAS_EN_MINUSCULA.has(palabra) ? palabra : palabra.charAt(0).toUpperCase() + palabra.slice(1),
    )
    .join(' ');
}

/**
 * El nombre de la vía bien escrito, a partir de lo que escribió la persona (que trae las tildes que el INE pierde a
 * menudo, como en «GRACIA»):
 * - en minúsculas o en mayúsculas → cada palabra con mayúscula y las partículas en minúscula: «puerta del sol» →
 *   «Puerta del Sol»; «del arenal» (detrás del tipo) → «del Arenal»;
 * - con mayúsculas puestas a propósito en alguna palabra que no es la primera → tal cual: «Paseo de La Castellana».
 * El artículo del principio es parte del nombre («Las Huertas»); la preposición, no («de la Castellana»).
 *
 * @param nombre - El nombre de la vía, sin el tipo.
 * @returns El nombre bien escrito, con los números romanos, las siglas y la ele geminada en su forma.
 */
export function nombreBienEscrito(nombre: string): string {
  const siglas = new Set<string>();
  const conSignos = nombre
    // La ele geminada con su punto volado («Brussel.les» → «Brussel·les»; la de principio de palabra, asturiana, no).
    .replace(/(\p{L})(l)\.(l)(?=\p{L})/giu, '$1$2·$3')
    // Las siglas, en mayúsculas y sin puntos, como las escribe la RAE («o.n.c.e.» → «ONCE»).
    .replace(/(?<![\p{L}\p{N}])(?:\p{L}\.){2,}/gu, (conPuntos) => {
      const sigla = conPuntos.replaceAll('.', '').toUpperCase();
      siglas.add(sigla);
      return sigla;
    })
    // El apóstrofo, uno solo («L´Hospitalet», «d`Aro»).
    .replace(/(\p{L})[’´`](?=\p{L})/gu, "$1'");
  const palabras = conSignos.trim().split(/\s+/).filter(Boolean);
  // Las siglas recién escritas en mayúsculas no son mayúsculas puestas a propósito («plaza de la o.n.c.e.»).
  const sinSiglas = palabras.filter((palabra) => !siglas.has(palabra));
  if (tieneMayusculasAProposito(sinSiglas.join(' '), sinSiglas)) return palabras.join(' ');
  const todoEnMayusculas = conSignos === conSignos.toUpperCase();
  const comoSigla = (palabra: string) =>
    siglas.has(palabra) ||
    (!todoEnMayusculas && palabra.length > 1 && palabra === palabra.toUpperCase() && /^\p{Lu}+$/u.test(palabra));
  return palabras
    .map((palabra, posicion) =>
      comoSigla(palabra) ? palabra : escribirPalabra(palabra, posicion, posicion === palabras.length - 1),
    )
    .join(' ');
}

/** Mezcla mayúsculas y minúsculas, y alguna palabra que no es la primera empieza con mayúscula. */
function tieneMayusculasAProposito(nombre: string, palabras: string[]): boolean {
  const mezclado = nombre !== nombre.toUpperCase() && nombre !== nombre.toLowerCase();
  return mezclado && palabras.slice(1).some((palabra) => /^\p{Lu}/u.test(palabra));
}

/**
 * Una palabra de un nombre, bien escrita: las partículas en minúscula, salvo el artículo del principio; los números
 * romanos en mayúsculas («Carlos III»; la «i» sola, solo al final: «Carlos I», pero «Pi i Margall»); y el artículo o la
 * preposición con apóstrofo, en minúscula («de l'Onze», «Lliçà d'Amunt», «d'en Robador») menos el artículo del
 * principio («L'Hospitalet», «S'Arenal»).
 */
function escribirPalabra(palabra: string, posicion: number, esLaUltima: boolean): string {
  const minuscula = palabra.toLowerCase();
  if (posicion > 0 && (NUMERO_ROMANO.test(minuscula) || (minuscula === 'i' && esLaUltima)))
    return palabra.toUpperCase();
  const apostrofada = /^([dlns]['’])(\p{L}.*)$/u.exec(minuscula);
  if (apostrofada) {
    const [, delante = '', detras = ''] = apostrofada;
    const cabeza = posicion === 0 && /^[ls]/.test(delante) ? delante.toUpperCase() : delante;
    return cabeza + (PARTICULAS_EN_MINUSCULA.has(detras) ? detras : conMayusculaInicial(detras));
  }
  if (posicion === 0) {
    const preposicion = PARTICULAS_EN_MINUSCULA.has(minuscula) && !ARTICULOS_CON_MAYUSCULA.has(minuscula);
    return preposicion ? minuscula : conMayusculaInicial(palabra);
  }
  return PARTICULAS_EN_MINUSCULA.has(minuscula) ? minuscula : conMayusculaInicial(palabra);
}

/**
 * Las tildes del nombre oficial en lo que se escribió sin ellas: «carrer de provenca» + «PROVENÇA» → «carrer de
 * provença». Las palabras escritas con tilde se respetan, y cada una conserva sus mayúsculas.
 */
export function conTildesDe(escrito: string, oficial: string): string {
  const conTilde = new Map<string, string>();
  for (const palabra of oficial.toLowerCase().split(/[^\p{L}]+/u)) if (palabra) conTilde.set(plegar(palabra), palabra);
  // La ele geminada del oficial también («brusselles» + «BRUSSEL.LES» → «brussel·les»).
  for (const palabra of oficial.toLowerCase().match(/\p{L}+l[.·]l\p{L}+/gu) ?? [])
    conTilde.set(plegar(palabra), palabra.replace(/l[.·]l/, 'l·l'));
  return escrito.replace(/\p{L}+/gu, (palabra) => {
    if (llevaTildes(palabra)) return palabra;
    const oficialDeLaPalabra = conTilde.get(plegar(palabra));
    if (!oficialDeLaPalabra || oficialDeLaPalabra === palabra.toLowerCase()) return palabra;
    if (oficialDeLaPalabra.length !== palabra.length) return oficialDeLaPalabra;
    return conLasMayusculasDe(oficialDeLaPalabra, palabra);
  });
}

/** `palabra` con las mayúsculas en las mismas posiciones que `modelo`. */
function conLasMayusculasDe(palabra: string, modelo: string): string {
  return [...palabra]
    .map((letra, i) => (modelo[i] && modelo[i] !== modelo[i].toLowerCase() ? letra.toUpperCase() : letra))
    .join('');
}

/** Las piezas de una calle para escribirla. */
export type CalleParaEscribir = { tipo?: string; nombre: string; numero?: string; sinNumero?: boolean; resto?: string };

/**
 * La calle escrita como se pone en una dirección postal.
 *
 * @param calle - El tipo, el nombre, el número (o «sin número») y lo de detrás, ya bien escritos.
 * @returns «Calle del Arenal, 5, 2ºB».
 */
export function escribirCalle({ tipo, nombre, numero, sinNumero, resto }: CalleParaEscribir): string {
  const cabeza = [tipo, nombre].filter(Boolean).join(' ');
  const numeroEscrito = numero ?? (sinNumero ? 's/n' : '');
  return [cabeza, numeroEscrito, resto].filter(Boolean).join(', ');
}

/** Artículo que el INE pone entre paréntesis detrás del nombre de un municipio o un lugar: «CORUÑA (A)». */
const ARTICULO_DEL_INE = /^(.*?)\s*\((EL|LA|LOS|LAS|LES|A|O|OS|AS|L'|ELS|ES|SA|SES|S'|ERA|ETH)\)$/i;

/**
 * El nombre de un municipio o un lugar como se escribe, a partir del del INE: «CORUÑA (A)» → «A Coruña»;
 * «CASTELLÓ DE LA PLANA/CASTELLÓN DE LA PLANA» → «Castelló de la Plana/Castellón de la Plana». Lo de entre paréntesis
 * que no es un artículo se queda donde está: «ARAVACA (SAN ANTONIO)» → «Aravaca (San Antonio)».
 *
 * @param delINE - El nombre como lo trae el INE.
 * @returns El nombre como se escribe.
 */
export function nombreDeMunicipio(delINE: string): string {
  return delINE.trim().split('/').map(escribirPiezaDeMunicipio).join('/');
}

function escribirPiezaDeMunicipio(pieza: string): string {
  const articulo = ARTICULO_DEL_INE.exec(pieza.trim());
  const delante = articulo?.[2];
  const nombre = articulo && delante ? `${delante}${delante.endsWith("'") ? '' : ' '}${articulo[1]}` : pieza.trim();
  const palabras = nombre.toLowerCase().split(' ');
  return palabras.map((palabra, i) => escribirPalabra(palabra, i, i === palabras.length - 1)).join(' ');
}

/**
 * La clave de un lugar (entidad o núcleo de población) para buscarlo: sin tildes, sin el artículo y sin lo de entre
 * paréntesis que no sea artículo.
 *
 * @param delINE - El nombre como lo trae el INE.
 * @returns La clave: «ARAVACA (SAN ANTONIO)» → «aravaca»; «ESCORIAL (EL)» → «escorial».
 */
export const claveDeLugar = (delINE: string): string =>
  (clavesDePoblacion(nombreDeMunicipio(delINE).replace(/\s*\([^)]*\)/g, ''))[0] ?? '').trim();
