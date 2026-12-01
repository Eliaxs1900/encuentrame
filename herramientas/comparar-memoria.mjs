// Compara, carácter a carácter, la librería con la base SQLite y con los mismos datos en el navegador (`navegador.ts`):
// en memoria, o a trozos con `--trozos carpeta` (los de `npx encuentrame exportar --trozos`). Tienen que responder lo
// mismo a todas las consultas de `consultasDePrueba` (comun.mjs).
// Uso: node herramientas/comparar-memoria.mjs <callejero.db> [--trozos carpeta]     → «distintas: 0»
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Callejero } from '../src/buscador/callejero.ts';
import { exportarDatos } from '../src/exportar.ts';
import { CallejeroEnMemoria, CallejeroPorTrozos } from '../src/navegador.ts';
import { PROVINCIAS } from '../src/provincias.ts';
import { compararVersiones, consultasDePrueba } from './comun.mjs';

const [base, opcion, trozos] = process.argv.slice(2);
if (!base || (opcion && (opcion !== '--trozos' || !trozos))) {
  console.error('Uso: node herramientas/comparar-memoria.mjs <callejero.db> [--trozos carpeta]');
  process.exit(2);
}
const conSqlite = new Callejero(base);
const enMemoria = trozos
  ? new CallejeroPorTrozos((nombre) => JSON.parse(readFileSync(join(trozos, `${nombre}.json`), 'utf8')))
  : new CallejeroEnMemoria(exportarDatos(base));
const preguntar =
  (callejero) =>
  ({ operacion, argumentos }) =>
    callejero[operacion](...argumentos);
const resumen = compararVersiones(consultasDePrueba(base, PROVINCIAS), preguntar(conSqlite), preguntar(enMemoria));
console.log(JSON.stringify(resumen, null, 1));
process.exit(resumen.distintas === 0 ? 0 : 1);
