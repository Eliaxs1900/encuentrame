/**
 * La base de toda España a trozos, para el navegador: no cabe entera (906.335 vías y 1,5 millones de tramos), así que
 * se carga lo común al empezar y las calles solo cuando hacen falta. Los trozos los hace `npx encuentrame exportar
 * --trozos carpeta`:
 *
 * - `comun`: los municipios, los lugares y sus códigos postales (lo que reconoce la población escrita), las provincias
 *   con calles y el índice de los trozos de España;
 * - `provincia-N`: las vías y los tramos de una provincia (para buscar en un municipio o en una provincia);
 * - `espana-N`: todas las vías ordenadas por clave y código, en trozos seguidos, con sus tramos (para buscar por el
 *   nombre en toda España, cuando aún no se sabe el sitio, sin cargar la provincia de cada vía encontrada).
 *
 * `cargar(nombre)` devuelve el trozo ya leído y ha de ser síncrona, como las preguntas a la base: en el navegador,
 * dentro de un Worker (que sí admite `XMLHttpRequest` síncrono); en Node, leyendo el fichero.
 *
 * Cada trozo es una base en memoria (`base-en-memoria.ts`), así que responde lo mismo y en el mismo orden que la base
 * SQLite: un intervalo de códigos son las provincias seguidas, y las vías por clave, los trozos de España seguidos.
 */

import type { FilaDeVia } from '../autocompletado.ts';
import { VIAS_POR_PROVINCIA } from '../esquema.ts';
import { type Base, VIAS_POR_PRINCIPIO_EN_ESPANA, VIAS_POR_PRINCIPIO_EN_PROVINCIA } from './base.ts';
import { baseEnMemoria, compararComoSqlite, type DatosDelCallejero, despues } from './base-en-memoria.ts';

/** Lo común, que se carga al empezar. */
export type TrozoComun = Pick<
  DatosDelCallejero,
  'version' | 'publicacion' | 'municipios' | 'lugares' | 'codigosDeLugares' | 'codigosDeMunicipios'
> & {
  /** Las provincias que tienen calles (las que tienen trozo). */
  provincias: number[];
  /** La primera vía (clave y código) de cada trozo de España, en orden: el índice para saber cuál cargar. */
  espana: [clave: string, id: number][];
};
/** Unas vías con sus tramos: las de una provincia, o unas seguidas por clave y código (un trozo de España). */
export type TrozoDeVias = Pick<DatosDelCallejero, 'vias' | 'tramos'>;

/** Carga un trozo por su nombre (`comun`, `provincia-28`, `espana-12`). Síncrona. */
export type CargarTrozo = (nombre: string) => unknown;

/** Si un intervalo de códigos abarca más provincias que estas, las vías de una clave se buscan en los trozos de España. */
const PROVINCIAS_POR_INTERVALO = 2;

export function basePorTrozos(cargar: CargarTrozo): Base {
  const comun = cargar('comun') as TrozoComun;
  const sinNada: DatosDelCallejero = {
    version: comun.version,
    publicacion: comun.publicacion,
    municipios: [],
    vias: [],
    tramos: [],
    lugares: [],
    codigosDeLugares: [],
    codigosDeMunicipios: [],
  };
  const general = baseEnMemoria({ ...sinNada, ...comun });
  const conCalles = [...comun.provincias].sort((a, b) => a - b);

  const provincias = new Map<number, Base>();
  const deLaProvincia = (provincia: number): Base => {
    let base = provincias.get(provincia);
    if (!base) {
      const { vias, tramos } = cargar(`provincia-${provincia}`) as TrozoDeVias;
      base = baseEnMemoria({ ...sinNada, vias, tramos });
      provincias.set(provincia, base);
    }
    return base;
  };
  /** Las provincias con calles de un intervalo de códigos, en orden. */
  const provinciasDe = (desde: number, hasta: number) =>
    conCalles.filter(
      (provincia) =>
        Math.floor(desde / VIAS_POR_PROVINCIA) <= provincia && provincia <= Math.floor(hasta / VIAS_POR_PROVINCIA),
    );
  /** Lo de cada provincia del intervalo, seguido (las provincias son intervalos de códigos seguidos). */
  const porProvincias = <T>(desde: number, hasta: number, pregunta: (base: Base) => T[]) =>
    provinciasDe(desde, hasta).flatMap((provincia) => pregunta(deLaProvincia(provincia)));

  const trozosDeEspana = new Map<number, Base>();
  /** Vía → el trozo de España cargado que trae sus tramos. */
  const tramosEnEspana = new Map<number, Base>();
  const trozoDeEspana = (indice: number): Base => {
    let base = trozosDeEspana.get(indice);
    if (!base) {
      const { vias, tramos } = cargar(`espana-${indice}`) as TrozoDeVias;
      base = baseEnMemoria({ ...sinNada, vias, tramos });
      trozosDeEspana.set(indice, base);
      for (const [id] of vias) tramosEnEspana.set(id, base);
    }
    return base;
  };
  /**
   * Los trozos de España en los que puede haber vías con clave entre `desde` y `hasta` (sin incluir): desde el anterior
   * al primero que empieza en `desde` o después (la clave puede venir del final del anterior) hasta el último que
   * empieza antes de `hasta`.
   */
  function* trozosEntre(desde: string, hasta: string): Generator<Base> {
    const { espana } = comun;
    let primero = espana.findIndex(([clave]) => compararComoSqlite(clave, desde) >= 0);
    primero = primero === -1 ? espana.length - 1 : Math.max(0, primero - 1);
    for (let i = primero; i < espana.length; i++) {
      if (i > primero && compararComoSqlite((espana[i] as [string, number])[0], hasta) >= 0) return;
      yield trozoDeEspana(i);
    }
  }

  return {
    fecha: 0,
    atribucion: general.atribucion,
    nombres: general.nombres,
    municipiosPorClave: general.municipiosPorClave,
    vias(clave, desde, hasta) {
      if (provinciasDe(desde, hasta).length <= PROVINCIAS_POR_INTERVALO)
        return porProvincias(desde, hasta, (base) => base.vias(clave, desde, hasta));
      // En muchas provincias (toda España): las de esa clave están juntas en los trozos de España, por código.
      return [...trozosEntre(clave, `${clave}\u0000`)].flatMap((base) => base.vias(clave, desde, hasta));
    },
    tramos(via) {
      const provincia = Math.floor(via / VIAS_POR_PROVINCIA);
      return (provincias.get(provincia) ?? tramosEnEspana.get(via) ?? deLaProvincia(provincia)).tramos(via);
    },
    lugares: (clave) => general.lugares(clave),
    codigosDelLugar: (clave, municipio) => general.codigosDelLugar(clave, municipio),
    lugaresDelMunicipio: (municipio) => general.lugaresDelMunicipio(municipio),
    codigosDelMunicipio: (municipio) => general.codigosDelMunicipio(municipio),
    todasLasVias: (desde, hasta) => porProvincias(desde, hasta, (base) => base.todasLasVias(desde, hasta)),
    viasQueEmpiezan: (clave, desde, hasta) =>
      porProvincias(desde, hasta, (base) => base.viasQueEmpiezan(clave, desde, hasta)).slice(
        0,
        VIAS_POR_PRINCIPIO_EN_PROVINCIA,
      ),
    viasQueEmpiezanEnEspana(clave) {
      const encontradas: FilaDeVia[] = [];
      for (const base of trozosEntre(clave, despues(clave))) {
        encontradas.push(...base.viasQueEmpiezanEnEspana(clave));
        if (encontradas.length >= VIAS_POR_PRINCIPIO_EN_ESPANA) break;
      }
      return encontradas.slice(0, VIAS_POR_PRINCIPIO_EN_ESPANA);
    },
    cerrar: () => undefined,
  };
}
