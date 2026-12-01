// El callejero de toda España en el navegador, en un Worker: la librería (`CallejeroPorTrozos`) le pide los trozos de
// datos según le hacen falta y aquí se cargan con XMLHttpRequest síncrono, que en un Worker sí se puede (la librería
// busca de forma síncrona, como con la SQLite). Así la página no se para mientras llega una provincia.
//
// Mensajes: `{ abrir: { modulo, trozos } }` → `{ abierto: true }`; `{ id, consulta }` → `{ id, respuesta }` o
// `{ id, error }`.
let callejero = null;

/** Un trozo (`comun`, `provincia-28`, `espana-12`), ya leído. */
const cargarDe = (carpeta, publicacion) => (nombre) => {
  const peticion = new XMLHttpRequest();
  // Con la publicación en la dirección: nunca un trozo guardado de otra publicación.
  peticion.open('GET', new URL(`${nombre}.json?v=${encodeURIComponent(publicacion ?? '')}`, carpeta), false);
  peticion.send();
  if (peticion.status !== 200) throw new Error(`no se puede cargar ${nombre} (${peticion.status})`);
  return JSON.parse(peticion.responseText);
};

self.onmessage = async ({ data }) => {
  if (data.abrir) {
    try {
      const { CallejeroPorTrozos } = await import(data.abrir.modulo);
      callejero = new CallejeroPorTrozos(cargarDe(data.abrir.trozos, data.abrir.publicacion));
      self.postMessage({ abierto: true });
    } catch (error) {
      self.postMessage({ abierto: false, error: error.message });
    }
    return;
  }
  const { id, consulta } = data;
  try {
    self.postMessage({ id, respuesta: callejero[consulta.operacion](...consulta.argumentos) });
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
