import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { Callejero } from '../src/buscador/callejero.ts';
import { lecturasPosibles } from '../src/buscador/lecturas.ts';
import { separarCalle } from '../src/calle.ts';
import { tipoParaMostrar } from '../src/diccionario-tipos.ts';
import { construirCallejero, importarZip } from '../src/importar.ts';
import { claveDeCalle, claveDeLugar, conTildesDe, nombreBienEscrito, nombreDeMunicipio } from '../src/nombres.ts';
import type { Consulta } from '../src/tipos.ts';
import { cortesPosibles, type Pistas } from '../src/trocear.ts';
import { ficherosDelZip } from '../src/zip.ts';

/**
 * Un trozo del Callejero del Censo Electoral del INE (julio de 2026, CC BY 4.0), tal cual viene, hecho con
 * `herramientas/hacer-fixture.py`. Tiene calles conocidas de Madrid y de Barcelona, y alguna de su provincia, cada
 * una por lo que prueba:
 *
 * - la calle y la plaza Mayor de Madrid;
 * - la calle del Arenal de Madrid y la de Pozuelo de Alarcón (con Retamares, un núcleo de Pozuelo);
 * - la calle Mayor de Alcalá de Henares, y, sin calles, Alcalá la Real y Alcalá del Júcar (para «alcala» a secas);
 * - la calle de los Colegios de Alcalá de Henares, que no está en la capital (para «… madrid» en toda la provincia);
 * - el passeig de Gràcia (dos códigos postales), el carrer de l'Hospital y la avinguda de Madrid de Barcelona.
 */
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
  carpeta = mkdtempSync(join(tmpdir(), 'encuentrame-'));
  ruta = join(carpeta, 'callejero.db');
  await importarZip(ZIP, ruta, { publicacion: '072026', tipos: TIPOS });
});
after(() => rmSync(carpeta, { recursive: true, force: true }));

/**
 * Lo pegado en un formulario, ya repartido en sus campos (calle, código postal, población y provincia), y buscado en
 * el callejero. El reparto lo hace quien usa la librería; aquí va fijo.
 */
const PEGADAS: Record<string, Consulta> = {
  'calle del arenal, 5 madrid': { calle: 'Calle del Arenal, 5', provincia: 'Madrid' },
  'calle del arenal, 5, 28013': { calle: 'Calle del Arenal, 5', codigoPostal: '28013', provincia: 'Madrid' },
  'C/ Mayor 3, 2ºB, 28013 Madrid': {
    calle: 'C/ Mayor, 3, 2ºB',
    codigoPostal: '28013',
    poblacion: 'Madrid',
    provincia: 'Madrid',
  },
  "Carrer de l'Hospital 10, 08001 Barcelona": {
    calle: "Carrer de l'Hospital, 10",
    codigoPostal: '08001',
    poblacion: 'Barcelona',
    provincia: 'Barcelona',
  },
  'Mayor 3, Madrid': { calle: 'Mayor, 3', provincia: 'Madrid' },
  'calle mayor 3, madrid': { calle: 'Calle Mayor, 3', provincia: 'Madrid' },
  'Passeig de Gràcia s/n, Barcelona': { calle: 'Passeig de Gràcia, s/n', provincia: 'Barcelona' },
  'Calle Inventada de Proba 7, Madrid': { calle: 'Calle Inventada de Proba, 7', provincia: 'Madrid' },
};
function buscarPegada(callejero: Callejero, texto: string) {
  const consulta = PEGADAS[texto];
  if (!consulta) throw new Error(`Falta el reparto de «${texto}» en PEGADAS`);
  return callejero.buscar(consulta);
}

describe('la calle por piezas', () => {
  test('tipo, nombre, número y piso', () => {
    assert.deepEqual(separarCalle('C/ Mayor 3, 2ºB'), {
      tipo: 'C/',
      clase: 'calle',
      nombre: 'Mayor',
      numero: '3',
      portal: 3,
      resto: '2ºB',
    });
    assert.equal(separarCalle('Calle 3 de Mayo 4').nombre, '3 de Mayo');
    assert.equal(separarCalle('Calle 3 de Mayo 4').portal, 4);
    assert.equal(separarCalle('Pg. de Gràcia s/n').sinNumero, true);
    assert.equal(separarCalle('Pg. de Gràcia s/n').clase, 'paseo');
    assert.equal(separarCalle('Calle Mayor 12 B').letra, 'B');
    assert.equal(separarCalle('Arenal, 5').tipo, undefined);
  });

  test('los nombres se comparan sin tildes ni partículas, como los escribe el INE', () => {
    assert.equal(claveDeCalle(separarCalle("Carrer de l'Hospital").nombre), claveDeCalle("HOSPITAL (DE L')"));
    assert.equal(claveDeCalle('del Arenal'), claveDeCalle('ARENAL'));
    assert.equal(claveDeCalle('Puerta del Sol'), 'puerta sol');
  });

  test('un tipo de dos palabras con solo el número detrás también es el nombre: «Gran Vía 4», nº 4', () => {
    const lecturas = (texto: string) =>
      lecturasPosibles(separarCalle(texto)).todas.map(({ tipo, nombre, portal, resto }) => ({
        tipo,
        nombre,
        portal,
        resto,
      }));
    // La principal es la del tipo («gran vía», como la de les Corts Catalanes) y la calle «4»; la otra, la Gran Vía, nº 4.
    assert.deepEqual(lecturas('Gran Vía 4, 2ºB').slice(0, 2), [
      { tipo: 'Gran Vía', nombre: '4, 2ºB', portal: undefined, resto: undefined },
      { tipo: undefined, nombre: 'Gran Vía', portal: 4, resto: '2ºB' },
    ]);
    // Un tipo de dos palabras, también el corto con el resto de nombre: «camino Nuevo 1» es el camino Nuevo, nº 1.
    assert.deepEqual(
      lecturas('camino Nuevo 1').find((lectura) => lectura.tipo === 'camino'),
      { tipo: 'camino', nombre: 'Nuevo', portal: 1, resto: undefined },
    );
    // Con un nombre detrás del tipo, nada cambia. Con un tipo de una palabra, tampoco: «Ronda 7» es la calle «7».
    assert.equal(lecturas('Gran Via de les Corts Catalanes 600')[0]?.nombre, 'de les Corts Catalanes');
    assert.ok(!lecturas('Ronda 7').some((lectura) => lectura.nombre === 'Ronda' && lectura.portal === 7));
  });
});

describe('importar el callejero del INE', () => {
  test('lee el zip y guarda municipios, vías y tramos', async () => {
    assert.deepEqual(
      ficherosDelZip(ZIP).map((fichero) => fichero.nombre.split('/').at(-1)),
      ['UP.D260630.G260702', 'VIAS.D260630.G260702', 'TRAM.D260630.G260702'],
    );
    const informe = await importarZip(ZIP, join(carpeta, 'otra.db'), {
      publicacion: '072026',
      provincias: new Set(['28']),
    });
    assert.deepEqual([informe.municipios, informe.vias], [3, 6]);
    assert.ok(informe.tramos > 0);
  });

  test('si falla a medias, borra el .tmp y la base anterior se queda como estaba', async () => {
    const salida = join(carpeta, 'a-medias.db');
    writeFileSync(salida, 'la anterior');
    async function* cortada(): AsyncGenerator<string> {
      yield '';
      throw new Error('se cortó la descarga');
    }
    const fuentes = { unidadesPoblacionales: cortada(), vias: cortada(), tramos: cortada(), tipos: new Map() };
    await assert.rejects(construirCallejero(fuentes, salida, { publicacion: '072026' }), /se cortó la descarga/);
    assert.equal(existsSync(`${salida}.tmp`), false);
    assert.equal(readFileSync(salida, 'utf8'), 'la anterior');
  });

  test('una base que no se puede abrir avisa una vez, hasta que el fichero cambia', () => {
    const vieja = join(carpeta, 'de-otra-version.db');
    copyFileSync(ruta, vieja);
    const db = new DatabaseSync(vieja);
    db.exec("UPDATE meta SET valor = '4' WHERE clave = 'version'");
    db.close();
    const avisos: string[] = [];
    const callejero = new Callejero(vieja, (linea) => avisos.push(linea));
    for (let i = 0; i < 3; i++) assert.equal(callejero.buscarTexto('calle del arenal 5 madrid').estado, 'sin-base');
    assert.equal(avisos.length, 1);
    assert.match(avisos[0] ?? '', /no se puede abrir la base/);
    // Otro fichero (se ha vuelto a importar): se intenta otra vez.
    utimesSync(vieja, new Date(), new Date(Date.now() + 60_000));
    callejero.buscarTexto('calle del arenal 5 madrid');
    assert.equal(avisos.length, 2);
  });

  test('nombres de municipio como se escriben', () => {
    assert.equal(nombreDeMunicipio('CORUÑA (A)'), 'A Coruña');
    assert.equal(nombreDeMunicipio('ESCORIAL (EL)'), 'El Escorial');
    assert.equal(
      nombreDeMunicipio('CASTELLÓ DE LA PLANA/CASTELLÓN DE LA PLANA'),
      'Castelló de la Plana/Castellón de la Plana',
    );
    assert.equal(nombreDeMunicipio('ALCALÁ DE HENARES'), 'Alcalá de Henares');
  });
});

describe('callejero (en local, con el del INE)', () => {
  test('con una errata, «parecidas»: la buena entre ellas, para ofrecerla y no rellenar sola', () => {
    const callejero = new Callejero(ruta);
    assert.deepEqual(callejero.buscarTexto('calle del arneal 5 madrid'), {
      estado: 'parecidas',
      resultados: [{ calle: 'Calle Arenal, 5', codigoPostal: '28013', poblacion: 'Madrid', provincia: 'Madrid' }],
    });
    const mayor = callejero.buscarTexto('calle mayr 3 madrid');
    assert.equal(mayor.estado, 'parecidas');
    assert.ok(mayor.resultados.some((direccion) => direccion.calle === 'Calle Mayor, 3'));
  });

  test('sugerir sin sitio: con menos de 3 letras, «falta-sitio»; con 3, en toda España', () => {
    const callejero = new Callejero(ruta);
    assert.deepEqual(callejero.sugerir({ texto: 'ma' }), { estado: 'falta-sitio', total: 0, resultados: [] });
    const enEspana = callejero.sugerir({ texto: 'are' });
    assert.equal(enEspana.estado, 'ok');
    assert.deepEqual(
      enEspana.resultados.map((direccion) => direccion.poblacion),
      ['Madrid', 'Pozuelo de Alarcón'],
    );
  });

  test('sugerir con un límite negativo no da ninguna (no «todas menos las últimas»)', () => {
    const callejero = new Callejero(ruta);
    const todas = callejero.sugerir({ texto: 'are', poblacion: 'Madrid' });
    assert.ok(todas.resultados.length > 0);
    assert.deepEqual(callejero.sugerir({ texto: 'are', poblacion: 'Madrid' }, -1), { ...todas, resultados: [] });
  });

  test('«calle del arenal, 5 madrid»: una sola, con su código postal', () => {
    assert.deepEqual(buscarPegada(new Callejero(ruta), 'calle del arenal, 5 madrid'), {
      estado: 'encontrada',
      resultados: [{ calle: 'Calle del Arenal, 5', codigoPostal: '28013', poblacion: 'Madrid', provincia: 'Madrid' }],
    });
    // Con el código postal en vez de la ciudad, lo mismo.
    assert.equal(buscarPegada(new Callejero(ruta), 'calle del arenal, 5, 28013').resultados[0]?.poblacion, 'Madrid');
  });

  test('«madrid» es primero la capital; en Pozuelo de Alarcón hay otra calle igual', () => {
    const pozuelo = new Callejero(ruta).buscar({ calle: 'Calle del Arenal, 5', poblacion: 'Pozuelo de Alarcón' });
    assert.equal(pozuelo.estado, 'encontrada');
    assert.equal(pozuelo.resultados[0]?.codigoPostal, '28223');
  });

  test('el número cuenta: impares y pares, cada uno en su tramo', () => {
    const impar = new Callejero(ruta).buscar({ calle: 'Calle del Arenal, 21', poblacion: 'Madrid' });
    assert.equal(impar.resultados[0]?.codigoPostal, '28013');
  });

  test('lo escrito se respeta: su tipo de vía y su piso; el código postal es el del tramo', () => {
    assert.deepEqual(buscarPegada(new Callejero(ruta), 'C/ Mayor 3, 2ºB, 28013 Madrid').resultados, [
      { calle: 'C/ Mayor, 3, 2ºB', codigoPostal: '28013', poblacion: 'Madrid', provincia: 'Madrid' },
    ]);
  });

  test("«Carrer de l'Hospital» es el «CARRER HOSPITAL (DE L')» del INE", () => {
    const resultado = buscarPegada(new Callejero(ruta), "Carrer de l'Hospital 10, 08001 Barcelona");
    assert.equal(resultado.estado, 'encontrada');
    assert.equal(resultado.resultados[0]?.codigoPostal, '08001');
    assert.equal(resultado.resultados[0]?.poblacion, 'Barcelona');
  });

  test('varios posibles: la calle y la plaza Mayor, a elegir', () => {
    const resultado = buscarPegada(new Callejero(ruta), 'Mayor 3, Madrid');
    assert.equal(resultado.estado, 'elegir');
    assert.deepEqual(
      resultado.resultados.map((direccion) => direccion.calle),
      ['Plaza Mayor, 3', 'Calle Mayor, 3'],
    );
    // Con el tipo escrito, solo la calle.
    assert.equal(buscarPegada(new Callejero(ruta), 'calle mayor 3, madrid').estado, 'encontrada');
  });

  test('vía sin número con dos códigos postales: a elegir', () => {
    const resultado = buscarPegada(new Callejero(ruta), 'Passeig de Gràcia s/n, Barcelona');
    assert.equal(resultado.estado, 'elegir');
    assert.deepEqual(
      resultado.resultados.map((direccion) => [direccion.calle, direccion.codigoPostal]),
      [
        ['Passeig de Gràcia, s/n', '08007'],
        ['Passeig de Gràcia, s/n', '08008'],
      ],
    );
  });

  test('un número que no está en ningún tramo: la vía, con su código postal si solo tiene uno', () => {
    assert.deepEqual(new Callejero(ruta).buscar({ calle: 'Calle del Arenal, 999', poblacion: 'Madrid' }), {
      estado: 'encontrada',
      resultados: [{ calle: 'Calle del Arenal, 999', codigoPostal: '28013', poblacion: 'Madrid', provincia: 'Madrid' }],
    });
  });

  test('una calle que no existe, o sin sitio: nada', () => {
    const callejero = new Callejero(ruta);
    assert.deepEqual(buscarPegada(callejero, 'Calle Inventada de Proba 7, Madrid'), {
      estado: 'ninguna',
      resultados: [],
    });
    assert.deepEqual(callejero.buscar({ calle: 'Calle Mayor, 3' }), { estado: 'ninguna', resultados: [] });
  });

  test('sin la base importada: «sin-base», una línea en el registro y sigue', () => {
    const avisos: string[] = [];
    const callejero = new Callejero(join(carpeta, 'no-esta.db'), (linea) => avisos.push(linea));
    const consulta = { calle: 'Calle del Arenal, 5', provincia: 'Madrid' };
    assert.deepEqual(callejero.buscar(consulta), { estado: 'sin-base', resultados: [] });
    assert.deepEqual(callejero.buscar(consulta), { estado: 'sin-base', resultados: [] });
    assert.deepEqual(avisos, ['callejero: no hay base importada (npx encuentrame importar)']);
  });

  test('la atribución que pide la licencia del INE', () => {
    assert.match(new Callejero(ruta).atribucion() ?? '', /INE/);
  });
});

/** Lo escrito, buscado tal cual: «calle · CP población (provincia)» de cada resultado. */
function tal(callejero: Callejero, texto: string, pistas: Pistas = {}) {
  const resultado = callejero.buscarTexto(texto, pistas);
  return [
    resultado.estado,
    ...resultado.resultados.map((d) => `${d.calle} · ${d.codigoPostal} ${d.poblacion} (${d.provincia})`),
  ];
}

describe('texto libre: qué es calle, número, población, provincia o CP', () => {
  const ARENAL = 'Calle del Arenal, 5 · 28013 Madrid (Madrid)';
  const casos: [string, string[]][] = [
    // Sin comas: el número separa la calle del sitio.
    ['calle del arenal 5 madrid', ['encontrada', ARENAL]],
    ['calle del arenal, 5 - madrid', ['encontrada', ARENAL]],
    ['calle del arenal 5, madrid', ['encontrada', ARENAL]],
    ['c/ del arenal nº5 madrid madrid', ['encontrada', 'C/ del Arenal, 5 · 28013 Madrid (Madrid)']],
    ['CALLE DEL ARENAL 5 MADRID', ['encontrada', ARENAL]],
    // El código postal, esté donde esté.
    ['calle del arenal 28013', ['encontrada', 'Calle del Arenal · 28013 Madrid (Madrid)']],
    ['calle del arenal 5 28013', ['encontrada', ARENAL]],
    // Sin número: las últimas palabras son el sitio.
    ['calle del arenal madrid', ['encontrada', 'Calle del Arenal · 28013 Madrid (Madrid)']],
    // La población y la provincia, repetidas, tras una coma o entre paréntesis.
    ['Calle del Arenal, 5 madrid madrid', ['encontrada', ARENAL]],
    ['Calle del Arenal 5, Madrid (Madrid)', ['encontrada', ARENAL]],
    ['Calle del Arenal 5 - 28013 Madrid', ['encontrada', ARENAL]],
    ['C/ del Arenal nº 5, 28013, Madrid, Madrid', ['encontrada', 'C/ del Arenal, 5 · 28013 Madrid (Madrid)']],
    [
      'calle del arenal 5 pozuelo de alarcon',
      ['encontrada', 'Calle del Arenal, 5 · 28223 Pozuelo de Alarcón (Madrid)'],
    ],
    // Municipios de varias palabras, o el principio del nombre: decide la calle.
    ['calle mayor 12 alcala', ['encontrada', 'Calle Mayor, 12 · 28801 Alcalá de Henares (Madrid)']],
    ['calle mayor 12 alcala de henares', ['encontrada', 'Calle Mayor, 12 · 28801 Alcalá de Henares (Madrid)']],
    // Sin tildes, las del callejero si las trae (el INE escribe «GRACIA», sin tilde).
    ['passeig de gracia 43 barcelona', ['encontrada', 'Passeig de Gracia, 43 · 08007 Barcelona (Barcelona)']],
    // Un núcleo de población (no es municipio): Retamares, en Pozuelo de Alarcón.
    ['calle del arenal 5 retamares', ['encontrada', 'Calle del Arenal, 5 · 28223 Retamares (Madrid)']],
    // Una calle que se llama como un municipio no se confunde con él.
    ['Avinguda de Madrid 3 Barcelona', ['encontrada', 'Avinguda de Madrid, 3 · 08028 Barcelona (Barcelona)']],
    ['avinguda de madrid 3, 08028', ['encontrada', 'Avinguda de Madrid, 3 · 08028 Barcelona (Barcelona)']],
    // Varias: a elegir.
    ['mayor 3 madrid', ['elegir', 'Plaza Mayor, 3 · 28012 Madrid (Madrid)', 'Calle Mayor, 3 · 28013 Madrid (Madrid)']],
    // Sin sitio: en toda España; se pregunta, nunca se rellena sola.
    ['calle del arenal 5', ['elegir', ARENAL]],
    // Nada: una calle que no existe.
    ['calle inventada de proba 7 madrid', ['ninguna']],
  ];
  for (const [texto, esperado] of casos) {
    test(texto, () => assert.deepEqual(tal(new Callejero(ruta), texto), esperado));
  }

  test('los campos de CP, población y provincia valen de pista si lo escrito no trae sitio', () => {
    assert.deepEqual(tal(new Callejero(ruta), 'Calle del Arenal, 5', { poblacion: 'Madrid' }), ['encontrada', ARENAL]);
    assert.deepEqual(tal(new Callejero(ruta), 'calle del arenal 5', { codigoPostal: '28013' }), ['encontrada', ARENAL]);
    // Si lo escrito trae sitio, manda lo escrito.
    assert.deepEqual(tal(new Callejero(ruta), 'calle del arenal 5 madrid', { poblacion: 'Pozuelo de Alarcón' }), [
      'encontrada',
      ARENAL,
    ]);
  });

  test('los cortes que se prueban', () => {
    assert.deepEqual(cortesPosibles('c/ del arenal nº5 pozuelo de alarcon madrid'), [
      { calle: 'c/ del arenal 5', poblacion: 'pozuelo de alarcon', provincia: 'madrid' },
      { calle: 'c/ del arenal 5', poblacion: 'pozuelo de alarcon madrid' },
    ]);
    // El piso y la puerta van con la calle; la «a» de «a coruña» es del sitio, no la letra del portal.
    assert.equal(cortesPosibles('calle del arenal 19 2º b madrid')[0]?.calle, 'calle del arenal 19, 2º b');
    assert.deepEqual(cortesPosibles('calle real 12 a coruña')[0], { calle: 'calle real 12', provincia: 'a coruña' });
    assert.equal(cortesPosibles('calle mayor 12 b madrid')[0]?.calle, 'calle mayor 12 b');
  });

  test('cada búsqueda, en milisegundos', () => {
    const callejero = new Callejero(ruta);
    callejero.buscarTexto('calle del arenal 5 madrid');
    const empezo = performance.now();
    for (const [texto] of casos) callejero.buscarTexto(texto);
    assert.ok((performance.now() - empezo) / casos.length < 20);
  });
});

describe('autocompletado con el sitio escrito en el texto', () => {
  /** «calle · población» de cada sugerencia. */
  const sugeridas = (texto: string) =>
    new Callejero(ruta).sugerir({ texto }).resultados.map((d) => `${d.calle} · ${d.poblacion}`);

  test('el sitio al final o tras una coma es la población', () => {
    assert.deepEqual(sugeridas('calle del arenal, pozuelo'), ['Calle Arenal · Pozuelo de Alarcón']);
    assert.deepEqual(sugeridas('calle del arenal pozuelo de alarcon'), ['Calle Arenal · Pozuelo de Alarcón']);
  });

  test('si se llama como la provincia y en esa población no hay, en toda la provincia', () => {
    // En Madrid capital no hay calle de los Colegios; en Alcalá de Henares, sí.
    assert.deepEqual(sugeridas('calle de los colegios, madrid'), ['Calle Colegios · Alcalá de Henares']);
    assert.deepEqual(sugeridas('calle de los colegios madrid'), ['Calle Colegios · Alcalá de Henares']);
    // Si en la capital hay, solo la de la capital.
    assert.deepEqual(sugeridas('calle del arenal madrid'), ['Calle Arenal · Madrid']);
  });

  test('«5 y 7» son dos portales; una palabra que empieza como un piso no es un piso', () => {
    assert.equal(separarCalle('calle del arenal 5 y 7').numero, '5 y 7');
    assert.equal(separarCalle('calle mayor 3 escalona').portal, undefined);
    assert.equal(separarCalle('calle mayor 3, 2º izq').resto, '2º izq');
    const { estado, resultados } = new Callejero(ruta).buscarTexto('calle del arenal 5 y 7 madrid');
    assert.equal(estado, 'encontrada');
    assert.match(resultados[0]?.calle ?? '', /Arenal, 5 y 7$/);
  });

  test('las parecidas, también con el número delante', () => {
    const parecidas = (texto: string) => new Callejero(ruta).buscarTexto(texto);
    const detras = parecidas('calle del arnal 5 madrid');
    assert.equal(detras.estado, 'parecidas');
    assert.deepEqual(parecidas('5 calle del arnal madrid'), detras);
  });

  test('el sitio a medio escribir también descarta, letra a letra', () => {
    assert.deepEqual(sugeridas('calle del arenal mad'), ['Calle Arenal · Madrid']);
    assert.deepEqual(sugeridas('calle del arenal, mad'), ['Calle Arenal · Madrid']);
    assert.deepEqual(sugeridas('calle del arenal pozu'), ['Calle Arenal · Pozuelo de Alarcón']);
    // Con el sitio entero, igual que antes.
    assert.deepEqual(sugeridas('calle del arenal madrid'), ['Calle Arenal · Madrid']);
  });

  test('con la provincia en su campo, no se cambia por la del texto', () => {
    const conProvincia = new Callejero(ruta).sugerir({
      texto: 'calle de los colegios, madrid',
      provincia: 'Barcelona',
    });
    assert.equal(conProvincia.total, 0);
  });
});

describe('el sitio entre la calle y el número', () => {
  const enMedio = (texto: string) =>
    cortesPosibles(texto)
      .filter((corte) => corte.sitioEnMedio)
      .map((corte) => `${corte.calle} | ${corte.poblacion ?? corte.provincia}`);

  test('con tipo de vía, o con dos palabras de nombre, sí', () => {
    assert.ok(enMedio('calle del arenal madrid 5').includes('calle del arenal 5 | madrid'));
    assert.ok(enMedio('passeig de gracia barcelona 43').includes('passeig de gracia 43 | barcelona'));
    assert.ok(enMedio('puerta sol madrid 1').includes('puerta sol 1 | madrid'));
  });

  test('si el nombre acaba en partícula o es una sola palabra sin tipo, no: es una calle que se llama como un pueblo', () => {
    assert.deepEqual(enMedio('plaza de madrid 3'), []);
    assert.deepEqual(enMedio('arenal madrid 5'), []);
  });
});

describe('el orden no importa', () => {
  /** «calle · código postal · población» de la primera, con su estado. */
  const buscada = (texto: string) => {
    const { estado, resultados } = new Callejero(ruta).buscarTexto(texto);
    const [primera] = resultados;
    return `${estado}: ${primera?.calle} · ${primera?.codigoPostal} · ${primera?.poblacion}`;
  };

  test('la calle, el número, el piso, la población y el código postal, en cualquier orden', () => {
    const esperada = buscada('calle del arenal 5 madrid');
    assert.match(esperada, /^encontrada: .*Arenal, 5 · 28013 · Madrid$/);
    for (const texto of [
      'calle del arenal madrid 5',
      'madrid calle del arenal 5',
      'madrid 5 calle del arenal',
      '5 calle del arenal madrid',
      '28013 calle del arenal 5',
      'calle del arenal 28013 5',
    ])
      assert.equal(buscada(texto), esperada, texto);
    assert.match(buscada('2ºB calle del arenal 5 madrid'), /^encontrada: .*Arenal, 5, 2ºB · 28013 · Madrid$/);
  });

  test('en Barcelona también', () => {
    const esperada = buscada('passeig de gracia 43 barcelona');
    assert.match(esperada, /^encontrada: /);
    for (const texto of [
      'passeig de gracia barcelona 43',
      '43 passeig de gracia barcelona',
      'barcelona 43 passeig de gracia',
    ])
      assert.equal(buscada(texto), esperada, texto);
  });

  test('mientras se escribe, con la población delante', () => {
    const sugeridas = (texto: string) =>
      new Callejero(ruta).sugerir({ texto }).resultados.map((d) => `${d.calle} · ${d.poblacion}`);
    assert.ok(sugeridas('madrid calle del aren').includes('Calle Arenal · Madrid'));
    assert.ok(sugeridas('madrid 5 calle del aren').includes('Calle Arenal · Madrid'));
  });
});

describe('el nombre bien escrito', () => {
  test('una sigla con puntos no cuenta como mayúsculas puestas a propósito', () => {
    assert.equal(nombreBienEscrito('plaza de la o.n.c.e.'), 'Plaza de la ONCE');
    assert.equal(nombreBienEscrito('Paseo de La Castellana'), 'Paseo de La Castellana');
  });

  test('en minúsculas o mayúsculas: mayúscula inicial y partículas en minúscula', () => {
    assert.equal(nombreBienEscrito('las huertas'), 'Las Huertas');
    assert.equal(nombreBienEscrito('puerta del sol'), 'Puerta del Sol');
    assert.equal(nombreBienEscrito('PUERTA DEL SOL'), 'Puerta del Sol');
    // La preposición del principio (tras el tipo de vía) va en minúscula; el artículo, no.
    assert.equal(nombreBienEscrito('del arenal'), 'del Arenal');
    assert.equal(nombreBienEscrito('de la castellana'), 'de la Castellana');
    assert.equal(nombreBienEscrito('o castro'), 'O Castro');
  });

  test('las tildes del nombre oficial, si se escribió sin ellas', () => {
    assert.equal(conTildesDe('de gracia', 'GRÀCIA (DE)'), 'de gràcia');
    assert.equal(conTildesDe('de Gracia', 'GRÀCIA (DE)'), 'de Gràcia');
    // Lo escrito con tildes se respeta.
    assert.equal(conTildesDe('dè gracia', 'GRACIA (DE)'), 'dè gracia');
  });

  test('las partículas de todas las lenguas, los romanos y las siglas', () => {
    assert.equal(nombreBienEscrito('pi i margall'), 'Pi i Margall');
    assert.equal(nombreBienEscrito('dels almogavers'), 'dels Almogavers');
    assert.equal(nombreBienEscrito('les corts'), 'Les Corts');
    assert.equal(nombreBienEscrito("d'en robador"), "d'en Robador");
    assert.equal(nombreBienEscrito('CARLOS III'), 'Carlos III');
    assert.equal(nombreBienEscrito('juan xxiii'), 'Juan XXIII');
    assert.equal(nombreBienEscrito('carlos i'), 'Carlos I');
    assert.equal(nombreBienEscrito('O.N.C.E.'), 'ONCE');
  });

  test('los municipios, con sus partículas y sus apóstrofos', () => {
    assert.equal(nombreDeMunicipio("LLIÇÀ D'AMUNT"), "Lliçà d'Amunt");
    assert.equal(nombreDeMunicipio('SANT VICENÇ DELS HORTS'), 'Sant Vicenç dels Horts');
    assert.equal(nombreDeMunicipio('SANTA EULÀRIA DES RIU'), 'Santa Eulària des Riu');
    assert.equal(nombreDeMunicipio("HOSPITALET DE LLOBREGAT (L')"), "L'Hospitalet de Llobregat");
    assert.equal(nombreDeMunicipio('POBLA (SA)'), 'Sa Pobla');
  });

  test('los tipos de vía, con su tilde en su lengua', () => {
    assert.equal(tipoParaMostrar('CAMI'), 'Camí');
    assert.equal(tipoParaMostrar('JARDIN'), 'Jardín');
    assert.equal(tipoParaMostrar('CASERIO'), 'Caserío');
    // En catalán, «masia», sin tilde.
    assert.equal(tipoParaMostrar('MASIA'), 'Masia');
  });

  test('la ele geminada, las siglas y los apóstrofos, como se escriben', () => {
    assert.equal(nombreBienEscrito('BRUSSEL.LES'), 'Brussel·les');
    assert.equal(nombreBienEscrito('Sede de la O.N.C.E.'), 'Sede de la ONCE');
    assert.equal(nombreBienEscrito('d´aro'), "d'Aro");
    assert.equal(nombreBienEscrito("platja d'aro"), "Platja d'Aro");
    assert.equal(nombreBienEscrito("de l'onze de setembre"), "de l'Onze de Setembre");
    assert.equal(conTildesDe('brusselles', 'BRUSSEL.LES'), 'brussel·les');
  });

  test('con mayúsculas puestas a propósito, tal cual', () => {
    assert.equal(nombreBienEscrito('Paseo de La Castellana'), 'Paseo de La Castellana');
    // La mayúscula del principio la pone el teclado del móvil: no cuenta.
    assert.equal(nombreBienEscrito('Las huertas'), 'Las Huertas');
  });

  test('lugares: la clave sin artículo ni lo de entre paréntesis', () => {
    assert.equal(claveDeLugar('ESCORIAL (EL)'), 'escorial');
    assert.equal(claveDeLugar('ARAVACA (SAN ANTONIO)'), 'aravaca');
    assert.equal(nombreDeMunicipio('ARAVACA (SAN ANTONIO)'), 'Aravaca (San Antonio)');
    assert.equal(claveDeLugar('RETAMARES'), 'retamares');
  });
});
