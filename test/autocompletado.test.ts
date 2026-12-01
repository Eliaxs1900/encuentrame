import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  candidata,
  filtrarCandidatas,
  leerEscrito,
  nombreHablado,
  nombreOficialHablado,
} from '../src/autocompletado.ts';
import { separarCalle } from '../src/calle.ts';
import { claseDelTipo, esTipoDeVia } from '../src/diccionario-tipos.ts';
import { conLosSignosEnSuForma, plegar } from '../src/texto.ts';

/**
 * El diccionario de tipos de vía y el autocompletado con descarte letra a letra. Todo sin mayúsculas
 * que importen: «CALLE», «Calle» y «calle» son lo mismo.
 */
describe('diccionario de tipos de vía', () => {
  test('CALLE, calle, C., C/, C\\, c y sus nombres en las otras lenguas son lo mismo', () => {
    for (const escrito of [
      'CALLE',
      'calle',
      'Calle',
      'C.',
      'C/',
      'C\\',
      'c',
      'CL',
      'cl.',
      'Carrer',
      'KALEA',
      'rúa',
      'Rua',
    ])
      assert.equal(claseDelTipo(escrito), 'calle', escrito);
    for (const escrito of ['Avda.', 'AV', 'avenida', 'Avinguda', 'ETORBIDEA'])
      assert.equal(claseDelTipo(escrito), 'avenida', escrito);
    for (const escrito of ['Pza.', 'PLAZA', 'plaça', 'Praza', 'enparantza'])
      assert.equal(claseDelTipo(escrito), 'plaza', escrito);
    for (const escrito of ['Pº', 'P.º', 'paseo', 'Passeig', 'PASEALEKUA'])
      assert.equal(claseDelTipo(escrito), 'paseo', escrito);
  });

  test('lo que el INE trae mal separado o mal enlazado', () => {
    // «PUJADA,SUBIDA»: dos en una; «CIRCUMVAL.LACIO»: l·l con punto; «PORLONGACION»: errata.
    assert.equal(claseDelTipo('pujada'), claseDelTipo('subida'));
    assert.ok(esTipoDeVia('circumvallacio'));
    assert.equal(claseDelTipo('PORLONGACION'), claseDelTipo('prolongación'));
    // PARAJE no es PASAJE (el CSV los une por «PSAXE»), ni ALDEA es ZONA.
    assert.notEqual(claseDelTipo('paraje'), claseDelTipo('pasaje'));
    assert.notEqual(claseDelTipo('aldea'), claseDelTipo('zona'));
    assert.equal(claseDelTipo('PASAXE'), claseDelTipo('pasaje'));
  });

  test('el tipo delante, con barra, barra invertida, punto o espacio, en mayúsculas o minúsculas', () => {
    for (const texto of [
      'C/ Las Huertas 10',
      'c\\ las huertas 10',
      'C\\Las Huertas 10',
      'C. LAS HUERTAS 10',
      'calle las huertas 10',
      'CL Las Huertas 10',
    ]) {
      const partes = separarCalle(texto);
      assert.equal(partes.clase, 'calle', texto);
      assert.equal(partes.nombre.toLowerCase(), 'las huertas', texto);
      assert.equal(partes.portal, 10, texto);
    }
  });

  test('palabras que también son nombres no se toman por tipo sin punto ni barra', () => {
    assert.equal(separarCalle('Alto de la Cruz 3').tipo, undefined);
    assert.equal(separarCalle('Torre Picasso 2').tipo, undefined);
    assert.equal(separarCalle('R/ Nova 2').clase, 'calle');
  });

  test('el tipo detrás, en euskera', () => {
    const partes = separarCalle('Nagusia kalea 5');
    assert.equal(partes.clase, 'calle');
    assert.equal(partes.nombre, 'Nagusia');
    assert.equal(partes.tipoDetras, true);
  });
});

describe('autocompletado: cada letra descarta', () => {
  const vias = [
    { id: 1, tipo: 'CALLE', clave: 'huertas', nombre: 'HUERTAS (LAS)' },
    { id: 2, tipo: 'CALLE', clave: 'huertas', nombre: 'HUERTAS' },
    { id: 3, tipo: 'CALLE', clave: 'paz', nombre: 'PAZ (LA)' },
    { id: 4, tipo: 'CALLE', clave: 'lagar', nombre: 'LAGAR' },
    { id: 5, tipo: 'CALLE', clave: 'lasarte', nombre: 'LASARTE' },
    { id: 6, tipo: 'CALLE', clave: 'hileras', nombre: 'HILERAS (LAS)' },
    { id: 7, tipo: 'CALLE', clave: 'madrazo', nombre: 'MADRAZO (LOS)' },
    { id: 8, tipo: 'CALLE', clave: 'camino real', nombre: 'CAMINO REAL' },
    { id: 9, tipo: 'PLAZA', clave: 'mayor', nombre: 'MAYOR' },
    { id: 10, tipo: 'CALLE', clave: 'mayor', nombre: 'MAYOR' },
  ].map(candidata);
  const quedan = (texto: string) => {
    const escrito = leerEscrito(texto);
    return escrito ? filtrarCandidatas(escrito, vias).map((via) => via.id) : [];
  };

  test('el nombre como se dice: «HUERTAS (LAS)» es «las huertas»', () => {
    assert.equal(nombreHablado('HUERTAS (LAS)'), 'las huertas');
    assert.equal(nombreHablado("ALBA (L')"), "l'alba");
    assert.equal(nombreHablado('MAYOR'), 'mayor');
  });

  test('La → Las → «Las » → «Las H»: lo que no puede ser, fuera', () => {
    assert.deepEqual(new Set(quedan('La')), new Set([1, 3, 4, 5, 6]));
    assert.deepEqual(new Set(quedan('Las')), new Set([1, 5, 6]));
    // Con el espacio, «Lasarte» ya no.
    assert.deepEqual(new Set(quedan('Las ')), new Set([1, 6]));
    // «Las H»: «Las Huertas» y «Las Hileras»; «Huertas» (sin artículo) es otra calle.
    assert.deepEqual(new Set(quedan('Las H')), new Set([1, 6]));
    assert.deepEqual(quedan('Las Hu'), [1]);
  });

  test('sin mayúsculas que importen', () => {
    for (const texto of ['LAS HU', 'las hu', 'Las Hu', 'lAs hU', 'Lás hu']) assert.deepEqual(quedan(texto), [1], texto);
  });

  test('sin el artículo también vale (pero primero la que lo lleva escrito igual)', () => {
    assert.deepEqual(quedan('Huertas'), [2, 1]);
    assert.deepEqual(quedan('madra'), [7]);
  });

  test('el tipo escrito no descarta, solo ordena', () => {
    assert.deepEqual(quedan('Plaza Mayor'), [9, 10]);
    assert.deepEqual(quedan('C/ Mayor'), [10, 9]);
    // «Camino R»: puede ser «Camino Real» de tipo calle.
    assert.ok(quedan('Camino R').includes(8));
  });
});

describe('los signos de cada cosa en su forma', () => {
  test('la ele geminada, como sea que se escriba, y las siglas sin puntos, al comparar', () => {
    for (const escrita of ['Brussel·les', 'BRUSSEL.LES', 'brusselles', 'Brussel•les'])
      assert.equal(plegar(escrita), 'brusselles');
    assert.equal(plegar('O.N.C.E.'), 'once');
    // El guion separa: no es ele geminada.
    assert.equal(plegar('Vall-llobrega'), 'vall-llobrega');
  });

  test('el apóstrofo y el punto volado, antes de trocear lo escrito', () => {
    assert.equal(conLosSignosEnSuForma('L´Hospitalet'), "L'Hospitalet");
    assert.equal(conLosSignosEnSuForma('d`Aro'), "d'Aro");
    assert.equal(conLosSignosEnSuForma('Brussel·les'), 'Brussel.les');
  });

  test('el nombre oficial como se dice: el punto volado y la preposición del paréntesis delante', () => {
    assert.equal(nombreOficialHablado('BRUSSEL.LES'), 'brussel·les');
    assert.equal(nombreOficialHablado('GRACIA (DE)'), 'de gracia');
    assert.equal(nombreOficialHablado('ARENAL (DEL)'), 'del arenal');
  });
});
