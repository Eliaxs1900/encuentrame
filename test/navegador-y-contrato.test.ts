import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Callejero } from '../src/buscador/callejero.ts';
import { exportarDatos, exportarPorTrozos } from '../src/exportar.ts';
import { importarZip } from '../src/importar.ts';
import { CallejeroEnMemoria, CallejeroPorTrozos } from '../src/navegador.ts';
import { crearServidor } from '../src/servidor.ts';

/** El trozo del INE de las pruebas (test/callejero.test.ts), importado a SQLite y exportado a memoria. */
const ZIP = readFileSync(new URL('./fixtures/ine-callejero.zip', import.meta.url));
const TIPOS = new Map([
  ['CALLE', 'CALLE'],
  ['PLAZA', 'PLAZA'],
  ['PG', 'PASSEIG'],
  ['C', 'CARRER'],
  ['AV', 'AVINGUDA'],
]);
let carpeta = '';
let ruta = '';
before(async () => {
  carpeta = mkdtempSync(join(tmpdir(), 'encuentrame-navegador-'));
  ruta = join(carpeta, 'callejero.db');
  await importarZip(ZIP, ruta, { publicacion: '072026', tipos: TIPOS });
});
after(() => rmSync(carpeta, { recursive: true, force: true }));

const TEXTOS = [
  'calle del arenal 5 madrid',
  'c/ del arneal 5, 2ºB madird',
  'mayor 3 madrid',
  'calle mayor 12 alcala',
  'calle del arenal 5 retamares',
  'Passeig de Gràcia s/n, Barcelona',
  'avinguda de madrid 3, 08028',
  'calle del arenal 5',
  'calle inventada de proba 7 madrid',
];
const SUGERIR = [
  { texto: 'are', poblacion: 'Madrid' },
  { texto: 'passeig de gr', poblacion: 'Barcelona' },
  { texto: 'calle de los colegios, madrid' },
  { texto: 'mayor', provincia: 'Madrid' },
  { texto: 'arenal' },
];

describe('en el navegador: la base en memoria', () => {
  test('responde lo mismo que la SQLite, carácter a carácter', () => {
    const conSqlite = new Callejero(ruta);
    const enMemoria = new CallejeroEnMemoria(exportarDatos(ruta));
    for (const texto of TEXTOS)
      assert.equal(JSON.stringify(enMemoria.buscarTexto(texto)), JSON.stringify(conSqlite.buscarTexto(texto)), texto);
    for (const consulta of SUGERIR)
      assert.equal(
        JSON.stringify(enMemoria.sugerir(consulta)),
        JSON.stringify(conSqlite.sugerir(consulta)),
        JSON.stringify(consulta),
      );
    assert.equal(enMemoria.atribucion(), conSqlite.atribucion());
  });

  test('con solo unos municipios, los demás siguen reconociéndose como sitio', () => {
    const datos = exportarDatos(ruta, { municipios: [8019] });
    assert.ok(datos.municipios.length > 1, 'todos los municipios');
    assert.ok(
      datos.vias.every(([id]) => Math.floor(id / 100_000) === 8019),
      'solo las vías de Barcelona',
    );
    const barcelona = new CallejeroEnMemoria(datos);
    assert.equal(barcelona.buscarTexto('passeig de gracia 43 barcelona').estado, 'encontrada');
    assert.equal(barcelona.buscarTexto('calle del arenal 5 madrid').estado, 'ninguna');
  });

  test('unos datos de otra versión de las tablas no valen', () => {
    assert.throws(() => new CallejeroEnMemoria({ ...exportarDatos(ruta), version: '4' }), /versión 4/);
  });
});

describe('en el navegador: toda España a trozos', () => {
  /** Los trozos exportados, con muy pocas vías por trozo para que una clave caiga entre varios. */
  let trozos = '';
  before(() => {
    trozos = join(carpeta, 'trozos');
    exportarPorTrozos(ruta, trozos, { viasPorTrozo: 3 });
  });
  const conTrozos = (cargados: string[] = []) =>
    new CallejeroPorTrozos((nombre) => {
      cargados.push(nombre);
      return JSON.parse(readFileSync(join(trozos, `${nombre}.json`), 'utf8'));
    });

  test('responde lo mismo que la SQLite, carácter a carácter (también sin sitio, en toda España)', () => {
    const conSqlite = new Callejero(ruta);
    const porTrozos = conTrozos();
    for (const texto of [...TEXTOS, 'calle mayor 3', 'colegios 2', 'passeig de gracia 43'])
      assert.equal(JSON.stringify(porTrozos.buscarTexto(texto)), JSON.stringify(conSqlite.buscarTexto(texto)), texto);
    for (const consulta of [...SUGERIR, { texto: 'cal' }, { texto: 'pas' }, { texto: 'mayor 3' }])
      assert.equal(
        JSON.stringify(porTrozos.sugerir(consulta)),
        JSON.stringify(conSqlite.sugerir(consulta)),
        JSON.stringify(consulta),
      );
    assert.equal(porTrozos.atribucion(), conSqlite.atribucion());
  });

  test('carga solo lo que hace falta: lo común y la provincia de la población escrita', () => {
    const cargados: string[] = [];
    const porTrozos = conTrozos(cargados);
    assert.deepEqual(cargados, ['comun']);
    assert.equal(porTrozos.buscarTexto('passeig de gracia 43 barcelona').estado, 'encontrada');
    assert.deepEqual(cargados, ['comun', 'provincia-8']);
  });

  test('unos trozos de otra versión de las tablas no valen', () => {
    const comun = JSON.parse(readFileSync(join(trozos, 'comun.json'), 'utf8'));
    assert.throws(() => new CallejeroPorTrozos(() => ({ ...comun, version: '4' })), /versión 4/);
  });
});

describe('el contrato por HTTP', () => {
  let direccion = '';
  let cerrar: () => void = () => undefined;
  before(async () => {
    // Una carpeta de verdad que servir, al lado de la base (que no se ha de poder pedir).
    mkdirSync(join(carpeta, 'demo'), { recursive: true });
    writeFileSync(join(carpeta, 'demo', 'index.html'), '<p>la demo</p>');
    const servidor = crearServidor(new Callejero(ruta), { estaticos: { '/demo/': join(carpeta, 'demo') } });
    await new Promise<void>((listo) => servidor.listen(0, '127.0.0.1', listo));
    direccion = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
    cerrar = () => void servidor.close();
  });
  after(() => cerrar());
  const preguntar = (cuerpo: string) => fetch(`${direccion}/consulta`, { method: 'POST', body: cuerpo });

  test('POST /consulta: la misma respuesta que la librería, con CORS', async () => {
    const respuesta = await preguntar(JSON.stringify({ operacion: 'buscarTexto', argumentos: ['mayor 3 madrid'] }));
    assert.equal(respuesta.status, 200);
    assert.equal(respuesta.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await respuesta.json(), new Callejero(ruta).buscarTexto('mayor 3 madrid'));
  });

  test('buscar y sugerir por HTTP: lo mismo que la librería', async () => {
    const callejero = new Callejero(ruta);
    const consulta = { calle: 'Calle del Arenal, 5', poblacion: 'Madrid' };
    const buscada = await preguntar(JSON.stringify({ operacion: 'buscar', argumentos: [consulta] }));
    assert.deepEqual(await buscada.json(), callejero.buscar(consulta));
    const escrita = { texto: 'are', poblacion: 'Madrid' };
    const sugeridas = await preguntar(JSON.stringify({ operacion: 'sugerir', argumentos: [escrita, 1] }));
    assert.deepEqual(await sugeridas.json(), callejero.sugerir(escrita, 1));
  });

  test('lo que no es una consulta del contrato: 400', async () => {
    for (const cuerpo of ['{"operacion":"borrar","argumentos":[]}', 'no es json', '{"operacion":"buscar"}'])
      assert.equal((await preguntar(cuerpo)).status, 400, cuerpo);
  });

  test('lo que no es una consulta dice por qué, en JSON', async () => {
    const respuesta = await preguntar('{"operacion":"sugerir","argumentos":[{"texto":"are"},-1]}');
    assert.equal(respuesta.status, 400);
    const { error } = (await respuesta.json()) as { error: string };
    assert.match(error, /el límite/);
  });

  test('una consulta demasiado grande: 413', async () => {
    const texto = 'a'.repeat(70 * 1024);
    const respuesta = await preguntar(JSON.stringify({ operacion: 'buscarTexto', argumentos: [texto] }));
    assert.equal(respuesta.status, 413);
  });

  test('el cuerpo se lee en bytes: una letra partida entre dos trozos llega entera', async () => {
    const cuerpo = Buffer.from(
      JSON.stringify({ operacion: 'buscarTexto', argumentos: ['passeig de gràcia 43 barcelona'] }),
    );
    const partida = cuerpo.indexOf(Buffer.from('à')) + 1;
    const { port } = new URL(direccion);
    const respuesta = await new Promise<string>((terminar, fallar) => {
      const peticion = request({ port, method: 'POST', path: '/consulta' }, (r) => {
        const trozos: Buffer[] = [];
        r.on('data', (trozo: Buffer) => trozos.push(trozo));
        r.on('end', () => terminar(Buffer.concat(trozos).toString('utf8')));
      });
      peticion.on('error', fallar);
      peticion.write(cuerpo.subarray(0, partida));
      setTimeout(() => peticion.end(cuerpo.subarray(partida)), 50);
    });
    const esperada = new Callejero(ruta).buscarTexto('passeig de gràcia 43 barcelona');
    assert.equal(esperada.estado, 'encontrada');
    assert.deepEqual(JSON.parse(respuesta), esperada);
  });

  test('una dirección mal escrita: 400, y el servidor sigue', async () => {
    assert.equal((await fetch(`${direccion}/demo/%E0%A4%A`)).status, 400);
    const respuesta = await preguntar(JSON.stringify({ operacion: 'atribucion', argumentos: [] }));
    assert.equal(respuesta.status, 200);
  });

  test('sirve los ficheros de sus carpetas', async () => {
    for (const pedida of ['/demo/', '/demo/index.html']) {
      const respuesta = await fetch(`${direccion}${pedida}`);
      assert.equal(respuesta.status, 200, pedida);
      assert.equal(respuesta.headers.get('content-type'), 'text/html; charset=utf-8');
      assert.equal(await respuesta.text(), '<p>la demo</p>');
    }
  });

  test('no sirve nada fuera de sus carpetas, aunque exista', async () => {
    assert.ok(existsSync(ruta));
    for (const pedida of [
      '/demo/%2e%2e/callejero.db',
      '/demo/..%2fcallejero.db',
      '/demo/%2e%2e%2fcallejero.db',
      '/callejero.db',
    ])
      assert.equal((await fetch(`${direccion}${pedida}`)).status, 404, pedida);
  });
});

describe('el contrato por la terminal, en tanda', () => {
  test('una consulta por línea, una respuesta por línea', () => {
    const terminal = fileURLToPath(new URL('../src/terminal.ts', import.meta.url));
    const consultas = [
      { operacion: 'buscarTexto', argumentos: ['calle del arenal 5 madrid'] },
      { operacion: 'sugerir', argumentos: [{ texto: 'are', poblacion: 'Madrid' }] },
      { operacion: 'atribucion', argumentos: [] },
    ];
    const { status, stdout } = spawnSync(process.execPath, [terminal, 'consultas', '--base', ruta], {
      input: consultas.map((c) => JSON.stringify(c)).join('\n'),
      encoding: 'utf8',
    });
    assert.equal(status, 0);
    const respuestas = stdout
      .trim()
      .split('\n')
      .map((linea) => JSON.parse(linea));
    const callejero = new Callejero(ruta);
    assert.deepEqual(respuestas, [
      callejero.buscarTexto('calle del arenal 5 madrid'),
      callejero.sugerir({ texto: 'are', poblacion: 'Madrid' }),
      callejero.atribucion(),
    ]);
  });
  test('una línea que no es una consulta responde `{ error }`, la tanda sigue y sale con 2', () => {
    const terminal = fileURLToPath(new URL('../src/terminal.ts', import.meta.url));
    const lineas = [
      JSON.stringify({ operacion: 'atribucion', argumentos: [] }),
      'no es json',
      JSON.stringify({ operacion: 'borrar', argumentos: [] }),
      JSON.stringify({ operacion: 'buscarTexto', argumentos: ['mayor 3 madrid'] }),
    ];
    const { status, stdout } = spawnSync(process.execPath, [terminal, 'consultas', '--base', ruta], {
      input: lineas.join('\n'),
      encoding: 'utf8',
    });
    assert.equal(status, 2);
    const respuestas = stdout
      .trim()
      .split('\n')
      .map((linea) => JSON.parse(linea));
    assert.equal(respuestas.length, 4);
    assert.deepEqual(respuestas[1], { error: 'no es JSON' });
    assert.match(respuestas[2].error, /^no es una consulta del contrato: la operación/);
    assert.deepEqual(respuestas[3], new Callejero(ruta).buscarTexto('mayor 3 madrid'));
  });
});
