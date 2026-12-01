#!/usr/bin/env node
/**
 * Prueba exhaustiva del diccionario de tipos de vía: cada vía del callejero × cada forma de su tipo en
 * CLASES_TIPO_VIA, escrita «<forma> <nombre> <número>, <municipio>» (sin número si la vía no tiene numeración).
 * Lo esperado se calcula mirando la base (no el código que se prueba) y se juzga con los veredictos de
 * `herramientas/comun.mjs`. El grupo de tipo de lo esperado sale del diccionario: una forma vale para cualquier vía
 * cuyo tipo esté en una de las clases de esa forma.
 *
 *     node herramientas/callejero-exhaustivo.mjs --base /ruta/callejero.db --salida <dir> [--hilos 12] [--muestra K]
 *          [--estilo tal-cual|punto|capital] [--codigo <raíz del repo>]
 *     node herramientas/callejero-exhaustivo-informe.mjs <dir>     # → <dir>/informe.md
 *
 * Resultados y conclusiones: docs/calidad.md.
 *
 * --muestra K: solo una de cada K vías (para probar el arnés).
 * --estilo tal-cual|punto|capital: la forma como viene («pg»), con punto detrás («pg.») o con mayúscula inicial («Pg»).
 */
import { createWriteStream, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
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
  plegar,
  provinciaDelMunicipio,
  raizDelCodigo,
} from './comun.mjs';

/** Cuenta un veredicto en la fila `clave` de una tabla de recuentos. */
const contar = (tabla, clave, veredicto) => {
  tabla[clave] ??= {};
  const fila = tabla[clave];
  fila[veredicto] = (fila[veredicto] ?? 0) + 1;
};

const SUMAS = ['vias', 'busquedas', 'descartadas', 'sinTramos', 'fueraDelDiccionario'];
const TABLAS = ['porForma', 'porTipo', 'porProvincia', 'porRasgo'];
const recuentoVacio = () => ({
  ...Object.fromEntries(SUMAS.map((suma) => [suma, 0])),
  veredictos: {},
  ...Object.fromEntries(TABLAS.map((tabla) => [tabla, {}])),
  ejemplos: {},
  ejemplosDescartadas: [],
});

/** Un número de verdad de la vía (el primero de un tramo con numeración, de su paridad) y su código postal. */
function numeroDeLaVia(tramos) {
  for (const tramo of tramos) {
    if (tramo.paridad === 0 || tramo.desde <= 0) continue;
    const primero = tramo.desde % 2 === tramo.paridad % 2 ? tramo.desde : tramo.desde + 1;
    if (primero <= tramo.hasta) return { numero: primero, cp: tramo.cp };
  }
  return { numero: null, cp: tramos[0].cp };
}

// ---------------------------------------------------------------------------------------------------------------
// Hilo de trabajo
async function trabajar({ codigo, base: rutaDeLaBase, salida, hilo, hilos, muestra, estilo }) {
  const escribir = (forma) =>
    estilo === 'punto' ? `${forma}.` : estilo === 'capital' ? forma.charAt(0).toUpperCase() + forma.slice(1) : forma;
  const { Callejero, CLASES_TIPO_VIA, claveDeCalle } = await cargarLibreria(codigo);
  const callejero = new Callejero(rutaDeLaBase);
  const db = new DatabaseSync(rutaDeLaBase, { readOnly: true });
  const municipios = new Map(
    db
      .prepare('SELECT codigo, nombre FROM municipio')
      .all()
      .map((m) => [m.codigo, m.nombre]),
  );
  const { juzgar } = crearJuez(municipios);
  const municipiosPorClave = new Map();
  for (const [codigoDelMunicipio, nombre] of municipios)
    for (const clave of clavesDeMunicipio(nombre))
      municipiosPorClave.set(clave, [...(municipiosPorClave.get(clave) ?? []), codigoDelMunicipio]);
  const vias = db.prepare('SELECT id, tipo, clave, nombre FROM via ORDER BY id').all();
  const viasPorMunicipioYClave = new Map();
  for (const via of vias) {
    const clave = `${municipioDeLaVia(via.id)}|${via.clave}`;
    const lista = viasPorMunicipioYClave.get(clave);
    if (lista) lista.push(via);
    else viasPorMunicipioYClave.set(clave, [via]);
  }
  const tramosDe = db.prepare('SELECT paridad, desde, hasta, cp FROM tramo WHERE via = ?');

  // Forma → clases que la contienen; tipo de la base → clases.
  const clasesDeLaForma = new Map();
  for (const [clase, formas] of Object.entries(CLASES_TIPO_VIA))
    for (const forma of formas) clasesDeLaForma.set(forma, new Set([...(clasesDeLaForma.get(forma) ?? []), clase]));
  const clasesDeCadaTipo = new Map();
  const clasesDelTipo = (tipo) => {
    let clases = clasesDeCadaTipo.get(tipo);
    if (!clases) {
      clases = clasesDeLaForma.get(plegar(tipo)) ?? new Set([`?${plegar(tipo)}`]);
      clasesDeCadaTipo.set(tipo, clases);
    }
    return clases;
  };
  const seTocan = (a, b) => [...a].some((clase) => b.has(clase));

  const recuento = { ...recuentoVacio(), milisegundos: 0 };
  const fallos = createWriteStream(join(salida, `fallos-${hilo}.jsonl`));
  const empezo = performance.now();
  let ultimoAviso = 0;

  for (let i = hilo; i < vias.length; i += hilos) {
    if (muestra > 1 && i % muestra !== 0) continue;
    const via = vias[i];
    recuento.vias++;
    const municipio = municipioDeLaVia(via.id);
    const provincia = provinciaDelMunicipio(municipio);
    const nombre = formasDelNombre(via.nombre).trasElTipo;
    if (claveDeCalle(nombre) !== via.clave) {
      recuento.descartadas++;
      if (recuento.ejemplosDescartadas.length < 30)
        recuento.ejemplosDescartadas.push({ id: via.id, nombre: via.nombre, escrito: nombre, clave: via.clave });
      continue;
    }
    const tramos = tramosDe.all(via.id);
    if (tramos.length === 0) {
      recuento.sinTramos++;
      continue;
    }
    const { numero, cp } = numeroDeLaVia(tramos);
    const poblacion = municipios.get(municipio).split('/')[0].trim();
    const municipiosDeLaPoblacion = new Set(
      clavesDeMunicipio(poblacion).flatMap((clave) => municipiosPorClave.get(clave) ?? []),
    );
    const buena = { cp, municipio };
    const susClases = clasesDelTipo(via.tipo);
    const enElDiccionario = ![...susClases][0].startsWith('?');
    if (!enElDiccionario) recuento.fueraDelDiccionario++;
    const formas = enElDiccionario
      ? [...new Set([...susClases].flatMap((clase) => CLASES_TIPO_VIA[clase]))]
      : [plegar(via.tipo)];
    const palabrasDelNombre = ` ${plegar(via.nombre).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
    const elNombreTraeElTipo = formas.some((forma) => forma.length > 2 && palabrasDelNombre.includes(` ${forma} `));
    const verdadDeCadaGrupo = new Map();

    for (const forma of formas) {
      const aceptadas = clasesDeLaForma.get(forma) ?? susClases;
      const grupo = [...aceptadas].sort().join('+');
      let verdad = verdadDeCadaGrupo.get(grupo);
      if (!verdad) {
        const salidas = new Map();
        for (const otroMunicipio of municipiosDeLaPoblacion)
          for (const otra of viasPorMunicipioYClave.get(`${otroMunicipio}|${via.clave}`) ?? []) {
            if (!seTocan(clasesDelTipo(otra.tipo), aceptadas)) continue;
            let suyos = tramosDe.all(otra.id);
            if (numero !== null)
              suyos = suyos.filter(
                (t) => t.paridad === (numero % 2 === 1 ? 1 : 2) && t.desde <= numero && numero <= t.hasta,
              );
            for (const t of suyos) salidas.set(`${t.cp}|${otroMunicipio}`, { cp: t.cp, municipio: otroMunicipio });
          }
        verdad = [...salidas.values()];
        verdadDeCadaGrupo.set(grupo, verdad);
      }
      const texto =
        numero === null
          ? `${escribir(forma)} ${nombre}, ${poblacion}`
          : `${escribir(forma)} ${nombre} ${numero}, ${poblacion}`;
      let resultado;
      let veredicto;
      try {
        resultado = callejero.buscarTexto(texto);
        veredicto = juzgar(resultado, verdad, buena);
      } catch (error) {
        resultado = { estado: 'error', resultados: [], error: String(error?.message ?? error) };
        veredicto = 'ERROR';
      }
      recuento.busquedas++;
      recuento.veredictos[veredicto] = (recuento.veredictos[veredicto] ?? 0) + 1;
      const clase = [...susClases][0];
      contar(recuento.porForma, `${clase}|${forma}`, veredicto);
      contar(recuento.porTipo, via.tipo, veredicto);
      contar(recuento.porProvincia, dosCifras(provincia), veredicto);
      contar(recuento.porRasgo, numero === null ? 'sin número (s/n)' : 'con número', veredicto);
      contar(recuento.porRasgo, elNombreTraeElTipo ? 'el nombre ya trae el tipo' : 'nombre sin el tipo', veredicto);
      contar(recuento.porRasgo, `verdad ${verdad.length === 1 ? '1' : verdad.length <= 8 ? '2-8' : '>8'}`, veredicto);
      contar(recuento.porRasgo, aceptadas.size > 1 ? 'forma en varias clases' : 'forma de una sola clase', veredicto);
      if (veredicto === 'OK') continue;
      const laBuena = `${cincoCifras(cp)} ${municipios.get(municipio)}`;
      const salio = (resultado.resultados ?? []).slice(0, 3).map((d) => enUnaLinea(d, '|'));
      const fallo = {
        id: via.id,
        tipo: via.tipo,
        clase,
        forma,
        texto,
        veredicto,
        estado: resultado.estado,
        verdad: verdad.length,
        buena: laBuena,
        salio,
        error: resultado.error,
      };
      fallos.write(`${JSON.stringify(fallo)}\n`);
      recuento.ejemplos[veredicto] ??= [];
      const ejemplos = recuento.ejemplos[veredicto];
      if (ejemplos.length < 15)
        ejemplos.push({ texto, buena: laBuena, estado: resultado.estado, verdad: verdad.length, salio });
    }
    if (recuento.vias - ultimoAviso >= 5000) {
      ultimoAviso = recuento.vias;
      parentPort.postMessage({ avance: { hilo, vias: recuento.vias, busquedas: recuento.busquedas } });
    }
  }
  recuento.milisegundos = performance.now() - empezo;
  await new Promise((hecho) => fallos.end(hecho));
  parentPort.postMessage({ hecho: recuento });
}

// ---------------------------------------------------------------------------------------------------------------
// Hilo principal
function sumarTabla(en, de) {
  for (const [clave, fila] of Object.entries(de)) {
    en[clave] ??= {};
    const destino = en[clave];
    for (const [veredicto, n] of Object.entries(fila)) destino[veredicto] = (destino[veredicto] ?? 0) + n;
  }
}

/** Lanza un hilo de trabajo y devuelve su recuento. */
function lanzarHilo(datos, alAvanzar) {
  return new Promise((bien, mal) => {
    const hilo = new Worker(fileURLToPath(import.meta.url), { workerData: datos });
    hilo.on('message', (mensaje) => {
      if (mensaje.avance) alAvanzar(mensaje.avance);
      if (mensaje.hecho) bien(mensaje.hecho);
    });
    hilo.on('error', mal);
    hilo.on('exit', (codigo) => codigo !== 0 && mal(new Error(`hilo ${datos.hilo} salió con ${codigo}`)));
  });
}

async function principal() {
  const { opcion } = leerOpciones();
  const codigo = raizDelCodigo(opcion);
  const base = opcion('base', process.env.CALLEJERO_REAL);
  const carpeta = opcion('salida');
  if (!base || !carpeta) {
    console.error('Uso: node herramientas/callejero-exhaustivo.mjs --base /ruta/callejero.db --salida <dir>');
    process.exit(2);
  }
  const salida = resolve(carpeta);
  const hilos = Number(opcion('hilos', '12'));
  const muestra = Number(opcion('muestra', '1'));
  const estilo = opcion('estilo', 'tal-cual');
  mkdirSync(salida, { recursive: true });
  const empezo = performance.now();
  const avances = new Map();
  const alAvanzar = (avance) => {
    avances.set(avance.hilo, avance);
    if (avance.hilo !== 0) return;
    const vias = [...avances.values()].reduce((suma, a) => suma + a.vias, 0);
    const busquedas = [...avances.values()].reduce((suma, a) => suma + a.busquedas, 0);
    const segundos = ((performance.now() - empezo) / 1000).toFixed(0);
    console.error(`${new Date().toISOString().slice(11, 19)} vías ${vias} · búsquedas ${busquedas} · ${segundos} s`);
  };
  const recuentos = await Promise.all(
    Array.from({ length: hilos }, (_, hilo) =>
      lanzarHilo({ codigo, base: resolve(base), salida, hilo, hilos, muestra, estilo }, alAvanzar),
    ),
  );
  const total = recuentoVacio();
  for (const recuento of recuentos) {
    for (const suma of SUMAS) total[suma] += recuento[suma];
    for (const [veredicto, n] of Object.entries(recuento.veredictos))
      total.veredictos[veredicto] = (total.veredictos[veredicto] ?? 0) + n;
    for (const tabla of TABLAS) sumarTabla(total[tabla], recuento[tabla]);
    for (const [veredicto, lista] of Object.entries(recuento.ejemplos)) {
      total.ejemplos[veredicto] ??= [];
      total.ejemplos[veredicto].push(...lista.slice(0, 3));
    }
    total.ejemplosDescartadas.push(...recuento.ejemplosDescartadas.slice(0, 5));
  }
  total.segundos = (performance.now() - empezo) / 1000;
  total.hilos = hilos;
  total.estilo = estilo;
  writeFileSync(join(salida, 'resumen.json'), JSON.stringify(total, null, 1));
  // Une los fallos en un solo fichero.
  const fallos = createWriteStream(join(salida, 'fallos.jsonl'));
  for (let hilo = 0; hilo < hilos; hilo++) {
    fallos.write(readFileSync(join(salida, `fallos-${hilo}.jsonl`)));
    rmSync(join(salida, `fallos-${hilo}.jsonl`));
  }
  await new Promise((hecho) => fallos.end(hecho));
  console.error(`Hecho en ${total.segundos.toFixed(0)} s: ${total.vias} vías, ${total.busquedas} búsquedas`);
  console.log(
    JSON.stringify({ ...Object.fromEntries(SUMAS.map((suma) => [suma, total[suma]])), veredictos: total.veredictos }),
  );
}

if (isMainThread) await principal();
else await trabajar(workerData);
