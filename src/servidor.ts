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
import { esConsulta, responder } from './consultas.ts';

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

async function leerCuerpo(peticion: IncomingMessage): Promise<string> {
  let cuerpo = '';
  for await (const trozo of peticion) {
    cuerpo += trozo;
    if (cuerpo.length > TAMANO_MAXIMO_DE_LA_CONSULTA) throw new Error('la consulta es demasiado grande');
  }
  return cuerpo;
}

async function atenderConsulta(callejero: Buscador, peticion: IncomingMessage, respuesta: ServerResponse) {
  try {
    const consulta: unknown = JSON.parse(await leerCuerpo(peticion));
    if (!esConsulta(consulta)) return enviarJson(respuesta, 400, { error: 'no es una consulta del contrato' });
    enviarJson(respuesta, 200, responder(callejero, consulta));
  } catch (error) {
    enviarJson(respuesta, 400, { error: error instanceof Error ? error.message : String(error) });
  }
}

/** El fichero pedido, solo si está dentro de una de las carpetas permitidas. */
async function servirEstatico(ruta: string, estaticos: Record<string, string>, respuesta: ServerResponse) {
  for (const [prefijo, carpeta] of Object.entries(estaticos)) {
    if (!ruta.startsWith(prefijo)) continue;
    const raiz = resolve(carpeta);
    const relativa = decodeURIComponent(ruta.slice(prefijo.length)) || 'index.html';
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

export function crearServidor(callejero: Buscador, { estaticos = {} }: OpcionesDelServidor = {}): Server {
  return createServer((peticion, respuesta) => {
    const ruta = new URL(peticion.url ?? '/', 'http://localhost').pathname;
    if (peticion.method === 'OPTIONS') return enviar(respuesta, 204, '', TIPOS['.txt'] as string);
    if (peticion.method === 'POST' && ruta === '/consulta') return void atenderConsulta(callejero, peticion, respuesta);
    if (peticion.method === 'GET') return void servirEstatico(ruta, estaticos, respuesta);
    enviar(respuesta, 405, 'No se puede', TIPOS['.txt'] as string);
  });
}
