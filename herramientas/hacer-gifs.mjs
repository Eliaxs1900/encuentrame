#!/usr/bin/env node
/**
 * Los fotogramas de los GIFs del README: cada escena de `demo/escenas.mjs` se teclea como lo haría una persona y, en
 * cada momento, se pinta (`demo/fotograma.html`, como la demo interactiva) lo que responde la librería de verdad.
 *
 *     node herramientas/hacer-gifs.mjs --base callejero.db --salida <carpeta> [--escena escribir-con-erratas]
 *     node herramientas/hacer-gifs.mjs --motor http://127.0.0.1:8787 --salida <carpeta> …   # otra versión, por HTTP
 *
 * Con `--base`, responde esta librería; con `--motor`, cualquier versión que atienda las consultas del contrato
 * (`docs/contrato.md`), sea de la lengua que sea. Deja en `<carpeta>/<escena>/` los fotogramas (`0000.png`…) y
 * `fotogramas.json` (cada fotograma con su duración); el GIF se monta con ellos (con storyboard). Con `--gif`, lo monta
 * también aquí, con ffmpeg. Necesita macOS: las fotos se hacen con WebKit, sin abrir ventanas (`fotografiar.swift`).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESCENAS } from '../demo/escenas.mjs';
import { conNumero, numeroEscrito } from '../demo/portal.js';
import { Callejero } from '../src/buscador/callejero.ts';
import { responder } from '../src/consultas.ts';
import { leerOpciones } from './comun.mjs';

const DEMO = fileURLToPath(new URL('../demo/', import.meta.url));
const FOTOGRAFIAR = fileURLToPath(new URL('./fotografiar.swift', import.meta.url));
const { opcion, tiene } = leerOpciones();
const base = opcion('base', process.env.CALLEJERO_REAL);
const motor = opcion('motor');
const carpetaDeSalida = opcion('salida');
if ((!base && !motor) || !carpetaDeSalida) {
  console.error('Uso: node herramientas/hacer-gifs.mjs (--base callejero.db | --motor http://…) --salida <carpeta>');
  process.exit(2);
}
const salida = resolve(carpetaDeSalida);
const soloUna = opcion('escena');

/** Quién contesta: esta librería con la base dada, o cualquier versión por HTTP. */
const consulta = motor
  ? async (pregunta) => {
      const respuesta = await fetch(new URL('/consulta', motor), { method: 'POST', body: JSON.stringify(pregunta) });
      if (!respuesta.ok) throw new Error(`${motor} respondió ${respuesta.status}`);
      return respuesta.json();
    }
  : (() => {
      const callejero = new Callejero(base);
      return async (pregunta) => responder(callejero, pregunta);
    })();

// El ritmo de una persona: de 80 a 170 ms por letra, siempre el mismo (azar con semilla).
let semilla = 20261201;
const azar = () => {
  semilla = (semilla * 1664525 + 1013904223) % 2 ** 32;
  return semilla / 2 ** 32;
};
const RITMO_DE_ESCRITURA = () => 80 + Math.round(azar() * 90);
const RITMO_DE_BORRADO = 70;
const PARPADEO = 500;
/** Como en la demo (interactiva.js): al pararse de escribir, la dirección entera, con tantas letras al menos. */
const PAUSA_DIRECCION = 350;
const LETRAS_PARA_BUSCAR = 3;
const LETRAS_PARA_SUGERIR = 2;

/**
 * Los momentos de una escena: qué se ve y cuánto dura cada uno. Se porta como la demo interactiva (interactiva.js):
 * mientras se escribe, las sugerencias (`sugerir`) y, al pararse, encima, la dirección entera si ya se encuentra o las
 * posibles (`buscarTexto`); al elegir una calle, pasa al campo y se rellenan los campos vacíos; al elegir una dirección,
 * se rellena todo (sin número, con «, » para escribirlo); con ↩ sin nada marcado, la dirección entera. Aquí las
 * respuestas llegan al momento.
 */
async function momentosDe(escena, atribucion) {
  const momentos = [];
  let texto = '';
  let elegida = '';
  const cerradas = () => ({ abierta: false, items: [], total: 0, activa: -1, vacia: false, vieja: false, escrito: '' });
  let sugerencias = cerradas();
  let busqueda = null;
  /** La dirección entera de mientras se escribe, y si falta buscarla (se ha escrito y aún no se ha parado). */
  let direcciones = null;
  let faltaLaViva = false;
  const campos = { codigoPostal: '', poblacion: '', provincia: '' };
  const rellenos = {};
  const pistas = () => Object.fromEntries(Object.entries(campos).filter(([, valor]) => valor));

  /** Un momento de la escena. `tecla`: la tecla que se ve pulsar en ese momento (⌫, ⌘V, ↓, ↩…). */
  const anotar = (duracion, { cursor = true, tecla = null } = {}) =>
    momentos.push(
      structuredClone({
        objetivo: escena.objetivo,
        texto,
        cursor,
        tecla,
        sugerencias,
        busqueda,
        direcciones,
        campos,
        rellenos,
        atribucion,
        duracion,
      }),
    );
  const rellenar = (direccion, soloVacios) => {
    for (const campo of ['codigoPostal', 'poblacion', 'provincia']) {
      const valor = direccion[campo] ?? '';
      if (soloVacios && (campos[campo] || !valor)) continue;
      campos[campo] = valor;
      rellenos[campo] = Boolean(valor);
    }
  };
  /** Una dirección de una lista, al campo, como en la demo (`ponerDireccion`). */
  const ponerDireccion = (direccion, tipo) => {
    rellenar(direccion, false);
    const sinNumero = !conNumero(direccion.calle);
    texto = sinNumero ? `${direccion.calle}, ` : direccion.calle;
    elegida = texto;
    busqueda = sinNumero ? null : { tipo, direccion };
  };
  /** Cierra lo de mientras se escribe, como `cerrarSugerencias` en la demo. */
  const cerrar = () => {
    sugerencias = { ...sugerencias, abierta: false, activa: -1 };
    direcciones = null;
    faltaLaViva = false;
  };
  const buscar = async () => {
    cerrar();
    const respuesta = await consulta({ operacion: 'buscarTexto', argumentos: [texto.trim(), pistas()] });
    const [primera] = respuesta.resultados;
    if (respuesta.estado === 'encontrada') {
      rellenar(primera, false);
      busqueda = { tipo: 'encontrada', direccion: primera };
    } else if (respuesta.estado === 'elegir' || respuesta.estado === 'parecidas')
      busqueda = {
        tipo: 'elegir',
        opciones: respuesta.resultados,
        parecidas: respuesta.estado === 'parecidas',
        activa: -1,
      };
    else busqueda = { tipo: respuesta.pista === 'falta-poblacion' ? 'falta-poblacion' : 'ninguna' };
  };
  const cambiar = async (nuevo, duracion, tecla = null) => {
    texto = nuevo;
    busqueda = null;
    direcciones = null;
    faltaLaViva = texto.trim().length >= LETRAS_PARA_BUSCAR;
    const recienElegida = elegida.trim().replace(/,$/, '');
    if (texto.trim().length < LETRAS_PARA_SUGERIR) sugerencias = cerradas();
    else if (recienElegida && texto.trim().startsWith(recienElegida)) sugerencias = { ...sugerencias, abierta: false };
    else {
      elegida = '';
      const respuesta = await consulta({ operacion: 'sugerir', argumentos: [{ texto, ...pistas() }] });
      // Con pocas letras y sin sitio, la librería aún no busca: se queda lo que hubiera.
      if (respuesta.estado === 'ok')
        sugerencias = {
          abierta: true,
          items: respuesta.resultados,
          total: respuesta.total,
          activa: -1,
          vacia: respuesta.resultados.length === 0,
          vieja: false,
          escrito: texto,
        };
    }
    anotar(duracion, { tecla });
  };
  /** ¿Se elige en la lista de mientras se escribe (y no en la de la dirección buscada)? */
  const enLaViva = () => (sugerencias.abierta || direcciones !== null) && busqueda?.tipo !== 'elegir';
  for (const [gesto, valor] of escena.pasos) {
    if (gesto === 'escribe') for (const letra of valor) await cambiar(texto + letra, RITMO_DE_ESCRITURA());
    else if (gesto === 'borra')
      for (let i = 0; i < valor; i++) await cambiar(texto.slice(0, -1), RITMO_DE_BORRADO, '⌫');
    else if (gesto === 'pega') await cambiar(texto + valor, 700, '⌘V');
    else if (gesto === 'marca') {
      // Como en la demo: con la lista de mientras se escribe, las direcciones enteras primero y luego las calles.
      const lista = enLaViva() ? sugerencias : busqueda;
      const tecla = lista.activa < 0 || valor > lista.activa ? '↓' : '↑';
      lista.activa = valor;
      anotar(450, { tecla });
    } else if (gesto === 'elige') {
      if (enLaViva()) {
        const enteras = direcciones?.resultados.length ?? 0;
        const marcada = sugerencias.activa;
        if (marcada < enteras) {
          const { tipo, resultados } = direcciones;
          cerrar();
          ponerDireccion(resultados[marcada], tipo === 'encontrada' ? 'encontrada' : 'elegida');
        } else {
          // La calle con el número ya escrito, y los campos vacíos con lo que se sabe de ella.
          const calle = sugerencias.items[marcada - enteras];
          const numero = numeroEscrito(texto, calle.calle);
          texto = numero ? `${calle.calle}, ${numero}` : `${calle.calle}, `;
          elegida = texto;
          cerrar();
          rellenar(calle, true);
          if (numero) await buscar();
        }
      } else ponerDireccion(busqueda.opciones[busqueda.activa], 'elegida');
      anotar(700, { tecla: '↩' });
    } else if (gesto === 'busca') {
      await buscar();
      anotar(700, { tecla: '↩' });
    } else if (gesto === 'espera') {
      let pasado = 0;
      if (faltaLaViva && valor > PAUSA_DIRECCION) {
        // Al pararse, la dirección entera, como en la demo.
        anotar(PAUSA_DIRECCION);
        pasado = PAUSA_DIRECCION;
        faltaLaViva = false;
        if (!busqueda) {
          const respuesta = await consulta({ operacion: 'buscarTexto', argumentos: [texto.trim(), pistas()] });
          const utiles = ['encontrada', 'elegir', 'parecidas'].includes(respuesta.estado) ? respuesta.resultados : [];
          direcciones = utiles.length > 0 ? { tipo: respuesta.estado, resultados: utiles } : null;
          sugerencias = { ...sugerencias, activa: -1 };
        }
      }
      for (let encendido = pasado === 0; pasado < valor; pasado += PARPADEO, encendido = !encendido)
        anotar(Math.min(PARPADEO, valor - pasado), { cursor: encendido });
    } else throw new Error(`Gesto desconocido: ${gesto}`);
  }
  return momentos;
}

/** Une las fotos en un GIF, cada una con su duración, con una paleta propia. */
function montarGif(carpeta, momentos, gif) {
  const fotos = readdirSync(carpeta)
    .filter((f) => f.endsWith('.png'))
    .sort();
  const lista = fotos.map((foto, i) => `file '${join(carpeta, foto)}'\nduration ${momentos[i].duracion / 1000}`);
  // La última se repite: el formato de ffmpeg no aplica la duración a la última línea.
  lista.push(`file '${join(carpeta, fotos.at(-1))}'`);
  const listado = join(carpeta, 'lista.txt');
  writeFileSync(listado, `${lista.join('\n')}\n`);
  const filtro = 'split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none';
  execFileSync('ffmpeg', [
    ...['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listado],
    ...['-filter_complex', filtro, '-fps_mode', 'vfr', '-loop', '0', gif],
  ]);
}

const atribucion = await consulta({ operacion: 'atribucion', argumentos: [] });
for (const escena of ESCENAS.filter((e) => !soloUna || e.nombre === soloUna)) {
  const momentos = await momentosDe(escena, atribucion);
  const carpeta = join(salida, escena.nombre);
  rmSync(carpeta, { recursive: true, force: true });
  mkdirSync(carpeta, { recursive: true });
  const fichero = join(carpeta, 'momentos.json');
  writeFileSync(fichero, JSON.stringify(momentos));
  execFileSync('swift', [FOTOGRAFIAR, join(DEMO, 'fotograma.html'), fichero, carpeta], { stdio: 'inherit' });
  rmSync(fichero);
  const fotos = readdirSync(carpeta)
    .filter((f) => f.endsWith('.png'))
    .sort();
  const fotogramas = fotos.map((foto, i) => ({ imagen: join(carpeta, foto), duracion_s: momentos[i].duracion / 1000 }));
  writeFileSync(join(carpeta, 'fotogramas.json'), JSON.stringify(fotogramas, null, 1));
  if (tiene('gif')) montarGif(carpeta, momentos, join(salida, `${escena.nombre}.gif`));
  const segundos = momentos.reduce((suma, m) => suma + m.duracion, 0) / 1000;
  console.log(`${carpeta}: ${fotos.length} fotogramas, ${segundos.toFixed(1)} s`);
}
