// La demo interactiva. Los campos se portan como los de dirección de un formulario de verdad:
//
// - Mientras escribes en «Dirección», debajo, las calles que siguen valiendo (`sugerir`). La lista se filtra al
//   momento con lo que ya había y se pone al día con la respuesta; si lo último escrito ya no casa con ninguna, se ven
//   las de antes con un aviso, y si no hay ninguna, lo dice. ↓ ↑ para moverse, ↩ o clic para elegir, Esc para cerrar.
// - Al elegir, la calle pasa al campo con «, » para el número (o con el que ya habías escrito) y se rellenan la
//   población, la provincia y el código postal (si la calle tiene uno solo).
// - Al salir del campo, o con ↩ sin nada marcado, se busca la dirección entera (`buscarTexto`), con lo que haya en los
//   otros campos como pista: encontrada, a elegir («Dejarlo como está» siempre a mano), parecidas o por qué no está.
// - Código postal, población y provincia son campos de verdad: lo que escribas en ellos sirve de pista.
// Se ve igual que los GIFs (pintar.js).
import { elegirMotor } from './motores.js';
import { numeroEscrito } from './portal.js';

const { pintarDebajo, pintarCampos } = globalThis.DemoEncuentrame;
const porId = (id) => document.getElementById(id);
const entrada = porId('direccion');
const debajo = porId('debajo');
const cajas = { codigoPostal: porId('cp'), poblacion: porId('poblacion'), provincia: porId('provincia') };

/** La pausa entre letras antes de preguntar. */
const PAUSA = 120;
/** «Buscando…» solo si tarda: casi siempre responde en milisegundos y el aviso parpadearía. */
const LENTO = 300;
/** Cuántas respuestas de sugerencias se guardan (al borrar se vuelve a ellas sin preguntar). */
const GUARDADAS = 60;

const sinSugerencias = () => ({
  abierta: false,
  items: [],
  total: 0,
  activa: -1,
  vacia: false,
  vieja: false,
  escrito: '',
});
const estado = {
  sugerencias: sinSugerencias(),
  /** Lo que dice el callejero de la dirección entera: `null`, o `{ tipo, … }` (ver pintar.js). */
  busqueda: null,
  campos: { codigoPostal: '', poblacion: '', provincia: '' },
  /** Los campos que ha rellenado el callejero (se ven en verde). */
  rellenos: {},
  atribucion: '',
  alcance: null,
};
let motor = null;

function pintar() {
  const { sugerencias, busqueda } = estado;
  const abierta = sugerencias.abierta || busqueda?.tipo === 'elegir';
  entrada.setAttribute('aria-expanded', String(abierta));
  pintarDebajo(debajo, estado, { elegirSugerencia, elegirOpcion, dejar });
  const activa = debajo.querySelector('.opcion.activa');
  if (activa) {
    entrada.setAttribute('aria-activedescendant', activa.id);
    activa.scrollIntoView({ block: 'nearest' });
  } else entrada.removeAttribute('aria-activedescendant');
  pintarCampos(cajas, estado.campos, estado.rellenos);
}

/** Las pistas: lo que haya en los otros campos. */
const pistas = () =>
  Object.fromEntries(
    Object.entries(estado.campos)
      .map(([campo, valor]) => [campo, valor.trim()])
      .filter(([, valor]) => valor !== ''),
  );

const plegar = (texto) => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const palabras = (texto) =>
  plegar(texto)
    .replace(/[^\p{L} ]/gu, ' ')
    .split(' ')
    .filter(Boolean);

/**
 * ¿Sigue valiendo con lo escrito? Cada palabra escrita (sin números ni tildes) ha de empezar alguna palabra de la calle
 * o del sitio; la última puede estar a medias. Es el filtro rápido de mientras llega la respuesta.
 */
function sigueValiendo(direccion, escrito) {
  const destino = palabras(`${direccion.calle} ${direccion.poblacion ?? ''} ${direccion.provincia ?? ''}`);
  return palabras(escrito)
    .filter((palabra) => palabra.length > 1)
    .every((palabra) => destino.some((otra) => otra.startsWith(palabra)));
}

// ---------------------------------------------------------------------------------------------------------------
// Mientras se escribe: las sugerencias

/** Las respuestas ya recibidas, por consulta. */
const guardadas = new Map();
/** Las calles de la última respuesta que se ha visto. */
let mostradas = [];
/** La consulta que falta por hacer (solo la última) y si hay una en camino: una cada vez. */
let pedida = null;
let enCamino = false;
/** La calle recién elegida: mientras se escribe el número detrás, la lista no se vuelve a abrir. */
let elegida = '';
let temporizador;
let componiendo = false;

/**
 * De las respuestas guardadas, la que más comparte con lo escrito desde el principio (con las mismas pistas): al seguir
 * escribiendo, la de antes; al corregir por dentro, la de justo antes del cambio. A igualdad, la más corta.
 */
function laMasCercana(consulta) {
  const quiero = plegar(consulta.texto).trim();
  const { texto: _, ...susPistas } = consulta;
  let mejor = null;
  let compartidas = 2;
  let largo = Number.POSITIVE_INFINITY;
  for (const guardada of guardadas.values()) {
    if (guardada.respuesta.estado !== 'ok') continue;
    const { texto, ...otras } = guardada.consulta;
    if (JSON.stringify(otras) !== JSON.stringify(susPistas)) continue;
    const suyo = plegar(texto).trim();
    let iguales = 0;
    while (iguales < suyo.length && iguales < quiero.length && suyo[iguales] === quiero[iguales]) iguales++;
    if (iguales > compartidas || (iguales === compartidas && mejor && suyo.length < largo)) {
      mejor = guardada;
      compartidas = iguales;
      largo = suyo.length;
    }
  }
  return mejor && { ...mejor, esPrincipio: compartidas === largo };
}

function cerrarSugerencias() {
  clearTimeout(temporizador);
  pedida = null;
  estado.sugerencias = { ...estado.sugerencias, abierta: false, activa: -1 };
}

/** La respuesta del callejero, en la lista. */
function mostrar(texto, respuesta) {
  estado.sugerencias.escrito = texto;
  // Con pocas letras y sin sitio, la librería aún no busca: no es que no haya ninguna. Se queda lo que hubiera.
  if (respuesta.estado !== 'ok') return pintar();
  mostradas = respuesta.resultados;
  estado.sugerencias = {
    abierta: true,
    items: respuesta.resultados,
    total: respuesta.total,
    activa: -1,
    vacia: respuesta.resultados.length === 0,
    vieja: false,
    escrito: texto,
  };
  pintar();
}

async function enviar() {
  if (!pedida || enCamino) return;
  const { clave, consulta } = pedida;
  pedida = null;
  const guardada = guardadas.get(clave);
  if (guardada) return mostrar(consulta.texto, guardada.respuesta);
  enCamino = true;
  try {
    const respuesta = await motor.consulta({ operacion: 'sugerir', argumentos: [consulta] });
    guardadas.set(clave, { consulta, respuesta });
    if (guardadas.size > GUARDADAS) guardadas.delete(guardadas.keys().next().value);
    // Si ya se ha escrito otra cosa, se pide eso y esto no se pinta.
    if (!pedida) mostrar(consulta.texto, respuesta);
  } catch {
    // Se queda la lista que hubiera: se puede seguir escribiendo y buscar al salir.
  } finally {
    enCamino = false;
    if (pedida) enviar();
  }
}

function alEscribir() {
  estado.busqueda = null;
  clearTimeout(temporizador);
  if (componiendo) return pintar();
  const texto = entrada.value;
  const recienElegida = elegida.trim().replace(/,$/, '');
  if (texto.trim().length < 2) {
    // Sin nada escrito, no queda nada que enseñar: lo siguiente que se escriba empieza de cero.
    cerrarSugerencias();
    estado.sugerencias = sinSugerencias();
    mostradas = [];
    return pintar();
  }
  if (recienElegida && texto.trim().startsWith(recienElegida)) {
    cerrarSugerencias();
    return pintar();
  }
  elegida = '';
  const consulta = { texto, ...pistas() };
  const clave = JSON.stringify(consulta);
  const guardada = guardadas.get(clave);
  if (guardada) {
    pedida = null;
    return mostrar(texto, guardada.respuesta);
  }
  // Al momento, sin esperar: de la respuesta más cercana, las calles que siguen valiendo con todo lo escrito.
  const cercana = laMasCercana(consulta);
  const siguen = (cercana?.respuesta.resultados ?? mostradas).filter((direccion) => sigueValiendo(direccion, texto));
  const sugerencias = estado.sugerencias;
  sugerencias.escrito = texto;
  if (siguen.length > 0)
    estado.sugerencias = {
      ...sugerencias,
      items: siguen,
      total: siguen.length,
      activa: -1,
      vacia: false,
      vieja: false,
    };
  else if (cercana?.esPrincipio && cercana.respuesta.resultados.length === 0)
    // Si con menos letras ya no había ninguna, con más tampoco.
    estado.sugerencias = { ...sugerencias, items: [], total: 0, activa: -1, vacia: true, vieja: false };
  else if (mostradas.length > 0) sugerencias.vieja = true;
  pintar();
  pedida = { clave, consulta };
  temporizador = setTimeout(enviar, PAUSA);
}

function elegirSugerencia(indice) {
  const calle = estado.sugerencias.items[indice];
  if (!calle) return;
  const numero = numeroEscrito(entrada.value, calle.calle);
  entrada.value = numero ? `${calle.calle}, ${numero}` : `${calle.calle}, `;
  elegida = entrada.value;
  cerrarSugerencias();
  // Los campos vacíos, con lo que se sabe de la calle.
  for (const [campo, valor] of Object.entries({
    poblacion: calle.poblacion,
    provincia: calle.provincia,
    codigoPostal: calle.codigoPostal ?? '',
  })) {
    if (estado.campos[campo].trim() === '' && valor) {
      estado.campos[campo] = valor;
      estado.rellenos[campo] = true;
    }
  }
  entrada.focus();
  entrada.setSelectionRange(entrada.value.length, entrada.value.length);
  // Con el número ya escrito, se busca ya; si no, a escribirlo.
  if (numero) buscar();
  else pintar();
}

// ---------------------------------------------------------------------------------------------------------------
// Al salir del campo (o con ↩): la dirección entera

let ultimaBusqueda = 0;
let ultimaConsulta = '';

async function buscar() {
  cerrarSugerencias();
  const texto = entrada.value.trim();
  const consulta = JSON.stringify([texto, pistas()]);
  if (!texto || consulta === ultimaConsulta) return pintar();
  ultimaConsulta = consulta;
  const pregunta = ++ultimaBusqueda;
  const lento = setTimeout(() => {
    if (pregunta !== ultimaBusqueda) return;
    estado.busqueda = { tipo: 'buscando' };
    pintar();
  }, LENTO);
  pintar();
  let respuesta;
  try {
    respuesta = await motor.consulta({ operacion: 'buscarTexto', argumentos: [texto, pistas()] });
  } catch (error) {
    respuesta = { estado: 'fallo', resultados: [], motivo: error.message };
  } finally {
    clearTimeout(lento);
  }
  if (pregunta !== ultimaBusqueda) return;
  const [primera] = respuesta.resultados;
  if (respuesta.estado === 'encontrada' && primera) {
    rellenar(primera);
    estado.busqueda = { tipo: 'encontrada', direccion: primera };
  } else if ((respuesta.estado === 'elegir' || respuesta.estado === 'parecidas') && primera)
    estado.busqueda = {
      tipo: 'elegir',
      opciones: respuesta.resultados,
      parecidas: respuesta.estado === 'parecidas',
      activa: -1,
    };
  else if (respuesta.estado === 'fallo') estado.busqueda = { tipo: 'fallo', motivo: respuesta.motivo };
  else estado.busqueda = { tipo: respuesta.pista === 'falta-poblacion' ? 'falta-poblacion' : 'ninguna' };
  pintar();
}

/** Lo encontrado o elegido, a los campos. */
function rellenar(direccion) {
  for (const campo of ['codigoPostal', 'poblacion', 'provincia']) {
    const valor = direccion[campo] ?? '';
    estado.campos[campo] = valor;
    estado.rellenos[campo] = Boolean(valor);
  }
}

function elegirOpcion(indice) {
  const direccion = estado.busqueda?.opciones?.[indice];
  if (!direccion) return;
  entrada.value = direccion.calle;
  elegida = entrada.value;
  rellenar(direccion);
  estado.busqueda = { tipo: 'elegida', direccion };
  ultimaConsulta = JSON.stringify([entrada.value.trim(), pistas()]);
  pintar();
}

function dejar() {
  estado.busqueda = { tipo: 'dejada' };
  pintar();
}

// ---------------------------------------------------------------------------------------------------------------
// El teclado en «Dirección»

function alPulsar(evento) {
  const { sugerencias, busqueda } = estado;
  if (evento.key === 'Escape') {
    if (sugerencias.abierta) cerrarSugerencias();
    else if (busqueda?.tipo === 'elegir') dejar();
    else return;
    evento.preventDefault();
    return pintar();
  }
  if (evento.key === 'Tab') {
    cerrarSugerencias();
    return pintar();
  }
  // Con la lista cerrada pero con calles, ↓ la vuelve a abrir.
  if (evento.key === 'ArrowDown' && !sugerencias.abierta && busqueda?.tipo !== 'elegir' && sugerencias.items.length) {
    evento.preventDefault();
    estado.sugerencias = { ...sugerencias, abierta: true, activa: 0 };
    return pintar();
  }
  const marcado = sugerencias.abierta ? sugerencias : busqueda?.tipo === 'elegir' ? busqueda : null;
  const lista = sugerencias.abierta ? sugerencias.items : busqueda?.opciones;
  if ((evento.key === 'ArrowDown' || evento.key === 'ArrowUp') && marcado && lista?.length) {
    evento.preventDefault();
    const paso = evento.key === 'ArrowDown' ? 1 : -1;
    marcado.activa =
      marcado.activa < 0 ? (paso > 0 ? 0 : lista.length - 1) : (marcado.activa + paso + lista.length) % lista.length;
    return pintar();
  }
  if (evento.key === 'Enter') {
    evento.preventDefault();
    if (sugerencias.abierta && sugerencias.activa >= 0) return elegirSugerencia(sugerencias.activa);
    if (busqueda?.tipo === 'elegir' && busqueda.activa >= 0) return elegirOpcion(busqueda.activa);
    return buscar();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Arrancar

for (const [campo, caja] of Object.entries(cajas)) {
  caja.addEventListener('input', () => {
    estado.campos[campo] = caja.value;
    estado.rellenos[campo] = false;
    // Lo dicho de la dirección ya no vale con la pista nueva.
    if (estado.busqueda && estado.busqueda.tipo !== 'elegir') estado.busqueda = null;
    ultimaConsulta = '';
    pintar();
  });
  // Al dejar el campo con una pista nueva, se vuelve a buscar la dirección con ella.
  caja.addEventListener('change', () => {
    if (entrada.value.trim()) buscar();
  });
}
for (const boton of document.querySelectorAll('[data-ejemplo]')) {
  boton.addEventListener('click', () => {
    entrada.value = boton.dataset.ejemplo;
    entrada.focus();
    alEscribir();
  });
}

estado.busqueda = { tipo: 'cargando' };
pintar();
try {
  motor = await elegirMotor(new URLSearchParams(location.search));
  estado.atribucion = (await motor.consulta({ operacion: 'atribucion', argumentos: [] })) ?? '';
  estado.alcance = motor.alcance ?? null;
  estado.busqueda = null;
  porId('motor').textContent = `Busca ${motor.nombre}.`;
  entrada.disabled = false;
  entrada.addEventListener('input', alEscribir);
  entrada.addEventListener('compositionstart', () => {
    componiendo = true;
  });
  entrada.addEventListener('compositionend', () => {
    componiendo = false;
    alEscribir();
  });
  entrada.addEventListener('keydown', alPulsar);
  entrada.addEventListener('blur', buscar);
  entrada.focus();
} catch (error) {
  estado.busqueda = { tipo: 'fallo', motivo: error.message };
}
pintar();
