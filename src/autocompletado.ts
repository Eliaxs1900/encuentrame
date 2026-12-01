/**
 * El autocompletado de la calle mientras se escribe: al escribir La → Las → «Las » → «Las H» ya se sabe qué opciones
 * no pueden ser. Cada letra **descarta**: lo que no empieza por lo escrito, fuera.
 *
 * Se compara lo escrito con el nombre **como se dice** («Las Huertas»), no como lo guarda el INE («HUERTAS (LAS)»):
 * - «La» deja «La Paz», «Las Huertas», «Lagar», «Laurel»…;
 * - «Las» quita «La Paz» y «Laurel»; «Las » (con espacio) quita también «Lasarte»;
 * - «Las H» deja «Las Huertas», «Las Hileras»… y quita «Huertas» (sin artículo: es otra calle).
 * Sin mayúsculas ni tildes que importen («LAS H» = «las h» = «Lás h»). El tipo de vía escrito («C/», «Avda.») no
 * descarta (la gente no sabe si es calle o plaza): solo ordena.
 *
 * Hay tres niveles. Se enseñan juntos el 0 y el 1 (primero las del 0); las del 2, solo si no hay ninguna de los otros:
 * 0. el nombre como se dice empieza por lo escrito («las h» → «Las Huertas»);
 * 1. sin artículos ni preposiciones, la clave empieza por lo escrito («huertas» → «Las Huertas»; «puerta sol» →
 *    «Puerta del Sol»), si el artículo escrito no es otro;
 * 2. cada palabra escrita empieza alguna palabra del nombre, en cualquier orden («sol puerta»).
 */
import { separarCalle } from './calle.ts';
import { claseDelTipo } from './diccionario-tipos.ts';
import { articuloDeCalle, claveDeCalle } from './nombres.ts';
import { plegar } from './texto.ts';

/** Una vía, preparada para compararla mientras se escribe. */
export type Candidata = {
  id: number;
  tipo: string;
  /** El nombre oficial («HUERTAS (LAS)»). */
  nombre: string;
  /** Como se dice, en minúsculas y sin tildes: «las huertas», «l'alba». */
  hablado: string;
  /** La clave sin partículas: «huertas». */
  clave: string;
};

/** Una vía tal como sale de la base. */
export type FilaDeVia = { id: number; tipo: string; nombre?: string | null; clave: string };

export type Nivel = 0 | 1 | 2;

/** «HUERTAS (LAS)» → «las huertas»; «ALBA (L')» → «l'alba»; «MAYOR» → «mayor». */
export const nombreHablado = (oficial: string): string => conElArticuloDelante(plegar(oficial));

/** El nombre oficial como se dice, con sus tildes, para enseñarlo: «HUERTAS (LAS)» → «las huertas». */
// La ele geminada que el INE escribe con punto, con su punto volado: «BRUSSEL.LES» → «brussel·les» (la de principio de
// palabra, la asturiana «L.LAMA», se deja).
export const nombreOficialHablado = (oficial: string): string =>
  conElArticuloDelante(oficial.toLowerCase().replace(/\s+/g, ' ').trim()).replace(/(\p{L})l\.l/gu, '$1l·l');

/**
 * Lo que el INE pone entre paréntesis y va delante del nombre: la preposición, sola o con su artículo («(DE)»,
 * «(DE LA)», «(D')», «(DO)», «(DELS)»).
 */
const PREPOSICION_DELANTE =
  /^(?:de|del|dels|d'|da|do|das|dos|en|na|n')(?: (?:la|las|los|les|el|els|lo|l'|a|o|as|os))?$/;

/** El artículo del paréntesis final, delante: «huertas (las)» → «las huertas»; lo demás, tal cual sin paréntesis. */
function conElArticuloDelante(texto: string): string {
  const limpio = texto.replace(/[’`´]/g, "'");
  const conParentesis = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(limpio);
  if (!conParentesis) return limpio;
  const [, cabeza = '', dentro = ''] = conParentesis;
  const entreParentesis = dentro.trim();
  // Lo de dentro del paréntesis es un artículo («(LAS)») o un apellido del sitio («ARTEA (MENDIETA)»).
  const esArticulo =
    articuloDeCalle(`x (${entreParentesis})`) === plegar(entreParentesis) ||
    PREPOSICION_DELANTE.test(plegar(entreParentesis));
  if (!esArticulo) return `${cabeza} ${entreParentesis}`.trim();
  return entreParentesis.endsWith("'") ? `${entreParentesis}${cabeza}` : `${entreParentesis} ${cabeza}`;
}

export function candidata(fila: FilaDeVia): Candidata {
  const nombre = fila.nombre ?? fila.clave;
  return { id: fila.id, tipo: fila.tipo, nombre, hablado: nombreHablado(nombre), clave: fila.clave };
}

/** Lo escrito, listo para comparar: sin tipo de vía ni número, con el espacio del final si lo hay («Las »). */
export type Escrito = {
  hablado: string;
  /** Lo escrito entero, sin quitar el tipo: «Camino R» puede ser «Camino Real» (de tipo calle). */
  entero: string;
  clave: string;
  /** La clave de lo escrito entero, solo si se escribió un tipo (si no, es lo mismo que `clave`). */
  claveEntera: string;
  palabras: string[];
  articulo?: string;
  clase?: string;
};

export function leerEscrito(texto: string): Escrito | null {
  // Solo la calle: lo de antes de la primera coma, sin el número («Las Huertas 10, Madrid» → «Las Huertas»).
  const cabeza = texto.split(',')[0] ?? '';
  const partes = separarCalle(cabeza);
  const espacioFinal = /\s$/.test(cabeza) && !texto.includes(',') && partes.portal === undefined ? ' ' : '';
  const limpiar = (t: string) => plegar(t).replace(/[’`´]/g, "'");
  const hablado = limpiar(partes.nombre) + espacioFinal;
  if (hablado.trim().length === 0) return null;
  const nombreEntero = !partes.tipo
    ? partes.nombre
    : partes.tipoDetras
      ? `${partes.nombre} ${partes.tipo}`
      : `${partes.tipo} ${partes.nombre}`;
  const clave = claveDeCalle(partes.nombre);
  return {
    hablado,
    entero: limpiar(nombreEntero) + espacioFinal,
    clave,
    claveEntera: partes.tipo ? claveDeCalle(nombreEntero) : '',
    palabras: clave.split(' ').filter(Boolean),
    articulo: articuloDeCalle(partes.nombre),
    clase: partes.clase,
  };
}

const empiezaPor = (nombre: string, escrito: string) => nombre.startsWith(escrito) || `${nombre} `.startsWith(escrito);

/** El nivel (0, 1 o 2) en que casa una vía con lo escrito, o `null` si queda descartada. */
export function nivel(escrito: Escrito, via: Candidata): Nivel | null {
  if (empiezaPor(via.hablado, escrito.hablado) || empiezaPor(via.hablado, escrito.entero)) return 0;
  const mismoArticulo = !escrito.articulo || articuloDeCalle(via.nombre) === escrito.articulo;
  const porLaClave = escrito.clave && mismoArticulo && via.clave.startsWith(escrito.clave);
  const porLaClaveEntera = escrito.claveEntera && via.clave.startsWith(escrito.claveEntera);
  if (porLaClave || porLaClaveEntera) return 1;
  if (escrito.palabras.length === 0) return null;
  const palabrasDeLaVia = via.clave.split(' ');
  const cadaPalabraEmpiezaUna = escrito.palabras.every((p) => palabrasDeLaVia.some((v) => v.startsWith(p)));
  return cadaPalabraEmpiezaUna ? 2 : null;
}

/**
 * Las vías que siguen valiendo con lo escrito, de la mejor a la peor: las de los niveles 0 y 1 (las del 2, solo si no
 * hay ninguna); dentro, por nivel, luego las del tipo escrito, las más cortas (la que se está acabando de escribir) y
 * por orden alfabético.
 */
export function filtrarCandidatas(escrito: Escrito, vias: Iterable<Candidata>): Candidata[] {
  const buenas: { via: Candidata; nivel: Nivel }[] = [];
  const sueltas: Candidata[] = [];
  for (const via of vias) {
    const suNivel = nivel(escrito, via);
    if (suNivel === 2) sueltas.push(via);
    else if (suNivel !== null) buenas.push({ via, nivel: suNivel });
  }
  const lista = buenas.length > 0 ? buenas : sueltas.map((via) => ({ via, nivel: 2 as const }));
  const otroTipo = (via: Candidata) => (escrito.clase && claseDelTipo(via.tipo) === escrito.clase ? 0 : 1);
  return lista
    .sort(
      (a, b) =>
        a.nivel - b.nivel ||
        otroTipo(a.via) - otroTipo(b.via) ||
        a.via.hablado.length - b.via.hablado.length ||
        a.via.hablado.localeCompare(b.via.hablado, 'es'),
    )
    .map(({ via }) => via);
}
