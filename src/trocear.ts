/**
 * Lo escrito en «Dirección» tal cual («calle del arenal 5 madrid», «c/ del arenal nº5 madrid madrid», «calle del
 * arenal 28013»), troceado para buscarlo en el callejero.
 *
 * Aquí solo se proponen los **cortes posibles**: qué parte puede ser la calle y qué parte el sitio (población,
 * provincia o código postal). Qué es cada trozo de verdad lo decide el callejero: un corte vale si la calle existe en
 * ese sitio.
 */
import { esTipoDeVia } from './diccionario-tipos.ts';
import { esParticula } from './nombres.ts';
import { codigoDeProvincia } from './provincias.ts';
import { PALABRA_DE_PISO, plegar } from './texto.ts';

/** Lo que ya hay en otros campos del formulario: vale de pista si lo escrito no trae sitio. */
export type Pistas = { codigoPostal?: string; poblacion?: string; provincia?: string };

/** Una forma de leer lo escrito: qué es la calle y qué el sitio. */
export type Corte = {
  /** La calle con su número y su piso, como la entiende `separarCalle` («calle del arenal 5, 2ºB»). */
  calle: string;
  /** Lo que podría ser la población: municipio, entidad o núcleo. */
  poblacion?: string;
  /** Lo que podría ser la provincia. */
  provincia?: string;
  /** El código postal escrito, esté donde esté. */
  codigoPostal?: string;
  /** Lo que pierde este corte frente a los normales: el sitio escrito delante de la calle o entre ella y el número. */
  penalizacion?: number;
  /** El sitio va entre la calle y el número («calle del arenal madrid 5»): una lectura forzada, con sus propias reglas. */
  sitioEnMedio?: boolean;
};

/**
 * Lo que pierde un corte con el sitio fuera de su sitio: delante de la calle («Madrid, C/ Mayor 3») o entre la calle y
 * el número («C/ Mayor Madrid 3»). Solo gana si ninguna lectura normal casa.
 */
export const PENALIZACION_SITIO_DELANTE = 20;

/** Código postal de España: de 01000 a 52999. */
const CODIGO_POSTAL = /^(0[1-9]|[1-4]\d|5[0-2])\d{3}$/;
/** El número del portal, con su letra pegada: «10», «10A», «nº10», «n.º 10». */
const NUMERO_DE_PORTAL = /^(?:n[º°o.]*\.?)?(\d{1,4})([a-z])?$/i;
/** «s/n», «s.n.», «sn». */
const SIN_NUMERO = /^(s\/n|s\.n\.?|sn)$/i;
/** Lo que va detrás del número: piso, puerta, escalera… o una letra (la de `separarCalle`). */
const PISO_O_PUERTA = PALABRA_DE_PISO;
/** El piso escrito como ordinal: «2º», «3ª», «2ºB», «1º izq» (el «1º»). */
const PISO_ORDINAL = /^\d+\s*[ºª°]\S*$/;
/** «nº», «núm.», «número» sueltos, que solo anuncian el número. */
const ANUNCIO_DE_NUMERO = /^(n[º°o]\.?|n\.º|núm\.?|num\.?|número|numero)$/i;
/** Palabras de tres letras que no son nombre: «del», «las», «los», «dos», «das». */
const PARTICULAS_DE_TRES_LETRAS: ReadonlySet<string> = new Set(['del', 'las', 'los', 'dos', 'das']);

/** Hasta cuántas palabras del final (o del principio, si va delante) se prueban como sitio. */
const PALABRAS_DE_SITIO = 4;
/** Ídem sin número, que no separa la calle del sitio: se prueban más. */
const PALABRAS_DE_SITIO_SIN_NUMERO = 5;

/**
 * Las palabras de lo escrito: sin comas, guiones sueltos ni «·».
 *
 * @param texto - Lo escrito.
 * @returns Las palabras, con «nº10» y «n.º 10» como el número solo.
 */
export function palabrasDeLaDireccion(texto: string): string[] {
  return texto
    .replace(/[,;·|()]+/g, ' ')
    .replace(/\s[-–—]\s/g, ' ')
    .replace(/\b(n[º°o]|n\.º)\.?\s*(?=\d)/gi, '')
    .split(/\s+/)
    .map((palabra) => palabra.replace(/^[-–—.]+|[-–—]+$/g, ''))
    .filter(Boolean);
}

/**
 * Los cortes posibles de lo escrito. Con número, la calle es lo de antes y el sitio lo de después (saltando el piso);
 * sin número, se prueba con las últimas palabras como sitio. El código postal, esté donde esté, se aparta.
 *
 * @param texto - Lo escrito.
 * @param pistas - Lo que hay en los demás campos: completan el sitio si lo escrito no lo trae.
 * @returns Los cortes, del más probable al menos.
 */
export function cortesPosibles(texto: string, pistas: Pistas = {}): Corte[] {
  // Lo de dentro de un paréntesis puede ser parte del nombre (el INE lo guarda sin él) o el sitio («Madrid
  // (Madrid)»): se prueban las dos lecturas.
  const sinParentesis = texto.replace(/\([^)]*\)/g, ' ');
  if (sinParentesis === texto) return cortesDe(texto, pistas);
  return sinRepetidos([...cortesDe(texto, pistas), ...cortesDe(sinParentesis, pistas)]);
}

function cortesDe(texto: string, pistas: Pistas): Corte[] {
  const escritas = palabrasDeLaDireccion(texto);
  const codigoEscrito = escritas.find((palabra) => CODIGO_POSTAL.test(palabra));
  const palabras = escritas.filter((palabra, i) => palabra !== codigoEscrito && !anunciaElNumero(escritas, i));
  const cortes = new Cortes(pistas, codigoEscrito);
  if (!anadirCortesConNumero(palabras, cortes)) anadirCortesSinNumero(palabras, cortes);
  return cortes.lista;
}

/**
 * «nº» o «número» solo anuncian el número si detrás viene uno y delante hay un nombre; si no, son parte del nombre
 * (en «calle Numero 9», «Numero» es el nombre).
 */
function anunciaElNumero(palabras: string[], posicion: number): boolean {
  const palabra = palabras[posicion] ?? '';
  const numeroDetras = /^\d/.test(palabras[posicion + 1] ?? '');
  const nombreDelante = palabras
    .slice(0, posicion)
    .some((anterior) => /\p{L}{3,}/u.test(anterior) && !esTipoDeVia(anterior));
  return ANUNCIO_DE_NUMERO.test(palabra) && numeroDetras && nombreDelante;
}

/** ¿Tiene nombre de calle, y no solo partículas? Un tipo de vía con un nombre corto también: «c B 9», «calle 613 1». */
function tieneNombre(palabras: string[]): boolean {
  const conLetras = palabras.some(
    (palabra) => /\p{L}{3,}/u.test(palabra) && !PARTICULAS_DE_TRES_LETRAS.has(plegar(palabra)),
  );
  const tipoYNombreCorto =
    palabras.length >= 2 && esTipoDeVia(palabras[0] ?? '') && /[\p{L}\p{N}]/u.test(palabras[1] ?? '');
  return conLetras || tipoYNombreCorto;
}

/** Cada número con nombre de calle delante es un corte: la calle hasta él y el sitio detrás. ¿Había alguno? */
function anadirCortesConNumero(palabras: string[], cortes: Cortes): boolean {
  let hayNumero = false;
  palabras.forEach((palabra, posicion) => {
    const esNumero = NUMERO_DE_PORTAL.test(palabra) || SIN_NUMERO.test(palabra);
    if (posicion === 0 || !esNumero || !tieneNombre(palabras.slice(0, posicion))) return;
    hayNumero = true;
    const { calle, siguiente } = calleHastaElNumero(palabras, posicion);
    for (const sitio of lecturasDelSitio(palabras.slice(siguiente))) cortes.anadir({ calle, ...sitio });
    if (siguiente < palabras.length) return;
    anadirSitioDelante(palabras, posicion, cortes);
    anadirSitioEnMedio(palabras, posicion, cortes);
  });
  return hayNumero;
}

/** La calle hasta el número, con el piso y la puerta que vengan detrás, y dónde empieza el sitio. */
function calleHastaElNumero(palabras: string[], posicion: number): { calle: string; siguiente: number } {
  let siguiente = posicion + 1;
  // Dos portales: «5 y 7» (la «y» no es la letra del portal).
  if (/^y$/i.test(palabras[siguiente] ?? '') && /^\d{1,4}[a-z]?$/i.test(palabras[siguiente + 1] ?? '')) siguiente += 2;
  const finDelNumero = siguiente;
  const piso: string[] = [];
  while (siguiente < palabras.length && PISO_O_PUERTA.test(palabras[siguiente] ?? '')) {
    // «12 a coruña»: la «a» (o la «o», la «e») con más palabras detrás es el artículo del sitio, no una letra.
    if (/^[aoe]$/i.test(palabras[siguiente] ?? '') && siguiente + 1 < palabras.length) break;
    piso.push(palabras[siguiente++] ?? '');
  }
  const cabeza = palabras.slice(0, finDelNumero).join(' ');
  // Una letra sola detrás del número es la del portal («10 A»); lo demás, piso y puerta («10, 2º B»).
  const calle =
    piso.length === 1 && /^[a-z]$/i.test(piso[0] ?? '')
      ? `${cabeza} ${piso[0]}`
      : [cabeza, piso.join(' ')].filter(Boolean).join(', ');
  return { calle, siguiente };
}

/** El sitio delante de la calle, si detrás del número no hay nada: «Pozuelo, calle del arenal 5», «Madrid C/ Mayor 3». */
function anadirSitioDelante(palabras: string[], posicion: number, cortes: Cortes): void {
  for (let k = 1; k <= Math.min(PALABRAS_DE_SITIO, posicion - 1); k++) {
    const nombre = palabras.slice(k, posicion);
    if (!tieneNombre(nombre)) continue;
    const calle = `${nombre.join(' ')} ${palabras[posicion]}`;
    for (const sitio of lecturasDelSitio(palabras.slice(0, k)))
      cortes.anadir({ ...sitio, calle, penalizacion: PENALIZACION_SITIO_DELANTE });
  }
}

/**
 * El sitio entre la calle y el número, si detrás del número no hay nada: «calle del arenal madrid 5», «passeig de
 * gracia barcelona 43». Lo de antes es la calle y las últimas 1 a 4 palabras antes del número, el sitio.
 */
function anadirSitioEnMedio(palabras: string[], posicion: number, cortes: Cortes): void {
  for (let k = 1; k <= Math.min(PALABRAS_DE_SITIO, posicion - 1); k++) {
    const nombre = palabras.slice(0, posicion - k);
    if (!pareceUnaCalleEntera(nombre)) continue;
    const { calle } = calleHastaElNumero([...nombre, ...palabras.slice(posicion)], nombre.length);
    for (const sitio of lecturasDelSitio(palabras.slice(posicion - k, posicion)))
      cortes.anadir({ ...sitio, calle, penalizacion: PENALIZACION_SITIO_DELANTE, sitioEnMedio: true });
  }
}

/**
 * ¿Es lo de delante una calle entera, para dejar el sitio entre ella y el número? Si no, el sitio es el final del
 * nombre de una calle que se llama como un pueblo («Tablas de Daimiel 15», «Rio Guadiana 26»):
 * - un nombre de verdad, sin contar el tipo de vía («avenida de | madrid 3» no es la avenida «de»);
 * - que no acabe en partícula («Tablas de | Daimiel»);
 * - con tipo de vía o, sin él, con dos palabras de nombre al menos («Rio | Guadiana», no).
 */
function pareceUnaCalleEntera(nombre: string[]): boolean {
  const sinTipo = nombre.filter((palabra) => !esTipoDeVia(palabra));
  if (!tieneNombre(sinTipo) || esParticula(nombre.at(-1) ?? '')) return false;
  const conTipo = sinTipo.length < nombre.length;
  return conTipo || sinTipo.filter((palabra) => !esParticula(palabra)).length >= 2;
}

/** ¿Es un número de portal (o «s/n»)? */
const esNumero = (palabra: string): boolean => NUMERO_DE_PORTAL.test(palabra) || SIN_NUMERO.test(palabra);

/**
 * Lo escrito con el piso escrito como ordinal («2ºB», «3ª») detrás del número, si estaba delante: «2ºB calle del
 * arenal 5 madrid» → «calle del arenal 5 2ºB madrid». `null` si no había que moverlo.
 */
export function conLosPisosDetrasDelNumero(texto: string): string | null {
  const palabras = palabrasDeLaDireccion(texto);
  let numero = -1;
  palabras.forEach((palabra, i) => {
    if (esNumero(palabra)) numero = i;
  });
  if (numero === -1) return null;
  const pisos = palabras.slice(0, numero).filter((palabra) => PISO_ORDINAL.test(palabra));
  if (pisos.length === 0) return null;
  const sinPisos = palabras.filter((palabra, i) => i > numero || !PISO_ORDINAL.test(palabra));
  const donde = sinPisos.indexOf(palabras[numero] ?? '') + 1;
  return [...sinPisos.slice(0, donde), ...pisos, ...sinPisos.slice(donde)].join(' ');
}

/**
 * Lo escrito con el número (y su piso) al final, si estaba delante de la calle: «5 calle del arenal madrid» → «calle
 * del arenal madrid 5»; «madrid 5 calle del arenal» → «madrid calle del arenal 5». Con el número al final, las
 * lecturas con el sitio delante o entre la calle y el número lo encuentran. `antes`: lo escrito delante del número
 * (sin el código postal), que ha de ser nada o un sitio: si es parte de un nombre («17 - Cal Ortiz», «calle 8 de
 * marzo»), el número no se mueve. `despues`: lo escrito detrás del número y del piso (sin el código postal); si es
 * un sitio entero, ya estaba en su orden («Ronda 69 Almería» es la calle Ronda de Almería). `conCodigoPostal`: si se
 * ha escrito uno. `null` si no hay número o ya estaba al final.
 */
export function conElNumeroAlFinal(
  texto: string,
): { texto: string; antes: string; despues: string; conCodigoPostal: boolean } | null {
  const escritas = palabrasDeLaDireccion(texto);
  const codigo = escritas.find((palabra) => CODIGO_POSTAL.test(palabra));
  const palabras = escritas.filter((palabra) => !CODIGO_POSTAL.test(palabra));
  const posicion = palabras.findIndex(esNumero);
  if (posicion === -1) return null;
  let fin = posicion + 1;
  while (fin < palabras.length && PISO_O_PUERTA.test(palabras[fin] ?? '') && !/^[aoe]$/i.test(palabras[fin] ?? ''))
    fin++;
  if (fin >= palabras.length) return null;
  const resto = [...palabras.slice(0, posicion), ...palabras.slice(fin)];
  if (!tieneNombre(resto)) return null;
  const reordenado = [...resto, ...palabras.slice(posicion, fin), ...(codigo ? [codigo] : [])].join(' ');
  return {
    texto: reordenado,
    antes: palabras.slice(0, posicion).join(' '),
    despues: palabras.slice(fin).join(' '),
    conCodigoPostal: codigo !== undefined,
  };
}

/** Sin número: las últimas 0 a 5 palabras como sitio. */
function anadirCortesSinNumero(palabras: string[], cortes: Cortes): void {
  for (let k = 0; k <= Math.min(PALABRAS_DE_SITIO_SIN_NUMERO, palabras.length - 1); k++) {
    const calle = palabras.slice(0, palabras.length - k);
    if (!tieneNombre(calle)) continue;
    for (const sitio of lecturasDelSitio(palabras.slice(palabras.length - k)))
      cortes.anadir({ calle: calle.join(' '), ...sitio });
  }
}

type LecturaDelSitio = { poblacion?: string; provincia?: string };

/** Las formas de leer un sitio: provincia sola; población y provincia («pozuelo de alarcon madrid»); población. */
function lecturasDelSitio(palabras: string[]): LecturaDelSitio[] {
  if (palabras.length === 0) return [{}];
  const texto = palabras.join(' ');
  // Un nombre de provincia puede ser también un municipio («Rioja», en Almería; «Jaén»): las dos lecturas.
  if (codigoDeProvincia(texto)) return [{ provincia: texto }, { poblacion: texto }];
  const lecturas: LecturaDelSitio[] = [];
  for (let k = Math.min(PALABRAS_DE_SITIO, palabras.length - 1); k >= 1; k--) {
    const cola = palabras.slice(-k).join(' ');
    if (codigoDeProvincia(cola)) lecturas.push({ poblacion: palabras.slice(0, -k).join(' '), provincia: cola });
  }
  lecturas.push({ poblacion: texto });
  return lecturas;
}

/**
 * Los cortes de un texto, sin repetir, con las pistas de los campos: el código postal vale siempre (si el texto no
 * trae otro: filtra los tramos); la población y la provincia, solo si el texto no trae sitio.
 */
class Cortes {
  readonly lista: Corte[] = [];
  readonly #vistos = new Set<string>();
  readonly #pistas: Pistas;
  readonly #codigoEscrito: string | undefined;
  readonly #codigoPostal: string | undefined;

  constructor(pistas: Pistas, codigoEscrito: string | undefined) {
    this.#pistas = pistas;
    this.#codigoEscrito = codigoEscrito;
    const codigoDeLaPista =
      pistas.codigoPostal && CODIGO_POSTAL.test(pistas.codigoPostal) ? pistas.codigoPostal : undefined;
    this.#codigoPostal = codigoEscrito ?? codigoDeLaPista;
  }

  /** Añade el corte con las pistas, si trae algún sitio y no está ya. */
  anadir(corte: Corte): void {
    const completo = sinVacios(this.#conPistas({ ...corte, codigoPostal: corte.codigoPostal ?? this.#codigoEscrito }));
    if (!completo.poblacion && !completo.provincia && !completo.codigoPostal) return;
    const clave = JSON.stringify(completo);
    if (this.#vistos.has(clave)) return;
    this.#vistos.add(clave);
    this.lista.push(completo);
  }

  #conPistas(corte: Corte): Corte {
    const conCodigo = corte.codigoPostal ? corte : { ...corte, codigoPostal: this.#codigoPostal };
    if (corte.poblacion || corte.provincia || this.#codigoEscrito) return conCodigo;
    return {
      ...conCodigo,
      poblacion: this.#pistas.poblacion || undefined,
      provincia: this.#pistas.provincia || undefined,
    };
  }
}

/** El corte sin las piezas vacías. */
function sinVacios(corte: Corte): Corte {
  return Object.fromEntries(Object.entries(corte).filter(([, valor]) => valor !== undefined)) as Corte;
}

/** Sin repetir (el primero de cada uno). */
function sinRepetidos(cortes: Corte[]): Corte[] {
  const vistos = new Set<string>();
  return cortes.filter((corte) => {
    const clave = JSON.stringify(corte);
    if (vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });
}
