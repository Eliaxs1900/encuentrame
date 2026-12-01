import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

/** La orden de verdad (`node src/terminal.ts …`), como la ejecuta `npx encuentrame`, con el trozo del INE de las pruebas. */
const TERMINAL = fileURLToPath(new URL('../src/terminal.ts', import.meta.url));
const ZIP = fileURLToPath(new URL('./fixtures/ine-callejero.zip', import.meta.url));
const ejecutar = (...argumentos: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [TERMINAL, ...argumentos], { encoding: 'utf8' });
  return { codigo: status, salida: stdout, errores: stderr };
};

let carpeta = '';
let base = '';
before(() => {
  carpeta = mkdtempSync(join(tmpdir(), 'encuentrame-terminal-'));
  base = join(carpeta, 'callejero.db');
});
after(() => rmSync(carpeta, { recursive: true, force: true }));

describe('la orden «encuentrame»', () => {
  test('importar: lee un zip ya descargado (sin red, con su publicación) y dice qué ha importado', () => {
    const { codigo, salida } = ejecutar('importar', '--zip', ZIP, '--publicacion', '072026', '--salida', base);
    assert.equal(codigo, 0);
    assert.match(salida, /Callejero del INE 07\/2026/);
    assert.match(salida, /municipios, \d+ vías, \d+ tramos/);
  });

  test('info: la publicación, la fecha y la versión de las tablas', () => {
    const { codigo, salida } = ejecutar('info', '--base', base);
    assert.equal(codigo, 0);
    const info = JSON.parse(salida);
    assert.equal(info.publicacion, '072026');
    assert.equal(info.version, '7');
  });

  test('buscar: lo escrito tal cual → el resultado en JSON', () => {
    const { codigo, salida } = ejecutar('buscar', '--base', base, 'calle del arenal 5 madrid');
    assert.equal(codigo, 0);
    const resultado = JSON.parse(salida);
    assert.equal(resultado.estado, 'encontrada');
    assert.equal(resultado.resultados[0].codigoPostal, '28013');
    assert.equal(resultado.resultados[0].poblacion, 'Madrid');
  });

  test('buscar con pistas: la población en su campo', () => {
    const { salida } = ejecutar('buscar', '--base', base, 'passeig de gracia 43', '--poblacion', 'Barcelona');
    const resultado = JSON.parse(salida);
    assert.equal(resultado.estado, 'encontrada');
    assert.equal(resultado.resultados[0].codigoPostal, '08007');
  });

  test('sugerir: lo que empieza como lo escrito, en ese sitio', () => {
    const { codigo, salida } = ejecutar('sugerir', '--base', base, 'passeig de gr', '--poblacion', 'Barcelona');
    assert.equal(codigo, 0);
    const sugerencias = JSON.parse(salida);
    assert.equal(sugerencias.estado, 'ok');
    assert.ok(sugerencias.resultados.some((d: { calle: string }) => /Gr[aà]cia/.test(d.calle)));
  });

  test('info sin base: «disponible: false» y sale con 1', () => {
    const { codigo, salida } = ejecutar('info', '--base', join(carpeta, 'no-existe.db'));
    assert.equal(codigo, 1);
    assert.deepEqual(JSON.parse(salida), { disponible: false });
  });

  test('exportar: unos municipios de una pieza, o toda la base a trozos', () => {
    const datos = join(carpeta, 'datos.json');
    assert.equal(ejecutar('exportar', '--base', base, '--municipios', '28079', '--salida', datos).codigo, 0);
    const { vias } = JSON.parse(readFileSync(datos, 'utf8')) as { vias: [number][] };
    assert.ok(vias.length > 0);
    assert.ok(vias.every(([id]) => Math.floor(id / 100_000) === 28079));
    const trozos = join(carpeta, 'trozos');
    assert.equal(ejecutar('exportar', '--base', base, '--trozos', trozos).codigo, 0);
    for (const trozo of ['comun', 'provincia-28', 'provincia-8', 'espana-0'])
      assert.ok(existsSync(join(trozos, `${trozo}.json`)), trozo);
  });

  test('importar --provincia acepta el nombre o el código', () => {
    const solo = join(carpeta, 'solo-madrid.db');
    const { codigo } = ejecutar(
      'importar',
      '--zip',
      ZIP,
      '--publicacion',
      '072026',
      '--salida',
      solo,
      '--provincia',
      'madrid',
    );
    assert.equal(codigo, 0);
    assert.equal(JSON.parse(ejecutar('info', '--base', solo).salida).provincias, '28');
  });

  test('una opción sin valor o con un valor que no vale: dice cuál, el uso, y sale con 2', () => {
    const malas: [string[], RegExp][] = [
      [['buscar', '--base', '--cp', '28013', 'calle mayor 3'], /falta el valor de --base/],
      [['buscar', 'calle mayor 3', '--base'], /falta el valor de --base/],
      [['servir', '--base', base, '--puerto', 'ocho'], /--puerto: «ocho» no es un puerto/],
      [['servir', '--base', base, '--puerto', '70000'], /--puerto: «70000» no es un puerto/],
      [['exportar', '--base', base, '--municipios', 'madrid'], /--municipios: «madrid» no es un código/],
      [['importar', '--provincia', 'narnia'], /--provincia: no hay ninguna «narnia»/],
      [['importar', '--provincia', '99'], /--provincia: no hay ninguna «99»/],
    ];
    for (const [argumentos, motivo] of malas) {
      const { codigo, errores } = ejecutar(...argumentos);
      assert.equal(codigo, 2, argumentos.join(' '));
      assert.match(errores, motivo, argumentos.join(' '));
      assert.match(errores, /\nUso:/);
    }
  });

  test('sin --base, sin texto o con una orden que no existe: el uso, y sale con 2', () => {
    const malas = [['buscar', 'calle mayor 3'], ['buscar', '--base', base], ['borrar', '--base', base], []];
    for (const argumentos of malas) {
      const { codigo, errores } = ejecutar(...argumentos);
      assert.equal(codigo, 2, argumentos.join(' '));
      assert.match(errores, /^Uso:/);
    }
  });
});
