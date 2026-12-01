#!/usr/bin/env node
/**
 * Métricas de predicción y pruebas de descarte del autocompletado de calles: si se va escribiendo La → Las → «Las » →
 * «Las H», ya se sabe de antemano qué opciones no son.
 *
 * Para N vías reales al azar (semilla fija), se simula escribir su nombre letra a letra, como se dice («Las Huertas»,
 * no «HUERTAS (LAS)»), en minúsculas, MAYÚSCULAS, Primera Mayúscula o mezcla, a veces con el tipo delante («C/ »,
 * «Calle », «Avda. »), con la población en su campo. En cada letra:
 * - **descarte**: qué parte de las vías del municipio queda fuera;
 * - **falso descarte** (prueba): la buena NO puede quedar fuera nunca (debe ser 0);
 * - **posición** de la buena entre las 8 que se enseñan.
 * Y por vía: cuántas letras hacen falta para que la buena salga en la lista (las 8) y la primera.
 *
 *     node herramientas/callejero-prediccion.mjs --base /ruta/callejero.db [--vias 3000] [--semilla 20261130]
 *          [--codigo <raíz del repo>]
 */
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { cargarLibreria, dosCifras, leerOpciones, municipioDeLaVia, raizDelCodigo } from './comun.mjs';

const { opcion } = leerOpciones();
const BASE = opcion('base', process.env.CALLEJERO_REAL);
if (!BASE) {
  console.error('Falta --base /ruta/callejero.db (o CALLEJERO_REAL)');
  process.exit(2);
}
const VIAS = Number(opcion('vias', '3000'));
const SEMILLA = opcion('semilla', '20261130');
const RAIZ = raizDelCodigo(opcion);

// Azar reproducible (congruencial lineal).
let estado = Number(SEMILLA);
const azar = () => {
  estado = (estado * 1664525 + 1013904223) % 2 ** 32;
  return estado / 2 ** 32;
};
const unoDe = (lista) => lista[Math.floor(azar() * lista.length)];

const { Callejero, plegarDeLaLibreria: plegar } = await cargarLibreria(RAIZ);
const { candidata, filtrarCandidatas, leerEscrito, nombreOficialHablado } = await import(
  pathToFileURL(resolve(RAIZ, 'src/autocompletado.ts')).href
);

const db = new DatabaseSync(BASE, { readOnly: true });
const callejero = new Callejero(BASE);
const nombreDelMunicipio = new Map(
  db
    .prepare('SELECT codigo, nombre FROM municipio')
    .all()
    .map((m) => [m.codigo, m.nombre]),
);
const viasDelMunicipio = db.prepare('SELECT id, tipo, clave, nombre FROM via WHERE id BETWEEN ? AND ?');
const cuantasVias = db.prepare('SELECT COUNT(*) AS n FROM via').get().n;
const laViaNumero = db.prepare('SELECT id FROM via LIMIT 1 OFFSET ?');
/** Cada vía de España con la misma probabilidad: pesan las ciudades grandes, como en los pedidos de verdad. */
const viaAlAzar = () => {
  const { id } = laViaNumero.get(Math.floor(azar() * cuantasVias));
  const codigo = municipioDeLaVia(id);
  return { municipio: { codigo, nombre: nombreDelMunicipio.get(codigo) }, id };
};
const tamanoDelMunicipio = (n) => (n < 100 ? 'menos de 100 vías' : n < 1000 ? '100 a 999 vías' : '1.000 vías o más');

const MAYUSCULAS = {
  minusculas: (texto) => texto.toLowerCase(),
  mayusculas: (texto) => texto.toUpperCase(),
  titulo: (texto) => texto.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, antes, letra) => antes + letra.toUpperCase()),
  mezcla: (texto) => [...texto].map((letra) => (azar() < 0.5 ? letra.toUpperCase() : letra.toLowerCase())).join(''),
};
const TIPOS_DELANTE = ['', '', '', 'C/ ', 'Calle ', 'c. ', 'Avda. ', 'Pza. '];

const percentil = (valores, p) => {
  const ordenados = [...valores].sort((a, b) => a - b);
  return ordenados[Math.min(ordenados.length - 1, Math.floor((p / 100) * ordenados.length))] ?? 0;
};
const media = (valores) => (valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : 0);

const falsosDescartes = [];
const descarteSegunLasLetras = new Map(); // letras escritas → [fracción descartada]
const letrasHastaLaLista = [];
const letrasHastaLaPrimera = [];
const parteDelNombreHastaLaLista = [];
const nuncaEnLaLista = [];
const tiempos = [];
const porTamano = {};
const porMayusculas = {};
let letrasEscritas = 0;
let probadas = 0;

while (probadas < VIAS) {
  const { municipio, id } = viaAlAzar();
  const filas = viasDelMunicipio.all(municipio.codigo * 100_000, municipio.codigo * 100_000 + 99_999);
  if (filas.length < 2) continue;
  const fila = filas.find((f) => f.id === id);
  if (!fila?.nombre) continue;
  const hablado = nombreOficialHablado(fila.nombre);
  if (!/\p{L}{2}/u.test(hablado)) continue;
  const forma = unoDe(Object.keys(MAYUSCULAS));
  const tipoDelante = unoDe(TIPOS_DELANTE);
  const entero = tipoDelante + MAYUSCULAS[forma](hablado);
  const todas = filas.map(candidata);
  let enLaListaCon = null;
  let primeraCon = null;
  for (let n = tipoDelante.length + 1; n <= entero.length; n++) {
    const texto = entero.slice(0, n);
    const escrito = leerEscrito(texto);
    if (!escrito) continue;
    letrasEscritas++;
    // Descarte, sin la API: lo que queda de todas las del municipio.
    const quedan = filtrarCandidatas(escrito, todas);
    if (!quedan.some((c) => c.id === fila.id)) {
      falsosDescartes.push({ municipio: municipio.nombre, via: fila.nombre, escrito: texto, quedan: quedan.length });
      break;
    }
    const letras = n - tipoDelante.length;
    const descartes = descarteSegunLasLetras.get(letras) ?? [];
    descartes.push(1 - quedan.length / todas.length);
    descarteSegunLasLetras.set(letras, descartes);
    // Lo que enseña la API (las 8 primeras).
    const empezo = performance.now();
    const sugerencias = callejero.sugerir({
      texto,
      poblacion: municipio.nombre,
      provincia: dosCifras(Math.floor(municipio.codigo / 1000)),
    });
    tiempos.push(performance.now() - empezo);
    const donde = sugerencias.resultados.findIndex(
      (d) => plegar(d.calle).endsWith(plegar(hablado)) && d.poblacion === municipio.nombre,
    );
    if (donde >= 0 && enLaListaCon === null) enLaListaCon = letras;
    if (donde === 0 && primeraCon === null) primeraCon = letras;
    if (primeraCon !== null) break;
  }
  const largo = entero.length - tipoDelante.length;
  if (enLaListaCon !== null) {
    letrasHastaLaLista.push(enLaListaCon);
    parteDelNombreHastaLaLista.push(enLaListaCon / largo);
  } else nuncaEnLaLista.push({ municipio: municipio.nombre, via: fila.nombre, vias: filas.length });
  if (primeraCon !== null) letrasHastaLaPrimera.push(primeraCon);
  const tamano = tamanoDelMunicipio(filas.length);
  porTamano[tamano] ??= { n: 0, hastaLaLista: [], hastaLaPrimera: [], nunca: 0 };
  porTamano[tamano].n++;
  if (enLaListaCon !== null) porTamano[tamano].hastaLaLista.push(enLaListaCon);
  else porTamano[tamano].nunca++;
  if (primeraCon !== null) porTamano[tamano].hastaLaPrimera.push(primeraCon);
  porMayusculas[forma] ??= { n: 0, enLaLista: 0 };
  porMayusculas[forma].n++;
  if (enLaListaCon !== null) porMayusculas[forma].enLaLista++;
  probadas++;
}

const porCiento = (a, b) => ((100 * a) / b).toFixed(1);
console.log(`## Autocompletado: predicción y descarte (${VIAS} vías, semilla ${SEMILLA})\n`);
console.log(`- Falsos descartes (la buena fuera de la lista de candidatas): **${falsosDescartes.length}**`);
console.log(
  `- Sale entre las 8 que se enseñan: **${porCiento(letrasHastaLaLista.length, VIAS)} %**; primera: ${porCiento(letrasHastaLaPrimera.length, VIAS)} %`,
);
console.log(
  `- Letras hasta verla entre las 8: media ${media(letrasHastaLaLista).toFixed(1)} · p50 ${percentil(letrasHastaLaLista, 50)} · p90 ${percentil(letrasHastaLaLista, 90)} (${(100 * media(parteDelNombreHastaLaLista)).toFixed(0)} % del nombre)`,
);
console.log(
  `- Letras hasta que es la primera: media ${media(letrasHastaLaPrimera).toFixed(1)} · p50 ${percentil(letrasHastaLaPrimera, 50)} · p90 ${percentil(letrasHastaLaPrimera, 90)}`,
);
console.log(
  `- Tiempo por letra (ms): media ${media(tiempos).toFixed(2)} · p95 ${percentil(tiempos, 95).toFixed(2)} · máx. ${Math.max(...tiempos).toFixed(1)} (${letrasEscritas} letras)`,
);
console.log('\n| Letras escritas | Vías descartadas del municipio (media) |\n|---|---|');
for (const letras of [1, 2, 3, 4, 5, 6, 8, 10]) {
  const descartes = descarteSegunLasLetras.get(letras);
  if (descartes) console.log(`| ${letras} | ${(100 * media(descartes)).toFixed(1)} % |`);
}
console.log(
  '\n| Municipio | Vías probadas | Letras hasta la lista (media · p90) | Letras hasta la primera (media · p90) | Nunca en la lista |\n|---|---|---|---|---|',
);
for (const [tamano, t] of Object.entries(porTamano))
  console.log(
    `| ${tamano} | ${t.n} | ${media(t.hastaLaLista).toFixed(1)} · ${percentil(t.hastaLaLista, 90)} | ${media(t.hastaLaPrimera).toFixed(1)} · ${percentil(t.hastaLaPrimera, 90)} | ${t.nunca} |`,
  );
console.log('\n| Mayúsculas | Vías | Llega a la lista |\n|---|---|---|');
for (const [forma, m] of Object.entries(porMayusculas))
  console.log(`| ${forma} | ${m.n} | ${porCiento(m.enLaLista, m.n)} % |`);
if (falsosDescartes.length) console.log('\nFalsos descartes:', JSON.stringify(falsosDescartes.slice(0, 15), null, 1));
if (nuncaEnLaLista.length) console.log('\nNunca entre las 8 (ejemplos):', JSON.stringify(nuncaEnLaLista.slice(0, 10)));
process.exitCode = falsosDescartes.length > 0 ? 1 : 0;
