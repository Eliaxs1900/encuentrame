/**
 * Lo bien que casa una lectura, de mejor (0) a peor, en un solo número: las centenas, el número; las decenas, el
 * sitio; las unidades, el tipo de vía. Solo se quedan los resultados del mejor nivel: una lectura forzada no se mezcla
 * con una buena.
 */
import type { Direccion, Estado } from '../tipos.ts';

/** El número está dentro de un tramo de su lado (impares o pares). */
export const NUMERO_EN_SU_TRAMO = 0;
/** No se pidió número (o se escribió «s/n»). */
export const SIN_NUMERO_PEDIDO = 1;
/**
 * El número no está en ningún tramo: el callejero del censo solo trae los portales con gente empadronada (una nave o un
 * local pueden no estar), así que vale la vía, pero solo si ninguna otra lectura casa con el número.
 */
export const NUMERO_FUERA_DE_TRAMO = 2;

/** El sitio: el municipio por su nombre. */
export const SITIO_MUNICIPIO = 0;
/** Una entidad o un núcleo de población. */
export const SITIO_LUGAR = 1;
/** Sin población, pero con el código postal: la provincia acotada por él. */
export const SITIO_CODIGO_POSTAL = 1;
/** El principio del nombre de un municipio («alcala»), o uno que se le parece. */
export const SITIO_PRINCIPIO_DEL_NOMBRE = 2;
/** La provincia entera. */
export const SITIO_PROVINCIA = 3;

/** La «calle» es un lugar del sitio (un núcleo o una aldea y el número, sin calle): peor que cualquier calle. */
export const LUGAR_COMO_CALLE = 300;

/** Más de estas, ya no se puede elegir: es como ninguna. */
export const MAXIMO_PARA_ELEGIR = 8;

export const puntuar = (numero: number, sitio: number, tipoEquivocado: boolean): number =>
  numero * 100 + sitio * 10 + (tipoEquivocado ? 1 : 0);

export const nivelDelNumero = (puntuacion: number): number => Math.floor(puntuacion / 100);
export const nivelDelSitio = (puntuacion: number): number => Math.floor(puntuacion / 10) % 10;
export const conTipoEquivocado = (puntuacion: number): boolean => puntuacion % 10 === 1;

/** Una dirección encontrada y, solo por dentro, su vía del INE (para no contar dos veces la misma). */
export type Encontrada = Direccion & { via?: number };

export type Decision = { estado: Estado; resultados: Encontrada[] };

export const NINGUNA: Decision = { estado: 'ninguna', resultados: [] };

/** Una → `encontrada`; de 2 a 8 → `elegir`; ninguna o más de 8 (la calle Mayor de toda una provincia) → `ninguna`. */
export function decidir(resultados: Encontrada[]): Decision {
  if (resultados.length === 0 || resultados.length > MAXIMO_PARA_ELEGIR) return NINGUNA;
  resultados.sort(
    (a, b) =>
      a.poblacion.localeCompare(b.poblacion, 'es') || (a.codigoPostal ?? '').localeCompare(b.codigoPostal ?? ''),
  );
  return { estado: resultados.length === 1 ? 'encontrada' : 'elegir', resultados };
}
