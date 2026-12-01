import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { leerConsulta } from '../src/consultas.ts';

describe('leer una consulta que llega de fuera', () => {
  test('las cuatro operaciones, con lo que cuenta: un `null` es que no está y lo que sobra se quita', () => {
    assert.deepEqual(leerConsulta({ operacion: 'buscarTexto', argumentos: ['mayor 3 madrid'] }), {
      consulta: { operacion: 'buscarTexto', argumentos: ['mayor 3 madrid'] },
    });
    assert.deepEqual(
      leerConsulta({
        operacion: 'buscarTexto',
        argumentos: ['mayor 3', { poblacion: 'Madrid', codigoPostal: null, otra: 1 }],
      }),
      { consulta: { operacion: 'buscarTexto', argumentos: ['mayor 3', { poblacion: 'Madrid' }] } },
    );
    assert.deepEqual(leerConsulta({ operacion: 'buscarTexto', argumentos: ['mayor 3', null] }), {
      consulta: { operacion: 'buscarTexto', argumentos: ['mayor 3'] },
    });
    assert.deepEqual(
      leerConsulta({ operacion: 'buscar', argumentos: [{ calle: 'Calle Mayor, 3', provincia: null }] }),
      {
        consulta: { operacion: 'buscar', argumentos: [{ calle: 'Calle Mayor, 3' }] },
      },
    );
    assert.deepEqual(leerConsulta({ operacion: 'sugerir', argumentos: [{ texto: 'are', poblacion: 'Madrid' }, 3] }), {
      consulta: { operacion: 'sugerir', argumentos: [{ texto: 'are', poblacion: 'Madrid' }, 3] },
    });
    assert.deepEqual(leerConsulta({ operacion: 'sugerir', argumentos: [{ texto: 'are' }, null] }), {
      consulta: { operacion: 'sugerir', argumentos: [{ texto: 'are' }] },
    });
    assert.deepEqual(leerConsulta({ operacion: 'atribucion', argumentos: [] }), {
      consulta: { operacion: 'atribucion', argumentos: [] },
    });
  });

  test('lo que no es una consulta del contrato dice por qué', () => {
    const malas: [unknown, RegExp][] = [
      [null, /la consulta tiene que ser un objeto/],
      [['buscarTexto'], /la consulta tiene que ser un objeto/],
      [{ operacion: 'borrar', argumentos: [] }, /la operación tiene que ser/],
      [{ operacion: 'buscar' }, /los argumentos tienen que ser una lista/],
      [{ operacion: 'buscarTexto', argumentos: [] }, /«texto» tiene que ser un texto/],
      [{ operacion: 'buscarTexto', argumentos: [28013] }, /«texto» tiene que ser un texto/],
      [{ operacion: 'buscarTexto', argumentos: ['mayor 3', 'madrid'] }, /«pistas» tiene que ser un objeto/],
      [
        { operacion: 'buscarTexto', argumentos: ['mayor 3', { codigoPostal: 28013 }] },
        /«pistas\.codigoPostal» tiene que ser un texto/,
      ],
      [{ operacion: 'buscarTexto', argumentos: ['mayor 3', {}, 'otro'] }, /2 argumentos como mucho/],
      [{ operacion: 'buscar', argumentos: [{ texto: 'mayor 3' }] }, /«calle» tiene que ser un texto/],
      [{ operacion: 'buscar', argumentos: ['calle mayor 3'] }, /«consulta» tiene que ser un objeto/],
      [{ operacion: 'sugerir', argumentos: [{ texto: 'are' }, -1] }, /el límite/],
      [{ operacion: 'sugerir', argumentos: [{ texto: 'are' }, 2.5] }, /el límite/],
      [{ operacion: 'sugerir', argumentos: [{ texto: 'are' }, '8'] }, /el límite/],
      [{ operacion: 'atribucion', argumentos: ['x'] }, /0 argumentos como mucho/],
    ];
    for (const [valor, motivo] of malas) {
      const leida = leerConsulta(valor);
      assert.ok('error' in leida, JSON.stringify(valor));
      assert.match(leida.error, /^no es una consulta del contrato: /);
      assert.match(leida.error, motivo, JSON.stringify(valor));
    }
  });
});
