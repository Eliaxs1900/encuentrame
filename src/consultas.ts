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

const OPERACIONES = new Set(['buscarTexto', 'buscar', 'sugerir', 'atribucion']);

/** ¿Es una consulta del contrato? (Lo que llega de fuera puede ser cualquier cosa.) */
export function esConsulta(valor: unknown): valor is ConsultaDelContrato {
  if (typeof valor !== 'object' || valor === null) return false;
  const { operacion, argumentos } = valor as Record<string, unknown>;
  return typeof operacion === 'string' && OPERACIONES.has(operacion) && Array.isArray(argumentos);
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
