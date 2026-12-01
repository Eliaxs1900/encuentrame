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
  const cargando = document.getElementById('cargando');
  return new Promise((listo, fallo) => {
    trabajador.onerror = (evento) => fallo(new Error(evento.message || 'no arranca el Worker'));
    trabajador.onmessage = ({ data }) => {
      if ('abierto' in data) {
        if (!data.abierto) {
          cargando.textContent = `No se ha podido cargar el callejero: ${data.error}`;
          return fallo(new Error(data.error));
        }
        cargando.remove();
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

/**
 * Pregunta al callejero y pinta en la página la llamada y lo que responde, o el error:
 * `await probar('buscarTexto', 'mayor 3 madrid')` es `callejero.buscarTexto('mayor 3 madrid')`.
 */
export async function probar(operacion, ...argumentos) {
  const cabecera = document.createElement('h2');
  cabecera.textContent = `callejero.${operacion}(${argumentos.map((argumento) => JSON.stringify(argumento)).join(', ')})`;
  const bloque = document.createElement('pre');
  bloque.textContent = '…';
  document.getElementById('salida').append(cabecera, bloque);
  try {
    const callejero = await abrirCallejero();
    bloque.textContent = JSON.stringify(await callejero[operacion](...argumentos), null, 2);
  } catch (error) {
    bloque.textContent = `Error: ${error.message}`;
  }
}
