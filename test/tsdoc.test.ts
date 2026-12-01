import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

/** El validador de la documentación de la API pública (herramientas/comprobar-tsdoc.mjs), como javadoc. */
const VALIDADOR = fileURLToPath(new URL('../herramientas/comprobar-tsdoc.mjs', import.meta.url));
const validar = (carpeta?: string) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [VALIDADOR, ...(carpeta ? [carpeta] : [])], {
    encoding: 'utf8',
  });
  return { codigo: status, salida: stdout + stderr };
};

const carpeta = mkdtempSync(join(tmpdir(), 'encuentrame-tsdoc-'));
after(() => rmSync(carpeta, { recursive: true, force: true }));

describe('la documentación de la API pública (TSDoc)', () => {
  test('todo lo que sale del paquete está documentado', () => {
    const { codigo, salida } = validar();
    assert.equal(codigo, 0, salida);
    assert.match(salida, /todas documentadas/);
  });

  test('el validador dice qué falta y dónde', () => {
    writeFileSync(join(carpeta, 'package.json'), JSON.stringify({ exports: { '.': { types: './dist/index.d.ts' } } }));
    mkdirSync(join(carpeta, 'src'));
    writeFileSync(
      join(carpeta, 'src', 'index.ts'),
      `/** Suma. */
export function sumar(a: number, b: number): number {
  return a + b;
}

/**
 * Resta.
 *
 * @param x - Uno que ya no está.
 * @returns La resta.
 */
export function restar(a: number): number {
  return a;
}

/**
 * Avisa.
 *
 * @param texto sin el guion.
 */
export function avisar(texto: string): void {
  console.log(texto);
}

export type SinDocumentar = { a: number };

/** Bien: no devuelve nada, y su parámetro está. */
export class Bien {
  /**
   * Con su parámetro.
   *
   * @param valor - El valor.
   */
  constructor(readonly valor: number) {}

  sinDocumentar(): number {
    return this.valor;
  }
}
`,
    );
    const { codigo, salida } = validar(carpeta);
    assert.equal(codigo, 1);
    for (const esperado of [
      'sumar: falta @param a',
      'sumar: falta @param b',
      'sumar: falta @returns',
      'restar: falta @param a',
      'restar: @param x no es un parámetro',
      'avisar: @param texto sin el guion de TSDoc',
      'SinDocumentar: sin comentario',
      'Bien.sinDocumentar: sin comentario',
      'Bien.sinDocumentar: falta @returns',
    ])
      assert.ok(salida.includes(esperado), `falta «${esperado}» en:\n${salida}`);
    assert.doesNotMatch(salida, /Bien \(constructor\)|Bien: /);
  });
});
