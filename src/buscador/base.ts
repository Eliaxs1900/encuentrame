/**
 * Lo que se le pregunta a la base del callejero, sea la SQLite importada (`base-sqlite.ts`, en Node) o los datos en
 * memoria (`base-en-memoria.ts`, también en el navegador), y lo que las dos comparten. Las dos responden lo mismo y en el
 * mismo orden: el orden cuenta para los resultados.
 */
import type { FilaDeVia } from '../autocompletado.ts';
import { clavesDePoblacion } from '../nombres.ts';

export type Via = { id: number; tipo: string; nombre: string };
export type Tramo = { paridad: number; desde: number; hasta: number; cp: number };
export type LugarDeLaBase = { municipio: number; nombre: string };

/** Lo que se le pregunta a la base. */
export type Base = {
  /** Cuándo se modificó el fichero: si cambia, se ha vuelto a importar y hay que reabrirla. */
  readonly fecha: number;
  readonly atribucion: string;
  /** Municipio → su nombre. */
  readonly nombres: ReadonlyMap<number, string>;
  /** Clave del nombre de un municipio («coruna», «rozas de madrid», «alicante» y «alacant») → sus códigos. */
  readonly municipiosPorClave: ReadonlyMap<string, number[]>;
  /** Las vías con esa clave cuyo código está entre `desde` y `hasta` (un municipio, una provincia o España). */
  vias(clave: string, desde: number, hasta: number): Via[];
  tramos(via: number): Tramo[];
  /** Las entidades y núcleos de población con esa clave. */
  lugares(clave: string): LugarDeLaBase[];
  codigosDelLugar(clave: string, municipio: number): number[];
  lugaresDelMunicipio(municipio: number): { clave: string; nombre: string }[];
  codigosDelMunicipio(municipio: number): number[];
  /** Para el autocompletado: todas las vías entre dos códigos, o las que empiezan por una clave. */
  todasLasVias(desde: number, hasta: number): FilaDeVia[];
  viasQueEmpiezan(clave: string, desde: number, hasta: number): FilaDeVia[];
  viasQueEmpiezanEnEspana(clave: string): FilaDeVia[];
  cerrar(): void;
};

/** Hasta cuántas vías se miran al buscar por el principio en una provincia, y en toda España. */
export const VIAS_POR_PRINCIPIO_EN_PROVINCIA = 5000;
export const VIAS_POR_PRINCIPIO_EN_ESPANA = 600;

/** Clave del nombre de cada municipio → sus códigos. */
export function indicePorClave(municipios: { codigo: number; nombre: string }[]): Map<string, number[]> {
  const indice = new Map<string, number[]>();
  for (const { codigo, nombre } of municipios) {
    for (const clave of clavesDePoblacion(nombre)) indice.set(clave, [...(indice.get(clave) ?? []), codigo]);
  }
  return indice;
}

/** La atribución que pide la licencia del INE (CC BY 4.0): fuente y fecha. */
export function atribucionDe(publicacion: string | undefined): string {
  const meses: Record<string, string> = { '01': 'enero', '07': 'julio' };
  const cuando = publicacion
    ? ` (${meses[publicacion.slice(0, 2)] ?? publicacion.slice(0, 2)} de ${publicacion.slice(2)})`
    : '';
  return `INE, Callejero del Censo Electoral${cuando}`;
}
