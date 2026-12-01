import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import * as calle from '../src/calle.ts';
import * as api from '../src/index.ts';
import * as provincias from '../src/provincias.ts';

/** Lo que se puede importar de la librería: si algo se quita o se renombra, es un cambio incompatible. */
describe('la API pública', () => {
  test('el punto de entrada trae la búsqueda, la importación, la actualización y las piezas', () => {
    const esperados = [
      'Callejero',
      'actualizarSiToca',
      'comprobarVersion',
      'EDAD_MAXIMA',
      'empezarActualizaciones',
      'ultimoFallo',
      'VIAS_MINIMAS',
      'separarCalle',
      'textoParaBuscar',
      'VERSION_TABLAS',
      'leerTiposDeVia',
      'construirCallejero',
      'descargarEImportar',
      'exportarDatos',
      'exportarPorTrozos',
      'importarZip',
      'infoDeLaBase',
      'ultimaPublicacion',
      'claveDeCalle',
      'claveDeLugar',
      'clavesDePoblacion',
      'escribirCalle',
      'nombreBienEscrito',
      'nombreDeMunicipio',
      'codigoDeProvincia',
      'nombreDeProvincia',
      'PROVINCIAS',
      'separarProvincia',
      'CLASES_TIPO_VIA',
      'cortesPosibles',
      'palabrasDeLaDireccion',
    ];
    for (const nombre of esperados) assert.ok(nombre in api, `falta ${nombre}`);
    assert.deepEqual(Object.keys(api).sort(), [...esperados].sort(), 'hay exportaciones de más');
  });

  test('las tablas son las de la versión 5', () => {
    assert.equal(api.VERSION_TABLAS, '5');
  });

  test('«encuentrame/calle» y «encuentrame/provincias» dan las mismas piezas que el punto de entrada', () => {
    const delPuntoDeEntrada = new Map(Object.entries(api));
    for (const [nombre, valor] of Object.entries(calle)) assert.equal(delPuntoDeEntrada.get(nombre), valor, nombre);
    const tambienEnElPuntoDeEntrada = ['PROVINCIAS', 'codigoDeProvincia', 'nombreDeProvincia', 'separarProvincia'];
    for (const [nombre, valor] of Object.entries(provincias))
      if (tambienEnElPuntoDeEntrada.includes(nombre)) assert.equal(delPuntoDeEntrada.get(nombre), valor, nombre);
  });

  test('las piezas sueltas funcionan sin base', () => {
    assert.deepEqual(api.separarCalle('C/ Mayor 3, 2ºB'), {
      nombre: 'Mayor',
      tipo: 'C/',
      clase: 'calle',
      portal: 3,
      numero: '3',
      resto: '2ºB',
    });
    assert.equal(api.claveDeCalle('Puerta del Sol'), 'puerta sol');
    assert.equal(api.codigoDeProvincia('Orense'), '32');
    assert.equal(api.PROVINCIAS['28'], 'Madrid');
    assert.equal(api.escribirCalle({ tipo: 'Calle', nombre: 'del Arenal', numero: '5' }), 'Calle del Arenal, 5');
  });

  test('«encuentrame/navegador» no importa nada de Node (funciona en el navegador)', () => {
    const vistos = new Set<string>();
    const deNode: string[] = [];
    const recorrer = (fichero: URL) => {
      if (vistos.has(fichero.href)) return;
      vistos.add(fichero.href);
      for (const [, ruta = ''] of readFileSync(fichero, 'utf8').matchAll(/from '([^']+)'/g)) {
        if (ruta.startsWith('node:')) deNode.push(`${fichero.pathname.split('/src/')[1]} → ${ruta}`);
        else if (ruta.startsWith('.')) recorrer(new URL(ruta, fichero));
      }
    };
    recorrer(new URL('../src/navegador.ts', import.meta.url));
    assert.deepEqual(deNode, []);
    assert.ok(vistos.size > 10, 'recorre sus módulos');
  });

  test('sin base, la búsqueda dice «sin-base» y no rompe', () => {
    const callejero = new api.Callejero(null);
    assert.deepEqual(callejero.buscarTexto('calle mayor 3 madrid'), { estado: 'sin-base', resultados: [] });
    assert.deepEqual(callejero.sugerir({ texto: 'calle may' }), { estado: 'sin-base', total: 0, resultados: [] });
    assert.equal(callejero.atribucion(), null);
  });
});
