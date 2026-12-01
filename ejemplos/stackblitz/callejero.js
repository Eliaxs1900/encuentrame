// La librería, en un Worker, con toda España a trozos desde la página de la demo (GitHub Pages). Cada operación de la
// API devuelve una promesa con lo mismo que respondería en Node.
const PAGINA = 'https://eliaxs1900.github.io/encuentrame/';

let abierto = null;

/** El callejero, uno solo para toda la página (lo comparten el campo de arriba y main.js). */
export function abrirCallejero() {
  abierto ??= abrir();
  return abierto;
}

function abrir() {
  const trabajador = new Worker(new URL('./trabajador.js', import.meta.url), { type: 'module' });
  const pendientes = new Map();
  let siguiente = 0;
  const preguntar = (operacion, argumentos) =>
    new Promise((contestar, fallar) => {
      const id = ++siguiente;
      pendientes.set(id, { contestar, fallar });
      trabajador.postMessage({ id, operacion, argumentos });
    });
  return new Promise((listo, fallo) => {
    trabajador.onmessage = ({ data }) => {
      if ('abierto' in data) {
        if (!data.abierto) return fallo(new Error(data.error));
        document.getElementById('salida').textContent = '';
        return listo({
          buscarTexto: (...argumentos) => preguntar('buscarTexto', argumentos),
          buscar: (...argumentos) => preguntar('buscar', argumentos),
          sugerir: (...argumentos) => preguntar('sugerir', argumentos),
          atribucion: () => preguntar('atribucion', []),
        });
      }
      const pendiente = pendientes.get(data.id);
      pendientes.delete(data.id);
      if ('error' in data) pendiente?.fallar(new Error(data.error));
      else pendiente?.contestar(data.respuesta);
    };
    trabajador.postMessage({ abrir: PAGINA });
  });
}

/** Pinta una respuesta en la página, con lo que se ha preguntado. */
export function mostrar(titulo, respuesta) {
  const salida = document.getElementById('salida');
  const cabecera = document.createElement('h2');
  cabecera.textContent = titulo;
  const bloque = document.createElement('pre');
  bloque.textContent = JSON.stringify(respuesta, null, 2);
  salida.append(cabecera, bloque);
}
