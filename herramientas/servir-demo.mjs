#!/usr/bin/env node
/**
 * La demo en local: sirve `demo/` (la página), `dist/` (la librería compilada, `npm run build`), los trozos de toda
 * España para el navegador y las consultas del contrato por HTTP, todo en la misma dirección.
 *
 *     npm run build && node herramientas/servir-demo.mjs --base callejero.db [--trozos carpeta] [--puerto 8787]
 *
 * Los trozos (`npx encuentrame exportar --trozos`) se sacan de la base la primera vez, en `demo/datos/espana/` (no van
 * al repositorio: son 170 MB), salvo que se dé otra carpeta con `--trozos`.
 *
 * - http://127.0.0.1:8787/demo/ → la versión JavaScript en el navegador, con toda España a trozos;
 * - http://127.0.0.1:8787/demo/?motor=http://127.0.0.1:8787 → la misma página, preguntando por HTTP (como lo haría
 *   con una versión en Python o en Java).
 */
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Callejero } from '../src/buscador/callejero.ts';
import { exportarPorTrozos } from '../src/exportar.ts';
import { crearServidor } from '../src/servidor.ts';
import { leerOpciones } from './comun.mjs';

const { opcion } = leerOpciones();
const base = opcion('base', process.env.CALLEJERO_REAL);
if (!base) {
  console.error('Uso: node herramientas/servir-demo.mjs --base callejero.db [--trozos carpeta] [--puerto 8787]');
  process.exit(2);
}
const puerto = Number(opcion('puerto', '8787'));
const carpeta = (relativa) => fileURLToPath(new URL(relativa, import.meta.url));
const trozos = opcion('trozos', carpeta('../demo/datos/espana/'));
const comun = `${trozos}/comun.json`;
if (!existsSync(comun) || statSync(comun).mtimeMs < statSync(base).mtimeMs) {
  console.error(`Sacando los trozos de toda España en ${trozos}…`);
  const { ficheros, bytes } = exportarPorTrozos(base, trozos);
  console.error(`${ficheros} trozos, ${(bytes / 1e6).toFixed(1)} MB`);
}
const servidor = crearServidor(new Callejero(base, (linea) => console.error(linea)), {
  // El más concreto, antes: se usa el primero que casa.
  estaticos: { '/demo/datos/espana/': trozos, '/demo/': carpeta('../demo/'), '/dist/': carpeta('../dist/') },
});
servidor.listen(puerto, '127.0.0.1', () => console.log(`Demo en http://127.0.0.1:${puerto}/demo/`));
