/**
 * La base del callejero en SQLite (la que hace `npx encuentrame importar`), abierta solo para leer, con sus consultas
 * preparadas y los municipios en memoria (8.132, unos cientos de KB). Solo en Node.
 */
import { DatabaseSync } from 'node:sqlite';
import type { FilaDeVia } from '../autocompletado.ts';
import { VERSION_TABLAS } from '../esquema.ts';
import {
  atribucionDe,
  type Base,
  indicePorClave,
  type LugarDeLaBase,
  type Tramo,
  VIAS_POR_PRINCIPIO_EN_ESPANA,
  VIAS_POR_PRINCIPIO_EN_PROVINCIA,
  type Via,
} from './base.ts';

/** Abre la base de `ruta` (que cambió en `fecha`). Si es de otra versión de las tablas, falla: hay que reimportarla. */
export function abrirBase(ruta: string, fecha: number): Base {
  const db = new DatabaseSync(ruta, { readOnly: true });
  try {
    const meta = leerMeta(db);
    if (meta.version !== VERSION_TABLAS)
      throw new Error(`la base es de la versión ${meta.version ?? '?'} de las tablas; vuelve a importarla`);
    return consultas(db, fecha, meta);
  } catch (error) {
    db.close();
    throw error;
  }
}

function leerMeta(db: DatabaseSync): Record<string, string | undefined> {
  const filas = db.prepare('SELECT clave, valor FROM meta').all() as { clave: string; valor: string }[];
  return Object.fromEntries(filas.map((fila) => [fila.clave, fila.valor]));
}

function consultas(db: DatabaseSync, fecha: number, meta: Record<string, string | undefined>): Base {
  const municipios = db.prepare('SELECT codigo, nombre FROM municipio').all() as { codigo: number; nombre: string }[];
  const vias = db.prepare('SELECT id, tipo, nombre FROM via WHERE clave = ? AND id BETWEEN ? AND ?');
  const tramos = db.prepare('SELECT paridad, desde, hasta, cp FROM tramo WHERE via = ?');
  const lugares = db.prepare('SELECT municipio, nombre FROM lugar WHERE clave = ?');
  const codigosDelLugar = db.prepare('SELECT cp FROM lugar_cp WHERE clave = ? AND municipio = ?');
  const lugaresDelMunicipio = db.prepare('SELECT clave, nombre FROM lugar WHERE municipio = ?');
  const codigosDelMunicipio = db.prepare('SELECT cp FROM municipio_cp WHERE municipio = ?');
  const todasLasVias = db.prepare('SELECT id, tipo, clave, nombre FROM via WHERE id BETWEEN ? AND ?');
  const porPrincipio = db.prepare(
    `SELECT id, tipo, clave, nombre FROM via WHERE clave >= ? AND clave < ? AND id BETWEEN ? AND ? LIMIT ${VIAS_POR_PRINCIPIO_EN_PROVINCIA}`,
  );
  const porPrincipioEnEspana = db.prepare(
    `SELECT id, tipo, clave, nombre FROM via WHERE clave >= ? AND clave < ? LIMIT ${VIAS_POR_PRINCIPIO_EN_ESPANA}`,
  );
  /** Lo que va justo después de todo lo que empieza por `clave`, para buscar por intervalo en el índice. */
  const despues = (clave: string) => `${clave}￿`;
  const cps = (filas: unknown[]) => (filas as { cp: number }[]).map((fila) => fila.cp);
  return {
    fecha,
    atribucion: atribucionDe(meta.publicacion),
    nombres: new Map(municipios.map((m) => [m.codigo, m.nombre])),
    municipiosPorClave: indicePorClave(municipios),
    vias: (clave, desde, hasta) => vias.all(clave, desde, hasta) as Via[],
    tramos: (via) => tramos.all(via) as Tramo[],
    lugares: (clave) => lugares.all(clave) as LugarDeLaBase[],
    codigosDelLugar: (clave, municipio) => cps(codigosDelLugar.all(clave, municipio)),
    lugaresDelMunicipio: (municipio) => lugaresDelMunicipio.all(municipio) as { clave: string; nombre: string }[],
    codigosDelMunicipio: (municipio) => cps(codigosDelMunicipio.all(municipio)),
    todasLasVias: (desde, hasta) => todasLasVias.all(desde, hasta) as FilaDeVia[],
    viasQueEmpiezan: (clave, desde, hasta) => porPrincipio.all(clave, despues(clave), desde, hasta) as FilaDeVia[],
    viasQueEmpiezanEnEspana: (clave) => porPrincipioEnEspana.all(clave, despues(clave)) as FilaDeVia[],
    cerrar: () => db.close(),
  };
}
