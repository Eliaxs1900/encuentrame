/**
 * Todas las lecturas viables de una calle escrita. Casan las que existen en el callejero.
 */
import { type PartesDeCalle, separarCalle } from '../calle.ts';
import { claseDelTipo, TIPOS_QUE_PIDEN_MARCA } from '../diccionario-tipos.ts';
import { llevaMarcaDeAbreviatura, plegar } from '../texto.ts';

export type Lecturas = {
  /** Todas, empezando por la principal (la de `separarCalle`). */
  todas: PartesDeCalle[];
  /** Las que se quedan el número dentro del nombre: si casan, son más concretas que la que lo toma por portal. */
  conElNumeroEnElNombre: ReadonlySet<PartesDeCalle>;
};

export function lecturasPosibles(principal: PartesDeCalle): Lecturas {
  const todas: PartesDeCalle[] = [principal];
  const anadir = (lectura: PartesDeCalle | null) => {
    if (lectura) todas.push(lectura);
  };
  anadir(conElTipoEnElNombre(principal));
  anadir(conElTipoCorto(principal));
  anadir(conLaPalabraComoTipo(principal));
  const conElNumeroEnElNombre = new Set(conElNumeroComoNombre(principal, [...todas]));
  todas.push(...conElNumeroEnElNombre);
  anadir(conElNumeroSinPortal(principal));
  return { todas, conElNumeroEnElNombre };
}

/**
 * El tipo escrito sin punto ni barra, también como parte del nombre: «Barrio Alto», «Monte Carmelo». Si detrás de un
 * tipo de dos palabras solo va el número, el tipo es el nombre y el número, el portal: «Gran Vía 4» es la Gran Vía, nº 4
 * (y no la calle «4» de tipo «gran vía»). Con una palabra, no: «Ronda 7» o «Calzada 2» hay en muchos pueblos, y sin
 * el pueblo escrito se rellenaría la de la capital.
 */
function conElTipoEnElNombre(partes: PartesDeCalle): PartesDeCalle | null {
  if (!partes.tipo || llevaMarcaDeAbreviatura(partes.tipo)) return null;
  const numero = soloElNumeroTrasElTipo(partes);
  if (numero && /\s/.test(partes.tipo.trim())) return { ...numero, nombre: partes.tipo };
  const nombre = partes.tipoDetras ? `${partes.nombre} ${partes.tipo}` : `${partes.tipo} ${partes.nombre}`;
  return { ...partes, tipo: undefined, clase: undefined, tipoDetras: undefined, nombre };
}

/**
 * Un tipo de dos palabras, también como el corto y el resto en el nombre: «camino Viejo de Toro» es «camino» + «Viejo
 * de Toro», no solo «camino viejo» + «de Toro». Con solo el número detrás, el resto es todo el nombre: «camino Nuevo 1»
 * es «camino» + «Nuevo», nº 1.
 */
function conElTipoCorto(partes: PartesDeCalle): PartesDeCalle | null {
  const palabras = partes.tipo?.trim().split(/\s+/) ?? [];
  if (palabras.length < 2 || partes.tipoDetras) return null;
  const [corto = '', ...resto] = palabras;
  const clase = claseDelTipo(corto);
  const numero = soloElNumeroTrasElTipo(partes);
  if (numero && clase) return { ...numero, tipo: corto, clase, nombre: resto.join(' ') };
  return { ...partes, tipo: corto, clase, nombre: `${resto.join(' ')} ${partes.nombre}` };
}

/**
 * Si detrás del tipo solo va el número («Gran Vía 4», «camino nuevo 1»), el número y lo de detrás (sin nombre ni tipo);
 * si no, `null`. El número se lee como detrás de un nombre cualquiera.
 */
function soloElNumeroTrasElTipo(partes: PartesDeCalle): Omit<PartesDeCalle, 'nombre'> | null {
  if (!partes.tipo || partes.tipoDetras || partes.numero !== undefined || partes.sinNumero) return null;
  if (!/^\d/.test(partes.nombre)) return null;
  const { nombre: _, ...numero } = separarCalle(`nombre ${partes.nombre}`);
  return numero.portal === undefined ? null : numero;
}

/** Una palabra que es tipo pero pide punto o barra, también como tipo: «pg Libertad», «zona Piscina», «sector 57». */
function conLaPalabraComoTipo(partes: PartesDeCalle): PartesDeCalle | null {
  if (partes.tipo) return null;
  const [, primera, resto] = /^(\S+)\s+(.+)$/.exec(partes.nombre) ?? [];
  if (!primera || !resto || !TIPOS_QUE_PIDEN_MARCA.has(plegar(primera))) return null;
  return { ...partes, tipo: primera, clase: claseDelTipo(primera), nombre: resto };
}

/** Un número detrás del portal: el portal es parte del nombre y el número es el último («Sector 57 3»: «Sector 57», nº 3). */
function conElNumeroComoNombre(principal: PartesDeCalle, lecturas: PartesDeCalle[]): PartesDeCalle[] {
  const ultimo = principal.resto;
  if (!principal.numero || !ultimo || !/^\d{1,4}[a-z]?$/i.test(ultimo)) return [];
  return lecturas.map((lectura) => ({
    ...lectura,
    nombre: `${lectura.nombre} ${lectura.numero ?? ''}`.trim(),
    numero: ultimo,
    portal: Number.parseInt(ultimo, 10),
    letra: undefined,
    resto: undefined,
  }));
}

/** El número como parte del nombre y sin portal: «calle Numero 9», «Sector 57». */
function conElNumeroSinPortal(principal: PartesDeCalle): PartesDeCalle | null {
  if (!principal.numero || principal.resto) return null;
  return {
    ...principal,
    nombre: `${principal.nombre} ${principal.numero}`,
    numero: undefined,
    portal: undefined,
    letra: undefined,
  };
}
