// El Worker: carga la librería compilada y le da los trozos del callejero con XMLHttpRequest síncrono (en un Worker
// se puede), como la demo (demo/trabajador.js).
let callejero = null;

/**
 * Un trozo, ya leído. El común se pide siempre nuevo y dice de qué versión y publicación son los demás, que van con
 * ellas en la dirección: el navegador nunca mezcla trozos de dos publicaciones de la página (GitHub Pages deja guardarlos
 * 10 minutos).
 */
function cargarDe(carpeta) {
  let de = Date.now();
  return (nombre) => {
    const peticion = new XMLHttpRequest();
    peticion.open('GET', new URL(`${nombre}.json?v=${encodeURIComponent(de)}`, carpeta), false);
    peticion.send();
    if (peticion.status !== 200) throw new Error(`no se puede cargar ${nombre} (${peticion.status})`);
    const trozo = JSON.parse(peticion.responseText);
    if (nombre === 'comun') de = `${trozo.version}-${trozo.publicacion}`;
    return trozo;
  };
}

self.onmessage = async ({ data }) => {
  if (data.abrir) {
    try {
      const { CallejeroPorTrozos } = await import(/* @vite-ignore */ new URL('dist/navegador.js', data.abrir).href);
      callejero = new CallejeroPorTrozos(cargarDe(new URL('demo/datos/espana/', data.abrir)));
      self.postMessage({ abierto: true });
    } catch (error) {
      self.postMessage({ abierto: false, error: error.message });
    }
    return;
  }
  try {
    self.postMessage({ id: data.id, respuesta: callejero[data.operacion](...data.argumentos) });
  } catch (error) {
    self.postMessage({ id: data.id, error: error.message });
  }
};
