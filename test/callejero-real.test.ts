import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Callejero } from '../src/buscador/callejero.ts';

/**
 * Casos con calles conocidas de Madrid y Barcelona contra el callejero de verdad (toda España), si se le da:
 * `CALLEJERO_REAL=/ruta/callejero.db npm test`. Sin él, se salta: la base entera (≈ 96 MB) no va en el repositorio.
 */
const ruta = process.env.CALLEJERO_REAL;

describe('con el callejero de toda España', { skip: !ruta }, () => {
  const callejero = new Callejero(ruta ?? null);
  const tal = (texto: string) => {
    const resultado = callejero.buscarTexto(texto);
    return [
      resultado.estado,
      ...resultado.resultados.map((d) => `${d.calle} · ${d.codigoPostal} ${d.poblacion} (${d.provincia})`),
    ];
  };
  const ARENAL = ['encontrada', 'Calle del Arenal, 5 · 28013 Madrid (Madrid)'];

  for (const [texto, esperado] of [
    ['calle del arenal 5 madrid', ARENAL],
    ['calle del arenal, 5 madrid', ARENAL],
    ['Calle del Arenal 5, Madrid (Madrid)', ARENAL],
    ['C/ del Arenal nº 5, 28013, Madrid, Madrid', ['encontrada', 'C/ del Arenal, 5 · 28013 Madrid (Madrid)']],
    ['calle de serrano 30 madrid', ['encontrada', 'Calle de Serrano, 30 · 28001 Madrid (Madrid)']],
    ['paseo de la castellana 100 madrid', ['encontrada', 'Paseo de la Castellana, 100 · 28046 Madrid (Madrid)']],
    ['calle de preciados 10 madrid', ['encontrada', 'Calle de Preciados, 10 · 28013 Madrid (Madrid)']],
    ['C/ Mayor 3, 2ºB, 28013 Madrid', ['encontrada', 'C/ Mayor, 3, 2ºB · 28013 Madrid (Madrid)']],
    ['plaza mayor 3 madrid', ['encontrada', 'Plaza Mayor, 3 · 28012 Madrid (Madrid)']],
    ['calle mayor 3 alcala de henares', ['encontrada', 'Calle Mayor, 3 · 28801 Alcalá de Henares (Madrid)']],
    ['passeig de gracia 92 barcelona', ['encontrada', 'Passeig de Gracia, 92 · 08008 Barcelona (Barcelona)']],
    ['carrer de balmes 100, 08008 barcelona', ['encontrada', 'Carrer de Balmes, 100 · 08008 Barcelona (Barcelona)']],
    ['rambla de catalunya 50 barcelona', ['encontrada', 'Rambla de Catalunya, 50 · 08007 Barcelona (Barcelona)']],
    // Municipios que se llaman igual en dos provincias: decide la calle (el Arroyomolinos de Madrid no la tiene)…
    ['calle real 1 arroyomolinos', ['encontrada', 'Calle Real, 1 · 10161 Arroyomolinos (Cáceres)']],
    // …y si está en los dos, a elegir.
    [
      'calle de la iglesia 1 arroyomolinos',
      [
        'elegir',
        'Calle de la Iglesia, 1 · 10161 Arroyomolinos (Cáceres)',
        'Calle de la Iglesia, 1 · 28939 Arroyomolinos (Madrid)',
      ],
    ],
    // «Gran vía» es también un tipo de vía: detrás solo va el número, así que es el nombre (el 28 no está en el censo:
    // no tiene vecinos).
    ['gran via 4 madrid', ['encontrada', 'Calle Gran Via, 4 · 28013 Madrid (Madrid)']],
    ['gran via 28 madrid', ['encontrada', 'Calle Gran Via, 28 · 28013 Madrid (Madrid)']],
    [
      'gran via de les corts catalanes 600 barcelona',
      ['encontrada', 'Gran Via de les Corts Catalanes, 600 · 08007 Barcelona (Barcelona)'],
    ],
  ] as [string, string[]][]) {
    test(texto, () => assert.deepEqual(tal(texto), esperado));
  }

  test('los nombres en catalán, con sus partículas y sus apóstrofos; los romanos, en mayúsculas', () => {
    assert.deepEqual(tal('carrer de pi i margall 10 barcelona').slice(0, 2), [
      'encontrada',
      'Carrer de Pi i Margall, 10 · 08025 Barcelona (Barcelona)',
    ]);
    const lliça = callejero.sugerir({ texto: 'major', poblacion: "Lliçà d'Amunt" }).resultados[0];
    assert.equal(lliça?.poblacion, "Lliçà d'Amunt");
    assert.match(tal('avenida de juan xxiii 3 madrid')[1] ?? '', /Juan XXIII, 3/);
  });

  test('el orden libre no rellena una calle que se llama como un pueblo con la de otro sitio', () => {
    // Vías del callejero del INE: con el nombre acabado como un pueblo, el número delante de un sitio o el sitio delante.
    for (const texto of [
      'Tablas de Daimiel 15',
      'Virgen de los Dolores 7',
      'Rio Guadiana 26',
      'Ronda 69 Almería',
      'San Roque 11 Burgos',
      'Valencia 3 Albacete',
      'Torrent 9 Alcúdia',
      'Alcúdia Torrent 9',
    ])
      assert.notEqual(callejero.buscarTexto(texto).estado, 'encontrada', texto);
    // Ni parecidas con el sitio en medio: «Federico Garcia | Lorca 20».
    assert.equal(callejero.buscarTexto('Federico Garcia Lorca 20').estado, 'ninguna');
    // Ni con el código postal escrito: el pueblo es el mismo y no descarta nada. Es la calle Alameda de Maside, no una
    // calle «Maside».
    const conCodigo = callejero.buscarTexto('Alameda, 17 - 32570 Maside');
    assert.ok(
      conCodigo.estado !== 'encontrada' || /^Calle Alameda, 17/.test(conCodigo.resultados[0]?.calle ?? ''),
      JSON.stringify(conCodigo),
    );
    assert.match(
      callejero.buscarTexto('calle alameda 17, 32570 maside').resultados[0]?.calle ?? '',
      /^Calle Alameda, 17/,
    );
  });

  test('el número en un hueco del censo de la capital: se pregunta, también por la capital', () => {
    // El 28 de la Gran Vía de Madrid no tiene vecinos (no está en ningún tramo), y otros pueblos de la provincia tienen
    // una calle Gran Vía con un 28. Puede ser cualquiera: a elegir, con Madrid.
    const [estado, ...resultados] = tal('calle gran via 28 madrid');
    assert.equal(estado, 'elegir');
    assert.ok(resultados.includes('Calle Gran Via, 28 · 28013 Madrid (Madrid)'), resultados.join('\n'));
  });

  test('la calle existe en demasiados sitios: que se escriba la población, con el tipo o sin él', () => {
    for (const texto of ['mayor 3', 'calle mayor 3'])
      assert.deepEqual(callejero.buscarTexto(texto), { estado: 'ninguna', resultados: [], pista: 'falta-poblacion' });
  });

  test('con el código postal, las mismas sugerencias se escriba la población o no', () => {
    const sinPoblacion = callejero.sugerir({ texto: 'ca', codigoPostal: '28013' });
    const conPoblacion = callejero.sugerir({ texto: 'ca', codigoPostal: '28013', poblacion: 'Madrid' });
    assert.equal(sinPoblacion.total, conPoblacion.total);
  });

  test('no hay que equivocarse: sin calle reconocible, nada', () => {
    for (const texto of [
      'hola que tal',
      'pozuelo',
      'madrid madrid',
      '28013',
      'pon aquí la dirección',
      'el cliente de pozuelo',
    ]) {
      assert.deepEqual(tal(texto), ['ninguna'], texto);
    }
  });

  test('el peor caso sigue en milisegundos', () => {
    for (const texto of ['calle mayor 1 san', 'calle mayor 1 santa', 'calle mayor 1 villanueva', 'calle real 1 vila']) {
      callejero.buscarTexto(texto);
      const empezo = performance.now();
      callejero.buscarTexto(texto);
      assert.ok(performance.now() - empezo < 50, texto);
    }
  });
});
