/**
 * Poner al día la copia del callejero lo decide quien usa la librería: el INE publica dos veces al año (en enero y en
 * julio) y no tiene sentido preguntarle más.
 *
 * - `comprobarVersion` mira una vez la página del INE y dice si la base está al día. No descarga nada.
 * - `actualizarSiToca` comprueba y, si hay una publicación más nueva que la importada, la base tiene más de un año o es
 *   de otra versión de las tablas, la descarga e importa, con el cambio de fichero al terminar (quien la usa no se
 *   para). Si falla, se queda la base anterior y `ultimoFallo()` dice por qué.
 * - `empezarActualizaciones` lo hace solo, pero viene apagada: hay que encenderla (`{ activo: true }`). Encendida, no
 *   pregunta al INE mientras no toque una publicación nueva: solo desde el mes en que debería salir la siguiente (o si
 *   la base es muy vieja o de otra versión), una vez al día hasta que sale.
 *
 * Solo sale de la máquina la página del INE y, si toca, su fichero público (con tiempo límite, tamaño máximo y
 * comprobando que el zip trae lo que tiene que traer).
 */
import { VERSION_TABLAS } from './esquema.ts';
import { descargarEImportar, type InfoDeLaBase, infoDeLaBase, ultimaPublicacion } from './importar.ts';

const UN_DIA = 24 * 60 * 60_000;
/** Más vieja que esto, se vuelve a importar aunque el INE no haya publicado otra. */
export const EDAD_MAXIMA = 365 * UN_DIA;
/** Toda España tiene unas 900.000 vías: con menos de 500.000, el zip no está entero y no se cambia la base. */
export const VIAS_MINIMAS = 500_000;
/** La primera comprobación, al minuto de empezar. */
const PRIMERA_COMPROBACION = 60_000;

/** Un fallo al actualizar: cuándo (fecha ISO) y por qué. */
export type Fallo = { cuando: string; motivo: string };
/** Lo que ha pasado al actualizar: ya estaba al día, se ha actualizado o ha fallado (y se queda la base anterior). */
export type ResultadoDeActualizar = 'al-dia' | 'actualizado' | 'fallido';

type OpcionesDeActualizar = {
  /** El reloj, en milisegundos (para las pruebas). */
  ahora?: () => number;
  /** Con qué se descarga (para las pruebas). */
  fetcher?: typeof fetch;
  /** Dónde dejar los avisos, una línea cada uno. */
  registrar?: (linea: string) => void;
  /** Con menos vías, el zip no está entero y no se cambia la base. */
  viasMinimas?: number;
};

/** El último fallo de la actualización (para avisar); se limpia con la siguiente que salga bien. */
let ultimo: Fallo | null = null;

/**
 * El último fallo al actualizar, para avisar de él.
 *
 * @returns El fallo, o `null` si la última actualización salió bien (o no ha habido ninguna).
 */
export const ultimoFallo = (): Fallo | null => ultimo;

/** `072026` → 202607, para comparar publicaciones. */
const enOrden = (publicacion: string) => Number(publicacion.slice(2)) * 100 + Number(publicacion.slice(0, 2));

/** Por qué hay que volver a importar, o `al-dia` si no hace falta. */
export type MotivoDeActualizar = 'al-dia' | 'sin-base' | 'otra-version' | 'hay-otra' | 'vieja';

function motivoDeActualizar(actual: InfoDeLaBase | null, ultimaDelINE: string, ahora: number): MotivoDeActualizar {
  if (!actual) return 'sin-base';
  if (actual.version !== VERSION_TABLAS) return 'otra-version';
  if (enOrden(ultimaDelINE) > enOrden(actual.publicacion)) return 'hay-otra';
  if (ahora - Date.parse(actual.importada) > EDAD_MAXIMA) return 'vieja';
  return 'al-dia';
}

/**
 * ¿Toca preguntar al INE? Sin base, de otra versión de las tablas o muy vieja, sí; si no, solo desde el mes en que
 * debería salir la publicación siguiente a la importada (enero o julio).
 */
export function tocaMirar(actual: InfoDeLaBase | null, ahora: number): boolean {
  if (!actual || actual.version !== VERSION_TABLAS) return true;
  if (ahora - Date.parse(actual.importada) > EDAD_MAXIMA) return true;
  const mes = Number(actual.publicacion.slice(0, 2));
  const ano = Number(actual.publicacion.slice(2));
  const siguiente = mes < 7 ? Date.UTC(ano, 6, 1) : Date.UTC(ano + 1, 0, 1);
  return ahora >= siguiente;
}

/** Lo que dice `comprobarVersion`: qué tiene la base, qué ha publicado el INE y si hay que actualizar. */
export type Comprobacion = {
  /** Lo que dice la base importada (`null` si no hay). */
  base: InfoDeLaBase | null;
  /** La última publicación del INE (`072026` es julio de 2026). */
  ine: string;
  /** Si no hace falta actualizar. */
  alDia: boolean;
  /** Por qué hay que actualizar, o `al-dia`. */
  motivo: MotivoDeActualizar;
};

/**
 * Mira una vez la página del INE y dice si la base está al día. No descarga nada.
 *
 * @param ruta - La base importada.
 * @param opciones - El reloj y con qué se descarga, para las pruebas.
 * @returns Qué publicación tiene la base, cuál es la última del INE y si hay que actualizar.
 */
export async function comprobarVersion(
  ruta: string,
  { ahora = Date.now, fetcher = fetch }: Pick<OpcionesDeActualizar, 'ahora' | 'fetcher'> = {},
): Promise<Comprobacion> {
  const base = infoDeLaBase(ruta);
  const ine = await ultimaPublicacion(fetcher);
  const motivo = motivoDeActualizar(base, ine, ahora());
  return { base, ine, alDia: motivo === 'al-dia', motivo };
}

/**
 * Comprueba si toca y, si toca (hay una publicación más nueva, la base tiene más de un año o es de otra versión de las
 * tablas), descarga e importa. El fichero se cambia al terminar, así que quien lo usa no nota nada. Si falla, se queda
 * la base anterior y `ultimoFallo()` dice por qué.
 *
 * @param ruta - La base importada (si no está, se importa).
 * @param opciones - Dónde dejar los avisos (`registrar`, por defecto la consola), y el reloj, con qué se descarga y
 *   las vías mínimas, para las pruebas.
 * @returns `al-dia`, `actualizado` o `fallido`.
 */
export async function actualizarSiToca(
  ruta: string,
  { ahora = Date.now, fetcher = fetch, registrar = console.log, viasMinimas = VIAS_MINIMAS }: OpcionesDeActualizar = {},
): Promise<ResultadoDeActualizar> {
  try {
    const publicacion = await ultimaPublicacion(fetcher);
    if (motivoDeActualizar(infoDeLaBase(ruta), publicacion, ahora()) === 'al-dia') {
      ultimo = null;
      return 'al-dia';
    }
    const informe = await descargarEImportar(ruta, {
      publicacion,
      fetcher,
      viasMinimas,
      ahora: () => new Date(ahora()),
    });
    ultimo = null;
    registrar(
      `callejero actualizado: INE ${publicacion.slice(0, 2)}/${publicacion.slice(2)}, ${informe.vias} vías, ` +
        `${(informe.bytes / 1e6).toFixed(1)} MB en ${(informe.milisegundos / 1000).toFixed(1)} s`,
    );
    return 'actualizado';
  } catch (error) {
    const motivo = error instanceof Error ? error.message : String(error);
    ultimo = { cuando: new Date(ahora()).toISOString(), motivo };
    registrar(`callejero: no se ha podido actualizar (se queda el que había): ${motivo}`);
    return 'fallido';
  }
}

/**
 * La actualización automática, apagada si no se enciende con `{ activo: true }`. Encendida, mira al minuto de empezar
 * y luego cada día si toca (`tocaMirar`): mientras no toque, no pregunta al INE. Si falla, lo vuelve a intentar al
 * día siguiente.
 *
 * @param ruta - La base importada.
 * @param opciones - `activo` para encenderla; dónde dejar los avisos (`registrar`) y el reloj, para las pruebas.
 * @returns La función que la para.
 */
export function empezarActualizaciones(
  ruta: string,
  {
    activo = false,
    registrar = console.log,
    ahora = Date.now,
  }: { activo?: boolean; registrar?: (linea: string) => void; ahora?: () => number } = {},
): () => void {
  if (!activo) return () => undefined;
  let enMarcha = false;
  const comprobar = () => {
    if (enMarcha || !tocaMirar(infoDeLaBase(ruta), ahora())) return;
    enMarcha = true;
    actualizarSiToca(ruta, { registrar })
      .then((resultado) => {
        if (resultado === 'fallido') registrar('callejero: se vuelve a intentar mañana');
      })
      .finally(() => {
        enMarcha = false;
      });
  };
  const primera = setTimeout(comprobar, PRIMERA_COMPROBACION);
  primera.unref();
  const cadaDia = setInterval(comprobar, UN_DIA);
  cadaDia.unref();
  return () => {
    clearTimeout(primera);
    clearInterval(cadaDia);
  };
}
