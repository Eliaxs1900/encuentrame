/**
 * El diccionario de tipos de vía: «CALLE», «Calle», «calle», «C.», «C/», «C\\» y «c» son lo mismo, y también sus
 * nombres en las otras lenguas («CARRER», «KALEA», «RÚA»…). Se compara en minúsculas, sin tildes y sin el punto ni la
 * barra del final.
 *
 * - La base es la relación oficial del INE (`tipos-via.ts`, generada de TiposVia.csv): cada código con sus sinónimos
 *   en castellano, catalán, gallego, euskera y asturiano.
 * - Encima, lo que el INE no enlaza y es lo mismo (`MISMA_CLASE`: «PRAZA» es plaza; «ESTRADA», carretera) y las
 *   abreviaturas que se escriben a mano y el INE no tiene (`ABREVIATURAS_A_MANO`: «Pza.», «Pº», «Cl.», «Ctra.»…).
 */
import { conMayusculaInicial, enMayusculasIniciales } from './nombres.ts';
import { escaparRegex, plegar } from './texto.ts';
import { CLASES_TIPO_VIA } from './tipos-via.ts';

/** Formas que el INE pone en otra clase o no trae, y son de esta: la clase entera de cada forma pasa a esta. */
const MISMA_CLASE: Readonly<Record<string, readonly string[]>> = {
  calle: ['carrero', 'carrera', 'call', 'calli', 'karrera', 'carrua'],
  plaza: ['praza', 'placeta', 'plazuela', 'plazoleta', 'plazatxoa', 'pracina', 'placina', 'replaceta'],
  carretera: ['estrada', 'carretil', 'carreterin'],
  camino: ['camino hondo', 'camino nuevo', 'camino viejo', 'bide', 'carril'],
  avenida: ['gran via', 'rambla', 'bulevar'],
  callejon: ['calleja', 'callejo', 'callejuela', 'callizo', 'caleya', 'caleyon', 'calella'],
  urbanizacion: ['residencial'],
};

/** Abreviaturas que se escriben a mano y el INE no tiene. */
// Solo las que el INE no trae: una forma que ya está en `CLASES_TIPO_VIA` se queda con su clase (`ponerSiFalta`). Por
// eso no están «cal», «pas», «cra» ni «bda»: son de otros tipos del INE (calella, pas, carrera y bajada).
const ABREVIATURAS_A_MANO: Readonly<Record<string, readonly string[]>> = {
  calle: ['cl', 'cll', 'cr', 'r', 'k', 'kl'],
  avenida: ['avd', 'avnda', 'etorb'],
  plaza: ['pza', 'plza', 'pç', 'pr'],
  paseo: ['pº', 'p.º', 'po', 'ps', 'pso', 'pseo'],
  camino: ['cno', 'cam', 'cmo'],
  carretera: ['crta'],
  travesia: ['tr', 'trv'],
  pasaje: ['pje', 'psje'],
  urbanizacion: ['urbz'],
  barrio: ['bº', 'bo', 'bª'],
  ronda: ['rda'],
  callejon: ['cjon'],
  lugar: ['lg', 'lugr'],
  poligono: ['pol', 'pgno', 'poligono industrial', 'pi'],
  cuesta: ['cta'],
  parque: ['pq', 'prq'],
  // «DISEM» es un código del INE sin descripción en TiposVia.csv.
  disem: ['diseminado', 'diseminados', 'dsdo'],
};

/** Cada forma escrita, plegada, con su clase: las del INE, unidas con `MISMA_CLASE` y con `ABREVIATURAS_A_MANO`. */
const CLASE_DE_CADA_FORMA: ReadonlyMap<string, string> = (() => {
  const clases = new Map<string, string>();
  for (const [clase, formas] of Object.entries(CLASES_TIPO_VIA))
    for (const forma of formas) ponerSiFalta(clases, forma, clase);
  for (const [destino, formas] of Object.entries(MISMA_CLASE)) unirEnLaClase(clases, destino, formas);
  for (const [destino, formas] of Object.entries(ABREVIATURAS_A_MANO)) {
    const clase = clases.get(destino) ?? destino;
    for (const forma of formas) ponerSiFalta(clases, forma, clase);
  }
  return clases;
})();

function ponerSiFalta(clases: Map<string, string>, forma: string, clase: string): void {
  if (!clases.has(forma)) clases.set(forma, clase);
}

/** Las formas pasan a la clase de `destino`; si una ya era de otra clase, esa clase entera pasa también. */
function unirEnLaClase(clases: Map<string, string>, destino: string, formas: readonly string[]): void {
  const clase = clases.get(destino) ?? destino;
  for (const forma of formas) {
    const anterior = clases.get(forma);
    if (!anterior || anterior === clase) {
      clases.set(forma, clase);
      continue;
    }
    for (const [otraForma, suClase] of clases) if (suClase === anterior) clases.set(otraForma, clase);
  }
}

/** La forma de un tipo para buscarla en el diccionario: «C/», «C\\», «c.», «Calle», «CALLE» → «c», «c», «c», «calle». */
export const formaDelTipo = (tipo: string): string =>
  plegar(tipo)
    .replace(/[./\\\s]+$/g, '')
    .replace(/\s+/g, ' ');

/** La clase de un tipo de vía, escrito o del callejero («Avda.» → «avenida»), o el propio tipo si no se conoce. */
export function claseDelTipo(tipo: string): string {
  const forma = formaDelTipo(tipo);
  return CLASE_DE_CADA_FORMA.get(forma) ?? forma;
}

/** ¿Es un tipo de vía conocido? */
export const esTipoDeVia = (palabra: string): boolean => CLASE_DE_CADA_FORMA.has(formaDelTipo(palabra));

/** Una forma sin tildes que acepta también sus tildes al escribirla: «rúa», «travesía», «plaça», «camí», «camiño». */
const aceptandoTildes = (forma: string): string =>
  escaparRegex(forma)
    .replace(/a/g, '[aáàâ]')
    .replace(/e/g, '[eéèê]')
    .replace(/i/g, '[iíìï]')
    .replace(/o/g, '[oóòô]')
    .replace(/u/g, '[uúùü]')
    .replace(/n/g, '[nñ]')
    .replace(/c/g, '[cç]');

/**
 * Un tipo de vía del diccionario al principio, seguido de punto, barra («/» o «\\») o espacio: «C/ Mayor», «C\\ Mayor»,
 * «C. Mayor», «Avda. de…», «Rúa Nova», «KALEA …». Las formas más largas primero, para que «camino viejo» gane a
 * «camino». Con las formas que piden marca (`TIPOS_QUE_PIDEN_MARCA`), quien la usa mira si llevaban punto o barra.
 */
export const TIPO_DELANTE = new RegExp(
  `^(${[...CLASE_DE_CADA_FORMA.keys()]
    .sort((a, b) => b.length - a.length)
    .map(aceptandoTildes)
    .join('|')})(?:\\s*[./\\\\]\\s*|\\s+)(?=\\S)`,
  'iu',
);

/**
 * Formas que, sin punto ni barra detrás, son más bien palabras del nombre («Alto de la Cruz», «Torre Picasso», «Zona
 * Franca»): solo cuentan como tipo con la marca. «c» sola sí vale sin ella: «C Mayor».
 */
export const TIPOS_QUE_PIDEN_MARCA: ReadonlySet<string> = new Set(
  (
    'r k kl pr po ps pq pi bo tr cr cal cam pas pla cta cra pago costa zona port puerto via alto monte torre vega loma ' +
    'campo valle cerro pinar mazo lago illa inda hegi mendia zubi ponte pont puente sector grupo'
  ).split(' '),
);

/** Al final del nombre, el tipo de vía en euskera, que va detrás: «Nagusia kalea», «Gasteiz etorbidea». */
export const TIPO_DETRAS =
  /\s+(kalea|kale|etorbidea|hiribidea|bidea|pasealekua|errepidea|enparantza|plaza|zeharkalea|auzoa|ibilbidea)$/iu;

/** El tipo de vía escrito, con su mayúscula: «c/» → «C/»; «avda.» → «Avda.»; «RÚA» → «Rúa». */
export const tipoConMayuscula = (tipo: string): string =>
  tipo.length <= 2 ? tipo.toUpperCase() : conMayusculaInicial(tipo);

/** Tipos de vía del callejero con su tilde (el INE los da en mayúsculas y sin ella). */
const TIPOS_CON_TILDE: Readonly<Record<string, string>> = {
  // Castellano.
  TRAVESIA: 'Travesía',
  POLIGONO: 'Polígono',
  URBANIZACION: 'Urbanización',
  CALLEJON: 'Callejón',
  CASERIO: 'Caserío',
  CASERIA: 'Casería',
  JARDIN: 'Jardín',
  CARACTER: 'Carácter',
  RINCON: 'Rincón',
  CANTON: 'Cantón',
  AUTOVIA: 'Autovía',
  TRANSITO: 'Tránsito',
  TUNEL: 'Túnel',
  MALECON: 'Malecón',
  GALERIA: 'Galería',
  'ESTACION CERCANIAS': 'Estación Cercanías',
  // El INE escribe «CANADA» sin la eñe en unas pocas (y «CAÑADA» en las demás).
  CANADA: 'Cañada',
  // Catalán (MASIA va sin tilde: «masia»).
  PLACA: 'Plaça',
  CAMI: 'Camí',
  JARDI: 'Jardí',
  URBANITZACIO: 'Urbanització',
  RACO: 'Racó',
  CANTO: 'Cantó',
  ACCES: 'Accés',
  PASSADIS: 'Passadís',
  DEMARCACIO: 'Demarcació',
  CIRCUMVALLACIO: 'Circumval·lació',
  // Gallego.
  RUA: 'Rúa',
  CALEXON: 'Calexón',
  XARDIN: 'Xardín',
  // Asturiano.
  CAMIN: 'Camín',
  CALEYON: 'Caleyón',
  CARRETERIN: 'Carreterín',
  // Errata del INE (TiposVia.csv) y su forma buena.
  PORLONGACION: 'Prolongación',
  PROLONGACION: 'Prolongación',
};

/** El tipo de vía del callejero para enseñarlo: «TRAVESIA» → «Travesía»; «PASSEIG» → «Passeig». */
export const tipoParaMostrar = (tipoDelINE: string): string =>
  TIPOS_CON_TILDE[plegar(tipoDelINE).toUpperCase()] ?? enMayusculasIniciales(tipoDelINE);
