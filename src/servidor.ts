/**
 * Las consultas del contrato por HTTP (`docs/contrato.md`): `POST /consulta` con `{ operacion, argumentos }` en JSON
 * devuelve la respuesta en JSON. Con CORS abierto, para que una demo servida en otro sitio pueda preguntar. Puede
 * servir también ficheros estáticos (la demo), solo de las carpetas que se le dan.
 *
 *     npx encuentrame servir --base callejero.db --puerto 8787
 */
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { Buscador } from './buscador/buscador.ts';
import { leerConsulta, responder } from './consultas.ts';

/** Una consulta es pequeña: más de esto no es una consulta. */
const TAMANO_MAXIMO_DE_LA_CONSULTA = 64 * 1024;

const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
};

export type OpcionesDelServidor = {
  /** Prefijo de la dirección → carpeta de la que se sirven ficheros (`{ '/demo/': 'demo' }`). */
  estaticos?: Record<string, string>;
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function enviar(respuesta: ServerResponse, codigo: number, cuerpo: string | Buffer, tipo: string): void {
  respuesta.writeHead(codigo, { ...CORS, 'Content-Type': tipo });
  respuesta.end(cuerpo);
}
const enviarJson = (respuesta: ServerResponse, codigo: number, valor: unknown) =>
  enviar(respuesta, codigo, JSON.stringify(valor), TIPOS['.json'] as string);

/** Lo que llega mal: la respuesta lleva este código y el mensaje. */
class PeticionMala extends Error {
  readonly codigo: number;
  constructor(codigo: number, mensaje: string) {
    super(mensaje);
    this.codigo = codigo;
  }
}

/** El cuerpo, en UTF-8: se juntan los bytes antes de leerlo, por si una letra queda partida entre dos trozos. */
async function leerCuerpo(peticion: IncomingMessage): Promise<string> {
  const trozos: Buffer[] = [];
  let bytes = 0;
  for await (const trozo of peticion as AsyncIterable<Buffer>) {
    bytes += trozo.length;
    if (bytes > TAMANO_MAXIMO_DE_LA_CONSULTA) throw new PeticionMala(413, 'la consulta es demasiado grande');
    trozos.push(trozo);
  }
  return Buffer.concat(trozos).toString('utf8');
}

async function atenderConsulta(callejero: Buscador, peticion: IncomingMessage, respuesta: ServerResponse) {
  let valor: unknown;
  try {
    valor = JSON.parse(await leerCuerpo(peticion));
  } catch (error) {
    if (error instanceof PeticionMala) throw error;
    throw new PeticionMala(400, 'no es JSON');
  }
  const leida = leerConsulta(valor);
  if ('error' in leida) throw new PeticionMala(400, leida.error);
  enviarJson(respuesta, 200, responder(callejero, leida.consulta));
}

/** El fichero pedido, solo si está dentro de una de las carpetas permitidas. */
async function servirEstatico(ruta: string, estaticos: Record<string, string>, respuesta: ServerResponse) {
  for (const [prefijo, carpeta] of Object.entries(estaticos)) {
    if (!ruta.startsWith(prefijo)) continue;
    const raiz = resolve(carpeta);
    const relativa = descodificar(ruta.slice(prefijo.length)) || 'index.html';
    const fichero = resolve(join(raiz, normalize(relativa)));
    if (fichero !== raiz && !fichero.startsWith(raiz + sep)) break;
    try {
      const contenido = await readFile(fichero);
      return enviar(respuesta, 200, contenido, TIPOS[extname(fichero)] ?? 'application/octet-stream');
    } catch {
      break;
    }
  }
  enviar(respuesta, 404, 'No está', TIPOS['.txt'] as string);
}

function descodificar(ruta: string): string {
  try {
    return decodeURIComponent(ruta);
  } catch {
    throw new PeticionMala(400, 'La dirección está mal escrita');
  }
}

/** La ruta de la dirección pedida (`/consulta`), sin la búsqueda. */
function rutaPedida(direccion = '/'): string {
  try {
    return new URL(direccion, 'http://localhost').pathname;
  } catch {
    throw new PeticionMala(400, 'La dirección está mal escrita');
  }
}

async function atender(
  callejero: Buscador,
  estaticos: Record<string, string>,
  peticion: IncomingMessage,
  respuesta: ServerResponse,
): Promise<void> {
  const ruta = rutaPedida(peticion.url);
  if (peticion.method === 'OPTIONS') return enviar(respuesta, 204, '', TIPOS['.txt'] as string);
  if (peticion.method === 'POST' && ruta === '/consulta') return atenderConsulta(callejero, peticion, respuesta);
  if (peticion.method === 'GET') return servirEstatico(ruta, estaticos, respuesta);
  enviar(respuesta, 405, 'No se puede', TIPOS['.txt'] as string);
}

/**
 * Lo que falla no tira el servidor: lo que llega mal responde 400 (413 si es demasiado grande), con el motivo; un fallo
 * de dentro, 500. Las consultas responden en JSON (`{ error }`); los ficheros, en texto.
 */
function responderAlFallo(peticion: IncomingMessage, respuesta: ServerResponse, error: unknown): void {
  if (respuesta.headersSent) return void respuesta.destroy();
  const codigo = error instanceof PeticionMala ? error.codigo : 500;
  const mensaje = error instanceof PeticionMala ? error.message : 'Ha fallado al responder';
  if (peticion.method === 'POST') enviarJson(respuesta, codigo, { error: mensaje });
  else enviar(respuesta, codigo, mensaje, TIPOS['.txt'] as string);
}

export function crearServidor(callejero: Buscador, { estaticos = {} }: OpcionesDelServidor = {}): Server {
  return createServer((peticion, respuesta) => {
    atender(callejero, estaticos, peticion, respuesta).catch((error: unknown) =>
      responderAlFallo(peticion, respuesta, error),
    );
  });
}
