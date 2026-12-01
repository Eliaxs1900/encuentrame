/**
 * Los tipos públicos de la búsqueda: lo que se pregunta y lo que se responde.
 */

/** Una dirección encontrada en el callejero. */
export type Direccion = {
  /** La calle como se escribió, bien escrita, con su número y su piso: «Calle del Arenal, 5, 2ºB». */
  calle: string;
  /** El código postal, o `null` si hay varios posibles y no se sabe cuál. */
  codigoPostal: string | null;
  /** El municipio, o el núcleo de población si se escribió ese. */
  poblacion: string;
  provincia: string;
};

/**
 * - `encontrada`: una sola dirección casa (misma vía, mismo número dentro de su tramo): se puede rellenar.
 * - `elegir`: de 2 a 8 posibles: hay que preguntar.
 * - `parecidas`: ninguna casa tal cual, y estas se le parecen (una errata): se ofrecen, nunca se rellenan solas.
 * - `ninguna`: nada, o más de 8 (la calle Mayor de toda una provincia).
 * - `sin-base`: no hay base importada.
 */
export type Estado = 'encontrada' | 'elegir' | 'parecidas' | 'ninguna' | 'sin-base';

/** Lo que responden `buscarTexto` y `buscar`. */
export type Resultado = {
  /** Qué ha encontrado (`Estado`). */
  estado: Estado;
  /** Las direcciones: una si `encontrada`, de 2 a 8 si `elegir`, hasta 6 si `parecidas`; ninguna en lo demás. */
  resultados: Direccion[];
  /** `falta-poblacion`: la calle existe, pero en demasiados sitios; hay que escribir la población. */
  pista?: 'falta-poblacion';
};

/** Una dirección ya separada en sus campos. */
export type Consulta = { calle: string; codigoPostal?: string; poblacion?: string; provincia?: string };

/** Lo escrito en la calle mientras se escribe, con los demás campos que haya. */
export type ConsultaDeSugerencias = { texto: string; codigoPostal?: string; poblacion?: string; provincia?: string };

/**
 * Lo que responde el autocompletado: las primeras vías que siguen valiendo y cuántas son en total. `falta-sitio`: sin
 * población ni provincia, lo escrito es demasiado corto para buscar en toda España.
 */
export type Sugerencias = { estado: 'ok' | 'falta-sitio' | 'sin-base'; total: number; resultados: Direccion[] };
