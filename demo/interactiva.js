// La demo interactiva. Los campos se portan como los de dirección de un formulario de verdad:
//
// - Mientras escribes en «Dirección», debajo, las calles que siguen valiendo (`sugerir`) y, en cuanto te paras un
//   momento, encima de ellas la dirección entera si ya se encuentra, o las posibles, o las parecidas (`buscarTexto`).
// - Las calles se filtran al momento con lo que ya había y se ponen al día con la respuesta; si lo último escrito ya no
//   casa con ninguna, se ven las de antes con un aviso, y si no hay ninguna, lo dice. ↓ ↑ para moverse, ↩ o clic para
//   elegir, Esc para cerrar.
// - Al elegir, la calle (o la dirección sin número) pasa al campo con «, » para el número (o con el que ya habías
//   escrito) y se rellenan la población, la provincia y el código postal (si la calle tiene uno solo).
// - Al salir del campo, o con ↩ sin nada marcado, se busca la dirección entera (`buscarTexto`), con lo que haya en los
//   otros campos como pista: encontrada, a elegir («Dejarlo como está» siempre a mano), parecidas o por qué no está.
// - Código postal, población y provincia son campos de verdad: lo que escribas en ellos sirve de pista.
// Se ve igual que los GIFs (pintar.js). Hasta que el callejero está cargado, los campos y los botones no se pueden usar.
import { elegirMotor } from './motores.js';
import { conNumero, numeroEscrito } from './portal.js';

const { pintarDebajo, pintarCampos, plegar } = globalThis.DemoEncuentrame;
const porId = (id) => document.getElementById(id);
const entrada = porId('direccion');
const debajo = porId('debajo');
const anuncio = porId('anuncio');
const cajas = { codigoPostal: porId('cp'), poblacion: porId('poblacion'), provincia: porId('provincia') };
const botones = [porId('limpiar'), ...document.querySelectorAll('[data-ejemplo]')];

/** La pausa entre letras antes de preguntar. */
const PAUSA = 120;
/** «Buscando…» solo si tarda: casi siempre responde en milisegundos y el aviso parpadearía. */
const LENTO = 300;
/** La pausa antes de buscar la dirección entera mientras se escribe. */
const PAUSA_DIRECCION = 350;
/** Cuántas respuestas de sugerencias se guardan (al borrar se vuelve a ellas sin preguntar). */
const GUARDADAS = 60;
/** Con menos letras no se sugieren calles. */
const LETRAS_PARA_SUGERIR = 2;
/** Con menos letras no se busca la dirección entera mientras se escribe. */
const LETRAS_PARA_BUSCAR = 3;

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
  /** La dirección entera buscada mientras se escribe: `null` o `{ tipo, resultados }` (encontrada, elegir, parecidas). */
  direcciones: null,
  campos: { codigoPostal: '', poblacion: '', provincia: '' },
  /** Los campos que ha rellenado el callejero (se ven en verde). */
  rellenos: {},
  atribucion: '',
  alcance: null,
};
let motor = null;

/** Lo que se ve en la lista mientras se escribe: primero las direcciones enteras y luego las calles. */
const direccionesVivas = () => estado.direcciones?.resultados ?? [];
const listaViva = () => [...direccionesVivas(), ...(estado.sugerencias.abierta ? estado.sugerencias.items : [])];

function pintar() {
  const { sugerencias, busqueda } = estado;
  const abierta = sugerencias.abierta || direccionesVivas().length > 0 || busqueda?.tipo === 'elegir';
  entrada.setAttribute('aria-expanded', String(abierta));
  pintarDebajo(debajo, estado, { elegirDireccion, elegirSugerencia, elegirOpcion, dejar });
  const listas = [...debajo.querySelectorAll('[role="listbox"]')].map((lista) => lista.id);
  if (listas.length > 0) entrada.setAttribute('aria-controls', listas.join(' '));
  else entrada.removeAttribute('aria-controls');
  const activa = debajo.querySelector('.opcion.activa');
  if (activa) {
    entrada.setAttribute('aria-activedescendant', activa.id);
    activa.scrollIntoView({ block: 'nearest' });
  } else entrada.removeAttribute('aria-activedescendant');
  pintarCampos(cajas, estado.campos, estado.rellenos);
  anunciar();
}

/**
 * Para el lector de pantalla, lo que ha cambiado debajo en una frase (la región viva solo cambia cuando cambia la
 * frase): lo que dice el callejero de la dirección, el título de la lista o cuántas calles coinciden.
 */
function anunciar() {
  const aviso = debajo.querySelector('.encontrada, .aviso, .titulo')?.textContent ?? '';
  const { abierta, total, vacia } = estado.sugerencias;
  const calles =
    abierta && !vacia && total > 0 ? `${total === 1 ? '1 calle coincide' : `${total} calles coinciden`}` : '';
  const frase = [aviso, calles].filter(Boolean).join('. ');
  if (anuncio.textContent !== frase) anuncio.textContent = frase;
}

/** Las pistas: lo que haya en los otros campos. */
const pistas = () =>
  Object.fromEntries(
    Object.entries(estado.campos)
      .map(([campo, valor]) => [campo, valor.trim()])
      .filter(([, valor]) => valor !== ''),
  );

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
/** Cambia cada vez que se cierran las sugerencias: la respuesta que llega después ya no se enseña. */
let vueltaDeSugerencias = 0;
/** La calle recién elegida: mientras se escribe el número detrás, la lista no se vuelve a abrir. */
let elegida = '';
let temporizador;
let temporizadorDireccion;
let ultimaViva = 0;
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
  clearTimeout(temporizadorDireccion);
  ultimaViva++;
  vueltaDeSugerencias++;
  estado.direcciones = null;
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
  const vuelta = vueltaDeSugerencias;
  try {
    const respuesta = await motor.consulta({ operacion: 'sugerir', argumentos: [consulta] });
    guardadas.set(clave, { consulta, respuesta });
    // La más antigua fuera (el Map guarda el orden en que entraron).
    if (guardadas.size > GUARDADAS) guardadas.delete(guardadas.keys().next().value);
    // Si ya se ha escrito otra cosa, se pide eso y esto no se pinta; si se han cerrado (se ha elegido, se ha salido o
    // se ha borrado todo), tampoco.
    if (!pedida && vuelta === vueltaDeSugerencias) mostrar(consulta.texto, respuesta);
  } catch {
    // Se queda la lista que hubiera: se puede seguir escribiendo y buscar al salir.
  } finally {
    enCamino = false;
    if (pedida) enviar();
  }
}

/** Mientras se escribe, al pararse: la dirección entera, por si ya se encuentra (o hay posibles o parecidas). */
async function buscarMientrasEscribe(texto) {
  const pregunta = ++ultimaViva;
  let respuesta;
  try {
    respuesta = await motor.consulta({ operacion: 'buscarTexto', argumentos: [texto.trim(), pistas()] });
  } catch {
    return;
  }
  if (pregunta !== ultimaViva || entrada.value !== texto || estado.busqueda) return;
  const utiles = ['encontrada', 'elegir', 'parecidas'].includes(respuesta.estado) ? respuesta.resultados : [];
  estado.direcciones = utiles.length > 0 ? { tipo: respuesta.estado, resultados: utiles } : null;
  estado.sugerencias.activa = -1;
  pintar();
}

/** Todo en blanco: la dirección, los campos y lo que se ve debajo. */
function limpiar() {
  cerrarSugerencias();
  ultimaBusqueda++;
  ultimaConsulta = '';
  elegida = '';
  mostradas = [];
  entrada.value = '';
  estado.sugerencias = sinSugerencias();
  estado.busqueda = null;
  estado.campos = { codigoPostal: '', poblacion: '', provincia: '' };
  estado.rellenos = {};
  pintar();
  entrada.focus();
}

function alEscribir() {
  estado.busqueda = null;
  estado.direcciones = null;
  clearTimeout(temporizador);
  clearTimeout(temporizadorDireccion);
  if (componiendo) return pintar();
  const texto = entrada.value;
  // Borrada la dirección entera, se borra todo.
  if (texto === '') return limpiar();
  if (texto.trim().length >= LETRAS_PARA_BUSCAR)
    temporizadorDireccion = setTimeout(() => buscarMientrasEscribe(texto), PAUSA_DIRECCION);
  const recienElegida = elegida.trim().replace(/,$/, '');
  if (texto.trim().length < LETRAS_PARA_SUGERIR) {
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
  // Otra dirección: lo que rellenó el callejero ya no vale de pista (lo escrito a mano en los campos, sí).
  for (const campo of Object.keys(estado.campos)) {
    if (!estado.rellenos[campo]) continue;
    estado.campos[campo] = '';
    estado.rellenos[campo] = false;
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
  const habiaLista = estado.sugerencias.abierta || estado.direcciones !== null;
  cerrarSugerencias();
  const texto = entrada.value.trim();
  const consulta = JSON.stringify([texto, pistas()]);
  // Ya buscada: solo se cierra lo que hubiera abierto (sin repintar si no hay nada, para no quitarle el foco a
  // «Dejarlo como está» al llegar a él con el tabulador).
  if (!texto || consulta === ultimaConsulta) return habiaLista ? pintar() : undefined;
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
  else if (respuesta.estado === 'fallo') {
    estado.busqueda = { tipo: 'fallo', motivo: respuesta.motivo };
    // Que se pueda volver a intentar con lo mismo.
    ultimaConsulta = '';
  } else if (respuesta.estado === 'sin-base') estado.busqueda = { tipo: 'sin-base' };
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

/**
 * Una dirección de una lista, al campo, y todo relleno (`tipo`: lo que se dice de ella, encontrada o elegida). Sin
 * número, como una calle: con «, » para escribirlo detrás, y aún no se da por buena.
 */
function ponerDireccion(direccion, tipo) {
  rellenar(direccion);
  const sinNumero = !conNumero(direccion.calle);
  entrada.value = sinNumero ? `${direccion.calle}, ` : direccion.calle;
  elegida = entrada.value;
  if (sinNumero) {
    estado.busqueda = null;
    entrada.setSelectionRange(entrada.value.length, entrada.value.length);
  } else {
    estado.busqueda = { tipo, direccion };
    ultimaConsulta = JSON.stringify([entrada.value.trim(), pistas()]);
  }
  pintar();
}

/** Una dirección entera de la lista de mientras se escribe. */
function elegirDireccion(indice) {
  const { tipo, resultados } = estado.direcciones ?? {};
  const direccion = resultados?.[indice];
  if (!direccion) return;
  cerrarSugerencias();
  ponerDireccion(direccion, tipo === 'encontrada' ? 'encontrada' : 'elegida');
}

/** Una de las posibles (o parecidas) de la dirección buscada. */
function elegirOpcion(indice) {
  const direccion = estado.busqueda?.opciones?.[indice];
  if (direccion) ponerDireccion(direccion, 'elegida');
}

function dejar() {
  const desdeElBoton = document.activeElement?.classList.contains('dejar');
  estado.busqueda = { tipo: 'dejada' };
  pintar();
  // El botón ya no está: el foco vuelve al campo.
  if (desdeElBoton) entrada.focus();
}

// ---------------------------------------------------------------------------------------------------------------
// El teclado en «Dirección»

function alPulsar(evento) {
  const { sugerencias, busqueda } = estado;
  const viva = listaViva();
  const enLaViva = viva.length > 0 && busqueda?.tipo !== 'elegir';
  if (evento.key === 'Escape') {
    if (enLaViva || sugerencias.abierta) cerrarSugerencias();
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
  if (evento.key === 'ArrowDown' && !enLaViva && busqueda?.tipo !== 'elegir' && sugerencias.items.length) {
    evento.preventDefault();
    estado.sugerencias = { ...sugerencias, abierta: true, activa: 0 };
    return pintar();
  }
  const marcado = enLaViva ? sugerencias : busqueda?.tipo === 'elegir' ? busqueda : null;
  const lista = enLaViva ? viva : busqueda?.opciones;
  if ((evento.key === 'ArrowDown' || evento.key === 'ArrowUp') && marcado && lista?.length) {
    evento.preventDefault();
    const paso = evento.key === 'ArrowDown' ? 1 : -1;
    marcado.activa =
      marcado.activa < 0 ? (paso > 0 ? 0 : lista.length - 1) : (marcado.activa + paso + lista.length) % lista.length;
    return pintar();
  }
  if (evento.key === 'Enter') {
    evento.preventDefault();
    if (enLaViva && sugerencias.activa >= 0) {
      const enteras = direccionesVivas().length;
      return sugerencias.activa < enteras
        ? elegirDireccion(sugerencias.activa)
        : elegirSugerencia(sugerencias.activa - enteras);
    }
    if (busqueda?.tipo === 'elegir' && busqueda.activa >= 0) return elegirOpcion(busqueda.activa);
    return buscar();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// El cursor donde se pincha

// Chromium solo coloca el cursor en la franja del alto de la letra: un clic más arriba lo lleva al principio y uno más
// abajo, al final, aunque la línea ocupe todo el campo. Al soltar, si ha saltado a un extremo, se pone donde se pinchó.
const lienzo = document.createElement('canvas').getContext('2d');

/** La posición del texto del campo más cercana a la x del clic, midiendo lo escrito con la letra del campo. */
function posicionEnX(campo, x) {
  const estilo = getComputedStyle(campo);
  lienzo.font = estilo.font;
  const inicio =
    campo.getBoundingClientRect().left +
    Number.parseFloat(estilo.borderLeftWidth) +
    Number.parseFloat(estilo.paddingLeft) -
    campo.scrollLeft;
  const distancia = (hasta) => Math.abs(lienzo.measureText(campo.value.slice(0, hasta)).width - (x - inicio));
  let mejor = 0;
  for (let i = 1; i <= campo.value.length; i++) if (distancia(i) < distancia(mejor)) mejor = i;
  return mejor;
}

function cursorDondeSePincha(campo) {
  campo.addEventListener('mouseup', (evento) => {
    // Una selección (arrastrar, doble clic) se deja como está.
    if (evento.button !== 0 || campo.selectionStart !== campo.selectionEnd) return;
    const actual = campo.selectionStart;
    if (actual !== 0 && actual !== campo.value.length) return;
    const donde = posicionEnX(campo, evento.clientX);
    if (donde !== actual) campo.setSelectionRange(donde, donde);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Arrancar

for (const campo of [entrada, ...Object.values(cajas)]) cursorDondeSePincha(campo);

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
porId('limpiar').addEventListener('click', limpiar);
// Al pulsar en la lista (un título, una nota, la barra de desplazamiento), el campo no pierde el foco ni se busca.
debajo.addEventListener('mousedown', (evento) => {
  if (evento.target.closest('.desplegable')) evento.preventDefault();
});
// Un ejemplo empieza de cero: borra lo que hubiera, lo escribe y busca la dirección entera (se rellenan los campos o
// salen las posibles).
for (const boton of document.querySelectorAll('[data-ejemplo]')) {
  boton.addEventListener('click', () => {
    limpiar();
    entrada.value = boton.dataset.ejemplo;
    buscar();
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
  for (const control of [...Object.values(cajas), ...botones]) control.disabled = false;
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
  estado.busqueda = { tipo: 'sin-cargar', motivo: error.message };
}
pintar();
