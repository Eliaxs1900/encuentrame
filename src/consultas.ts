/**
 * Las consultas del contrato común a todas las versiones (`docs/contrato.md`): `{ operacion, argumentos }`. Es lo que
 * llega por HTTP (`servidor.ts`), por la terminal en tanda y desde la demo. No usa nada de Node.
 */
import type { Buscador } from './buscador/buscador.ts';
import type { Consulta, ConsultaDeSugerencias, Resultado, Sugerencias } from './tipos.ts';
import type { Pistas } from './trocear.ts';

export type ConsultaDelContrato =
  | { operacion: 'buscarTexto'; argumentos: [texto: string, pistas?: Pistas] }
  | { operacion: 'buscar'; argumentos: [consulta: Consulta] }
  | { operacion: 'sugerir'; argumentos: [consulta: ConsultaDeSugerencias, limite?: number] }
  | { operacion: 'atribucion'; argumentos: [] };

export type RespuestaDelContrato = Resultado | Sugerencias | string | null;

/** Lo que se ha leído: la consulta, o por qué no lo es. */
export type ConsultaLeida = { consulta: ConsultaDelContrato } | { error: string };

/** Lo que no es una consulta del contrato. */
class NoEsUnaConsulta extends Error {}

const esObjeto = (valor: unknown): valor is Record<string, unknown> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor);

function objeto(valor: unknown, que: string): Record<string, unknown> {
  if (!esObjeto(valor)) throw new NoEsUnaConsulta(`${que} tiene que ser un objeto`);
  return valor;
}

function texto(valor: unknown, que: string): string {
  if (typeof valor !== 'string') throw new NoEsUnaConsulta(`${que} tiene que ser un texto`);
  return valor;
}

/** Un `null` cuenta como que no está: otras lenguas lo mandan así. */
const falta = (valor: unknown): valor is undefined | null => valor === undefined || valor === null;

/** Las pistas (`codigoPostal`, `poblacion`, `provincia`), solo las que están. */
function pistas(valor: Record<string, unknown>, de: string): Pistas {
  const leidas: Pistas = {};
  for (const campo of ['codigoPostal', 'poblacion', 'provincia'] as const) {
    const pista = valor[campo];
    if (!falta(pista)) leidas[campo] = texto(pista, `«${de}.${campo}»`);
  }
  return leidas;
}

function argumentosHasta(argumentos: unknown[], operacion: string, maximo: number): void {
  if (argumentos.length > maximo) throw new NoEsUnaConsulta(`${operacion} lleva ${maximo} argumentos como mucho`);
}

function leerArgumentos(operacion: unknown, argumentos: unknown[]): ConsultaDelContrato {
  switch (operacion) {
    case 'buscarTexto': {
      argumentosHasta(argumentos, operacion, 2);
      const escrito = texto(argumentos[0], '«texto»');
      const conPistas = argumentos[1];
      if (falta(conPistas)) return { operacion, argumentos: [escrito] };
      return { operacion, argumentos: [escrito, pistas(objeto(conPistas, '«pistas»'), 'pistas')] };
    }
    case 'buscar': {
      argumentosHasta(argumentos, operacion, 1);
      const consulta = objeto(argumentos[0], '«consulta»');
      return { operacion, argumentos: [{ calle: texto(consulta.calle, '«calle»'), ...pistas(consulta, 'consulta') }] };
    }
    case 'sugerir': {
      argumentosHasta(argumentos, operacion, 2);
      const consulta = objeto(argumentos[0], '«consulta»');
      const leida = { texto: texto(consulta.texto, '«texto»'), ...pistas(consulta, 'consulta') };
      const limite = argumentos[1];
      if (falta(limite)) return { operacion, argumentos: [leida] };
      if (typeof limite !== 'number' || !Number.isInteger(limite) || limite < 0)
        throw new NoEsUnaConsulta('el límite tiene que ser un número entero, 0 o más');
      return { operacion, argumentos: [leida, limite] };
    }
    case 'atribucion':
      argumentosHasta(argumentos, operacion, 0);
      return { operacion, argumentos: [] };
    default:
      throw new NoEsUnaConsulta('la operación tiene que ser buscarTexto, buscar, sugerir o atribucion');
  }
}

/**
 * Lee una consulta que llega de fuera, que puede ser cualquier cosa: comprueba la operación y sus argumentos, y devuelve
 * la consulta solo con lo que cuenta o por qué no es una consulta del contrato.
 */
export function leerConsulta(valor: unknown): ConsultaLeida {
  try {
    const consulta = objeto(valor, 'la consulta');
    if (!Array.isArray(consulta.argumentos)) throw new NoEsUnaConsulta('los argumentos tienen que ser una lista');
    return { consulta: leerArgumentos(consulta.operacion, consulta.argumentos) };
  } catch (error) {
    if (error instanceof NoEsUnaConsulta) return { error: `no es una consulta del contrato: ${error.message}` };
    throw error;
  }
}

/** Responde una consulta con el callejero dado. */
export function responder(callejero: Buscador, consulta: ConsultaDelContrato): RespuestaDelContrato {
  switch (consulta.operacion) {
    case 'buscarTexto':
      return callejero.buscarTexto(...consulta.argumentos);
    case 'buscar':
      return callejero.buscar(...consulta.argumentos);
    case 'sugerir':
      return callejero.sugerir(...consulta.argumentos);
    case 'atribucion':
      return callejero.atribucion();
  }
}
