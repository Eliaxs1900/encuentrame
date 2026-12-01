/**
 * Lo encontrado, escrito con lo que puso la persona: su tipo de vía, su nombre (con las tildes que el INE pierde a
 * menudo) bien escrito, su número y su piso. Sin tipo escrito, el del callejero.
 */
import { type PartesDeCalle, separarCalle } from '../calle.ts';
import { tipoConMayuscula, tipoParaMostrar } from '../diccionario-tipos.ts';
import { conTildesDe, escribirCalle, nombreBienEscrito } from '../nombres.ts';
import { provinciaDelMunicipio } from '../provincias.ts';
import { codigoPostalConCeros, llevaMarcaDeAbreviatura, llevaTildes, plegar } from '../texto.ts';
import type { Direccion, Resultado } from '../tipos.ts';
import type { Via } from './base.ts';
import type { Decision, Encontrada } from './puntuacion.ts';
import type { Sitio } from './sitios.ts';

/** Siglas sin punto de hasta 3 letras («pg», «cl»): se enseña el tipo entero del callejero («Paseo»). */
const LARGO_DE_UNA_SIGLA = 3;

/**
 * El tipo de vía que se enseña: el que escribió la persona («C/», «Avda.»), salvo que sea una sigla sin punto o el
 * mismo que el oficial sin tildes («rua» → «Rúa»); sin tipo escrito, el del callejero.
 */
function tipoQueSeEnsena(escrito: string | undefined, oficial: string): string | undefined {
  if (!escrito) return oficial ? tipoParaMostrar(oficial) : undefined;
  // «c» sola queda rara delante del nombre: «C/».
  if (plegar(escrito) === 'c') return 'C/';
  const delCallejero = oficial ? tipoParaMostrar(oficial) : '';
  if (!delCallejero) return tipoConMayuscula(escrito);
  const sigla = escrito.length <= LARGO_DE_UNA_SIGLA && !llevaMarcaDeAbreviatura(escrito);
  const elMismoSinTildes = plegar(escrito) === plegar(delCallejero) && !llevaTildes(escrito);
  return sigla || elMismoSinTildes ? delCallejero : tipoConMayuscula(escrito);
}

/** La dirección de una vía encontrada, con el código postal de su tramo. `tipoBien`: el tipo escrito es el de la vía. */
export function direccionDe(via: Via, sitio: Sitio, partes: PartesDeCalle, cp: number, tipoBien = true): Encontrada {
  const tipoDelCallejero = via.tipo ? tipoParaMostrar(via.tipo) : undefined;
  // Si el tipo escrito no es el de la vía («Calle» para una plaza), va el oficial.
  let tipo = tipoBien ? tipoQueSeEnsena(partes.tipo, via.tipo) : tipoDelCallejero;
  let nombre = nombreBienEscrito(via.nombre ? conTildesDe(partes.nombre, via.nombre) : partes.nombre);
  if (tipo && partes.tipoDetras && tipoBien) {
    // En euskera, el tipo detrás: «Ibaiondo Kalea».
    nombre = `${nombre} ${tipoConMayuscula(partes.tipo ?? tipo)}`;
    tipo = undefined;
  } else if (tipo && plegar(nombre).endsWith(` ${plegar(tipo)}`)) {
    // El nombre oficial ya lo lleva detrás («ELUTSE KALEA»): no se repite delante.
    tipo = undefined;
  }
  return {
    via: via.id,
    calle: escribirCalle({
      tipo,
      nombre,
      // La letra del portal, en mayúscula («5a» → «5A»); la «y» de «5 y 7», no.
      numero: partes.numero?.replace(
        /(\d\s?)(\p{Ll})$/u,
        (_, cifras: string, letra: string) => cifras + letra.toUpperCase(),
      ),
      sinNumero: partes.sinNumero,
      resto: partes.resto,
    }),
    codigoPostal: codigoPostalConCeros(cp),
    poblacion: sitio.nombre,
    provincia: provinciaDelMunicipio(sitio.municipio),
  };
}

/** Sin repetir: la misma calle, el mismo código postal y la misma población, una vez. */
export function sinRepetir(encontradas: Encontrada[]): Encontrada[] {
  // Sin tildes ni mayúsculas: dos que solo se distinguen en eso («Camín» y «Camin» de la Cuesta, 30, en el mismo
  // código postal) rellenan lo mismo, y preguntar cuál sería preguntar por nada.
  return unaPorClave(encontradas, (e) => [plegar(e.calle), e.codigoPostal, e.poblacion, e.provincia].join('|'));
}

/**
 * La misma vía, el mismo número y el mismo código postal una sola vez, aunque dos lecturas la escriban distinto (cuando
 * el artículo de la población se pega a la calle): se queda la primera.
 */
export function unaVezCadaVia(encontradas: Encontrada[]): Encontrada[] {
  return unaPorClave(encontradas, (e) =>
    e.via === undefined ? undefined : [e.via, separarCalle(e.calle).portal ?? '', e.codigoPostal].join('|'),
  );
}

/** La primera de cada clave; las que no tienen clave (`undefined`) se quedan todas. */
function unaPorClave(encontradas: Encontrada[], claveDe: (e: Encontrada) => string | undefined): Encontrada[] {
  const vistas = new Set<string>();
  return encontradas.filter((encontrada) => {
    const clave = claveDe(encontrada);
    if (clave === undefined) return true;
    if (vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  });
}

/** Sin la vía interna: lo que sale por la API. */
export const sinVia = ({ via: _, ...direccion }: Encontrada): Direccion => direccion;

/** La decisión, lista para la API. */
export const paraLaApi = ({ estado, resultados }: Decision): Resultado => ({
  estado,
  resultados: resultados.map(sinVia),
});
