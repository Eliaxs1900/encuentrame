// El campo de arriba: a cada pausa al escribir, lo que responden `sugerir` y `buscarTexto`.
import { abrirCallejero } from './callejero.js';

const PAUSA = 150;
const campo = document.getElementById('texto');
const cajas = { sugerir: document.getElementById('sugerir'), buscarTexto: document.getElementById('buscarTexto') };
let ultima = 0;
let temporizador;

async function preguntar() {
  const pregunta = ++ultima;
  const texto = campo.value;
  let respuestas;
  try {
    const callejero = await abrirCallejero();
    const [sugerencias, direccion] = await Promise.all([callejero.sugerir({ texto }), callejero.buscarTexto(texto)]);
    respuestas = { sugerir: JSON.stringify(sugerencias, null, 2), buscarTexto: JSON.stringify(direccion, null, 2) };
  } catch (error) {
    respuestas = { sugerir: `Error: ${error.message}`, buscarTexto: `Error: ${error.message}` };
  }
  if (pregunta !== ultima) return;
  cajas.sugerir.textContent = respuestas.sugerir;
  cajas.buscarTexto.textContent = respuestas.buscarTexto;
}

campo.addEventListener('input', () => {
  clearTimeout(temporizador);
  temporizador = setTimeout(preguntar, PAUSA);
});
campo.value = 'calle del arenal 5 madrid';
campo.focus();
preguntar();
