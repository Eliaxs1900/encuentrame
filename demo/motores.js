// Los motores de la demo: quién contesta a las consultas del contrato (docs/contrato.md). La página no sabe en qué
// lengua está hecha la librería: solo le hace consultas `{ operacion, argumentos }` y pinta las respuestas.
//
// - En el navegador (lo de siempre): la versión JavaScript con toda España, cargada a trozos según hace falta
//   (`npx encuentrame exportar --trozos`), en un Worker (trabajador.js). Lo que se escribe no sale del navegador.
// - Por HTTP: cualquier versión (JavaScript, Python, Java…) que atienda `POST /consulta`.
//
// En la dirección de la página: `?motor=http://…` para preguntar por HTTP; `?modulo=` (el módulo de la librería) y
// `?trozos=` (la carpeta de los trozos) si no valen los de siempre; `?datos=` para unos datos en memoria de una pieza
// (`npx encuentrame exportar --salida`), que pueden ser solo unos municipios.

const MODULO = '../dist/navegador.js';
const TROZOS = 'datos/espana/';
/**
 * La publicación de la página (la pone el workflow al publicar). Va en la dirección de los trozos para que el navegador
 * no mezcle los de una publicación con los que guardó de la anterior (GitHub Pages los deja guardar 10 minutos).
 */
const PUBLICACION = 'local';

// Contra la base de la página (`document.baseURI`): la raíz del sitio sirve esta misma página con `<base href="demo/">`.
const desdeLaPagina = (ruta) => new URL(ruta, document.baseURI).href;

/** El id de una vía es su municipio × 100.000 + su número (`src/esquema.ts`). */
const VIAS_POR_MUNICIPIO = 100_000;
/** Con más municipios que estos, no se dice cuáles trae. */
const MUNICIPIOS_QUE_SE_NOMBRAN = 6;

/** Qué calles traen unos datos de una pieza, si son pocos municipios: «las calles de Madrid y Barcelona». */
function alcanceDe(datos) {
  const nombres = new Map(datos.municipios);
  const conCalles = [...new Set(datos.vias.map(([id]) => Math.floor(id / VIAS_POR_MUNICIPIO)))];
  if (conCalles.length === 0 || conCalles.length > MUNICIPIOS_QUE_SE_NOMBRAN) return null;
  const lista = conCalles.map((codigo) => nombres.get(codigo) ?? String(codigo));
  const y = lista.length > 1 ? `${lista.slice(0, -1).join(', ')} y ${lista.at(-1)}` : lista[0];
  return `las calles de ${y}`;
}

/** Toda España, a trozos, en un Worker. */
export function motorEnElNavegador({ modulo = MODULO, trozos = TROZOS } = {}) {
  const trabajador = new Worker(new URL('./trabajador.js', import.meta.url), { type: 'module' });
  const pendientes = new Map();
  let siguiente = 0;
  return new Promise((listo, fallo) => {
    trabajador.onerror = (evento) => fallo(new Error(evento.message || 'no arranca el Worker'));
    trabajador.onmessage = ({ data }) => {
      if ('abierto' in data) {
        if (!data.abierto) return fallo(new Error(data.error));
        return listo({
          nombre: 'en tu navegador, con toda España: lo que escribes no sale de aquí',
          alcance: null,
          consulta: (pregunta) =>
            new Promise((contestar, fallar) => {
              const id = ++siguiente;
              pendientes.set(id, { contestar, fallar });
              trabajador.postMessage({ id, consulta: pregunta });
            }),
        });
      }
      const pendiente = pendientes.get(data.id);
      pendientes.delete(data.id);
      if (data.error) pendiente?.fallar(new Error(data.error));
      else pendiente?.contestar(data.respuesta);
    };
    trabajador.postMessage({
      abrir: { modulo: desdeLaPagina(modulo), trozos: desdeLaPagina(trozos), publicacion: PUBLICACION },
    });
  });
}

/** Unos datos de una pieza, en memoria (pueden ser solo unos municipios). */
export async function motorEnMemoria({ modulo = MODULO, datos }) {
  const [{ CallejeroEnMemoria }, respuesta] = await Promise.all([import(desdeLaPagina(modulo)), fetch(datos)]);
  if (!respuesta.ok) throw new Error(`no se pueden cargar los datos (${respuesta.status})`);
  const cargados = await respuesta.json();
  const callejero = new CallejeroEnMemoria(cargados);
  const alcance = alcanceDe(cargados);
  return {
    nombre: `en tu navegador${alcance ? `, con ${alcance}` : ''}: lo que escribes no sale de aquí`,
    alcance,
    consulta: async ({ operacion, argumentos }) => callejero[operacion](...argumentos),
  };
}

/** Cualquier versión que atienda las consultas por HTTP. */
export function motorPorHttp(direccion) {
  const consulta = async (pregunta) => {
    const respuesta = await fetch(new URL('/consulta', direccion), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pregunta),
    });
    if (!respuesta.ok) throw new Error(`${direccion} respondió ${respuesta.status}`);
    return respuesta.json();
  };
  return { nombre: `por HTTP, en ${direccion}`, alcance: null, consulta };
}

/** Una carpeta, con su barra al final (`?trozos=datos/espana` también vale). */
const comoCarpeta = (ruta) => (ruta.endsWith('/') ? ruta : `${ruta}/`);

/** El motor que pide la dirección de la página; si no pide ninguno, toda España en el navegador. */
export async function elegirMotor(parametros) {
  const motor = parametros.get('motor');
  if (motor) return motorPorHttp(motor);
  const modulo = parametros.get('modulo') ?? undefined;
  const datos = parametros.get('datos');
  if (datos) return motorEnMemoria({ modulo, datos });
  const trozos = parametros.get('trozos');
  return motorEnElNavegador({ modulo, trozos: trozos ? comoCarpeta(trozos) : undefined });
}
