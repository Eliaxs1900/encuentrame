/**
 * encuentrame: direcciones españolas en local. Lo escrito («calle del arenal 5 madrid», «C/ Mayor 3, 2ºB, Madrid») →
 * calle, código postal, población y provincia, con el Callejero del Censo Electoral del INE importado a SQLite.
 *
 *     import { Callejero } from 'encuentrame';
 *     const callejero = new Callejero('callejero.db');
 *     callejero.buscarTexto('calle del arenal 5 madrid');
 *     // → { estado: 'encontrada', resultados: [{ calle: 'Calle del Arenal, 5', codigoPostal: '28013', … }] }
 */

export type { Comprobacion, Fallo, MotivoDeActualizar, ResultadoDeActualizar } from './actualizar.ts';
export {
  actualizarSiToca,
  comprobarVersion,
  EDAD_MAXIMA,
  empezarActualizaciones,
  ultimoFallo,
  VIAS_MINIMAS,
} from './actualizar.ts';
export type { DatosDelCallejero } from './buscador/base-en-memoria.ts';
export { Callejero } from './buscador/callejero.ts';
export type { PartesDeCalle } from './calle.ts';
export { separarCalle, textoParaBuscar } from './calle.ts';
export { VERSION_TABLAS } from './esquema.ts';
export type { OpcionesDeExportacion, OpcionesDeLosTrozos } from './exportar.ts';
export { exportarDatos, exportarPorTrozos } from './exportar.ts';
export type { FuentesDelINE, InfoDeLaBase, Informe, OpcionesDeImportacion } from './importar.ts';
export {
  construirCallejero,
  descargarEImportar,
  importarZip,
  infoDeLaBase,
  ultimaPublicacion,
} from './importar.ts';
export { leerTiposDeVia } from './ine.ts';
export type { CalleParaEscribir } from './nombres.ts';
export {
  claveDeCalle,
  claveDeLugar,
  clavesDePoblacion,
  escribirCalle,
  nombreBienEscrito,
  nombreDeMunicipio,
} from './nombres.ts';
export type { TextoSinProvincia } from './provincias.ts';
export { codigoDeProvincia, nombreDeProvincia, PROVINCIAS, separarProvincia } from './provincias.ts';
export type {
  Consulta,
  ConsultaDeSugerencias,
  Direccion,
  Estado,
  Resultado,
  Sugerencias,
} from './tipos.ts';
export { CLASES_TIPO_VIA } from './tipos-via.ts';
export type { Corte, Pistas } from './trocear.ts';
export { cortesPosibles, palabrasDeLaDireccion } from './trocear.ts';
