/**
 * encuentrame en el navegador (o donde no haya Node): la misma búsqueda, con los datos del callejero en memoria
 * (`npx encuentrame exportar`). No usa nada de Node, y lo que se escribe no sale del navegador.
 *
 *     import { CallejeroEnMemoria } from 'encuentrame/navegador';
 *     const datos = await (await fetch('datos.json')).json();
 *     const callejero = new CallejeroEnMemoria(datos);
 *     callejero.buscarTexto('calle del arenal 5 madrid');
 */
import { baseEnMemoria, type DatosDelCallejero } from './buscador/base-en-memoria.ts';
import { basePorTrozos, type CargarTrozo } from './buscador/base-por-trozos.ts';
import { Buscador } from './buscador/buscador.ts';

/** Con todos los datos ya en memoria (un trozo del callejero: unos municipios). */
export class CallejeroEnMemoria extends Buscador {
  constructor(datos: DatosDelCallejero) {
    const base = baseEnMemoria(datos);
    super(() => base);
  }
}

/**
 * Toda España, cargada a trozos según hace falta (`npx encuentrame exportar --trozos carpeta`). `cargar(nombre)` ha de
 * devolver el trozo `nombre`.json ya leído, de forma síncrona: en el navegador, dentro de un Worker, con
 * `XMLHttpRequest` síncrono (ver demo/trabajador.js).
 */
export class CallejeroPorTrozos extends Buscador {
  constructor(cargar: CargarTrozo) {
    const base = basePorTrozos(cargar);
    super(() => base);
  }
}

export type { DatosDelCallejero } from './buscador/base-en-memoria.ts';
export type { CargarTrozo, TrozoComun, TrozoDeVias } from './buscador/base-por-trozos.ts';
export type { Consulta, ConsultaDeSugerencias, Direccion, Estado, Resultado, Sugerencias } from './tipos.ts';
export type { Pistas } from './trocear.ts';
