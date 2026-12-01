/**
 * La base del callejero en memoria, a partir de los datos exportados (`npx encuentrame exportar`): todo el callejero o
 * un trozo (unos municipios) que cabe en el navegador. No usa nada de Node.
 *
 * Responde lo mismo **y en el mismo orden** que la base SQLite (`base-sqlite.ts`), porque el orden cuenta para los
 * resultados. Cada consulta copia el orden del índice que usa SQLite para ella (comprobado con `EXPLAIN QUERY PLAN`):
 *
 * - las vías de una clave, por código (índice `via_clave`); las de un intervalo de códigos, también por código;
 * - las que empiezan por una clave en una provincia, por código (SQLite recorre el intervalo de códigos); en toda
 *   España, por clave y luego por código (índice `via_clave`);
 * - los tramos de una vía, por paridad, desde, hasta y código postal (su clave primaria);
 * - los lugares de una clave, por municipio; los de un municipio, por clave; los códigos postales, de menor a mayor.
 */
import type { FilaDeVia } from '../autocompletado.ts';
import { VERSION_TABLAS } from '../esquema.ts';
import {
  atribucionDe,
  type Base,
  indicePorClave,
  type LugarDeLaBase,
  type Tramo,
  VIAS_POR_PRINCIPIO_EN_ESPANA,
  VIAS_POR_PRINCIPIO_EN_PROVINCIA,
  type Via,
} from './base.ts';

/** Los datos del callejero en listas compactas: es lo que se descarga en el navegador. */
export type DatosDelCallejero = {
  /** La versión de las tablas de las que salen (`VERSION_TABLAS`). */
  version: string;
  /** La publicación del INE: `072026` es julio de 2026. */
  publicacion: string;
  /** Todos los municipios, aunque las vías sean solo de unos pocos: para reconocer la población escrita. */
  municipios: [codigo: number, nombre: string][];
  vias: [id: number, tipo: string, clave: string, nombre: string][];
  tramos: [via: number, paridad: number, desde: number, hasta: number, cp: number][];
  lugares: [clave: string, municipio: number, nombre: string][];
  codigosDeLugares: [clave: string, municipio: number, cp: number][];
  codigosDeMunicipios: [municipio: number, cp: number][];
};

/** Lo que va justo después de todo lo que empieza por `clave` (como en la consulta de SQLite). */
export const despues = (clave: string) => `${clave}￿`;

const SUSTITUTOS = /[\uD800-\uDFFF]/;
/**
 * Compara como SQLite (`BINARY`: byte a byte en UTF-8, que es el orden de los puntos de código). En JavaScript, `<`
 * compara unidades de UTF-16, que da lo mismo salvo con caracteres fuera del plano básico: entonces, punto a punto.
 */
export function compararComoSqlite(a: string, b: string): number {
  if (!SUSTITUTOS.test(a) && !SUSTITUTOS.test(b)) return a < b ? -1 : a > b ? 1 : 0;
  const x = [...a].map((c) => c.codePointAt(0) ?? 0);
  const y = [...b].map((c) => c.codePointAt(0) ?? 0);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0);
  return x.length - y.length;
}

/** ¿Está la clave en `[desde, hasta)`, comparando como SQLite? */
const entre = (clave: string, desde: string, hasta: string) =>
  compararComoSqlite(clave, desde) >= 0 && compararComoSqlite(clave, hasta) < 0;

/** El primer índice de una lista ordenada en el que `antes` deja de cumplirse (búsqueda binaria). */
function primeroQueNo<T>(lista: readonly T[], antes: (elemento: T) => boolean): number {
  let desde = 0;
  let hasta = lista.length;
  while (desde < hasta) {
    const mitad = (desde + hasta) >> 1;
    if (antes(lista[mitad] as T)) desde = mitad + 1;
    else hasta = mitad;
  }
  return desde;
}

/** Agrupa por clave, conservando el orden de la lista. */
function agrupar<T, K>(lista: readonly T[], claveDe: (elemento: T) => K): Map<K, T[]> {
  const grupos = new Map<K, T[]>();
  for (const elemento of lista) {
    const clave = claveDe(elemento);
    const grupo = grupos.get(clave);
    if (grupo) grupo.push(elemento);
    else grupos.set(clave, [elemento]);
  }
  return grupos;
}

const deMenorAMayor = (a: number, b: number) => a - b;

/** Una vía con todo (en memoria siempre trae su nombre). */
type ViaCompleta = FilaDeVia & { nombre: string };

export function baseEnMemoria(datos: DatosDelCallejero): Base {
  if (datos.version !== VERSION_TABLAS)
    throw new Error(`los datos son de la versión ${datos.version} de las tablas; vuelve a exportarlos`);
  const municipios = datos.municipios
    .map(([codigo, nombre]) => ({ codigo, nombre }))
    .sort((a, b) => a.codigo - b.codigo);

  const porCodigo: ViaCompleta[] = datos.vias
    .map(([id, tipo, clave, nombre]) => ({ id, tipo, clave, nombre }))
    .sort((a, b) => a.id - b.id);
  const porClave = agrupar(porCodigo, (via) => via.clave);
  const porClaveYCodigo = [...porCodigo].sort((a, b) => compararComoSqlite(a.clave, b.clave) || a.id - b.id);
  const delIntervalo = (desde: number, hasta: number) =>
    porCodigo.slice(
      primeroQueNo(porCodigo, (via) => via.id < desde),
      primeroQueNo(porCodigo, (via) => via.id <= hasta),
    );

  const tramos = agrupar(
    datos.tramos
      .map(([via, paridad, desde, hasta, cp]) => ({ via, tramo: { paridad, desde, hasta, cp } }))
      .sort(
        (a, b) =>
          a.via - b.via ||
          a.tramo.paridad - b.tramo.paridad ||
          a.tramo.desde - b.tramo.desde ||
          a.tramo.hasta - b.tramo.hasta ||
          a.tramo.cp - b.tramo.cp,
      ),
    ({ via }) => via,
  );
  const lugares = agrupar(
    datos.lugares
      .map(([clave, municipio, nombre]) => ({ clave, municipio, nombre }))
      .sort((a, b) => compararComoSqlite(a.clave, b.clave) || a.municipio - b.municipio),
    (lugar) => lugar.clave,
  );
  const lugaresDelMunicipio = agrupar(
    [...lugares.values()].flat().sort((a, b) => a.municipio - b.municipio || compararComoSqlite(a.clave, b.clave)),
    (lugar) => lugar.municipio,
  );
  const codigosDeLugares = agrupar(datos.codigosDeLugares, ([clave, municipio]) => `${clave}|${municipio}`);
  const codigosDeMunicipios = agrupar(datos.codigosDeMunicipios, ([municipio]) => municipio);

  return {
    fecha: 0,
    atribucion: atribucionDe(datos.publicacion),
    nombres: new Map(municipios.map((m) => [m.codigo, m.nombre])),
    municipiosPorClave: indicePorClave(municipios),
    vias: (clave, desde, hasta): Via[] =>
      (porClave.get(clave) ?? [])
        .filter((via) => desde <= via.id && via.id <= hasta)
        .map(({ id, tipo, nombre }) => ({ id, tipo, nombre })),
    tramos: (via): Tramo[] => (tramos.get(via) ?? []).map(({ tramo }) => ({ ...tramo })),
    lugares: (clave): LugarDeLaBase[] =>
      (lugares.get(clave) ?? []).map(({ municipio, nombre }) => ({ municipio, nombre })),
    codigosDelLugar: (clave, municipio) =>
      (codigosDeLugares.get(`${clave}|${municipio}`) ?? []).map(([, , cp]) => cp).sort(deMenorAMayor),
    lugaresDelMunicipio: (municipio) =>
      (lugaresDelMunicipio.get(municipio) ?? []).map(({ clave, nombre }) => ({ clave, nombre })),
    codigosDelMunicipio: (municipio) =>
      (codigosDeMunicipios.get(municipio) ?? []).map(([, cp]) => cp).sort(deMenorAMayor),
    todasLasVias: (desde, hasta) => delIntervalo(desde, hasta).map((via) => ({ ...via })),
    viasQueEmpiezan: (clave, desde, hasta) =>
      delIntervalo(desde, hasta)
        .filter((via) => entre(via.clave, clave, despues(clave)))
        .slice(0, VIAS_POR_PRINCIPIO_EN_PROVINCIA)
        .map((via) => ({ ...via })),
    viasQueEmpiezanEnEspana: (clave) => {
      const primera = primeroQueNo(porClaveYCodigo, (via) => compararComoSqlite(via.clave, clave) < 0);
      const encontradas: FilaDeVia[] = [];
      for (let i = primera; i < porClaveYCodigo.length && encontradas.length < VIAS_POR_PRINCIPIO_EN_ESPANA; i++) {
        const via = porClaveYCodigo[i] as FilaDeVia;
        if (compararComoSqlite(via.clave, despues(clave)) >= 0) break;
        encontradas.push({ ...via });
      }
      return encontradas;
    },
    cerrar: () => undefined,
  };
}
