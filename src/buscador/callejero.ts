/**
 * El callejero en Node: la búsqueda (`buscador.ts`) con la base SQLite importada (`npx encuentrame importar`). Todo en
 * local: ninguna dirección sale de la máquina. Si la base se vuelve a importar (cambia la fecha del fichero), se reabre
 * sola. Si no se puede abrir (está rota o es de otra versión de las tablas), avisa una vez y no lo vuelve a intentar
 * hasta que el fichero cambie.
 */
import { statSync } from 'node:fs';
import type { Base } from './base.ts';
import { abrirBase } from './base-sqlite.ts';
import { Buscador, type OrigenDeLaBase } from './buscador.ts';

/**
 * El callejero de toda España en Node, con la base SQLite importada: `buscarTexto`, `buscar`, `sugerir` y
 * `atribucion`.
 */
export class Callejero extends Buscador {
  /**
   * Abre la base solo para leer, cuando hace falta. Si se vuelve a importar, se reabre sola.
   *
   * @param ruta - La base importada (`npx encuentrame importar`); `null`, sin callejero (todo responde `sin-base`).
   * @param registrar - Dónde dejar los avisos, una línea cada uno (no hay base, no se puede abrir); sin él, no se avisa.
   */
  constructor(ruta: string | null, registrar: (linea: string) => void = () => undefined) {
    super(baseDelFichero(ruta, registrar));
  }
}

/** La base del fichero, abierta solo para leer; si cambia la fecha del fichero, se reabre. */
function baseDelFichero(ruta: string | null, registrar: (linea: string) => void): OrigenDeLaBase {
  let base: Base | null = null;
  let faltaAvisada = false;
  /** La fecha del fichero que no se pudo abrir: hasta que cambie, ni se reintenta ni se vuelve a avisar. */
  let fechaQueFallo: number | null = null;
  const cerrar = () => {
    base?.cerrar();
    base = null;
  };
  /** Cuándo cambió el fichero, o `null` (y un aviso, una vez) si no está. */
  const fechaDelFichero = (ruta: string): number | null => {
    try {
      return statSync(ruta).mtimeMs;
    } catch {
      if (!faltaAvisada) registrar('callejero: no hay base importada (npx encuentrame importar)');
      faltaAvisada = true;
      return null;
    }
  };
  return () => {
    if (!ruta) return null;
    const fecha = fechaDelFichero(ruta);
    if (fecha === null) {
      cerrar();
      return null;
    }
    if (base?.fecha === fecha) return base;
    cerrar();
    if (fecha === fechaQueFallo) return null;
    try {
      base = abrirBase(ruta, fecha);
      faltaAvisada = false;
      fechaQueFallo = null;
      return base;
    } catch (error) {
      fechaQueFallo = fecha;
      registrar(`callejero: no se puede abrir la base (${error instanceof Error ? error.message : error})`);
      return null;
    }
  };
}
