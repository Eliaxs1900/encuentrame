/**
 * El callejero en Node: la búsqueda (`buscador.ts`) con la base SQLite importada (`npx encuentrame importar`). Todo en
 * local: ninguna dirección sale de la máquina. Si la base se vuelve a importar (cambia la fecha del fichero), se reabre
 * sola.
 */
import { statSync } from 'node:fs';
import type { Base } from './base.ts';
import { abrirBase } from './base-sqlite.ts';
import { Buscador, type OrigenDeLaBase } from './buscador.ts';

export class Callejero extends Buscador {
  /** `ruta`: la base importada (`null`: sin callejero). `registrar`: dónde dejar los avisos (falta la base…). */
  constructor(ruta: string | null, registrar: (linea: string) => void = () => undefined) {
    super(baseDelFichero(ruta, registrar));
  }
}

/** La base del fichero, abierta solo para leer; si cambia la fecha del fichero, se reabre. */
function baseDelFichero(ruta: string | null, registrar: (linea: string) => void): OrigenDeLaBase {
  let base: Base | null = null;
  let faltaAvisada = false;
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
    try {
      base = abrirBase(ruta, fecha);
      faltaAvisada = false;
      return base;
    } catch (error) {
      registrar(`callejero: no se puede abrir la base (${error instanceof Error ? error.message : error})`);
      return null;
    }
  };
}
