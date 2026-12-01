// El campo de arriba: a cada pausa al escribir, lo que responden `sugerir` y `buscarTexto`.
import { abrirCallejero } from './callejero.js';

const PAUSA = 150;
const campo = document.getElementById('texto');
const callejero = await abrirCallejero();
let ultima = 0;
let temporizador;

async function preguntar() {
  const pregunta = ++ultima;
  const texto = campo.value;
  const [sugerencias, direccion] = await Promise.all([callejero.sugerir({ texto }), callejero.buscarTexto(texto)]);
  if (pregunta !== ultima) return;
  document.getElementById('sugerir').textContent = JSON.stringify(sugerencias, null, 2);
  document.getElementById('buscarTexto').textContent = JSON.stringify(direccion, null, 2);
}

campo.addEventListener('input', () => {
  clearTimeout(temporizador);
  temporizador = setTimeout(preguntar, PAUSA);
});
campo.value = 'calle del arenal 5 madrid';
campo.focus();
preguntar();
