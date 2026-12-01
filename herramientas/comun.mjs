/**
 * Lo que comparten las pruebas grandes (`callejero-aleatorio.mjs` y `callejero-exhaustivo.mjs`): una normalización
 * **propia**, independiente del código que se prueba (lo esperado no puede salir de lo mismo que se juzga), y los
 * veredictos con los que se juzga cada respuesta.
 */
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

// ---------------------------------------------------------------------------------------------------------------
// Opciones y código

/** `--nombre valor` de la línea de órdenes, o `porDefecto`. */
export function leerOpciones(argumentos = process.argv.slice(2)) {
  const opcion = (nombre, porDefecto) => {
    const donde = argumentos.indexOf(`--${nombre}`);
    return donde >= 0 ? argumentos[donde + 1] : porDefecto;
  };
  return { opcion, tiene: (nombre) => argumentos.includes(`--${nombre}`) };
}

/** La raíz del repositorio que se prueba: `--codigo` o este mismo. */
export const raizDelCodigo = (opcion) => resolve(opcion('codigo', new URL('..', import.meta.url).pathname));

/** Las piezas de la librería que usan las pruebas, de la raíz dada. */
export async function cargarLibreria(raiz) {
  const cargar = (fichero) => import(pathToFileURL(resolve(raiz, fichero)).href);
  const [{ Callejero }, { CLASES_TIPO_VIA }, { claveDeCalle }, { plegar: plegarDeLaLibreria }] = await Promise.all([
    cargar('src/buscador/callejero.ts'),
    cargar('src/tipos-via.ts'),
    cargar('src/nombres.ts'),
    cargar('src/texto.ts'),
  ]);
  return { Callejero, CLASES_TIPO_VIA, claveDeCalle, plegarDeLaLibreria };
}

// ---------------------------------------------------------------------------------------------------------------
// Normalización propia

/** Sin tildes, en minúsculas y con un espacio entre palabras. */
export const plegar = (texto) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export const sinTildes = (texto) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');

/** Las claves de un nombre de municipio: cada nombre (los bilingües van con «/»), sin tildes ni artículo inicial. */
export function clavesDeMunicipio(nombre) {
  return nombre
    .split('/')
    .map((trozo) =>
      plegar(trozo)
        .replace(/^(a|o|as|os|la|el|los|las|l'|es|sa|s'|els)\s+/, '')
        .replace(/^(l'|s')/, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim(),
    )
    .filter(Boolean);
}

/** Provincias: código → cómo las escribe la gente (la primera es la oficial). */
export const PROVINCIAS_ESCRITAS = {
  '01': ['Álava', 'Araba'],
  '02': ['Albacete'],
  '03': ['Alicante', 'Alacant'],
  '04': ['Almería'],
  '05': ['Ávila'],
  '06': ['Badajoz'],
  '07': ['Illes Balears', 'Baleares', 'Islas Baleares'],
  '08': ['Barcelona'],
  '09': ['Burgos'],
  10: ['Cáceres'],
  11: ['Cádiz'],
  12: ['Castellón', 'Castelló'],
  13: ['Ciudad Real'],
  14: ['Córdoba'],
  15: ['A Coruña', 'La Coruña'],
  16: ['Cuenca'],
  17: ['Girona', 'Gerona'],
  18: ['Granada'],
  19: ['Guadalajara'],
  20: ['Gipuzkoa', 'Guipúzcoa'],
  21: ['Huelva'],
  22: ['Huesca'],
  23: ['Jaén'],
  24: ['León'],
  25: ['Lleida', 'Lérida'],
  26: ['La Rioja'],
  27: ['Lugo'],
  28: ['Madrid'],
  29: ['Málaga'],
  30: ['Murcia'],
  31: ['Navarra'],
  32: ['Ourense', 'Orense'],
  33: ['Asturias'],
  34: ['Palencia'],
  35: ['Las Palmas'],
  36: ['Pontevedra'],
  37: ['Salamanca'],
  38: ['Santa Cruz de Tenerife', 'Tenerife'],
  39: ['Cantabria'],
  40: ['Segovia'],
  41: ['Sevilla'],
  42: ['Soria'],
  43: ['Tarragona'],
  44: ['Teruel'],
  45: ['Toledo'],
  46: ['Valencia', 'València'],
  47: ['Valladolid'],
  48: ['Bizkaia', 'Vizcaya'],
  49: ['Zamora'],
  50: ['Zaragoza'],
  51: ['Ceuta'],
  52: ['Melilla'],
};
export const dosCifras = (numero) => String(numero).padStart(2, '0');
export const cincoCifras = (numero) => String(numero).padStart(5, '0');
export const municipioDeLaVia = (via) => Math.floor(via / 100_000);
export const provinciaDelMunicipio = (municipio) => Math.floor(municipio / 1000);

/** El código de la provincia que devuelve el reconocimiento («Araba/Álava», «A Coruña»). */
export function codigoDeProvincia(texto) {
  const clave = plegar(texto);
  for (const [codigo, nombres] of Object.entries(PROVINCIAS_ESCRITAS)) {
    const todos = nombres.flatMap((nombre) => [nombre, ...nombre.split('/')]);
    const casa = (otra) => todos.some((nombre) => plegar(nombre) === otra);
    if (casa(clave) || clave.split('/').some((trozo) => casa(trozo.trim()))) return Number(codigo);
  }
  return undefined;
}

/** «avda» → «Avda»; «l'alba» → «L'Alba». */
export const palabraConMayuscula = (palabra) =>
  palabra.toLowerCase().replace(/(^|[-'’])(\p{Ll})/gu, (_, antes, letra) => antes + letra.toUpperCase());

/** Partículas que van en minúscula dentro del nombre. */
const PARTICULAS = new Set(
  "de del la las los el y e i da do das dos a o as os en les els es sa ses na l' d' s'".split(' '),
);

/** Como lo escribe una persona: «VERGE DE NÚRIA» → «Verge de Núria». */
export function conMayusculas(texto) {
  return texto
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((palabra, i) => {
      const apostrofo = /^([lds])['’](.+)$/.exec(palabra);
      if (apostrofo)
        return `${i === 0 ? apostrofo[1].toUpperCase() : apostrofo[1]}'${palabraConMayuscula(apostrofo[2])}`;
      return i > 0 && PARTICULAS.has(palabra) ? palabra : palabraConMayuscula(palabra);
    })
    .join(' ');
}

const ARTICULO_ENTRE_PARENTESIS =
  /^(?:(DE|D'|DEL|DO|DA|DOS|DAS|DES)\s*)?(EL|LA|LOS|LAS|L'|ELS|ES|SA|SES|S'|A|O|OS|AS|LES|NA|EN)?$/i;
const pegar = (a, b) => (a.endsWith("'") ? `${a}${b}` : `${a} ${b}`);

/**
 * Las formas de escribir el nombre oficial de una vía: `trasElTipo` (detrás de un tipo: «de la Verge de Núria»),
 * `solo` (sin tipo: «La Llosa», «Los Castaños»), `ine` («Castaños (de los)», como en los listados), `conParentesis`
 * (con lo de entre paréntesis que no es artículo: «Roure Solís (Fussimanya)») y si lleva `particulas`.
 */
export function formasDelNombre(oficial) {
  const partes = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(oficial.trim());
  if (!partes) {
    const escrito = conMayusculas(oficial);
    return {
      trasElTipo: escrito,
      solo: escrito,
      ine: null,
      conParentesis: null,
      particulas: /\b(DE|DEL|LA|LOS|LAS|DO|DA|DAS|DOS|D'|L')\b/i.test(oficial),
    };
  }
  const nombre = partes[1].trim();
  const dentro = partes[2].trim();
  const articulo = ARTICULO_ENTRE_PARENTESIS.exec(dentro);
  if (articulo && dentro) {
    const preposicion = articulo[1]?.toUpperCase();
    let trasElTipo = conMayusculas(pegar(dentro.toUpperCase(), nombre));
    // Detrás del tipo, la preposición en minúscula: «Ronda del Nord», «Carrer de l'Església».
    if (preposicion) trasElTipo = trasElTipo.charAt(0).toLowerCase() + trasElTipo.slice(1);
    // Sin tipo: sin la preposición («del Cuartel» → «El Cuartel», «de los Castaños» → «Los Castaños»).
    const contraido = { DEL: 'EL', DO: 'O', DA: 'A', DOS: 'OS', DAS: 'AS', DES: 'ES' }[preposicion ?? ''];
    const articuloSolo = contraido ?? articulo[2]?.toUpperCase();
    const solo = conMayusculas(articuloSolo ? pegar(articuloSolo, nombre) : nombre);
    return {
      trasElTipo,
      solo: solo.charAt(0).toUpperCase() + solo.slice(1),
      ine: `${conMayusculas(nombre)} (${dentro.toLowerCase()})`,
      conParentesis: null,
      particulas: true,
    };
  }
  const escrito = conMayusculas(nombre);
  return {
    trasElTipo: escrito,
    solo: escrito,
    ine: null,
    conParentesis: `${escrito} (${conMayusculas(dentro)})`,
    particulas: /\b(DE|DEL|LA|LOS|LAS|DO|DA)\b/i.test(nombre),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Veredictos

/** Útil: o acierta, o la buena sale en la lista (a elegir o entre las parecidas) sin rellenar nada mal. */
export const VEREDICTOS_UTILES = new Set([
  'OK',
  'ELEGIR_INNECESARIO',
  'PARECIDAS_CON_LA_BUENA',
  'ENCONTRADA_CON_AMBIGUEDAD',
]);

/** Una dirección encontrada como «calle · CP población (provincia)». */
export const enUnaLinea = (d, separador = '·') =>
  `${d.calle} ${separador} ${d.codigoPostal} ${d.poblacion} (${d.provincia})`;

/**
 * El juez: compara lo que responde el reconocimiento con lo esperado (`verdad`: las salidas posibles, `{cp,
 * municipio}`) y con la buena (`buena`). Veredictos: OK, FALSO_POSITIVO, ENCONTRADA_CON_AMBIGUEDAD, NINGUNA,
 * ELEGIR_INNECESARIO, ELEGIR_SIN_LA_BUENA, PARECIDAS_CON_LA_BUENA y PARECIDAS_SIN_LA_BUENA.
 */
export function crearJuez(municipios) {
  const esLaMisma = (direccion, buena) =>
    direccion.codigoPostal === cincoCifras(buena.cp) &&
    codigoDeProvincia(direccion.provincia) === provinciaDelMunicipio(buena.municipio) &&
    clavesDeMunicipio(direccion.poblacion).some((clave) =>
      clavesDeMunicipio(municipios.get(buena.municipio)).includes(clave),
    );
  function juzgar(resultado, verdad, buena) {
    const laTiene = (lista, objetivo) => lista.some((d) => esLaMisma(d, objetivo));
    // «parecidas»: ninguna casaba tal cual y se ofrecen parecidas para elegir (nunca se rellena sola): no es un falso
    // positivo; cuenta si la buena está entre ellas.
    if (resultado.estado === 'parecidas')
      return laTiene(resultado.resultados, buena) ? 'PARECIDAS_CON_LA_BUENA' : 'PARECIDAS_SIN_LA_BUENA';
    const esperada = (d) => verdad.some((v) => esLaMisma(d, v));
    const [primera] = resultado.resultados;
    if (verdad.length === 1) {
      if (resultado.estado === 'encontrada') return esLaMisma(primera, buena) ? 'OK' : 'FALSO_POSITIVO';
      if (resultado.estado === 'elegir')
        return laTiene(resultado.resultados, buena) ? 'ELEGIR_INNECESARIO' : 'ELEGIR_SIN_LA_BUENA';
      return 'NINGUNA';
    }
    if (verdad.length > 8) {
      if (resultado.estado === 'ninguna') return 'OK';
      if (resultado.estado === 'elegir') return laTiene(resultado.resultados, buena) ? 'OK' : 'ELEGIR_SIN_LA_BUENA';
      return esperada(primera) ? 'ENCONTRADA_CON_AMBIGUEDAD' : 'FALSO_POSITIVO';
    }
    if (resultado.estado === 'elegir') return laTiene(resultado.resultados, buena) ? 'OK' : 'ELEGIR_SIN_LA_BUENA';
    if (resultado.estado === 'encontrada') return esperada(primera) ? 'ENCONTRADA_CON_AMBIGUEDAD' : 'FALSO_POSITIVO';
    return 'NINGUNA';
  }
  return { juzgar, esLaMisma };
}

// ---------------------------------------------------------------------------------------------------------------
// Comparar dos versiones

/**
 * Las consultas para comparar dos versiones de la librería (la SQLite y la del navegador, o la de otra lengua), con las
 * consultas del contrato: `{ operacion, argumentos }`. Una de cada 25 vías de la base (51.890), escrita de doce formas
 * (622.680 consultas): con tipo y número, sin tipo, en mayúsculas, con CP, sin sitio, con erratas, con pistas en los
 * campos, por campos, solo el principio (para sugerir) y con el sitio escrito en el propio texto. Las provincias, de
 * `provincias` (código → nombre).
 */
export function* consultasDePrueba(rutaDeLaBase, provincias) {
  const base = new DatabaseSync(rutaDeLaBase, { readOnly: true });
  try {
    const municipios = new Map(
      base
        .prepare('SELECT codigo, nombre FROM municipio')
        .all()
        .map((m) => [m.codigo, m.nombre]),
    );
    const vias = base.prepare('SELECT id, tipo, nombre FROM via WHERE id % 25 = 0').all();
    const unTramo = base.prepare('SELECT desde, cp FROM tramo WHERE via = ? AND paridad > 0 AND desde > 0 LIMIT 1');
    for (const via of vias) {
      const municipio = municipioDeLaVia(via.id);
      const poblacion = municipios.get(municipio).split('/')[0];
      const nombre = via.nombre.toLowerCase();
      const tramo = unTramo.get(via.id);
      const numero = tramo?.desde ?? 1;
      const cp = tramo ? cincoCifras(tramo.cp) : '';
      const errata = nombre.length > 5 ? nombre.slice(0, 2) + nombre.slice(3) : nombre;
      for (const texto of [
        `${via.tipo.toLowerCase()} ${nombre} ${numero}, ${poblacion}`,
        `${nombre} ${numero} ${poblacion}`,
        `${via.tipo} ${via.nombre} ${numero} ${poblacion}`.toUpperCase(),
        `${nombre}, ${numero}, ${cp} ${poblacion}`,
        `${nombre} ${numero}`,
        `${errata} ${numero} ${poblacion}`,
      ])
        yield { operacion: 'buscarTexto', argumentos: [texto] };
      const conPista = `${nombre} ${numero}`;
      yield { operacion: 'buscarTexto', argumentos: [conPista, { poblacion }] };
      yield { operacion: 'buscar', argumentos: [{ calle: conPista, poblacion, codigoPostal: cp || undefined }] };
      for (const largo of [3, 6])
        yield { operacion: 'sugerir', argumentos: [{ texto: nombre.slice(0, largo), poblacion }] };
      // El sitio escrito en el propio texto, sin nada en los campos: tras una coma y, al final, la provincia.
      const provincia = provincias[dosCifras(provinciaDelMunicipio(municipio))] ?? '';
      for (const texto of [`${nombre}, ${poblacion}`, `${nombre} ${provincia}`])
        yield { operacion: 'sugerir', argumentos: [{ texto }] };
    }
  } finally {
    base.close();
  }
}

/**
 * Compara, carácter a carácter (su JSON), lo que responden dos versiones a las mismas consultas. `a` y `b` reciben una
 * consulta y devuelven la respuesta, con los nombres en castellano.
 */
export function compararVersiones(consultas, a, b, { ejemplosComoMucho = 10 } = {}) {
  let comparaciones = 0;
  let distintas = 0;
  const ejemplos = [];
  for (const consulta of consultas) {
    comparaciones++;
    const deA = JSON.stringify(a(consulta));
    const deB = JSON.stringify(b(consulta));
    if (deA === deB) continue;
    distintas++;
    if (ejemplos.length < ejemplosComoMucho) ejemplos.push({ consulta, a: deA.slice(0, 300), b: deB.slice(0, 300) });
  }
  return { comparaciones, distintas, ejemplos };
}
