/**
 * Lo justo para leer el zip del INE sin dependencias: el índice (el directorio central del final del fichero) y las
 * líneas de cada fichero, descomprimidas sobre la marcha.
 */
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { createInflateRaw } from 'node:zlib';

/** Un fichero del zip: su nombre, dónde empiezan sus datos, cuánto ocupan y cómo van comprimidos. */
export type FicheroDelZip = { nombre: string; metodo: number; tamanoComprimido: number; inicioDeLosDatos: number };

const FIRMA_FIN_DEL_DIRECTORIO = 0x06054b50;
const FIRMA_ENTRADA_DEL_DIRECTORIO = 0x02014b50;
/** El fin del directorio ocupa 22 bytes más un comentario de hasta 65.535. */
const TAMANO_FIN_DEL_DIRECTORIO = 22;
const COMENTARIO_MAXIMO = 65_535;
/** Sin comprimir (los demás, con deflate). */
const METODO_GUARDADO = 0;

/** El índice del zip. */
export function ficherosDelZip(zip: Buffer): FicheroDelZip[] {
  const fin = buscarFinDelDirectorio(zip);
  const cuantos = zip.readUInt16LE(fin + 10);
  let posicion = zip.readUInt32LE(fin + 16);
  const ficheros: FicheroDelZip[] = [];
  for (let n = 0; n < cuantos; n++) {
    if (zip.readUInt32LE(posicion) !== FIRMA_ENTRADA_DEL_DIRECTORIO) throw new Error('Zip dañado');
    const largoDelNombre = zip.readUInt16LE(posicion + 28);
    const largoDelExtra = zip.readUInt16LE(posicion + 30);
    const largoDelComentario = zip.readUInt16LE(posicion + 32);
    const cabeceraLocal = zip.readUInt32LE(posicion + 42);
    ficheros.push({
      nombre: zip.toString('latin1', posicion + 46, posicion + 46 + largoDelNombre),
      metodo: zip.readUInt16LE(posicion + 10),
      tamanoComprimido: zip.readUInt32LE(posicion + 20),
      inicioDeLosDatos:
        cabeceraLocal + 30 + zip.readUInt16LE(cabeceraLocal + 26) + zip.readUInt16LE(cabeceraLocal + 28),
    });
    posicion += 46 + largoDelNombre + largoDelExtra + largoDelComentario;
  }
  return ficheros;
}

function buscarFinDelDirectorio(zip: Buffer): number {
  const primero = Math.max(0, zip.length - TAMANO_FIN_DEL_DIRECTORIO - COMENTARIO_MAXIMO);
  for (let i = zip.length - TAMANO_FIN_DEL_DIRECTORIO; i >= primero; i--) {
    if (zip.readUInt32LE(i) === FIRMA_FIN_DEL_DIRECTORIO) return i;
  }
  throw new Error('No es un fichero zip');
}

/**
 * Las líneas de un fichero del zip (en ISO-8859-1, como las escribe el INE), sin tenerlo entero en memoria. Se
 * empieza a leer al recorrerlo, no antes: si el `readline` se crea antes de tiempo, las líneas que suelta mientras se
 * lee otro fichero se pierden.
 */
export async function* lineasDelFichero(zip: Buffer, fichero: FicheroDelZip): AsyncIterable<string> {
  const datos = zip.subarray(fichero.inicioDeLosDatos, fichero.inicioDeLosDatos + fichero.tamanoComprimido);
  const crudo = Readable.from([datos]);
  const texto = fichero.metodo === METODO_GUARDADO ? crudo : crudo.pipe(createInflateRaw());
  texto.setEncoding('latin1');
  yield* createInterface({ input: texto, crlfDelay: Number.POSITIVE_INFINITY });
}
