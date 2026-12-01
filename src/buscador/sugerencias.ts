/**
 * El autocompletado mientras se escribe la calle (`autocompletado.ts` dice cómo descarta cada letra): en qué vías se
 * busca y dónde está el sitio. En sus campos (población, código postal, provincia) o escrito en el propio texto: tras
 * la última coma, al final, delante («madrid calle del aren») o a medio escribir («calle del arenal mad»). Sin sitio,
 * en toda España, con 3 letras al menos.
 */
import {
  type Candidata,
  candidata,
  type Escrito,
  filtrarCandidatas,
  leerEscrito,
  nivel,
  nombreOficialHablado,
} from '../autocompletado.ts';
import { tipoParaMostrar } from '../diccionario-tipos.ts';
import { VIAS_POR_MUNICIPIO, VIAS_POR_PROVINCIA } from '../esquema.ts';
import { escribirCalle, nombreBienEscrito } from '../nombres.ts';
import { codigoDeProvincia, numeroDeProvincia, provinciaDelMunicipio } from '../provincias.ts';
import { codigoPostalConCeros, conLosSignosEnSuForma, contarLetras, plegar } from '../texto.ts';
import type { ConsultaDeSugerencias, Direccion, Sugerencias } from '../tipos.ts';
import type { Base } from './base.ts';
import { SITIO_MUNICIPIO } from './puntuacion.ts';
import { codigoYProvincia, type Sitio, sitioDeLaProvincia, sitiosQueSeLlaman } from './sitios.ts';

/** Poblaciones escritas que se miran para sugerir. */
const SITIOS_PARA_SUGERIR = 40;
/** Para sugerir: con la provincia, 2 letras; en toda España, 3. */
const LETRAS_PARA_SUGERIR_EN_PROVINCIA = 2;
const LETRAS_PARA_SUGERIR_EN_ESPANA = 3;
/** Hasta cuántas palabras del final se prueban como el sitio de una sugerencia. */
const PALABRAS_DE_SITIO_AL_SUGERIR = 4;
/** Con el sitio a medio escribir detrás («pintor fortuny bar»): hasta cuántas palabras pueden ser del sitio. */
const PALABRAS_DE_SITIO_A_MEDIAS = 3;
/** Y cuántas letras ha de tener, al menos, la calle de delante. */
const LETRAS_DE_CALLE_CON_SITIO_A_MEDIAS = 3;
/** Si más poblaciones que estas empiezan por el sitio a medio escribir, se filtra entre las calles de toda España. */
const POBLACIONES_A_MEDIAS = 60;
/** Cuántas sugerencias de toda España se miran para quedarse con las de un sitio a medio escribir. */
const SUGERENCIAS_PARA_EL_SITIO_A_MEDIAS = 200;

/** Para el autocompletado, por dentro: sin seguir con el sitio a medias, o solo en unas poblaciones. */
type SugerirPorDentro = { conSitioAMedias?: boolean; poblaciones?: Sitio[] };

/**
 * Sugiere con la base de cada momento (`laBase`) y las vías de cada municipio ya preparadas (`viasDelMunicipio`), que
 * le da el buscador: así comparten lo guardado.
 */
export class Sugeridor {
  readonly #laBase: () => Base | null;
  readonly #viasDelMunicipio: (base: Base, municipio: number) => Candidata[];

  constructor(laBase: () => Base | null, viasDelMunicipio: (base: Base, municipio: number) => Candidata[]) {
    this.#laBase = laBase;
    this.#viasDelMunicipio = viasDelMunicipio;
  }

  /** Las sugerencias para lo escrito, las `limite` primeras (un límite negativo es 0). */
  sugerir(consulta: ConsultaDeSugerencias, limite: number): Sugerencias {
    return this.#sugerir(consulta, Math.max(0, limite), {});
  }

  #sugerir(escrita: ConsultaDeSugerencias, limite: number, porDentro: SugerirPorDentro): Sugerencias {
    const consulta = {
      ...escrita,
      texto: conLosSignosEnSuForma(escrita.texto),
      poblacion: escrita.poblacion === undefined ? undefined : conLosSignosEnSuForma(escrita.poblacion),
    };
    const conSitioAMedias = porDentro.conSitioAMedias ?? true;
    const base = this.#laBase();
    if (!base) return { estado: 'sin-base', total: 0, resultados: [] };
    const conSitioTrasLaComa = this.#sugerirConElSitioTrasLaComa(base, consulta, limite, conSitioAMedias);
    if (conSitioTrasLaComa) return conSitioTrasLaComa;
    const escrito = leerEscrito(consulta.texto);
    if (!escrito) return { estado: 'ok', total: 0, resultados: [] };
    const {
      escrito: codigoEscrito,
      codigoPostal,
      provincia,
    } = codigoYProvincia(consulta.codigoPostal, consulta.provincia);
    const candidatas = this.#candidatas(base, escrito, consulta.poblacion?.trim(), provincia, porDentro.poblaciones);
    if ('estado' in candidatas) return candidatas;

    let quedan = filtrarCandidatas(escrito, candidatas.vias);
    // El código postal escrito descarta también: solo las vías con algún tramo en él (todas: si no, el total depende de
    // si se ha escrito la población).
    if (codigoPostal) quedan = quedan.filter((via) => base.tramos(via.id).some((tramo) => tramo.cp === codigoPostal));
    const resultados = quedan.slice(0, limite).map((via) => {
      const sitio = candidatas.sitioDe.get(via.id) ?? sitioDeLaProvincia(base, via.id, undefined);
      return sugerencia(base, via, sitio, codigoPostal ? codigoEscrito : undefined);
    });
    // El sitio escrito al final, en el propio texto («Calle del Arenal madrid»): solo si todo el texto, como calle, no
    // casa bien (si no, el final del nombre de una calle podría leerse como un pueblo).
    const casaBien = quedan.some((via) => (nivel(escrito, via) ?? 2) <= 1);
    if (!casaBien && !consulta.poblacion?.trim() && !consulta.codigoPostal?.trim()) {
      const conSitioAlFinal = this.#sugerirConElSitioAlFinal(base, consulta, limite, conSitioAMedias);
      if (conSitioAlFinal) return conSitioAlFinal;
    }
    return { estado: 'ok', total: quedan.length, resultados };
  }

  /**
   * Lo de detrás de la última coma, si no hay población en su campo, es el sitio: «calle del arenal, madrid»; o, a medio
   * escribir, el principio de uno: «calle del arenal, mad».
   */
  #sugerirConElSitioTrasLaComa(
    base: Base,
    consulta: ConsultaDeSugerencias,
    limite: number,
    conSitioAMedias: boolean,
  ): Sugerencias | null {
    const coma = consulta.texto.lastIndexOf(',');
    if (coma <= 0 || consulta.poblacion?.trim() || consulta.codigoPostal?.trim()) return null;
    const despues = consulta.texto.slice(coma + 1).trim();
    if (!despues || /^\d+$/.test(despues)) return null;
    const antes = consulta.texto.slice(0, coma);
    return (
      this.#sugerirEnElSitioEscrito(base, consulta, antes, despues, limite) ??
      (conSitioAMedias ? this.#sugerirConElSitioAMedias(base, consulta, antes, despues, limite) : null)
    );
  }

  /**
   * Con la población fuera de su campo: las últimas 1 a 4 palabras como sitio y lo de delante como calle; si no sale,
   * las primeras («madrid calle del aren»); y si no, el sitio a medio escribir detrás (cada letra del sitio también
   * descarta, como las de la calle: «calle del arenal mad»).
   */
  #sugerirConElSitioAlFinal(
    base: Base,
    consulta: ConsultaDeSugerencias,
    limite: number,
    conSitioAMedias: boolean,
  ): Sugerencias | null {
    const palabras = consulta.texto
      .replace(/[,;()]/g, ' ')
      .trim()
      .split(/\s+/);
    const pistaDeProvincia = codigoDeProvincia(consulta.provincia ?? '');
    for (let k = Math.min(PALABRAS_DE_SITIO_AL_SUGERIR, palabras.length - 1); k >= 1; k--) {
      const sitio = palabras.slice(-k).join(' ');
      const calle = palabras.slice(0, -k).join(' ');
      if (contarLetras(calle) < LETRAS_PARA_SUGERIR_EN_PROVINCIA) continue;
      const alli = this.#sugerirEnElSitioEscrito(base, consulta, calle, sitio, limite, pistaDeProvincia);
      if (alli) return alli;
    }
    // El sitio delante («madrid calle del aren»): solo un municipio escrito entero, que «calle» o «real» no son pueblos.
    for (let k = Math.min(PALABRAS_DE_SITIO_AL_SUGERIR, palabras.length - 1); k >= 1; k--) {
      const sitio = palabras.slice(0, k).join(' ');
      const calle = palabras.slice(k).join(' ');
      if (contarLetras(calle) < LETRAS_PARA_SUGERIR_EN_PROVINCIA) continue;
      const municipios = sitiosQueSeLlaman(base, sitio, pistaDeProvincia ? Number(pistaDeProvincia) : undefined).filter(
        (encontrado) => encontrado.como === SITIO_MUNICIPIO,
      );
      if (municipios.length === 0) continue;
      const alli = this.sugerir({ ...consulta, texto: calle, poblacion: sitio }, limite);
      if (alli.total > 0) return alli;
      // «madrid 5 calle del aren»: el número entre el sitio y la calle, detrás (si así, sin moverlo, no había ninguna:
      // «1 de Mayo» es un nombre).
      const [primera = '', ...demas] = palabras.slice(k);
      if (!/^\d{1,4}[a-z]?$/i.test(primera) || demas.length === 0) continue;
      const conElNumeroDetras = this.sugerir(
        { ...consulta, texto: [...demas, primera].join(' '), poblacion: sitio },
        limite,
      );
      if (conElNumeroDetras.total > 0) return conElNumeroDetras;
    }
    if (!conSitioAMedias) return null;
    for (let k = Math.min(PALABRAS_DE_SITIO_A_MEDIAS, palabras.length - 1); k >= 1; k--) {
      const alli = this.#sugerirConElSitioAMedias(
        base,
        consulta,
        palabras.slice(0, -k).join(' '),
        palabras.slice(-k).join(' '),
        limite,
      );
      if (alli) return alli;
    }
    return null;
  }

  /**
   * La calle con el sitio a medio escribir detrás («pintor fortuny bar», «calle mayor sant cugat del v»): si hay pocas
   * poblaciones cuyo nombre (o una de sus palabras) empieza así, la calle en ellas; si no, de las calles de lo de
   * delante, las de una población o una provincia que empieza así (primero las de población). `null` si no hay
   * ninguna.
   */
  #sugerirConElSitioAMedias(
    base: Base,
    consulta: ConsultaDeSugerencias,
    calle: string,
    sitio: string,
    limite: number,
  ): Sugerencias | null {
    const principio = plegar(sitio)
      .replace(/[^\p{L}\d ]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!principio || /\d/.test(principio) || contarLetras(calle) < LETRAS_DE_CALLE_CON_SITIO_A_MEDIAS) return null;
    const empiezaAsi = (nombre: string) => ` ${plegar(nombre).replace(/[^\p{L}\d ]/gu, ' ')}`.includes(` ${principio}`);
    const provincia = codigoDeProvincia(consulta.provincia ?? '');
    const poblaciones: Sitio[] = [];
    for (const [municipio, nombre] of base.nombres) {
      if (provincia && numeroDeProvincia(municipio) !== Number(provincia)) continue;
      if (empiezaAsi(nombre)) poblaciones.push({ municipio, nombre, como: SITIO_MUNICIPIO });
      if (poblaciones.length > POBLACIONES_A_MEDIAS) break;
    }
    const sinSitio = { ...consulta, texto: calle };
    if (poblaciones.length > 0 && poblaciones.length <= POBLACIONES_A_MEDIAS) {
      const alli = this.#sugerir(sinSitio, limite, { conSitioAMedias: false, poblaciones });
      if (alli.total > 0) return alli;
    }
    const enEspana = this.#sugerir(sinSitio, SUGERENCIAS_PARA_EL_SITIO_A_MEDIAS, { conSitioAMedias: false });
    const enLaPoblacion = enEspana.resultados.filter((sugerencia) => empiezaAsi(sugerencia.poblacion));
    const enLaProvincia = enEspana.resultados.filter(
      (sugerencia) => !empiezaAsi(sugerencia.poblacion) && empiezaAsi(sugerencia.provincia),
    );
    const caben = [...enLaPoblacion, ...enLaProvincia];
    return caben.length > 0 ? { estado: 'ok', total: caben.length, resultados: caben.slice(0, limite) } : null;
  }

  /**
   * La calle en el sitio escrito en el propio texto: como población y, si el sitio se llama como una provincia y en
   * esa población no hay ninguna, en toda la provincia («calle de los colegios, madrid»: en la capital no hay; en Alcalá
   * de Henares, sí). `null` si no sale ninguna. `pistaDeProvincia`: la del campo de provincia, si la hay.
   */
  #sugerirEnElSitioEscrito(
    base: Base,
    consulta: ConsultaDeSugerencias,
    calle: string,
    sitio: string,
    limite: number,
    pistaDeProvincia = '',
  ): Sugerencias | null {
    if (sitiosQueSeLlaman(base, sitio, pistaDeProvincia ? Number(pistaDeProvincia) : undefined).length > 0) {
      const enLaPoblacion = this.sugerir({ ...consulta, texto: calle, poblacion: sitio }, limite);
      if (enLaPoblacion.total > 0) return enLaPoblacion;
    }
    const sinProvinciaDada = !pistaDeProvincia && !consulta.provincia?.trim();
    if (sinProvinciaDada && codigoDeProvincia(sitio)) {
      const enLaProvincia = this.sugerir({ ...consulta, texto: calle, provincia: sitio }, limite);
      if (enLaProvincia.total > 0) return enLaProvincia;
    }
    return null;
  }

  /** Las vías candidatas: las de la población; si no, las de la provincia que empiezan así; si no, las de España. */
  #candidatas(
    base: Base,
    escrito: Escrito,
    poblacion: string | undefined,
    provincia: number | undefined,
    poblaciones: Sitio[] | undefined,
  ): { vias: Candidata[]; sitioDe: Map<number, Sitio> } | Sugerencias {
    const sitioDe = new Map<number, Sitio>();
    const vias: Candidata[] = [];
    const anadir = (via: Candidata, sitio: Sitio) => {
      vias.push(via);
      sitioDe.set(via.id, sitio);
    };
    if (poblaciones) {
      // Las poblaciones que empiezan por el sitio a medio escribir (#sugerirConElSitioAMedias).
      if (contarLetras(escrito.clave) < LETRAS_PARA_SUGERIR_EN_PROVINCIA)
        return { estado: 'ok', total: 0, resultados: [] };
      for (const sitio of poblaciones) {
        const desde = sitio.municipio * VIAS_POR_MUNICIPIO;
        for (const fila of base.viasQueEmpiezan(escrito.clave, desde, desde + VIAS_POR_MUNICIPIO - 1))
          anadir(candidata(fila), sitio);
      }
      return { vias, sitioDe };
    }
    if (poblacion) {
      for (const sitio of sitiosQueSeLlaman(base, poblacion, provincia).slice(0, SITIOS_PARA_SUGERIR))
        for (const via of this.#viasDelMunicipio(base, sitio.municipio)) anadir(via, sitio);
      return { vias, sitioDe };
    }
    if (provincia !== undefined) {
      if (contarLetras(escrito.clave) < LETRAS_PARA_SUGERIR_EN_PROVINCIA)
        return { estado: 'ok', total: 0, resultados: [] };
      const desde = provincia * VIAS_POR_PROVINCIA;
      for (const fila of base.viasQueEmpiezan(escrito.clave, desde, desde + VIAS_POR_PROVINCIA - 1))
        anadir(candidata(fila), sitioDeLaProvincia(base, fila.id, undefined));
      return { vias, sitioDe };
    }
    // Sin sitio todavía (se suele escribir la calle antes que la población): en toda España, con 3 letras al menos.
    // Al elegir una se rellenan la población, la provincia y, si es uno, el código postal.
    if (contarLetras(escrito.clave) < LETRAS_PARA_SUGERIR_EN_ESPANA)
      return { estado: 'falta-sitio', total: 0, resultados: [] };
    for (const fila of base.viasQueEmpiezanEnEspana(escrito.clave))
      anadir(candidata(fila), sitioDeLaProvincia(base, fila.id, undefined));
    return { vias, sitioDe };
  }
}

/** Una vía sugerida: su tipo y su nombre como se dice, y el código postal escrito o el único de la vía. */
function sugerencia(base: Base, via: Candidata, sitio: Sitio, codigoEscrito: string | undefined): Direccion {
  const codigos = [...new Set(base.tramos(via.id).map((tramo) => tramo.cp))];
  const [unico] = codigos;
  const codigoDeLaVia = codigos.length === 1 && unico !== undefined ? codigoPostalConCeros(unico) : null;
  return {
    calle: escribirCalle({
      tipo: via.tipo ? tipoParaMostrar(via.tipo) : undefined,
      nombre: nombreBienEscrito(nombreOficialHablado(via.nombre)),
    }),
    codigoPostal: codigoEscrito ?? codigoDeLaVia,
    poblacion: sitio.nombre,
    provincia: provinciaDelMunicipio(sitio.municipio),
  };
}
