/**
 * Importa el **Callejero del Censo Electoral del INE** (vías y tramos de numeración con su código postal, toda España)
 * a una base SQLite propia: así el callejero se consulta en local y ninguna dirección sale de la máquina.
 *
 *     npx encuentrame importar --salida callejero.db                    # descarga el último (≈ 50 MB), toda España
 *     npx encuentrame importar --salida callejero.db --provincia 28,08  # solo esas provincias
 *     npx encuentrame importar --salida callejero.db --zip caj_esp_072026.zip --tipos TiposVia.csv  # ya descargados
 *
 * Se construye en un fichero aparte y se cambia por el anterior al acabar: quien la abre no ve nunca una base a medias.
 */
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { CREAR_TABLAS, INDEXAR_Y_COMPACTAR, TERMINAR_TABLAS, VERSION_TABLAS } from './esquema.ts';
import { leerTiposDeVia, leerTramo, leerUnidadPoblacional, leerVia, provinciaDeLaLinea } from './ine.ts';
import { claveDeCalle, claveDeLugar, nombreDeMunicipio } from './nombres.ts';
import { ficherosDelZip, lineasDelFichero } from './zip.ts';

const PAGINA_DEL_INE = 'https://www.ine.es/dyngs/DAB/es/index.htm?cid=1390';
const FICHEROS_DEL_INE = 'https://www.ine.es/prodyser/callejero';

/** El zip de toda España ronda los 50 MB: más de 300 MB no es lo que se espera. */
export const TAMANO_MAXIMO_DEL_ZIP = 300 * 1024 * 1024;
const TAMANO_MAXIMO_DE_LOS_TIPOS = 5 * 1024 * 1024;
const TIEMPO_MAXIMO_DE_LA_PAGINA = 30_000;
const TIEMPO_MAXIMO_DE_LA_DESCARGA = 10 * 60_000;
/** Las claves de lugar más cortas no sirven para buscar. */
const LETRAS_MINIMAS_DE_UN_LUGAR = 3;

/** Las líneas de los tres ficheros del INE y los nombres de los tipos de vía. */
export type FuentesDelINE = {
  unidadesPoblacionales: AsyncIterable<string>;
  vias: AsyncIterable<string>;
  tramos: AsyncIterable<string>;
  /** Tipo de vía del INE → su nombre («AVDA» → «AVENIDA»), de TiposVia.csv. */
  tipos: Map<string, string>;
};

/** Qué importar y cómo. */
export type OpcionesDeImportacion = {
  /** La publicación del INE: `072026` es julio de 2026. */
  publicacion: string;
  /** Solo estas provincias (códigos de dos cifras); sin ella, todas. */
  provincias?: Set<string>;
  /** Si salen menos vías, el zip no está entero y no se cambia la base. */
  viasMinimas?: number;
  /** El reloj, para la fecha de importación (para las pruebas). */
  ahora?: () => Date;
};

/** Lo importado: cuántos municipios, vías y tramos, cuánto ocupa la base y cuánto ha tardado. */
export type Informe = { municipios: number; vias: number; tramos: number; bytes: number; milisegundos: number };

/** Lo que dice la base importada de sí misma. */
export type InfoDeLaBase = { publicacion: string; importada: string; provincias: string; version: string };

type Fetcher = typeof fetch;

/**
 * Escribe la base del callejero en `salida`: primero en `salida.tmp` y, si sale entera, la cambia por la que hubiera.
 * Si algo falla a medias, borra el `.tmp` y la base anterior se queda como estaba.
 *
 * @param fuentes - Las líneas de los ficheros del INE (unidades poblacionales, vías y tramos) y los tipos de vía.
 * @param salida - Dónde escribir la base.
 * @param opciones - La publicación, las provincias, las vías mínimas y el reloj.
 * @returns Lo importado.
 */
export async function construirCallejero(
  fuentes: FuentesDelINE,
  salida: string,
  { publicacion, provincias, viasMinimas = 0, ahora = () => new Date() }: OpcionesDeImportacion,
): Promise<Informe> {
  const empezo = performance.now();
  const temporal = `${salida}.tmp`;
  rmSync(temporal, { force: true });
  mkdirSync(dirname(salida), { recursive: true });
  const db = new DatabaseSync(temporal);
  try {
    db.exec(CREAR_TABLAS);
    const interesa = (linea: string) => linea.length > 5 && (!provincias || provincias.has(provinciaDeLaLinea(linea)));
    db.exec('BEGIN');
    const { municipios, lugaresDeCadaUnidad } = await guardarMunicipiosYLugares(
      db,
      fuentes.unidadesPoblacionales,
      interesa,
    );
    const vias = await guardarVias(db, fuentes.vias, fuentes.tipos, interesa);
    const tramos = await guardarTramos(db, fuentes.tramos, lugaresDeCadaUnidad, interesa);
    db.exec(TERMINAR_TABLAS);
    guardarMeta(db, { publicacion, provincias, importada: ahora() });
    db.exec('COMMIT');
    if (municipios === 0 || vias < Math.max(1, viasMinimas) || tramos === 0)
      throw new Error(`El callejero no está entero (${vias} vías): se queda la base anterior`);
    db.exec(INDEXAR_Y_COMPACTAR);
    db.close();
    renameSync(temporal, salida);
    return {
      municipios,
      vias,
      tramos,
      bytes: statSync(salida).size,
      milisegundos: Math.round(performance.now() - empezo),
    };
  } catch (error) {
    if (db.isOpen) db.close();
    rmSync(temporal, { force: true });
    throw error;
  }
}

/** Los municipios y sus lugares (entidades y núcleos). Devuelve cuántos municipios y los lugares de cada unidad. */
async function guardarMunicipiosYLugares(
  db: DatabaseSync,
  lineas: AsyncIterable<string>,
  interesa: (linea: string) => boolean,
): Promise<{ municipios: number; lugaresDeCadaUnidad: Map<string, string[]> }> {
  const municipio = db.prepare('INSERT OR REPLACE INTO municipio (codigo, nombre) VALUES (?, ?)');
  const lugar = db.prepare('INSERT OR IGNORE INTO lugar (clave, municipio, nombre) VALUES (?, ?, ?)');
  const lugaresDeCadaUnidad = new Map<string, string[]>();
  let municipios = 0;
  for await (const linea of lineas) {
    if (!interesa(linea)) continue;
    const unidad = leerUnidadPoblacional(linea);
    if (!unidad.esElMunicipio) {
      const claves = guardarLugares(lugar, unidad.municipio, [unidad.entidad, unidad.nucleo]);
      if (claves.length > 0) lugaresDeCadaUnidad.set(unidad.codigo, claves);
      continue;
    }
    if (!unidad.nombreDelMunicipio) continue;
    municipio.run(unidad.municipio, nombreDeMunicipio(unidad.nombreDelMunicipio));
    municipios++;
  }
  return { municipios, lugaresDeCadaUnidad };
}

/** La entidad y el núcleo de una unidad, como lugares del municipio. Los «*DISEMINADO*» no son lugares. */
function guardarLugares(lugar: StatementSync, municipio: number, nombres: string[]): string[] {
  const claves: string[] = [];
  for (const nombre of nombres) {
    const clave = nombre && !nombre.startsWith('*') ? claveDeLugar(nombre) : '';
    if (clave.length < LETRAS_MINIMAS_DE_UN_LUGAR) continue;
    lugar.run(clave, municipio, nombreDeMunicipio(nombre));
    claves.push(clave);
  }
  return claves;
}

async function guardarVias(
  db: DatabaseSync,
  lineas: AsyncIterable<string>,
  tipos: Map<string, string>,
  interesa: (linea: string) => boolean,
): Promise<number> {
  const insertar = db.prepare('INSERT OR REPLACE INTO via (id, tipo, clave, nombre) VALUES (?, ?, ?, ?)');
  let vias = 0;
  for await (const linea of lineas) {
    if (!interesa(linea)) continue;
    const via = leerVia(linea);
    const clave = claveDeCalle(via.nombre);
    if (!clave) continue;
    insertar.run(via.id, tipos.get(via.codigoDelTipo) ?? via.codigoDelTipo, clave, via.nombre.trim());
    vias++;
  }
  return vias;
}

/** Los tramos, y el código postal de cada lugar por los tramos de su unidad poblacional. Devuelve cuántos tramos. */
async function guardarTramos(
  db: DatabaseSync,
  lineas: AsyncIterable<string>,
  lugaresDeCadaUnidad: Map<string, string[]>,
  interesa: (linea: string) => boolean,
): Promise<number> {
  const tramo = db.prepare('INSERT OR IGNORE INTO tramo (via, paridad, desde, hasta, cp) VALUES (?, ?, ?, ?, ?)');
  const codigoDelLugar = db.prepare('INSERT OR IGNORE INTO lugar_cp (clave, municipio, cp) VALUES (?, ?, ?)');
  let tramos = 0;
  for await (const linea of lineas) {
    if (!interesa(linea)) continue;
    const leido = leerTramo(linea);
    if (!leido.cp) continue;
    for (const clave of lugaresDeCadaUnidad.get(leido.unidad) ?? [])
      codigoDelLugar.run(clave, leido.municipio, leido.cp);
    const { changes } = tramo.run(leido.via, leido.paridad, leido.desde, leido.hasta, leido.cp);
    tramos += Number(changes);
  }
  return tramos;
}

function guardarMeta(
  db: DatabaseSync,
  { publicacion, provincias, importada }: { publicacion: string; provincias?: Set<string>; importada: Date },
): void {
  const meta = db.prepare('INSERT INTO meta (clave, valor) VALUES (?, ?)');
  meta.run('fuente', 'INE, Callejero del Censo Electoral');
  meta.run('version', VERSION_TABLAS);
  meta.run('publicacion', publicacion);
  meta.run('provincias', provincias ? [...provincias].sort().join(',') : 'todas');
  meta.run('importada', importada.toISOString());
}

/**
 * Importa desde el zip del INE: el de toda España o uno con solo algunos municipios, como el de las pruebas.
 *
 * @param zip - El zip del callejero (`caj_esp_MMAAAA.zip`), ya leído.
 * @param salida - Dónde escribir la base.
 * @param opciones - La publicación, las provincias, las vías mínimas y los tipos de vía (`leerTiposDeVia`; sin
 *   ellos, los tipos quedan abreviados).
 * @returns Lo importado.
 */
export function importarZip(
  zip: Buffer,
  salida: string,
  { tipos = new Map(), ...opciones }: OpcionesDeImportacion & { tipos?: Map<string, string> },
): Promise<Informe> {
  const ficheros = ficherosDelZip(zip);
  const lineasDe = (prefijo: string) => {
    const fichero = ficheros.find((f) => (f.nombre.split('/').at(-1) ?? '').startsWith(`${prefijo}.`));
    if (!fichero) throw new Error(`Falta ${prefijo} en el zip`);
    return lineasDelFichero(zip, fichero);
  };
  const fuentes = { unidadesPoblacionales: lineasDe('UP'), vias: lineasDe('VIAS'), tramos: lineasDe('TRAM'), tipos };
  return construirCallejero(fuentes, salida, opciones);
}

/**
 * La última publicación del callejero, mirando la página del INE.
 *
 * @param fetcher - Con qué se descarga (para las pruebas).
 * @returns La publicación: `072026` es julio de 2026.
 */
export async function ultimaPublicacion(fetcher: Fetcher = fetch): Promise<string> {
  const respuesta = await fetcher(PAGINA_DEL_INE, { signal: AbortSignal.timeout(TIEMPO_MAXIMO_DE_LA_PAGINA) });
  if (!respuesta.ok) throw new Error(`La página del INE respondió ${respuesta.status}`);
  const publicacion = /caj_esp_(\d{6})\.zip/.exec(await respuesta.text())?.[1];
  if (!publicacion) throw new Error('No encuentro el callejero en la página del INE');
  return publicacion;
}

/** Descarga con tiempo límite y tamaño máximo (el que diga la cabecera y el que llegue de verdad). */
export async function descargar(
  url: string,
  fetcher: Fetcher = fetch,
  tamanoMaximo = TAMANO_MAXIMO_DEL_ZIP,
): Promise<Buffer> {
  const respuesta = await fetcher(url, { signal: AbortSignal.timeout(TIEMPO_MAXIMO_DE_LA_DESCARGA) });
  if (!respuesta.ok) throw new Error(`${url}: ${respuesta.status}`);
  if (Number(respuesta.headers.get('content-length') ?? 0) > tamanoMaximo) throw new Error(`${url}: demasiado grande`);
  const trozos: Buffer[] = [];
  let tamano = 0;
  for await (const trozo of respuesta.body ?? []) {
    tamano += trozo.length;
    if (tamano > tamanoMaximo) throw new Error(`${url}: demasiado grande`);
    trozos.push(Buffer.from(trozo));
  }
  return Buffer.concat(trozos);
}

/**
 * Descarga el callejero de `publicacion` (y los tipos de vía) del INE y lo importa en `salida`. Solo sale la petición
 * del fichero público.
 *
 * @param salida - Dónde escribir la base.
 * @param opciones - La publicación, las provincias, las vías mínimas, el reloj y con qué se descarga.
 * @returns Lo importado.
 */
export async function descargarEImportar(
  salida: string,
  { fetcher = fetch, ...opciones }: OpcionesDeImportacion & { fetcher?: Fetcher },
): Promise<Informe> {
  const zip = await descargar(`${FICHEROS_DEL_INE}/caj_esp/caj_esp_${opciones.publicacion}.zip`, fetcher);
  return importarZip(zip, salida, { ...opciones, tipos: await tiposDeViaDelINE(fetcher) });
}

/** Los tipos de vía del INE; sin ellos, los tipos quedan abreviados («AVDA»), y sigue valiendo para buscar. */
async function tiposDeViaDelINE(fetcher: Fetcher): Promise<Map<string, string>> {
  try {
    const csv = await descargar(`${FICHEROS_DEL_INE}/TiposVia.csv`, fetcher, TAMANO_MAXIMO_DE_LOS_TIPOS);
    return leerTiposDeVia(csv.toString('latin1'));
  } catch {
    return new Map();
  }
}

/**
 * Lo que dice la base importada de sí misma (tabla `meta`).
 *
 * @param ruta - La base.
 * @returns La publicación, cuándo se importó, qué provincias y la versión de las tablas; o `null` si no hay base.
 */
export function infoDeLaBase(ruta: string): InfoDeLaBase | null {
  if (!existsSync(ruta)) return null;
  try {
    const db = new DatabaseSync(ruta, { readOnly: true });
    try {
      const filas = db.prepare('SELECT clave, valor FROM meta').all() as { clave: string; valor: string }[];
      const meta = Object.fromEntries(filas.map((fila) => [fila.clave, fila.valor]));
      if (!meta.publicacion || !meta.importada) return null;
      return {
        publicacion: meta.publicacion,
        importada: meta.importada,
        provincias: meta.provincias ?? 'todas',
        version: meta.version ?? '?',
      };
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}
