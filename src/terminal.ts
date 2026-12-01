#!/usr/bin/env node
/**
 * La librería desde la terminal:
 *
 *     encuentrame importar  [--salida callejero.db] [--provincia 28,08] [--zip caj_esp_MMAAAA.zip --tipos TiposVia.csv]
 *                           [--publicacion MMAAAA]
 *     encuentrame buscar    --base callejero.db "calle del arenal 5 madrid" [--cp 28013] [--poblacion Madrid]
 *     encuentrame sugerir   --base callejero.db "calle del are" --poblacion Madrid
 *     encuentrame info      --base callejero.db
  encuentrame comprobar --base callejero.db   (¿hay una publicación del INE más nueva? No descarga nada)
  encuentrame actualizar --base callejero.db  (si la hay, la descarga e importa)
 *     encuentrame comprobar --base callejero.db
 *     encuentrame actualizar --base callejero.db
 *     encuentrame exportar  --base callejero.db [--municipios 28079,08019] [--salida datos.json] | [--trozos carpeta]
 *     encuentrame servir    --base callejero.db [--puerto 8787]
 *     encuentrame consultas --base callejero.db  < consultas.jsonl > respuestas.jsonl
 *
 * `importar` descarga el último callejero del INE (≈ 50 MB) o lee uno ya descargado, y lo importa a SQLite.
 * `comprobar` mira la página del INE y dice si la base está al día, sin descargar nada; `actualizar` comprueba y, si
 * hay una publicación nueva, la descarga e importa. Lo demás solo lee la base: nada sale de la máquina. `buscar` y `sugerir` escriben el resultado en JSON; `exportar`, los datos
 * para tenerlos en memoria (`encuentrame/navegador`). `servir` y `consultas` atienden las consultas del contrato común a
 * todas las versiones (`docs/contrato.md`): por HTTP, y una por línea por la entrada estándar.
 */
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { actualizarSiToca, comprobarVersion } from './actualizar.ts';
import { Callejero } from './buscador/callejero.ts';
import { esConsulta, responder } from './consultas.ts';
import { exportarDatos, exportarPorTrozos } from './exportar.ts';
import { descargarEImportar, importarZip, infoDeLaBase, ultimaPublicacion } from './importar.ts';
import { leerTiposDeVia } from './ine.ts';
import { crearServidor } from './servidor.ts';

const USO = `Uso:
  encuentrame importar  [--salida callejero.db] [--provincia 28,08] [--zip caj_esp_MMAAAA.zip --tipos TiposVia.csv] [--publicacion MMAAAA]
  encuentrame buscar    --base callejero.db "texto" [--cp 28013] [--poblacion Madrid] [--provincia Madrid]
  encuentrame sugerir   --base callejero.db "texto" [--cp …] [--poblacion …] [--provincia …]
  encuentrame info      --base callejero.db
  encuentrame exportar  --base callejero.db [--municipios 28079,08019] [--salida datos.json] | [--trozos carpeta]
  encuentrame servir    --base callejero.db [--puerto 8787]
  encuentrame consultas --base callejero.db  (una consulta JSON por línea por la entrada estándar)`;

const PUERTO = 8787;

type Opcion = (nombre: string) => string | undefined;

/** Las opciones `--nombre valor` y lo demás, que es el texto. */
function leerArgumentos(argumentos: string[]): { opcion: Opcion; texto: string } {
  const opciones = new Map<string, string>();
  const texto: string[] = [];
  for (let i = 0; i < argumentos.length; i++) {
    const argumento = argumentos[i] ?? '';
    if (argumento.startsWith('--')) opciones.set(argumento.slice(2), argumentos[++i] ?? '');
    else texto.push(argumento);
  }
  return { opcion: (nombre) => opciones.get(nombre), texto: texto.join(' ').trim() };
}

/** `--provincia 28,8` → {«28», «08»}. */
function provinciasPedidas(lista: string | undefined): Set<string> | undefined {
  if (!lista) return undefined;
  const provincias = lista
    .split(',')
    .map((provincia) => provincia.trim())
    .filter(Boolean)
    .map((provincia) => provincia.padStart(2, '0'));
  return new Set(provincias);
}

async function importar(opcion: Opcion): Promise<void> {
  const salida = opcion('salida') ?? 'callejero.db';
  const provincias = provinciasPedidas(opcion('provincia'));
  const zip = opcion('zip');
  const publicacion = opcion('publicacion') ?? /caj_esp_(\d{6})/.exec(zip ?? '')?.[1] ?? (await ultimaPublicacion());
  const cuales = provincias ? ` (${[...provincias].join(',')})` : '';
  console.log(`Callejero del INE ${publicacion.slice(0, 2)}/${publicacion.slice(2)}${cuales}`);
  // Con un zip ya descargado, los tipos de vía de un TiposVia.csv también descargado (si no, quedan abreviados).
  const tipos = opcion('tipos');
  const informe = zip
    ? await importarZip(readFileSync(zip), salida, {
        provincias,
        publicacion,
        tipos: tipos ? leerTiposDeVia(readFileSync(tipos).toString('latin1')) : new Map(),
      })
    : await descargarEImportar(salida, { publicacion, provincias });
  console.log(
    `${salida}: ${informe.municipios} municipios, ${informe.vias} vías, ${informe.tramos} tramos; ` +
      `${(informe.bytes / 1e6).toFixed(1)} MB en ${(informe.milisegundos / 1000).toFixed(1)} s`,
  );
}

/** Lo que hay que hacer con la base, según la orden. Devuelven el código de salida: 0 bien, 1 sin base, 2 mal escrita. */
const CON_LA_BASE: Record<string, (base: string, opcion: Opcion, texto: string) => Promise<number> | number> = {
  info(base) {
    const info = infoDeLaBase(base);
    console.log(JSON.stringify(info ?? { disponible: false }, null, 2));
    return info ? 0 : 1;
  },
  /** 0 si está al día; 1 si hay que actualizar (o no hay base). */
  async comprobar(base) {
    const { base: actual, ine, alDia, motivo } = await comprobarVersion(base);
    console.log(JSON.stringify({ base: actual?.publicacion ?? null, ine, alDia, motivo }, null, 2));
    return alDia ? 0 : 1;
  },
  async actualizar(base) {
    const resultado = await actualizarSiToca(base);
    if (resultado === 'al-dia') console.log('El callejero ya está al día.');
    return resultado === 'fallido' ? 1 : 0;
  },
  buscar: (base, opcion, texto) => buscarOSugerir('buscar', base, opcion, texto),
  sugerir: (base, opcion, texto) => buscarOSugerir('sugerir', base, opcion, texto),
  exportar(base, opcion) {
    const trozos = opcion('trozos');
    if (trozos) {
      const { ficheros, bytes } = exportarPorTrozos(base, trozos);
      console.error(`${trozos}: ${ficheros} trozos, ${(bytes / 1e6).toFixed(1)} MB`);
      return 0;
    }
    const municipios = opcion('municipios')
      ?.split(',')
      .map((codigo) => Number(codigo.trim()))
      .filter(Boolean);
    const datos = exportarDatos(base, { municipios });
    const salida = opcion('salida');
    if (salida) writeFileSync(salida, JSON.stringify(datos));
    else console.log(JSON.stringify(datos));
    if (salida) console.error(`${salida}: ${datos.vias.length} vías, ${datos.tramos.length} tramos`);
    return 0;
  },
  servir(base, opcion) {
    const puerto = Number(opcion('puerto') ?? PUERTO);
    const servidor = crearServidor(new Callejero(base, (linea) => console.error(linea)));
    return new Promise((terminar) => {
      servidor.listen(puerto, '127.0.0.1', () => console.log(`Consultas en http://127.0.0.1:${puerto}/consulta`));
      servidor.on('close', () => terminar(0));
    });
  },
  async consultas(base) {
    const callejero = new Callejero(base, (linea) => console.error(linea));
    let malas = 0;
    for await (const linea of createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY })) {
      if (!linea.trim()) continue;
      const consulta: unknown = JSON.parse(linea);
      if (esConsulta(consulta)) console.log(JSON.stringify(responder(callejero, consulta)));
      else {
        malas++;
        console.log(JSON.stringify({ error: 'no es una consulta del contrato' }));
      }
    }
    return malas > 0 ? 2 : 0;
  },
};

function buscarOSugerir(orden: 'buscar' | 'sugerir', base: string, opcion: Opcion, texto: string): number {
  if (!texto) {
    console.error(USO);
    return 2;
  }
  const pistas = { codigoPostal: opcion('cp'), poblacion: opcion('poblacion'), provincia: opcion('provincia') };
  const callejero = new Callejero(base, (linea) => console.error(linea));
  const resultado = orden === 'buscar' ? callejero.buscarTexto(texto, pistas) : callejero.sugerir({ texto, ...pistas });
  console.log(JSON.stringify(resultado, null, 2));
  return 0;
}

/** Ejecuta una orden y devuelve el código de salida: 0 bien, 1 sin base, 2 mal escrita. */
export async function main(argumentos: string[]): Promise<number> {
  const [orden = '', ...resto] = argumentos;
  const { opcion, texto } = leerArgumentos(resto);
  if (orden === 'importar') {
    await importar(opcion);
    return 0;
  }
  const base = opcion('base');
  const hacer = CON_LA_BASE[orden];
  if (!base || !hacer) {
    console.error(USO);
    return 2;
  }
  return hacer(base, opcion, texto);
}

/** Llamado como orden (también por el enlace de `npx encuentrame`, que apunta a este fichero), no importado. */
const llamadoComoOrden = (() => {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1] ?? '')).href;
  } catch {
    return false;
  }
})();
if (llamadoComoOrden) {
  main(process.argv.slice(2)).then(
    (codigo) => process.exit(codigo),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    },
  );
}
