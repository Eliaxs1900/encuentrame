/**
 * Exporta el callejero importado (la base SQLite) a datos compactos para tenerlos en memoria (`navegador.ts`): todo o
 * solo unos municipios, para que quepan en el navegador.
 *
 *     npx encuentrame exportar --base callejero.db --municipios 28079,08019 --salida datos.json
 *
 * Los municipios van siempre todos (son pocos KB y sirven para reconocer la población escrita); las vías, los tramos,
 * los lugares y sus códigos postales, solo los de los municipios pedidos.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DatosDelCallejero } from './buscador/base-en-memoria.ts';
import type { TrozoComun, TrozoDeVias } from './buscador/base-por-trozos.ts';
import { VERSION_TABLAS, VIAS_POR_MUNICIPIO, VIAS_POR_PROVINCIA } from './esquema.ts';

/** Qué exportar con `exportarDatos`. */
export type OpcionesDeExportacion = {
  /** Los códigos de municipio (provincia y municipio: 28079 es Madrid). Sin ellos, todos. */
  municipios?: number[];
};

type Fila = Record<string, string | number>;

/** La publicación del INE de la base, si es de la versión de las tablas de esta librería. */
function publicacionDe(db: DatabaseSync): string {
  const meta = Object.fromEntries(
    (db.prepare('SELECT clave, valor FROM meta').all() as { clave: string; valor: string }[]).map((f) => [
      f.clave,
      f.valor,
    ]),
  );
  if (meta.version !== VERSION_TABLAS)
    throw new Error(`la base es de la versión ${meta.version ?? '?'} de las tablas; vuelve a importarla`);
  return String(meta.publicacion ?? '');
}

const via = (f: Fila): DatosDelCallejero['vias'][number] => [
  Number(f.id),
  String(f.tipo),
  String(f.clave),
  String(f.nombre),
];
const tramo = (f: Fila): DatosDelCallejero['tramos'][number] => [
  Number(f.via),
  Number(f.paridad),
  Number(f.desde),
  Number(f.hasta),
  Number(f.cp),
];

/**
 * Los datos de la base para tenerlos en memoria (`CallejeroEnMemoria`), de una pieza: todos los municipios y, de los
 * pedidos, sus vías, tramos, lugares y códigos postales.
 *
 * @param ruta - La base importada.
 * @param opciones - `municipios`: solo los de estos (sin ellos, todos).
 * @returns Los datos, listos para `JSON.stringify`.
 */
export function exportarDatos(ruta: string, { municipios }: OpcionesDeExportacion = {}): DatosDelCallejero {
  const db = new DatabaseSync(ruta, { readOnly: true });
  try {
    const publicacion = publicacionDe(db);
    const filas = (sql: string, ...parametros: number[]) => db.prepare(sql).all(...parametros) as Fila[];
    /** Las filas de una consulta, de todos los municipios o de cada uno de los pedidos. */
    const deLosMunicipios = (todas: string, deUno: string, intervalo: boolean) =>
      municipios
        ? municipios.flatMap((m) =>
            intervalo
              ? filas(deUno, m * VIAS_POR_MUNICIPIO, m * VIAS_POR_MUNICIPIO + VIAS_POR_MUNICIPIO - 1)
              : filas(deUno, m),
          )
        : filas(todas);
    return {
      version: VERSION_TABLAS,
      publicacion,
      municipios: filas('SELECT codigo, nombre FROM municipio').map((f) => [Number(f.codigo), String(f.nombre)]),
      vias: deLosMunicipios(
        'SELECT id, tipo, clave, nombre FROM via',
        'SELECT id, tipo, clave, nombre FROM via WHERE id BETWEEN ? AND ?',
        true,
      ).map(via),
      tramos: deLosMunicipios(
        'SELECT via, paridad, desde, hasta, cp FROM tramo',
        'SELECT via, paridad, desde, hasta, cp FROM tramo WHERE via BETWEEN ? AND ?',
        true,
      ).map(tramo),
      lugares: deLosMunicipios(
        'SELECT clave, municipio, nombre FROM lugar',
        'SELECT clave, municipio, nombre FROM lugar WHERE municipio = ?',
        false,
      ).map((f) => [String(f.clave), Number(f.municipio), String(f.nombre)]),
      codigosDeLugares: deLosMunicipios(
        'SELECT clave, municipio, cp FROM lugar_cp',
        'SELECT clave, municipio, cp FROM lugar_cp WHERE municipio = ?',
        false,
      ).map((f) => [String(f.clave), Number(f.municipio), Number(f.cp)]),
      codigosDeMunicipios: deLosMunicipios(
        'SELECT municipio, cp FROM municipio_cp',
        'SELECT municipio, cp FROM municipio_cp WHERE municipio = ?',
        false,
      ).map((f) => [Number(f.municipio), Number(f.cp)]),
    };
  } finally {
    db.close();
  }
}

/** Cómo cortar los trozos de `exportarPorTrozos`. */
export type OpcionesDeLosTrozos = {
  /** Cuántas vías lleva cada trozo de España (las de la clave buscada se cargan de una vez). */
  viasPorTrozo?: number;
};

/**
 * Exporta toda la base a trozos (los de `base-por-trozos.ts`) en una carpeta: `comun.json`, `provincia-N.json` y
 * `espana-N.json`. Es lo que carga `CallejeroPorTrozos` en el navegador, poco a poco.
 *
 *     npx encuentrame exportar --base callejero.db --trozos carpeta
 *
 * @param ruta - La base importada.
 * @param carpeta - Dónde dejar los trozos (se crea si no está).
 * @param opciones - `viasPorTrozo`: cuántas vías lleva cada trozo de España (4.000).
 * @returns Cuántos ficheros y cuántos bytes en total.
 */
export function exportarPorTrozos(
  ruta: string,
  carpeta: string,
  { viasPorTrozo = 4000 }: OpcionesDeLosTrozos = {},
): { ficheros: number; bytes: number } {
  const db = new DatabaseSync(ruta, { readOnly: true });
  try {
    const publicacion = publicacionDe(db);
    mkdirSync(carpeta, { recursive: true });
    let ficheros = 0;
    let bytes = 0;
    const escribir = (nombre: string, valor: unknown) => {
      const texto = JSON.stringify(valor);
      writeFileSync(join(carpeta, `${nombre}.json`), texto);
      ficheros++;
      bytes += Buffer.byteLength(texto);
    };
    const filas = (sql: string, ...parametros: number[]) => db.prepare(sql).all(...parametros) as Fila[];

    const provincias = filas(`SELECT DISTINCT id / ${VIAS_POR_PROVINCIA} AS provincia FROM via ORDER BY provincia`).map(
      (f) => Number(f.provincia),
    );
    for (const provincia of provincias) {
      const desde = provincia * VIAS_POR_PROVINCIA;
      const hasta = desde + VIAS_POR_PROVINCIA - 1;
      const trozo: TrozoDeVias = {
        vias: filas('SELECT id, tipo, clave, nombre FROM via WHERE id BETWEEN ? AND ?', desde, hasta).map(via),
        tramos: filas('SELECT via, paridad, desde, hasta, cp FROM tramo WHERE via BETWEEN ? AND ?', desde, hasta).map(
          tramo,
        ),
      };
      escribir(`provincia-${provincia}`, trozo);
    }

    // Toda España por clave y código (el orden de SQLite, el de `via_clave`), en trozos seguidos con sus tramos.
    const tramosDe = db.prepare('SELECT via, paridad, desde, hasta, cp FROM tramo WHERE via = ?');
    const espana: TrozoComun['espana'] = [];
    let vias: DatosDelCallejero['vias'] = [];
    const cerrarTrozo = () => {
      const [primera] = vias;
      if (!primera) return;
      escribir(`espana-${espana.length}`, {
        vias,
        tramos: vias.flatMap(([id]) => (tramosDe.all(id) as Fila[]).map(tramo)),
      } satisfies TrozoDeVias);
      espana.push([primera[2], primera[0]]);
      vias = [];
    };
    for (const f of db
      .prepare('SELECT id, tipo, clave, nombre FROM via ORDER BY clave, id')
      .iterate() as Iterable<Fila>) {
      vias.push(via(f));
      if (vias.length === viasPorTrozo) cerrarTrozo();
    }
    cerrarTrozo();

    const comun: TrozoComun = {
      version: VERSION_TABLAS,
      publicacion,
      municipios: filas('SELECT codigo, nombre FROM municipio').map((f) => [Number(f.codigo), String(f.nombre)]),
      lugares: filas('SELECT clave, municipio, nombre FROM lugar').map((f) => [
        String(f.clave),
        Number(f.municipio),
        String(f.nombre),
      ]),
      codigosDeLugares: filas('SELECT clave, municipio, cp FROM lugar_cp').map((f) => [
        String(f.clave),
        Number(f.municipio),
        Number(f.cp),
      ]),
      codigosDeMunicipios: filas('SELECT municipio, cp FROM municipio_cp').map((f) => [
        Number(f.municipio),
        Number(f.cp),
      ]),
      provincias,
      espana,
    };
    escribir('comun', comun);
    return { ficheros, bytes };
  } finally {
    db.close();
  }
}
