#!/usr/bin/env node
/**
 * Prueba integral aleatoria del reconocimiento de direcciones (`Callejero#buscarTexto`) con datos sintéticos sacados
 * del propio callejero del INE. Solo datos públicos del callejero: ninguna dirección de nadie.
 *
 *     node herramientas/callejero-aleatorio.mjs --base /ruta/callejero.db [--semilla 20261130] [--casos 5000]
 *          [--formatos 8] [--negativos 1600] [--umbral 0.9] [--salida resultados.json] [--tablas tablas.md]
 *          [--codigo <raíz del repo>] [--base-prueba otra.db] [--minimos]
 *
 * 1. Saca `--casos` direcciones reales al azar (semilla fija: siempre las mismas), repartidas por estratos: todas las
 *    provincias, municipios grandes y pequeños, tipos de vía variados, nombres con partículas, zonas con otra lengua,
 *    municipios que se llaman igual en varias provincias, capitales y vías sin número.
 * 2. Escribe cada una de `--formatos` maneras distintas (de ~30), como lo haría una persona.
 * 3. Calcula lo esperado mirando la base directamente (sin usar el código que se prueba): las vías con la misma clave,
 *    en los municipios que se llaman como lo escrito, con el número en un tramo de su paridad (y el CP, la provincia y
 *    el tipo de vía si se escribieron). Una salida distinta (CP, municipio, tipo) → `encontrada`; de 2 a 8 → `elegir`.
 * 4. Casos negativos: sin calle, calle inventada, número fuera de los tramos y municipio equivocado.
 *
 * Sale con 1 si hay algún falso positivo (una `encontrada` que no es la buena) o si el acierto baja de `--umbral`.
 */
import { writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  cargarLibreria,
  cincoCifras,
  clavesDeMunicipio,
  crearJuez,
  dosCifras,
  enUnaLinea,
  formasDelNombre,
  leerOpciones,
  municipioDeLaVia,
  PROVINCIAS_ESCRITAS,
  palabraConMayuscula,
  plegar,
  provinciaDelMunicipio,
  raizDelCodigo,
  sinTildes,
  VEREDICTOS_UTILES,
} from './comun.mjs';

// ---------------------------------------------------------------------------------------------------------------
// Opciones
const { opcion, tiene } = leerOpciones();
const BASE = opcion('base', process.env.CALLEJERO_REAL);
/** La base que abre el reconocimiento (por defecto, la misma): para probar una base vieja con los casos de una nueva. */
const BASE_A_PROBAR = opcion('base-prueba', BASE);
if (!BASE) {
  console.error('Falta --base /ruta/callejero.db (o CALLEJERO_REAL)');
  process.exit(2);
}
const SEMILLA = Number(opcion('semilla', '20261130'));
const CASOS = Number(opcion('casos', '5000'));
const FORMATOS_POR_CASO = Number(opcion('formatos', '8'));
const NEGATIVOS = Number(opcion('negativos', '1600'));
const UMBRAL = Number(opcion('umbral', '0.9'));
const SALIDA = opcion('salida');
const TABLAS = opcion('tablas');
// `claveDeCalle`, solo para comprobar que el nombre que escribe el generador conserva la clave de la vía (si no, el
// caso se descarta: sería un fallo del generador, no del reconocimiento).
const { Callejero, claveDeCalle } = await cargarLibreria(raizDelCodigo(opcion));

// ---------------------------------------------------------------------------------------------------------------
// Azar reproducible (mulberry32)
let estado = SEMILLA >>> 0;
const azar = () => {
  estado = (estado + 0x6d2b79f5) >>> 0;
  let t = estado;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const entre = (a, b) => a + Math.floor(azar() * (b - a + 1));
const unoDe = (lista) => lista[Math.floor(azar() * lista.length)];
function barajar(lista) {
  const barajada = [...lista];
  for (let i = barajada.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1));
    [barajada[i], barajada[j]] = [barajada[j], barajada[i]];
  }
  return barajada;
}

// ---------------------------------------------------------------------------------------------------------------
// Lenguas y tipos de vía (criterio propio)
const LENGUA_DE_LA_PROVINCIA = [
  [[15, 27, 32, 36], 'gallego'],
  [[8, 17, 25, 43], 'catalán'],
  [[3, 12, 46], 'valenciano'],
  [[7], 'balear'],
  [[1, 20, 48], 'euskera'],
  [[31], 'navarra'],
];
const lenguaDe = (provincia) =>
  LENGUA_DE_LA_PROVINCIA.find(([provincias]) => provincias.includes(provincia))?.[1] ?? 'castellano';

/** Clases de tipo de vía: lo que una persona considera «lo mismo». */
const GRUPOS_DE_TIPO = {
  calle: ['CALLE', 'CARRER', 'RUA', 'KALEA', 'KALE'],
  avenida: ['AVENIDA', 'AVINGUDA', 'ETORBIDEA'],
  plaza: ['PLAZA', 'PLAÇA', 'PLACA', 'PRAZA', 'ENPARANTZA'],
  paseo: ['PASEO', 'PASSEIG', 'PASEALEKUA'],
  camino: ['CAMINO', 'CAMI', 'CAMIÑO', 'CAMIN', 'BIDEA'],
  carretera: ['CARRETERA', 'ESTRADA'],
  travesia: ['TRAVESIA', 'TRAVESSIA'],
  urbanizacion: ['URBANIZACION', 'URBANITZACIO'],
  barrio: ['BARRIO', 'BARRI', 'AUZOA', 'AUZO'],
  pasaje: ['PASAJE', 'PASSATGE'],
};
const grupoDelTipo = (tipo) => Object.entries(GRUPOS_DE_TIPO).find(([, tipos]) => tipos.includes(tipo))?.[0] ?? tipo;

/** Cómo escribe una persona cada tipo: [entero, ...abreviaturas]. */
const TIPO_ESCRITO = {
  CALLE: ['Calle', 'C/', 'c/', 'Cl.', 'C.'],
  CARRER: ['Carrer', 'C/', 'c.', 'C.'],
  RUA: ['Rúa', 'R/', 'Rua'],
  KALEA: ['Kalea'],
  KALE: ['Kalea'],
  AVENIDA: ['Avenida', 'Avda.', 'Av.', 'Avda'],
  AVINGUDA: ['Avinguda', 'Av.', 'Avda.'],
  ETORBIDEA: ['Etorbidea'],
  PLAZA: ['Plaza', 'Pza.', 'Plza.', 'Pl.'],
  PLAÇA: ['Plaça', 'Pl.', 'Pça.'],
  PLACA: ['Plaça', 'Pl.'],
  PRAZA: ['Praza', 'Pza.'],
  PASEO: ['Paseo', 'Pº', 'Pso.'],
  PASSEIG: ['Passeig', 'Pg.', 'Pº'],
  CAMINO: ['Camino', 'Cmno.'],
  CAMI: ['Camí'],
  CAMIÑO: ['Camiño'],
  CARRETERA: ['Carretera', 'Ctra.', 'Ctra'],
  ESTRADA: ['Estrada'],
  TRAVESIA: ['Travesía', 'Trv.', 'Trva.', 'Travesia'],
  TRAVESSIA: ['Travessia', 'Trav.'],
  URBANIZACION: ['Urbanización', 'Urb.'],
  URBANITZACIO: ['Urbanització', 'Urb.'],
  POLIGONO: ['Polígono', 'Pol.', 'Pol. Ind.'],
  PASAJE: ['Pasaje', 'Pje.'],
  PASSATGE: ['Passatge', 'Ptge.'],
  RONDA: ['Ronda', 'Rda.'],
  GLORIETA: ['Glorieta', 'Gta.'],
  CALLEJON: ['Callejón', 'Cjón.'],
  BARRIO: ['Barrio', 'Bº', 'Bo.'],
  LUGAR: ['Lugar', 'Lg.'],
  CUESTA: ['Cuesta', 'Cta.'],
  PARQUE: ['Parque'],
  RAMBLA: ['Rambla', 'Rbla.'],
};
/** Otros tipos del INE que la gente sí escribe delante del nombre («Paraje Los Llanos», «Masia Can Pou»). */
const TIPOS_PLAUSIBLES = new Set(
  'PARAJE FINCA MASIA PARTIDA PARATGE LLOC BARRIADA CARRIL SENDA VEREDA CORTIJO CASERIO CALLEJA CAÑADA ALAMEDA BULEVAR PLACETA MUELLE POLIGONO ALDEA COLONIA BARRI URBANITZACIO TRAVESSERA VEÏNAT SUBIDA BAJADA ROTONDA PLAZUELA CANTON GRUPO PISTA CAMIN CALEYA RIERA TORRENT AUTOVIA CALZADA CARRERA COSTA JARDINES PLAYA AUZOA BIDEA PASEALEKUA ENPARANTZA CALLEJUELA GRAN VIA'.split(
    ' ',
  ),
);
const formasDelTipo = (tipo) => TIPO_ESCRITO[tipo] ?? [tipo.split(' ').map(palabraConMayuscula).join(' ')];
/** ¿Se escribe el tipo? No con los tipos raros del INE («CARACTER», «EXTRARRADIO», «TOKIA») ni si el nombre ya lo trae. */
function seEscribeElTipo(via) {
  if (!(via.tipo in TIPO_ESCRITO) && !TIPOS_PLAUSIBLES.has(via.tipo)) return false;
  const palabras = plegar(via.nombre).split(/[^\p{L}]+/u);
  return !formasDelTipo(via.tipo).some((forma) => palabras.includes(plegar(forma)));
}

/** Abreviaturas que la gente pone en el nombre. */
function abreviarNombre(nombre) {
  const abreviado = nombre
    .replace(/\bNuestra Señora\b/g, 'Ntra. Sra.')
    .replace(/\bSanta\b/g, 'Sta.')
    .replace(/\bSanto\b/g, 'Sto.')
    .replace(/\bDoctor\b/g, 'Dr.')
    .replace(/\bGeneral\b/g, 'Gral.')
    .replace(/\bPresidente\b/g, 'Pdte.');
  return abreviado === nombre ? null : abreviado;
}

// ---------------------------------------------------------------------------------------------------------------
// La base
const db = new DatabaseSync(BASE, { readOnly: true });
const municipios = new Map(
  db
    .prepare('SELECT codigo, nombre FROM municipio')
    .all()
    .map((m) => [m.codigo, m.nombre]),
);
const municipiosPorClave = new Map();
for (const [codigo, nombre] of municipios)
  for (const clave of clavesDeMunicipio(nombre))
    municipiosPorClave.set(clave, [...(municipiosPorClave.get(clave) ?? []), codigo]);
const municipiosRepetidos = [...municipios.keys()].filter((codigo) =>
  clavesDeMunicipio(municipios.get(codigo)).some((clave) =>
    (municipiosPorClave.get(clave) ?? []).some((otro) => provinciaDelMunicipio(otro) !== provinciaDelMunicipio(codigo)),
  ),
);
const capitales = [...municipios.keys()].filter((codigo) =>
  PROVINCIAS_ESCRITAS[dosCifras(provinciaDelMunicipio(codigo))].some((provincia) =>
    clavesDeMunicipio(municipios.get(codigo)).includes(clavesDeMunicipio(provincia)[0]),
  ),
);

console.error('Cargando vías…');
const vias = db.prepare('SELECT id, tipo, clave, nombre FROM via ORDER BY id').all();
const viasPorMunicipio = new Map();
for (const via of vias) {
  const municipio = municipioDeLaVia(via.id);
  viasPorMunicipio.set(municipio, (viasPorMunicipio.get(municipio) ?? 0) + 1);
}
/** La posición de la primera vía con ese código o más (búsqueda binaria). */
const primeraDesde = (id) => {
  let desde = 0;
  let hasta = vias.length;
  while (desde < hasta) {
    const mitad = (desde + hasta) >> 1;
    if (vias[mitad].id < id) desde = mitad + 1;
    else hasta = mitad;
  }
  return desde;
};
const intervalo = (menor, mayor) => [primeraDesde(menor), primeraDesde(mayor + 1)];
const indicesPorTipo = new Map();
const conParticulas = [];
const deVariasPalabras = [];
const palabrasDelNombre = (oficial) =>
  oficial
    .replace(/\(.*\)/, '')
    .trim()
    .split(/\s+/).length;
for (let i = 0; i < vias.length; i++) {
  const via = vias[i];
  if (!indicesPorTipo.has(via.tipo)) indicesPorTipo.set(via.tipo, []);
  indicesPorTipo.get(via.tipo).push(i);
  if (/\(|\b(DE|DEL|LA|LOS|LAS|DO|DA|DAS|DOS)\b|\b[LD]'/.test(via.nombre)) conParticulas.push(i);
  if (palabrasDelNombre(via.nombre) >= 3) deVariasPalabras.push(i);
}
const tiposPrincipales = [...indicesPorTipo.entries()].filter(([, lista]) => lista.length >= 150).map(([tipo]) => tipo);
const municipiosPorProvincia = new Map();
for (const codigo of municipios.keys()) {
  const provincia = provinciaDelMunicipio(codigo);
  municipiosPorProvincia.set(provincia, [...(municipiosPorProvincia.get(provincia) ?? []), codigo]);
}
const provincias = [...municipiosPorProvincia.keys()].sort((a, b) => a - b);

const tramosDe = db.prepare('SELECT paridad, desde, hasta, cp FROM tramo WHERE via = ?');
const conLaMismaClave = db.prepare('SELECT id, tipo FROM via WHERE clave = ?');

// ---------------------------------------------------------------------------------------------------------------
// Casos
const ESTRATOS = [
  ['vía al azar de una provincia (pesa más lo grande)', 0.18],
  ['municipio pequeño al azar', 0.17],
  ['tipo de vía variado', 0.14],
  ['nombre con partículas', 0.12],
  ['nombre de 3 o más palabras', 0.07],
  ['zona con otra lengua', 0.12],
  ['municipio con el nombre repetido', 0.1],
  ['capital de provincia', 0.05],
  ['vía sin numeración (s/n)', 0.05],
];
const SIN_NUMERACION = 'vía sin numeración (s/n)';
function elegirEstrato() {
  let resto = azar();
  for (const [nombre, peso] of ESTRATOS) {
    resto -= peso;
    if (resto < 0) return nombre;
  }
  return ESTRATOS[0][0];
}
const viaDelMunicipio = (codigo) => {
  const [desde, hasta] = intervalo(codigo * 100_000, codigo * 100_000 + 99_999);
  return desde < hasta ? vias[entre(desde, hasta - 1)] : null;
};
const viaDeLaProvincia = (provincia) => {
  const [desde, hasta] = intervalo(provincia * 100_000_000, provincia * 100_000_000 + 99_999_999);
  return vias[entre(desde, hasta - 1)];
};
function viaCandidata(estrato) {
  switch (estrato) {
    case 'vía al azar de una provincia (pesa más lo grande)':
      return viaDeLaProvincia(unoDe(provincias));
    case 'municipio pequeño al azar':
      return viaDelMunicipio(unoDe(municipiosPorProvincia.get(unoDe(provincias))));
    case 'tipo de vía variado':
      return vias[unoDe(indicesPorTipo.get(unoDe(tiposPrincipales)))];
    case 'nombre con partículas':
      return vias[unoDe(conParticulas)];
    case 'nombre de 3 o más palabras':
      return vias[unoDe(deVariasPalabras)];
    case 'zona con otra lengua':
      return viaDeLaProvincia(unoDe([1, 20, 48, 31, 15, 27, 32, 36, 8, 17, 25, 43, 7, 3, 12, 46]));
    case 'municipio con el nombre repetido':
      return viaDelMunicipio(unoDe(municipiosRepetidos));
    case 'capital de provincia':
      return viaDelMunicipio(unoDe(capitales));
    case SIN_NUMERACION: {
      for (let intento = 0; intento < 400; intento++) {
        const via = vias[entre(0, vias.length - 1)];
        const tramos = tramosDe.all(via.id);
        if (tramos.length > 0 && tramos.every((t) => t.paridad === 0)) return via;
      }
      return null;
    }
  }
  return null;
}
const tamanoDelMunicipio = (n) =>
  n < 50 ? 'pequeño (<50 vías)' : n < 500 ? 'mediano (50-499)' : n < 3000 ? 'grande (500-2999)' : 'muy grande (≥3000)';

/** Un número de verdad de uno de los tramos (hasta 300 por encima de su principio) y su código postal. */
function numeroYCodigo(tramos, estrato) {
  const numerados = tramos.filter((t) => t.paridad !== 0 && t.desde > 0);
  if (numerados.length > 0 && estrato !== SIN_NUMERACION) {
    const tramo = unoDe(numerados);
    let primero = tramo.desde;
    if (primero % 2 !== tramo.paridad % 2) primero++;
    const tope = Math.min(tramo.hasta, primero + 300);
    if (primero > tope) return null;
    return { numero: primero + 2 * entre(0, Math.floor((tope - primero) / 2)), cp: tramo.cp };
  }
  return { numero: null, cp: unoDe(tramos).cp };
}

const descartados = [];
function crearCaso(n) {
  for (let intento = 0; intento < 50; intento++) {
    const estrato = elegirEstrato();
    const via = viaCandidata(estrato);
    if (!via) continue;
    const tramos = tramosDe.all(via.id);
    if (tramos.length === 0) continue;
    const elegido = numeroYCodigo(tramos, estrato);
    if (!elegido) continue;
    const formas = formasDelNombre(via.nombre);
    // El nombre escrito ha de conservar la clave de la vía; si no, el generador no sabe escribirlo (se descarta).
    if (claveDeCalle(formas.trasElTipo) !== via.clave || claveDeCalle(formas.solo) !== via.clave) {
      descartados.push({ nombre: via.nombre, clave: via.clave, trasElTipo: formas.trasElTipo, solo: formas.solo });
      continue;
    }
    const municipio = municipioDeLaVia(via.id);
    const provincia = provinciaDelMunicipio(municipio);
    const conTipo = seEscribeElTipo(via);
    return {
      seEscribeElTipo: conTipo,
      claseDeTipo: !conTipo
        ? 'tipo raro o ya en el nombre: no se escribe'
        : via.tipo in TIPO_ESCRITO
          ? 'tipo habitual'
          : 'otro tipo del INE',
      n,
      estrato,
      via,
      formas,
      numero: elegido.numero,
      cp: elegido.cp,
      municipio,
      nombreDelMunicipio: municipios.get(municipio),
      provincia,
      lengua: lenguaDe(provincia),
      tamano: tamanoDelMunicipio(viasPorMunicipio.get(municipio) ?? 0),
      palabras: palabrasDelNombre(via.nombre),
    };
  }
  throw new Error('No se pudo generar un caso');
}

// ---------------------------------------------------------------------------------------------------------------
// Formatos
const PISOS = ['2ºB', '1º izda', '3º 2ª', 'bajo', 'bajo B', 'ático', '4º D', '1ºA', '5º dcha.', 'entlo. 2ª', '2º 1ª'];
const cpEscrito = (c) => cincoCifras(c.cp);
const poblacionAlAzar = (c) => unoDe(c.nombreDelMunicipio.split('/')).trim();
const provinciaAlAzar = (c) => unoDe(PROVINCIAS_ESCRITAS[dosCifras(c.provincia)]);
const tipoEntero = (c) => (c.seEscribeElTipo ? formasDelTipo(c.via.tipo)[0] : '');
const tipoCorto = (c) => {
  if (!c.seEscribeElTipo) return '';
  const formas = formasDelTipo(c.via.tipo);
  return formas.length > 1 ? unoDe(formas.slice(1)) : formas[0];
};
const conMayusculaInicial = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);
/** El tipo y el nombre; sin tipo (los raros), el nombre solo. */
const conTipo = (tipo, c, nombre = c.formas.trasElTipo) =>
  tipo ? `${tipo} ${nombre}` : nombre === c.formas.trasElTipo ? c.formas.solo : conMayusculaInicial(nombre);
const TIPOS_EN_EUSKERA = {
  KALEA: 'kalea',
  KALE: 'kalea',
  BIDEA: 'bidea',
  ETORBIDEA: 'etorbidea',
  AUZOA: 'auzoa',
  ENPARANTZA: 'enparantza',
};

/**
 * Cada formato: (caso) → { texto, pistas?, lleva } o null si no se aplica. `lleva` dice qué datos lleva (para lo
 * esperado): tipo (se escribió el tipo), numero, poblacion, provincia, cp.
 */
const FORMATOS = {
  'tipo entero, número, población': (c) =>
    c.numero && {
      texto: `${conTipo(tipoEntero(c), c)} ${c.numero}, ${poblacionAlAzar(c)}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1 },
    },
  'sin tipo de vía': (c) =>
    c.numero && { texto: `${c.formas.solo} ${c.numero} ${poblacionAlAzar(c)}`, lleva: { numero: 1, poblacion: 1 } },
  'tipo abreviado, «nº»': (c) =>
    c.numero && {
      texto: `${conTipo(tipoCorto(c), c)}, nº ${c.numero}, ${poblacionAlAzar(c)}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1 },
    },
  'todo en minúsculas, sin comas': (c) =>
    c.numero && {
      texto: `${conTipo(tipoCorto(c), c)} ${c.numero} ${poblacionAlAzar(c)}`.toLowerCase(),
      lleva: { tipo: 1, numero: 1, poblacion: 1 },
    },
  'con piso y puerta': (c) =>
    c.numero && {
      texto: `${conTipo(tipoEntero(c), c)} ${c.numero}, ${unoDe(PISOS)}, ${cpEscrito(c)} ${poblacionAlAzar(c)}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1, cp: 1 },
    },
  'con letra de portal (10A / 10 B)': (c) =>
    c.numero && {
      texto: `${conTipo(tipoEntero(c), c)} ${c.numero}${unoDe(['A', ' B', 'b', ' C'])} ${poblacionAlAzar(c)}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1 },
    },
  'CP delante de la población': (c) =>
    c.numero && {
      texto: `${conTipo(tipoEntero(c), c)} ${c.numero}, ${cpEscrito(c)} ${poblacionAlAzar(c)}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1, cp: 1 },
    },
  'CP detrás de la población': (c) =>
    c.numero && {
      texto: `${conTipo(tipoCorto(c), c)} ${c.numero}, ${poblacionAlAzar(c)} ${cpEscrito(c)}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1, cp: 1 },
    },
  'solo CP, sin población': (c) =>
    c.numero && { texto: `${c.formas.solo} ${c.numero}, ${cpEscrito(c)}`, lleva: { numero: 1, cp: 1 } },
  'población y provincia': (c) =>
    c.numero && {
      texto: `${conTipo(tipoEntero(c), c)} ${c.numero} ${poblacionAlAzar(c)} ${provinciaAlAzar(c)}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1, provincia: 1 },
    },
  'población (provincia)': (c) =>
    c.numero && {
      texto: `${c.formas.solo} ${c.numero}, ${poblacionAlAzar(c)} (${provinciaAlAzar(c)})`,
      lleva: { numero: 1, poblacion: 1, provincia: 1 },
    },
  'CP, población, provincia con comas': (c) =>
    c.numero && {
      texto: `${conTipo(tipoCorto(c), c)} ${c.numero}, ${cpEscrito(c)}, ${poblacionAlAzar(c)}, ${provinciaAlAzar(c)}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1, provincia: 1, cp: 1 },
    },
  'capital con la provincia repetida': (c) => {
    if (!c.numero || !capitales.includes(c.municipio)) return null;
    // Como se llama la capital: su nombre o el de siempre en castellano («Gerona Gerona», «Lérida Lérida»); no
    // «Tenerife Tenerife» ni «Baleares Baleares».
    const nombres = PROVINCIAS_ESCRITAS[dosCifras(c.provincia)].filter(
      (provincia) =>
        clavesDeMunicipio(c.nombreDelMunicipio).includes(clavesDeMunicipio(provincia)[0]) ||
        ['Gerona', 'Lérida', 'Orense', 'La Coruña', 'Castellón'].includes(provincia),
    );
    if (nombres.length === 0) return null;
    const nombre = unoDe(nombres);
    return {
      texto: `${c.formas.solo}, ${c.numero} ${nombre} ${nombre}`,
      lleva: { numero: 1, poblacion: 1, provincia: 1 },
    };
  },
  'TODO EN MAYÚSCULAS': (c) =>
    c.numero && {
      texto: `${conTipo(tipoEntero(c), c)} ${c.numero} ${cpEscrito(c)} ${poblacionAlAzar(c)}`.toUpperCase(),
      lleva: { tipo: 1, numero: 1, poblacion: 1, cp: 1 },
    },
  'sin tildes': (c) =>
    c.numero && {
      texto: sinTildes(`${conTipo(tipoEntero(c), c)} ${c.numero} ${poblacionAlAzar(c)}`),
      lleva: { tipo: 1, numero: 1, poblacion: 1 },
    },
  'con guion antes del sitio': (c) =>
    c.numero && {
      texto: `${c.formas.solo}, ${c.numero} - ${cpEscrito(c)} ${poblacionAlAzar(c)}`,
      lleva: { numero: 1, poblacion: 1, cp: 1 },
    },
  '«nº10» pegado': (c) =>
    c.numero && {
      texto: `${conTipo(tipoCorto(c), c).toLowerCase()} nº${c.numero} ${poblacionAlAzar(c).toLowerCase()}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1 },
    },
  '«n.º 10» y CP': (c) =>
    c.numero && {
      texto: `${conTipo(tipoEntero(c), c)}, n.º ${c.numero}, ${cpEscrito(c)} ${poblacionAlAzar(c)}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1, cp: 1 },
    },
  'sitio delante de la calle': (c) =>
    c.numero && {
      texto: `${poblacionAlAzar(c)}, ${conTipo(tipoEntero(c), c)} ${c.numero}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1 },
    },
  'abreviaturas en el nombre (Sta., Dr., Gral.)': (c) => {
    const nombre = abreviarNombre(c.formas.trasElTipo);
    return (
      c.numero &&
      nombre && {
        texto: `${conTipo(tipoEntero(c), c, nombre)} ${c.numero}, ${poblacionAlAzar(c)}`,
        lleva: { tipo: 1, numero: 1, poblacion: 1 },
      }
    );
  },
  'euskera: tipo detrás («Torrondoa kalea 5»)': (c) => {
    const palabra = TIPOS_EN_EUSKERA[c.via.tipo];
    if (palabra && plegar(c.formas.solo).split(' ').includes(palabra)) return null;
    return (
      c.numero &&
      palabra && {
        texto: `${c.formas.solo} ${palabra} ${c.numero}, ${poblacionAlAzar(c)}`,
        lleva: { tipo: 1, numero: 1, poblacion: 1 },
      }
    );
  },
  'nombre como en los listados («Castaños (de los)»)': (c) =>
    c.numero &&
    c.formas.ine && {
      texto: `${c.formas.ine} ${c.numero}, ${poblacionAlAzar(c)}`,
      lleva: { numero: 1, poblacion: 1 },
    },
  'nombre con paréntesis («Roure Solís (Fussimanya)»)': (c) =>
    c.numero &&
    c.formas.conParentesis && {
      texto: `${conTipo(tipoEntero(c), c, c.formas.conParentesis)} ${c.numero} ${poblacionAlAzar(c)}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1 },
    },
  'pistas: CP, población y provincia en sus campos': (c) =>
    c.numero && {
      texto: `${conTipo(tipoEntero(c), c)} ${c.numero}`,
      pistas: { codigoPostal: cpEscrito(c), poblacion: poblacionAlAzar(c), provincia: provinciaAlAzar(c) },
      lleva: { tipo: 1, numero: 1, poblacion: 1, provincia: 1, cp: 1 },
    },
  'pistas: solo población en su campo': (c) =>
    c.numero && {
      texto: `${c.formas.solo} ${c.numero}`,
      pistas: { poblacion: poblacionAlAzar(c) },
      lleva: { numero: 1, poblacion: 1 },
    },
  'pistas: solo CP en su campo': (c) =>
    c.numero && {
      texto: `${conTipo(tipoCorto(c), c)} ${c.numero}`,
      pistas: { codigoPostal: cpEscrito(c) },
      lleva: { tipo: 1, numero: 1, cp: 1 },
    },
  'pistas: población y provincia en sus campos': (c) =>
    c.numero && {
      texto: `${c.formas.solo}, ${c.numero}`,
      pistas: { poblacion: poblacionAlAzar(c), provincia: provinciaAlAzar(c) },
      lleva: { numero: 1, poblacion: 1, provincia: 1 },
    },
  'sin número': (c) => ({
    texto: `${conTipo(tipoEntero(c), c)}, ${poblacionAlAzar(c)}`,
    lleva: { tipo: 1, poblacion: 1 },
  }),
  's/n': (c) => ({
    texto: `${conTipo(tipoCorto(c), c)} s/n, ${cpEscrito(c)} ${poblacionAlAzar(c)}`,
    lleva: { tipo: 1, poblacion: 1, cp: 1 },
  }),
  's/n sin tipo, con provincia': (c) => ({
    texto: `${c.formas.solo} s/n ${poblacionAlAzar(c)} ${provinciaAlAzar(c)}`,
    lleva: { poblacion: 1, provincia: 1 },
  }),
};

/** Datos mínimos: lo que escribe alguien con prisa (calle, número y quizás un dato más, sin CP). Con `--minimos`, solo estos. */
const MINIMOS = {
  'mínimo: calle y número': (c) => c.numero && { texto: `${c.formas.solo} ${c.numero}`, lleva: { numero: 1 } },
  'mínimo: calle, número y población': (c) =>
    c.numero && { texto: `${c.formas.solo} ${c.numero} ${poblacionAlAzar(c)}`, lleva: { numero: 1, poblacion: 1 } },
  'mínimo: calle, número, coma y población': (c) =>
    c.numero && { texto: `${c.formas.solo}, ${c.numero}, ${poblacionAlAzar(c)}`, lleva: { numero: 1, poblacion: 1 } },
  'mínimo: calle y número, población en su campo': (c) =>
    c.numero && {
      texto: `${c.formas.solo} ${c.numero}`,
      pistas: { poblacion: poblacionAlAzar(c) },
      lleva: { numero: 1, poblacion: 1 },
    },
  'mínimo: calle, número y provincia': (c) =>
    c.numero && { texto: `${c.formas.solo} ${c.numero} ${provinciaAlAzar(c)}`, lleva: { numero: 1, provincia: 1 } },
  'mínimo: calle y número, provincia en su campo': (c) =>
    c.numero && {
      texto: `${c.formas.solo} ${c.numero}`,
      pistas: { provincia: provinciaAlAzar(c) },
      lleva: { numero: 1, provincia: 1 },
    },
  'mínimo: tipo, calle, número y población': (c) =>
    c.numero && {
      texto: `${conTipo(tipoCorto(c), c)} ${c.numero} ${poblacionAlAzar(c)}`,
      lleva: { tipo: 1, numero: 1, poblacion: 1 },
    },
  'mínimo: calle y población, sin número': (c) => ({
    texto: `${c.formas.solo} ${poblacionAlAzar(c)}`,
    lleva: { poblacion: 1 },
  }),
  'mínimo: sitio, calle y número': (c) =>
    c.numero && { texto: `${poblacionAlAzar(c)} ${c.formas.solo} ${c.numero}`, lleva: { numero: 1, poblacion: 1 } },
};
if (tiene('minimos')) {
  for (const nombre of Object.keys(FORMATOS)) delete FORMATOS[nombre];
  Object.assign(FORMATOS, MINIMOS);
}

// ---------------------------------------------------------------------------------------------------------------
// Lo esperado, mirando la base (sin el código que se prueba)
/**
 * Las salidas posibles: (CP, municipio, tipo si no se escribió). `lleva`: lo que se escribió (la población, por
 * clave; la clase del tipo; el CP, la provincia y el número).
 */
function esperado(c, lleva) {
  const clavesDeLaPoblacion = lleva.poblacion ? new Set(clavesDeMunicipio(c.nombreDelMunicipio)) : null;
  const salidas = new Map();
  for (const otra of conLaMismaClave.all(c.via.clave)) {
    const municipio = municipioDeLaVia(otra.id);
    const provincia = provinciaDelMunicipio(municipio);
    if (lleva.provincia && provincia !== c.provincia) continue;
    if (lleva.cp && provincia !== Math.floor(c.cp / 1000)) continue;
    if (clavesDeLaPoblacion && !clavesDeMunicipio(municipios.get(municipio)).some((k) => clavesDeLaPoblacion.has(k)))
      continue;
    if (lleva.tipo && grupoDelTipo(otra.tipo) !== grupoDelTipo(c.via.tipo)) continue;
    let tramos = tramosDe.all(otra.id);
    if (lleva.cp) tramos = tramos.filter((t) => t.cp === c.cp);
    if (lleva.numero)
      tramos = tramos.filter(
        (t) => t.paridad === (c.numero % 2 === 1 ? 1 : 2) && t.desde <= c.numero && c.numero <= t.hasta,
      );
    for (const tramo of tramos) {
      const clave = `${tramo.cp}|${municipio}${lleva.tipo ? '' : `|${grupoDelTipo(otra.tipo)}`}`;
      salidas.set(clave, { cp: tramo.cp, municipio });
    }
  }
  return [...salidas.values()];
}
const { juzgar, esLaMisma } = crearJuez(municipios);

// ---------------------------------------------------------------------------------------------------------------
// Ejecutar
const callejero = new Callejero(BASE_A_PROBAR);
const tiempos = [];
function buscar(texto, pistas) {
  const empezo = performance.now();
  const resultado = callejero.buscarTexto(texto, pistas ?? {});
  const ms = performance.now() - empezo;
  tiempos.push(ms);
  return { resultado, ms };
}
for (const texto of ['calle mayor 1 madrid', 'calle del arenal 5 madrid', 'passeig de gracia 43 barcelona'])
  callejero.buscarTexto(texto);
tiempos.length = 0;

// Mayúsculas y minúsculas: cada consulta va tal cual y, además, en otra de estas formas, por turno; el texto y las
// pistas (población, provincia).
const MAYUSCULAS = ['minúsculas', 'MAYÚSCULAS', 'Primera En Mayúscula', 'mezcla al azar'];
const primeraEnMayuscula = (palabra) => palabra.charAt(0).toUpperCase() + palabra.slice(1).toLowerCase();
function cambiarMayusculas(texto, forma) {
  if (!texto) return texto;
  if (forma === 'minúsculas') return texto.toLowerCase();
  if (forma === 'MAYÚSCULAS') return texto.toUpperCase();
  if (forma === 'Primera En Mayúscula') return texto.split(' ').map(primeraEnMayuscula).join(' ');
  if (forma === 'mezcla al azar')
    return texto
      .split(' ')
      .map((palabra) => unoDe([palabra.toLowerCase(), palabra.toUpperCase(), primeraEnMayuscula(palabra), palabra]))
      .join(' ');
  return texto;
}
const cambiarMayusculasDeLasPistas = (pistas, forma) =>
  pistas &&
  Object.fromEntries(Object.entries(pistas).map(([campo, valor]) => [campo, cambiarMayusculas(valor, forma)]));
let turnoDeMayusculas = 0;
const siguienteForma = () => MAYUSCULAS[turnoDeMayusculas++ % MAYUSCULAS.length];
const parejasPorMayusculas = [];

const registros = [];
const nombresDeFormato = Object.keys(FORMATOS);
const usosDelFormato = new Map(nombresDeFormato.map((formato) => [formato, 0]));
console.error(`Generando y probando ${CASOS} casos × ${FORMATOS_POR_CASO} formatos (semilla ${SEMILLA})…`);
for (let n = 0; n < CASOS; n++) {
  const c = crearCaso(n);
  const aplicables = [];
  // Primero los formatos menos usados (que todos salgan a menudo), luego al azar.
  for (const formato of barajar(nombresDeFormato).sort((a, b) => usosDelFormato.get(a) - usosDelFormato.get(b))) {
    const escrito = FORMATOS[formato](c);
    if (escrito) aplicables.push([formato, escrito]);
    if (aplicables.length >= FORMATOS_POR_CASO) break;
  }
  for (const [formato, escrito] of aplicables) {
    usosDelFormato.set(formato, usosDelFormato.get(formato) + 1);
    if (!c.seEscribeElTipo) escrito.lleva.tipo = 0;
    const verdad = esperado(c, escrito.lleva);
    const buena = { cp: c.cp, municipio: c.municipio };
    if (!verdad.some((v) => v.cp === buena.cp && v.municipio === buena.municipio)) {
      // No debería pasar: el propio caso ha de estar entre lo esperado.
      registros.push({ que: 'positivo', formato, veredicto: 'ERROR_GENERADOR', texto: escrito.texto, caso: c.n });
      continue;
    }
    const forma = siguienteForma();
    const pareja = [];
    for (const [mayusculas, texto, pistas] of [
      ['tal cual', escrito.texto, escrito.pistas],
      [forma, cambiarMayusculas(escrito.texto, forma), cambiarMayusculasDeLasPistas(escrito.pistas, forma)],
    ]) {
      const { resultado, ms } = buscar(texto, pistas);
      const veredicto = juzgar(resultado, verdad, buena);
      pareja.push(veredicto);
      registros.push({
        que: 'positivo',
        mayusculas,
        dependeDeLasMayusculas: false,
        caso: c.n,
        estrato: c.estrato,
        lengua: c.lengua,
        tamano: c.tamano,
        palabras: c.palabras,
        tipoDeVia: c.via.tipo,
        claseDeTipo: c.claseDeTipo,
        formato,
        texto,
        pistas,
        esperado: verdad.length === 1 ? 'encontrada' : verdad.length > 8 ? 'demasiadas' : 'elegir',
        verdad: verdad.map((v) => `${cincoCifras(v.cp)} ${municipios.get(v.municipio)}`),
        buena: `${cincoCifras(c.cp)} ${c.nombreDelMunicipio} (${PROVINCIAS_ESCRITAS[dosCifras(c.provincia)][0]})`,
        ine: `${c.via.tipo} ${c.via.nombre}`,
        estado: resultado.estado,
        salio: resultado.resultados.map((d) => enUnaLinea(d)),
        veredicto,
        ms,
      });
    }
    if (pareja[0] !== pareja[1]) {
      // Solo cambian las mayúsculas y cambia el resultado: fallo que depende de las mayúsculas.
      registros.at(-1).dependeDeLasMayusculas = true;
      registros.at(-2).dependeDeLasMayusculas = true;
      parejasPorMayusculas.push([registros.at(-2), registros.at(-1)]);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Negativos
const FRASES = [
  'pon aquí la dirección',
  'llamar antes de ir',
  'entregar por la tarde',
  'frente a la farmacia',
  'el cliente de siempre',
  'hola que tal',
  'mismo sitio que la otra vez',
  'dejar en conserjería',
  'sin dirección',
  'preguntar en el bar',
  'nave del polígono',
  'al lado de la iglesia',
  'n/a',
  'ver notas',
];
const SILABAS = 'zor bat quel mo trin gax ul fen dro pix lom vur chen tak is nep ruj'.split(' ');
const nombreInventado = () => {
  for (;;) {
    const palabra = () => palabraConMayuscula(Array.from({ length: entre(2, 3) }, () => unoDe(SILABAS)).join(''));
    const nombre = Array.from({ length: entre(1, 2) }, palabra).join(' ');
    if (conLaMismaClave.all(claveDeCalle(nombre)).length === 0) return nombre;
  }
};
const existeLaViaEn = (clave, claves) =>
  conLaMismaClave
    .all(clave)
    .some((via) => clavesDeMunicipio(municipios.get(municipioDeLaVia(via.id))).some((k) => claves.includes(k)));
const CLASES_DE_NEGATIVO = ['sin calle', 'calle inventada', 'número fuera de los tramos', 'municipio equivocado'];

function negativoSinCalle() {
  const codigo = unoDe([...municipios.keys()]);
  const poblacion = unoDe(municipios.get(codigo).split('/')).trim();
  const provincia = provinciaAlAzar({ provincia: provinciaDelMunicipio(codigo) });
  const cp = cincoCifras(provinciaDelMunicipio(codigo) * 1000 + entre(1, 999));
  const variante = entre(0, 5);
  const texto = [
    unoDe(FRASES),
    poblacion,
    `${poblacion} ${provincia}`,
    `${cp} ${poblacion}`,
    cp,
    `${unoDe(FRASES)}, ${poblacion}`,
  ][variante];
  const subclase = [
    'frase',
    'solo población',
    'población + provincia',
    'CP + población',
    'solo CP',
    'frase + población',
  ][variante];
  // Una frase que por casualidad es el nombre de una calle de esa población no vale como negativo.
  if (variante === 5 && existeLaViaEn(claveDeCalle(texto.split(',')[0]), clavesDeMunicipio(poblacion))) return null;
  return { clase: 'sin calle', subclase, texto };
}

function negativoConCalleInventada() {
  const c = crearCaso(-1);
  const numero = entre(1, 120);
  const tipo = unoDe(['Calle', 'C/', 'Avda.', 'Plaza', '']);
  return { clase: 'calle inventada', texto: `${tipo} ${nombreInventado()} ${numero}, ${poblacionAlAzar(c)}`.trim() };
}

function negativoConElNumeroFuera() {
  const c = crearCaso(-1);
  const tope = Math.max(...tramosDe.all(c.via.id).map((t) => t.hasta));
  if (tope > 8000) return null;
  const numero = tope + 2 * entre(20, 200) + entre(0, 1);
  // Ninguna vía con esa clave en el municipio lo tiene.
  const otras = conLaMismaClave
    .all(c.via.clave)
    .filter(
      (via) =>
        municipioDeLaVia(via.id) === c.municipio &&
        (!c.seEscribeElTipo || grupoDelTipo(via.tipo) === grupoDelTipo(c.via.tipo)),
    );
  if (otras.some((via) => tramosDe.all(via.id).some((t) => t.desde <= numero && numero <= t.hasta))) return null;
  const codigos = new Set(otras.flatMap((via) => tramosDe.all(via.id).map((t) => t.cp)));
  return {
    clase: 'número fuera de los tramos',
    texto: `${conTipo(tipoEntero(c), c)} ${numero}, ${poblacionAlAzar(c)}`,
    cpUnico: codigos.size === 1 ? cincoCifras([...codigos][0]) : null,
    municipio: c.municipio,
  };
}

function negativoEnOtroMunicipio() {
  const c = crearCaso(-1);
  if (!c.numero) return null;
  let otros = municipiosPorProvincia.get(c.provincia).filter((m) => m !== c.municipio);
  if (otros.length === 0) otros = [...municipios.keys()].filter((m) => m !== c.municipio);
  const equivocado = unoDe(otros);
  const nombreEquivocado = unoDe(municipios.get(equivocado).split('/')).trim();
  if (existeLaViaEn(c.via.clave, clavesDeMunicipio(nombreEquivocado))) return null;
  return { clase: 'municipio equivocado', texto: `${conTipo(tipoEntero(c), c)} ${c.numero}, ${nombreEquivocado}` };
}

const HACER_NEGATIVO = {
  'sin calle': negativoSinCalle,
  'calle inventada': negativoConCalleInventada,
  'número fuera de los tramos': negativoConElNumeroFuera,
  'municipio equivocado': negativoEnOtroMunicipio,
};
const negativos = [];
for (let i = 0; i < NEGATIVOS; i++) {
  const negativo = HACER_NEGATIVO[CLASES_DE_NEGATIVO[i % 4]]();
  if (negativo) negativos.push(negativo);
}

/** El veredicto de un negativo: lo bueno es no encontrar nada. */
function juzgarNegativo(negativo, resultado) {
  if (resultado.estado === 'ninguna') return 'OK';
  // Parecidas para elegir: no rellena nada, no es un falso positivo.
  if (resultado.estado === 'parecidas') return 'PARECIDAS';
  if (negativo.clase !== 'número fuera de los tramos')
    return resultado.estado === 'encontrada' ? 'FALSO_POSITIVO' : 'ELEGIR_INDEBIDO';
  // La vía existe: si solo tiene un CP, darlo es razonable; si no, `elegir` también lo es.
  if (resultado.estado === 'elegir') return 'ELEGIR_ACEPTABLE';
  const [primera] = resultado.resultados;
  const conSuCpUnico =
    negativo.cpUnico &&
    primera.codigoPostal === negativo.cpUnico &&
    esLaMisma(primera, { cp: Number(negativo.cpUnico), municipio: negativo.municipio });
  return conSuCpUnico ? 'ENCONTRADA_CP_UNICO_DE_LA_VIA' : 'FALSO_POSITIVO';
}

const conSuOtraForma = negativos.flatMap((negativo) => {
  const forma = siguienteForma();
  return [
    { ...negativo, mayusculas: 'tal cual' },
    { ...negativo, mayusculas: forma, texto: cambiarMayusculas(negativo.texto, forma) },
  ];
});
for (const negativo of conSuOtraForma) {
  const { resultado, ms } = buscar(negativo.texto);
  registros.push({
    que: 'negativo',
    mayusculas: negativo.mayusculas,
    formato: negativo.clase,
    subclase: negativo.subclase,
    texto: negativo.texto,
    estado: resultado.estado,
    salio: resultado.resultados.map((d) => enUnaLinea(d)),
    veredicto: juzgarNegativo(negativo, resultado),
    ms,
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Medir
const positivos = registros.filter((r) => r.que === 'positivo' && r.veredicto !== 'ERROR_GENERADOR');
const VEREDICTOS = [
  'OK',
  'FALSO_POSITIVO',
  'ENCONTRADA_CON_AMBIGUEDAD',
  'NINGUNA',
  'ELEGIR_INNECESARIO',
  'ELEGIR_SIN_LA_BUENA',
  'PARECIDAS_CON_LA_BUENA',
  'PARECIDAS_SIN_LA_BUENA',
];
const porcentaje = (a, b) => (b ? `${((100 * a) / b).toFixed(1)} %` : '—');
const contarVeredicto = (lista, veredicto) => lista.filter((r) => r.veredicto === veredicto).length;
function tabla(titulo, campo, filas = positivos) {
  const grupos = new Map();
  for (const registro of filas) {
    const grupo = registro[campo];
    if (!grupos.has(grupo)) grupos.set(grupo, []);
    grupos.get(grupo).push(registro);
  }
  const lineas = [
    `### ${titulo}`,
    '',
    `| ${campo === 'formato' ? 'Formato' : 'Grupo'} | Casos | Acierto | Falsos positivos | encontrada con ambigüedad | ninguna | elegir innecesario | elegir sin la buena | ms medio |`,
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
  ];
  const acierto = (lista) => contarVeredicto(lista, 'OK') / lista.length;
  const ordenados = [...grupos.entries()].sort((a, b) => acierto(a[1]) - acierto(b[1]));
  for (const [grupo, lista] of ordenados) {
    const cuantos = (veredicto) => contarVeredicto(lista, veredicto);
    const media = lista.reduce((suma, r) => suma + r.ms, 0) / lista.length;
    lineas.push(
      `| ${grupo} | ${lista.length} | ${porcentaje(cuantos('OK'), lista.length)} | ${cuantos('FALSO_POSITIVO')} | ${cuantos('ENCONTRADA_CON_AMBIGUEDAD')} | ${cuantos('NINGUNA')} | ${cuantos('ELEGIR_INNECESARIO')} | ${cuantos('ELEGIR_SIN_LA_BUENA')} | ${media.toFixed(2)} |`,
    );
  }
  return lineas.join('\n');
}
const cuantil = (lista, q) => {
  const ordenada = [...lista].sort((a, b) => a - b);
  return ordenada[Math.min(ordenada.length - 1, Math.floor(q * ordenada.length))] ?? 0;
};
const todosLosTiempos = registros.map((r) => r.ms ?? 0);
const aciertos = contarVeredicto(positivos, 'OK');
const falsosPositivos = registros.filter((r) => r.veredicto === 'FALSO_POSITIVO');
const SITIO_DELANTE = 'sitio delante de la calle';
const resumen = {
  semilla: SEMILLA,
  casos: CASOS,
  consultasPositivas: positivos.length,
  consultasNegativas: registros.filter((r) => r.que === 'negativo').length,
  descartadosPorElGenerador: descartados.length,
  erroresDelGenerador: contarVeredicto(registros, 'ERROR_GENERADOR'),
  acierto: aciertos / positivos.length,
  util: positivos.filter((r) => VEREDICTOS_UTILES.has(r.veredicto)).length / positivos.length,
  porVeredicto: Object.fromEntries(VEREDICTOS.map((v) => [v, contarVeredicto(positivos, v)])),
  esperado: Object.fromEntries(
    ['encontrada', 'elegir', 'demasiadas'].map((e) => [e, positivos.filter((r) => r.esperado === e).length]),
  ),
  negativos: Object.fromEntries(
    CLASES_DE_NEGATIVO.map((clase) => {
      const deLaClase = registros.filter((r) => r.que === 'negativo' && r.formato === clase);
      const porVeredicto = {};
      for (const r of deLaClase) porVeredicto[r.veredicto] = (porVeredicto[r.veredicto] ?? 0) + 1;
      return [clase, { total: deLaClase.length, ...porVeredicto }];
    }),
  ),
  falsosPositivos: falsosPositivos.length,
  dependenDeLasMayusculas: parejasPorMayusculas.length,
  tiemposMs: {
    media: todosLosTiempos.reduce((a, b) => a + b, 0) / todosLosTiempos.length,
    p50: cuantil(todosLosTiempos, 0.5),
    p95: cuantil(todosLosTiempos, 0.95),
    p99: cuantil(todosLosTiempos, 0.99),
    maximo: Math.max(...todosLosTiempos),
  },
};

const { tiemposMs: t } = resumen;
const sinSitioDelante = positivos.filter((r) => r.formato !== SITIO_DELANTE);
const tablas = [
  `## Resumen (semilla ${SEMILLA}, ${CASOS} casos, ${positivos.length} consultas positivas, ${resumen.consultasNegativas} negativas)`,
  '',
  `- Acierto: **${porcentaje(aciertos, positivos.length)}** (umbral ${(UMBRAL * 100).toFixed(0)} %)`,
  `- Útil (acierta, o la buena sale en la lista para elegir, sin rellenar nada mal): **${(100 * resumen.util).toFixed(1)} %**`,
  `- Acierto sin el formato «${SITIO_DELANTE}»: **${porcentaje(contarVeredicto(sinSitioDelante, 'OK'), sinSitioDelante.length)}**`,
  `- Falsos positivos: **${falsosPositivos.length}** (${falsosPositivos.filter((r) => r.que === 'positivo').length} en positivos, ${falsosPositivos.filter((r) => r.que === 'negativo').length} en negativos)`,
  `- Veredictos: ${VEREDICTOS.map((v) => `${v} ${resumen.porVeredicto[v]}`).join(' · ')}`,
  `- Lo esperado: encontrada ${resumen.esperado.encontrada} · elegir ${resumen.esperado.elegir} · más de 8 ${resumen.esperado.demasiadas}`,
  `- Tiempos (ms): media ${t.media.toFixed(2)} · p50 ${t.p50.toFixed(2)} · p95 ${t.p95.toFixed(2)} · p99 ${t.p99.toFixed(2)} · máx. ${t.maximo.toFixed(2)}`,
  `- Casos descartados por el generador (no sabe escribir el nombre conservando la clave): ${descartados.length}`,
  '',
  tabla('Por formato', 'formato'),
  '',
  tabla('Por mayúsculas y minúsculas (cada consulta tal cual y en otra forma)', 'mayusculas'),
  '',
  `### Fallos que dependen de las mayúsculas: ${parejasPorMayusculas.length}`,
  '',
  ...(parejasPorMayusculas.length
    ? [
        '| Tal cual | Veredicto | Otra forma | Veredicto |',
        '|---|---|---|---|',
        ...parejasPorMayusculas
          .slice(0, 40)
          .map(([a, b]) => `| ${a.texto} | ${a.veredicto} | ${b.texto} | ${b.veredicto} |`),
      ]
    : ['Ninguno: con las mismas palabras, el resultado no cambia por las mayúsculas.']),
  '',
  tabla('Por estrato', 'estrato'),
  '',
  tabla('Por lengua de la zona', 'lengua'),
  '',
  tabla('Por tamaño del municipio', 'tamano'),
  '',
  tabla('Por lo esperado', 'esperado'),
  '',
  tabla('Por palabras del nombre', 'palabras'),
  '',
  tabla('Por clase de tipo de vía', 'claseDeTipo'),
  '',
  tabla(
    'Por tipo de vía (oficial)',
    'tipoDeVia',
    positivos.filter((r) => positivos.filter((x) => x.tipoDeVia === r.tipoDeVia).length >= 40),
  ),
  '',
  '### Negativos',
  '',
  '| Clase | Casos | ninguna | Falsos positivos | Otros |',
  '|---|---:|---:|---:|---|',
  ...Object.entries(resumen.negativos).map(([clase, cuenta]) => {
    const otros = Object.entries(cuenta)
      .filter(([veredicto]) => !['total', 'OK', 'FALSO_POSITIVO'].includes(veredicto))
      .map(([veredicto, n]) => `${veredicto} ${n}`)
      .join(', ');
    return `| ${clase} | ${cuenta.total} | ${cuenta.OK ?? 0} | ${cuenta.FALSO_POSITIVO ?? 0} | ${otros || '—'} |`;
  }),
].join('\n');

console.log(tablas);
if (TABLAS) writeFileSync(TABLAS, `${tablas}\n`);
if (SALIDA)
  writeFileSync(SALIDA, JSON.stringify({ resumen, descartados: descartados.slice(0, 200), registros }, null, 1));

const falla = falsosPositivos.length > 0 || aciertos / positivos.length < UMBRAL;
if (falla)
  console.error(
    `\nFALLA: ${falsosPositivos.length} falsos positivos; acierto ${porcentaje(aciertos, positivos.length)} (umbral ${(UMBRAL * 100).toFixed(0)} %)`,
  );
process.exit(falla ? 1 : 0);
