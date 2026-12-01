/**
 * Los sitios donde buscar una calle: los municipios (o lugares) que se llaman como la población escrita.
 */
import { municipioDeLaVia } from '../esquema.ts';
import { clavesDePoblacion } from '../nombres.ts';
import { codigoDeProvincia, numeroDeProvincia } from '../provincias.ts';
import { esCincoCifras } from '../texto.ts';
import type { Base } from './base.ts';
import { parecido } from './parecido.ts';
import {
  SITIO_CODIGO_POSTAL,
  SITIO_LUGAR,
  SITIO_MUNICIPIO,
  SITIO_PRINCIPIO_DEL_NOMBRE,
  SITIO_PROVINCIA,
} from './puntuacion.ts';

/** Un sitio donde buscar: el municipio, el nombre que va en «población» y cómo se ha encontrado (`SITIO_*`). */
export type Sitio = { municipio: number; nombre: string; como: number };

/** Más municipios que empiecen igual («santa», «villanueva») ya no son una pista: mejor escribir el nombre entero. */
const MAXIMO_POR_PRINCIPIO = 40;
/** Más lugares que se llamen igual (hay nombres de aldea repetidos cientos de veces en Galicia), tampoco. */
const MAXIMO_DE_LUGARES = 150;
/** El principio del nombre sirve con 4 letras al menos. */
const LETRAS_MINIMAS_DEL_PRINCIPIO = 4;
/** Las poblaciones parecidas (una errata): las 3 mejores con un parecido de 0,6 o más. */
const POBLACIONES_PARECIDAS = 3;
const PARECIDO_MINIMO_DE_POBLACION = 0.6;
/** Hasta cuántas palabras del final se prueban como provincia. */
const PALABRAS_DE_PROVINCIA = 4;

const enLaProvincia = (provincia: number | undefined) => (municipio: number) =>
  provincia === undefined || numeroDeProvincia(municipio) === provincia;

/**
 * Los sitios que se llaman así, en la provincia si se sabe: el municipio con ese nombre; si no lo hay, las entidades y
 * núcleos de población que se llaman así («Retamares», en Pozuelo de Alarcón) y los municipios cuyo nombre empieza así
 * («alcala» → Alcalá de Henares, Alcalá la Real…). Decide la calle.
 */
export function sitiosQueSeLlaman(base: Base, poblacion: string, provincia: number | undefined): Sitio[] {
  const dentro = enLaProvincia(provincia);
  const claves = clavesDePoblacion(poblacion);
  const municipios = claves.flatMap((clave) => base.municipiosPorClave.get(clave) ?? []).filter(dentro);
  if (municipios.length > 0)
    return municipios.map((municipio) => ({
      municipio,
      nombre: base.nombres.get(municipio) ?? '',
      como: SITIO_MUNICIPIO,
    }));
  const sitios: Sitio[] = [];
  for (const clave of claves) {
    for (const lugar of base.lugares(clave))
      if (dentro(lugar.municipio)) sitios.push({ municipio: lugar.municipio, nombre: lugar.nombre, como: SITIO_LUGAR });
    if (clave.length >= LETRAS_MINIMAS_DEL_PRINCIPIO) sitios.push(...municipiosQueEmpiezan(base, clave, dentro));
  }
  return sitios.length <= MAXIMO_DE_LUGARES ? sitios : [];
}

/** Los municipios cuyo nombre empieza por esa clave y una palabra más, si no son demasiados. */
function municipiosQueEmpiezan(base: Base, clave: string, dentro: (municipio: number) => boolean): Sitio[] {
  const sitios: Sitio[] = [];
  for (const [nombre, municipios] of base.municipiosPorClave) {
    if (!nombre.startsWith(`${clave} `)) continue;
    for (const municipio of municipios)
      if (dentro(municipio))
        sitios.push({ municipio, nombre: base.nombres.get(municipio) ?? '', como: SITIO_PRINCIPIO_DEL_NOMBRE });
  }
  return sitios.length <= MAXIMO_POR_PRINCIPIO ? sitios : [];
}

/** Los municipios cuyo nombre más se parece al escrito (una errata: «pozuleo» → Pozuelo de Alarcón). */
export function municipiosParecidos(base: Base, poblacion: string, provincia: number | undefined): Sitio[] {
  const buscada = clavesDePoblacion(poblacion)[0] ?? '';
  if (buscada.length < LETRAS_MINIMAS_DEL_PRINCIPIO) return [];
  const dentro = enLaProvincia(provincia);
  const candidatos: { sitio: Sitio; parecido: number }[] = [];
  for (const [nombre, municipios] of base.municipiosPorClave) {
    const cuanto = parecido(buscada, nombre);
    if (cuanto < PARECIDO_MINIMO_DE_POBLACION) continue;
    for (const municipio of municipios) {
      if (!dentro(municipio)) continue;
      const sitio = { municipio, nombre: base.nombres.get(municipio) ?? '', como: SITIO_PRINCIPIO_DEL_NOMBRE };
      candidatos.push({ sitio, parecido: cuanto });
    }
  }
  return candidatos
    .sort((a, b) => b.parecido - a.parecido)
    .slice(0, POBLACIONES_PARECIDAS)
    .map(({ sitio }) => sitio);
}

/** ¿Es lo escrito un sitio entero (un municipio, un municipio y su provincia, o una provincia)? */
export function esUnSitio(base: Base, texto: string): boolean {
  const palabras = texto
    .replace(/[,;()·-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (palabras.length === 0) return false;
  if (codigoDeProvincia(palabras.join(' '))) return true;
  for (let k = 0; k <= Math.min(PALABRAS_DE_PROVINCIA, palabras.length - 1); k++) {
    const poblacion = palabras.slice(0, palabras.length - k).join(' ');
    const provincia = palabras.slice(palabras.length - k).join(' ');
    if (k > 0 && !codigoDeProvincia(provincia)) continue;
    if (clavesDePoblacion(poblacion).some((clave) => base.municipiosPorClave.has(clave))) return true;
  }
  return false;
}

/** El código postal escrito (si es de 5 cifras), y la provincia: la del código postal o la escrita. */
export function codigoYProvincia(codigoEscrito: string | undefined, provinciaEscrita: string | undefined) {
  const escrito = codigoEscrito?.trim() ?? '';
  const codigoPostal = esCincoCifras(escrito) ? Number(escrito) : undefined;
  const textoDeProvincia = codigoPostal ? escrito.slice(0, 2) : codigoDeProvincia(provinciaEscrita ?? '');
  return { escrito, codigoPostal, provincia: textoDeProvincia ? Number(textoDeProvincia) : undefined };
}

/** El sitio de una vía encontrada buscando sin población: en la provincia, o acotado por el código postal escrito. */
export function sitioDeLaProvincia(base: Base, via: number, codigoPostal: number | undefined): Sitio {
  const municipio = municipioDeLaVia(via);
  const como = codigoPostal ? SITIO_CODIGO_POSTAL : SITIO_PROVINCIA;
  return { municipio, nombre: base.nombres.get(municipio) ?? '', como };
}
