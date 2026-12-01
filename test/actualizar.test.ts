import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, describe, test } from 'node:test';
import {
  actualizarSiToca,
  comprobarVersion,
  empezarActualizaciones,
  tocaMirar,
  ultimoFallo,
} from '../src/actualizar.ts';
import { VERSION_TABLAS } from '../src/esquema.ts';
import { importarZip, infoDeLaBase } from '../src/importar.ts';

/** El trozo del callejero del INE de las pruebas (test/callejero.test.ts) hace de «zip publicado». */
const ZIP = readFileSync(new URL('./fixtures/ine-callejero.zip', import.meta.url));
const carpeta = mkdtempSync(join(tmpdir(), 'encuentrame-actualizar-'));
after(() => rmSync(carpeta, { recursive: true, force: true }));

/** Un INE de mentira: la página dice qué publicación es la última; el zip, como venga (`zip: null` → 500). */
function ine(ultima: string, zip: Buffer | null = ZIP) {
  const pedidas: string[] = [];
  const fetcher = (async (entrada: string | URL | Request) => {
    const url = String(entrada);
    pedidas.push(url);
    if (url.includes('index.htm')) return new Response(`<option value="/x/caj_esp_${ultima}.zip">`);
    if (url.endsWith(`caj_esp_${ultima}.zip`) && zip) return new Response(new Uint8Array(zip));
    return new Response('no', { status: url.endsWith('.zip') ? 500 : 404 });
  }) as typeof fetch;
  return { fetcher, pedidas };
}

const reloj = (iso: string) => () => Date.parse(iso);
let n = 0;
async function baseImportada(publicacion: string, importada: string) {
  const ruta = join(carpeta, `callejero-${n++}.db`);
  await importarZip(ZIP, ruta, { publicacion, ahora: () => new Date(importada) });
  return ruta;
}
const opciones = { registrar: () => undefined, viasMinimas: 1 };

describe('poner al día el callejero', () => {
  test('reciente y sin publicación nueva: no se descarga nada', async () => {
    const ruta = await baseImportada('072026', '2026-08-20T03:00:00Z');
    const { fetcher, pedidas } = ine('072026');
    const resultado = await actualizarSiToca(ruta, { ...opciones, fetcher, ahora: reloj('2026-11-30T10:00:00Z') });
    assert.equal(resultado, 'al-dia');
    assert.equal(pedidas.filter((url) => url.endsWith('.zip')).length, 0);
  });

  test('el INE ha publicado otra: se descarga e importa, y la base dice cuál es', async () => {
    const ruta = await baseImportada('012026', '2026-02-10T03:00:00Z');
    const { fetcher } = ine('072026');
    const resultado = await actualizarSiToca(ruta, { ...opciones, fetcher, ahora: reloj('2026-11-30T10:00:00Z') });
    assert.equal(resultado, 'actualizado');
    assert.deepEqual(infoDeLaBase(ruta), {
      publicacion: '072026',
      importada: '2026-11-30T10:00:00.000Z',
      provincias: 'todas',
      version: VERSION_TABLAS,
    });
  });

  test('una base de otra versión de las tablas se rehace, aunque sea la misma publicación', async () => {
    const ruta = await baseImportada('072026', '2026-11-29T03:00:00Z');
    const db = new DatabaseSync(ruta);
    db.exec("UPDATE meta SET valor = '4' WHERE clave = 'version'; DROP TABLE lugar;");
    db.close();
    const { fetcher } = ine('072026');
    const resultado = await actualizarSiToca(ruta, { ...opciones, fetcher, ahora: reloj('2026-11-30T10:00:00Z') });
    assert.equal(resultado, 'actualizado');
    assert.equal(infoDeLaBase(ruta)?.version, VERSION_TABLAS);
  });

  test('con más de un año, se vuelve a importar aunque no haya otra', async () => {
    const ruta = await baseImportada('072026', '2025-11-01T03:00:00Z');
    const { fetcher } = ine('072026');
    const resultado = await actualizarSiToca(ruta, { ...opciones, fetcher, ahora: reloj('2026-11-30T10:00:00Z') });
    assert.equal(resultado, 'actualizado');
    assert.equal(infoDeLaBase(ruta)?.importada, '2026-11-30T10:00:00.000Z');
  });

  test('si falla, se queda la anterior y queda el fallo (ultimoFallo); al día siguiente, se reintenta', async () => {
    const ruta = await baseImportada('072026', '2026-08-20T03:00:00Z');
    const { fetcher } = ine('012027', null);
    const ahora = reloj('2027-02-15T10:00:00Z');
    const lineas: string[] = [];
    const registrar = (linea: string) => void lineas.push(linea);
    assert.equal(await actualizarSiToca(ruta, { ...opciones, fetcher, ahora, registrar }), 'fallido');
    // A mano no se reintenta: el aviso no lo promete.
    assert.match(lineas.join('\n'), /no se ha podido actualizar \(se queda el que había\)/);
    assert.doesNotMatch(lineas.join('\n'), /mañana/);
    assert.equal(infoDeLaBase(ruta)?.publicacion, '072026');
    assert.equal(existsSync(`${ruta}.tmp`), false);
    assert.equal(ultimoFallo()?.cuando, '2027-02-15T10:00:00.000Z');

    // Al día siguiente, el INE ya lo sirve: se importa y el aviso se va.
    const arreglado = ine('012027');
    const resultado = await actualizarSiToca(ruta, {
      ...opciones,
      fetcher: arreglado.fetcher,
      ahora: reloj('2027-02-16T10:00:00Z'),
    });
    assert.equal(resultado, 'actualizado');
    assert.equal(ultimoFallo(), null);
    assert.equal(infoDeLaBase(ruta)?.publicacion, '012027');
  });

  test('un zip que no está entero no sustituye a la base', async () => {
    const ruta = await baseImportada('012026', '2026-02-10T03:00:00Z');
    const { fetcher } = ine('072026');
    // Sin `viasMinimas`: lo de verdad, toda España, más de 500.000 vías (el de las pruebas trae unas pocas).
    const resultado = await actualizarSiToca(ruta, {
      registrar: () => undefined,
      fetcher,
      ahora: reloj('2026-11-30T10:00:00Z'),
    });
    assert.equal(resultado, 'fallido');
    assert.equal(infoDeLaBase(ruta)?.publicacion, '012026');
    assert.match(ultimoFallo()?.motivo ?? '', /no está entero/);
  });

  test('algo que no es un zip, tampoco', async () => {
    const ruta = await baseImportada('012026', '2026-02-10T03:00:00Z');
    const { fetcher } = ine('072026', Buffer.from('<html>error</html>'));
    const resultado = await actualizarSiToca(ruta, { ...opciones, fetcher, ahora: reloj('2026-11-30T10:00:00Z') });
    assert.equal(resultado, 'fallido');
    assert.equal(infoDeLaBase(ruta)?.publicacion, '012026');
  });
});

describe('comprobar contra el INE, sin descargar nada', () => {
  test('al día: lo dice y no pide ningún zip', async () => {
    const ruta = await baseImportada('072026', '2026-08-20T03:00:00Z');
    const { fetcher, pedidas } = ine('072026');
    const comprobacion = await comprobarVersion(ruta, { fetcher, ahora: reloj('2026-11-30T10:00:00Z') });
    assert.deepEqual(
      { ine: comprobacion.ine, alDia: comprobacion.alDia, motivo: comprobacion.motivo },
      { ine: '072026', alDia: true, motivo: 'al-dia' },
    );
    assert.equal(comprobacion.base?.publicacion, '072026');
    assert.equal(pedidas.length, 1);
  });

  test('hay otra publicación: lo dice, pero la base no cambia', async () => {
    const ruta = await baseImportada('012026', '2026-02-10T03:00:00Z');
    const { fetcher, pedidas } = ine('072026');
    const comprobacion = await comprobarVersion(ruta, { fetcher, ahora: reloj('2026-11-30T10:00:00Z') });
    assert.deepEqual([comprobacion.alDia, comprobacion.motivo], [false, 'hay-otra']);
    assert.equal(pedidas.filter((url) => url.endsWith('.zip')).length, 0);
    assert.equal(infoDeLaBase(ruta)?.publicacion, '012026');
  });

  test('sin base', async () => {
    const { fetcher } = ine('072026');
    const comprobacion = await comprobarVersion(join(carpeta, 'no-hay.db'), { fetcher });
    assert.deepEqual([comprobacion.base, comprobacion.alDia, comprobacion.motivo], [null, false, 'sin-base']);
  });
});

describe('la actualización automática', () => {
  test('viene apagada: sin encenderla no hace nada', () => {
    const lineas: string[] = [];
    const parar = empezarActualizaciones(join(carpeta, 'no-hay.db'), { registrar: (linea) => lineas.push(linea) });
    parar();
    assert.deepEqual(lineas, []);
  });

  test('encendida, solo pregunta al INE cuando toca una publicación nueva', () => {
    const base = {
      publicacion: '072026',
      importada: '2026-08-20T03:00:00Z',
      provincias: 'todas',
      version: VERSION_TABLAS,
    };
    // La de julio de 2026: la siguiente sale en enero de 2027.
    assert.equal(tocaMirar(base, Date.parse('2026-12-31T23:59:59Z')), false);
    assert.equal(tocaMirar(base, Date.parse('2027-01-01T00:00:00Z')), true);
    // La de enero: la siguiente, en julio del mismo año.
    assert.equal(tocaMirar({ ...base, publicacion: '012027' }, Date.parse('2027-06-30T12:00:00Z')), false);
    assert.equal(tocaMirar({ ...base, publicacion: '012027' }, Date.parse('2027-07-01T00:00:00Z')), true);
    // Sin base, de otra versión de las tablas o con más de un año, siempre.
    assert.equal(tocaMirar(null, Date.parse('2026-12-01T00:00:00Z')), true);
    assert.equal(tocaMirar({ ...base, version: '4' }, Date.parse('2026-12-01T00:00:00Z')), true);
    assert.equal(tocaMirar({ ...base, importada: '2025-08-01T00:00:00Z' }, Date.parse('2026-12-01T00:00:00Z')), true);
  });
});
