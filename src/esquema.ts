/**
 * Las tablas de la base del callejero (SQLite). Los municipios, las vías y los tramos salen del INE; los lugares
 * (entidades y núcleos de población) y los códigos postales de cada lugar y de cada municipio se calculan al importar.
 */

/**
 * La versión de las tablas. Si la base es de otra, no se abre y la actualización automática la vuelve a importar.
 * 5: las columnas en castellano. 6: las claves con la ele geminada y las siglas sin puntos («Brussel·les», «O.N.C.E.»).
 * 7: los nombres de municipio y de lugar con las partículas catalanas y baleares en minúscula («Lliçà d'Amunt», «Sant
 * Vicenç dels Horts»).
 */
export const VERSION_TABLAS = '7';

/** El código de una vía: municipio × 100000 + vía del INE. Un municipio es así un intervalo de códigos. */
export const VIAS_POR_MUNICIPIO = 100_000;
/** Y una provincia, otro: provincia × 100000000. */
export const VIAS_POR_PROVINCIA = 100_000_000;

/** El municipio de una vía por su código: 2807900539 → 28079. */
export const municipioDeLaVia = (via: number): number => Math.floor(via / VIAS_POR_MUNICIPIO);

export const CREAR_TABLAS = `
  PRAGMA journal_mode = OFF;
  PRAGMA synchronous = OFF;
  -- Lo que dice la base de sí misma: fuente, versión de las tablas, publicación del INE, provincias e importación.
  CREATE TABLE meta (clave TEXT PRIMARY KEY, valor TEXT NOT NULL) WITHOUT ROWID;
  -- Municipio: código del INE (provincia × 1000 + municipio) y su nombre.
  CREATE TABLE municipio (codigo INTEGER PRIMARY KEY, nombre TEXT NOT NULL);
  -- Vía: id = municipio × 100000 + vía del INE; tipo («CALLE», «AVENIDA», «RUA»…); clave para buscarla (sin tildes ni
  -- partículas: «PUERTA DEL SOL» → «puerta sol») y el nombre tal cual lo escribe el INE («HOSPITAL (DE L')»).
  CREATE TABLE via (id INTEGER PRIMARY KEY, tipo TEXT NOT NULL, clave TEXT NOT NULL, nombre TEXT NOT NULL);
  -- Lugar: entidades y núcleos de población de cada municipio («Retamares», en Pozuelo de Alarcón; parroquias y
  -- aldeas de Galicia), con su clave para buscarlos y su nombre.
  CREATE TABLE lugar (clave TEXT NOT NULL, municipio INTEGER NOT NULL, nombre TEXT NOT NULL, PRIMARY KEY (clave, municipio)) WITHOUT ROWID;
  -- Los códigos postales de cada lugar, de los tramos de sus unidades poblacionales (en las aldeas, muchos tramos no
  -- tienen calle: la dirección es el lugar y el número).
  CREATE TABLE lugar_cp (clave TEXT NOT NULL, municipio INTEGER NOT NULL, cp INTEGER NOT NULL, PRIMARY KEY (clave, municipio, cp)) WITHOUT ROWID;
  -- Los lugares de un municipio (para las parecidas), sin recorrer la tabla entera.
  CREATE INDEX lugar_municipio ON lugar (municipio);
  -- Los códigos postales de cada municipio (de sus tramos), para las vías sin tramos (el 16 %): en un municipio con un
  -- solo código postal, ese es el suyo.
  CREATE TABLE municipio_cp (municipio INTEGER NOT NULL, cp INTEGER NOT NULL, PRIMARY KEY (municipio, cp)) WITHOUT ROWID;
  -- Tramo de numeración: impares (1), pares (2) o sin número (0), desde-hasta, y su código postal.
  CREATE TABLE tramo (
    via INTEGER NOT NULL, paridad INTEGER NOT NULL, desde INTEGER NOT NULL, hasta INTEGER NOT NULL, cp INTEGER NOT NULL,
    PRIMARY KEY (via, paridad, desde, hasta, cp)
  ) WITHOUT ROWID;
`;

/** Lo que se hace al terminar de llenar las tablas: los códigos postales de cada municipio. */
export const TERMINAR_TABLAS = `
  INSERT OR IGNORE INTO municipio_cp (municipio, cp) SELECT DISTINCT via / ${VIAS_POR_MUNICIPIO}, cp FROM tramo;
`;
/** Lo último, con la base ya entera: el índice de las claves, las estadísticas para SQLite y compactar. */
export const INDEXAR_Y_COMPACTAR = 'CREATE INDEX via_clave ON via (clave, id); ANALYZE; VACUUM;';
