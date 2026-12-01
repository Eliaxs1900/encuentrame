/**
 * La calle de una dirección española, por piezas: tipo de vía («C/», «Rúa», «Avda.»…), nombre, número (con su letra)
 * y lo que va detrás (piso y puerta). No depende de Node: vale también en el navegador.
 */

import { claseDelTipo, formaDelTipo, TIPO_DELANTE, TIPO_DETRAS, TIPOS_QUE_PIDEN_MARCA } from './diccionario-tipos.ts';
import { claveDeCalle } from './nombres.ts';
import { PALABRA_DE_PISO } from './texto.ts';

/** La calle por piezas, como la separa `separarCalle`. */
export type PartesDeCalle = {
  /** El tipo tal y como se escribió («C/», «Avda.», «Rúa»), si se escribió. */
  tipo?: string;
  /** La clase del tipo para comparar: «calle» vale para C/, Calle, Rúa, Carrer, Kalea… */
  clase?: string;
  /** El tipo iba detrás del nombre (en euskera: «Nagusia kalea»). */
  tipoDetras?: boolean;
  /** El nombre de la vía, tal cual («del Arenal»). */
  nombre: string;
  /** El número con su letra, como se escribió («12», «12A», «12 B»). */
  numero?: string;
  /** Solo el número, sin la letra. */
  portal?: number;
  /** La letra del portal: la B de «12 B». */
  letra?: string;
  /** Se escribió «s/n» o «sin número». */
  sinNumero?: boolean;
  /** Lo de detrás del número: piso, puerta, escalera («2ºB», «bajo izq.»). */
  resto?: string;
};

/** El nombre, el número y lo de detrás, sin el tipo de vía. */
type NombreYNumero = Pick<PartesDeCalle, 'nombre' | 'numero' | 'portal' | 'letra' | 'sinNumero' | 'resto'>;

/** «s/n», «s.n.», «sin número» o «sn» al final. */
const SIN_NUMERO = /[\s,]+(?:s\/n|s\.n\.|sin n[úu]mero|sn)\.?\s*$/i;

/** Un número de portal (con «nº» delante si lo lleva) y su letra, seguido de espacio, coma o el final. */
const NUMERO_CANDIDATO = /[\s,]+(?:n[º°o]\.?\s*)?(\d{1,4})(?:\s?([a-z])(?![\p{L}ºª°]))?(?=$|[\s,])/giu;

/** Lo de detrás del número que es el piso: empieza con una palabra de piso, o es otro número con su letra («2 B»). */
const esElPiso = (detras: string): boolean =>
  PALABRA_DE_PISO.test(detras.split(/[\s,]+/)[0] ?? '') || /^\d+[ºª°]?\s*[a-z]?$/i.test(detras);

/** Dos portales: «5 y 7» (la «y» no es la letra del portal; con «e» u «o» puede ser parte del nombre: «Carrer 02 E 3»). */
const OTRO_PORTAL = /^(y)\s+(\d{1,4}[a-z]?)(?![\p{L}\d])\s*,?\s*(.*)$/iu;

/**
 * Separa la calle en sus piezas. El número es el primero que va solo al final o con piso o puerta detrás: «Calle 3 de
 * Mayo 4» → «3 de Mayo» y 4.
 *
 * @param texto - La calle con su número y lo de detrás: «C/ Mayor 3, 2ºB».
 * @returns El tipo, su clase, el nombre, el número y lo de detrás.
 */
export function separarCalle(texto: string): PartesDeCalle {
  const { tipo, clase, resto } = leerTipoDelante(texto.trim().replace(/\s+/g, ' '));
  const nombreYNumero = leerNombreYNumero(resto, tipo !== undefined);
  return conTipoDetras(tipo && clase ? { tipo, clase, ...nombreYNumero } : nombreYNumero);
}

/** El tipo de vía del principio, si lo hay y cuenta como tipo, y lo que queda detrás. */
function leerTipoDelante(texto: string): { tipo?: string; clase?: string; resto: string } {
  const encontrado = TIPO_DELANTE.exec(texto);
  const forma = encontrado?.[1];
  if (!encontrado || !forma) return { resto: texto };
  const conMarca = /[./\\]/.test(encontrado[0].slice(forma.length));
  if (!conMarca && TIPOS_QUE_PIDEN_MARCA.has(formaDelTipo(forma))) return { resto: texto };
  const clase = claseDelTipo(forma);
  // Tal cual se escribió, con su punto o su barra («C/», «Avda.»; la barra invertida pasa a «/»). Con la palabra
  // entera, sin el punto: «Calle.» → «Calle».
  const escrito = encontrado[0].trim().replace(/\\/g, '/');
  const tipo = formaDelTipo(forma) === clase ? escrito.replace(/\.$/, '') : escrito;
  return { tipo, clase, resto: texto.slice(encontrado[0].length) };
}

function leerNombreYNumero(texto: string, conTipo: boolean): NombreYNumero {
  const sinNumero = SIN_NUMERO.exec(texto);
  if (sinNumero) return { nombre: texto.slice(0, sinNumero.index).trim(), sinNumero: true };
  // Cada número candidato, de izquierda a derecha: vale el primero que va al final o con piso o puerta detrás.
  for (const candidato of texto.matchAll(NUMERO_CANDIDATO)) {
    const leido = leerConNumero(texto, candidato, conTipo);
    if (leido) return leido;
  }
  return { nombre: texto.replace(/[\s,]+$/, '') };
}

/** Lo escrito con este número como portal, o `null` si no puede serlo. */
function leerConNumero(texto: string, candidato: RegExpMatchArray, conTipo: boolean): NombreYNumero | null {
  const [escrito, cifras = '', letra] = candidato;
  const inicio = candidato.index ?? 0;
  const nombre = texto.slice(0, inicio).trim();
  const detras = texto
    .slice(inicio + escrito.length)
    .replace(/^[\s,-]+/, '')
    .trim();
  // Sin letras delante no hay nombre, salvo que se haya escrito el tipo: «calle 613 1» es la calle 613, nº 1.
  if (!/\p{L}/u.test(nombre) && !(conTipo && /\d/.test(nombre))) return null;
  const otroPortal = letra && /^y$/i.test(letra) ? OTRO_PORTAL.exec(`${letra} ${detras}`) : null;
  if (otroPortal) {
    const [, y = '', segundo = '', resto = ''] = otroPortal;
    return {
      nombre: nombre.replace(/[\s,]+$/, ''),
      portal: Number(cifras),
      numero: `${cifras} ${y.toLowerCase()} ${segundo}`,
      ...(resto ? { resto } : {}),
    };
  }
  if (detras && !esElPiso(detras)) return null;
  return {
    nombre: nombre.replace(/[\s,]+$/, ''),
    portal: Number(cifras),
    ...(letra ? { letra: letra.toUpperCase() } : {}),
    numero: escrito.replace(/^[\s,]+/, '').replace(/^n[º°o]\.?\s*/i, ''),
    ...(detras ? { resto: detras } : {}),
  };
}

/** El tipo detrás del nombre, en euskera: «Torrondoa kalea» → tipo «kalea», nombre «Torrondoa». */
function conTipoDetras(partes: PartesDeCalle): PartesDeCalle {
  if (partes.tipo) return partes;
  const detras = TIPO_DETRAS.exec(partes.nombre);
  const tipo = detras?.[1];
  if (!detras || !tipo || detras.index === 0) return partes;
  return {
    ...partes,
    tipo,
    clase: claseDelTipo(tipo),
    tipoDetras: true,
    nombre: partes.nombre.slice(0, detras.index).trim(),
  };
}

/**
 * El texto para buscar una calle en el callejero: las palabras que cuentan y el número.
 *
 * @param partes - La calle por piezas (`separarCalle`).
 * @returns La clave del nombre y el portal: «Puerta del Sol, 1» → «puerta sol 1».
 */
export function textoParaBuscar(partes: PartesDeCalle): string {
  return [claveDeCalle(partes.nombre), partes.portal ?? ''].join(' ').trim();
}
