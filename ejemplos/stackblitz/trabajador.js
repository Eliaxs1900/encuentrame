// El Worker: carga la librería compilada y le da los trozos del callejero con XMLHttpRequest síncrono (en un Worker
// se puede), como la demo (demo/trabajador.js).
let callejero = null;

self.onmessage = async ({ data }) => {
  if (data.abrir) {
    try {
      const { CallejeroPorTrozos } = await import(/* @vite-ignore */ new URL('dist/navegador.js', data.abrir).href);
      const trozos = new URL('demo/datos/espana/', data.abrir);
      callejero = new CallejeroPorTrozos((nombre) => {
        const peticion = new XMLHttpRequest();
        peticion.open('GET', new URL(`${nombre}.json`, trozos), false);
        peticion.send();
        if (peticion.status !== 200) throw new Error(`no se puede cargar ${nombre} (${peticion.status})`);
        return JSON.parse(peticion.responseText);
      });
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
