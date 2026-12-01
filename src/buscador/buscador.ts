/**
 * La búsqueda: calle y número → código postal, población y provincia, con el **Callejero del Censo Electoral del INE**.
 * No sabe de dónde sale la base: se la da quien la crea (`callejero.ts`, con el fichero SQLite en Node;
 * `navegador.ts`, con los datos en memoria). Así funciona igual en Node y en el navegador.
 *
 * - Solo vale lo que **casa**: el mismo nombre de vía (sin tildes ni partículas), el mismo tipo si se escribió, la
 *   población (o el código postal o la provincia) y, con número, el tramo de numeración (pares o impares) que lo
 *   contiene. Si el número no está en ningún tramo, la vía con sus códigos postales.
 * - Una → `encontrada`; varias → `elegir`; ninguna → `ninguna`. Sin base → `sin-base`.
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
import { type PartesDeCalle, separarCalle } from '../calle.ts';
import { claseDelTipo, tipoParaMostrar } from '../diccionario-tipos.ts';
import { municipioDeLaVia, VIAS_POR_MUNICIPIO, VIAS_POR_PROVINCIA } from '../esquema.ts';
import {
  articuloDeCalle,
  claveDeCalle,
  claveDeLugar,
  conTildesDe,
  escribirCalle,
  nombreBienEscrito,
} from '../nombres.ts';
import { codigoDeProvincia, provinciaDelMunicipio } from '../provincias.ts';
import {
  codigoPostalConCeros,
  conLosSignosEnSuForma,
  contarLetras,
  contarLetrasYCifras,
  esCincoCifras,
  plegar,
} from '../texto.ts';
import type { Consulta, ConsultaDeSugerencias, Direccion, Resultado, Sugerencias } from '../tipos.ts';
import { type Corte, conElNumeroAlFinal, conLosPisosDetrasDelNumero, cortesPosibles, type Pistas } from '../trocear.ts';
import type { Base, Tramo, Via } from './base.ts';
import { type Lecturas, lecturasPosibles } from './lecturas.ts';
import { parecido } from './parecido.ts';
import {
  conTipoEquivocado,
  type Decision,
  decidir,
  type Encontrada,
  LUGAR_COMO_CALLE,
  NINGUNA,
  NUMERO_EN_SU_TRAMO,
  NUMERO_FUERA_DE_TRAMO,
  nivelDelNumero,
  nivelDelSitio,
  puntuar,
  SIN_NUMERO_PEDIDO,
  SITIO_CODIGO_POSTAL,
  SITIO_MUNICIPIO,
  SITIO_PROVINCIA,
} from './puntuacion.ts';
import { direccionDe, paraLaApi, sinRepetir, sinVia, unaVezCadaVia } from './resultado.ts';
import { esUnSitio, municipiosParecidos, type Sitio, sitiosQueSeLlaman } from './sitios.ts';

/** Una decisión con su puntuación (`puntuacion.ts`): de varias lecturas, gana la más baja. */
type Puntuada = Decision & { puntuacion: number };

const SIN_PUNTUACION = Number.POSITIVE_INFINITY;
const NINGUNA_PUNTUADA: Puntuada = { ...NINGUNA, puntuacion: SIN_PUNTUACION };
const SIN_BASE: Resultado = { estado: 'sin-base', resultados: [] };

/** Cuántos cortes de lo escrito se prueban, y cuántos al buscar parecidas. */
const CORTES_A_PROBAR = 32;
const CORTES_PARA_PARECIDAS = 12;
/** Las parecidas: hasta 6, con un parecido de 0,65 o más y a menos de 0,2 de la mejor. */
const PARECIDAS_COMO_MUCHO = 6;
const PARECIDO_MINIMO = 0.65;
const DISTANCIA_A_LA_MEJOR = 0.2;
/** Poblaciones escritas que se miran para las parecidas, y para el autocompletado. */
const SITIOS_PARA_PARECIDAS = 5;
const SITIOS_PARA_SUGERIR = 40;
/** Las vías de cuántos municipios se guardan para el autocompletado (se escribe letra a letra en el mismo sitio). */
const MUNICIPIOS_GUARDADOS = 16;
/** Sin sitio dado, una vía sin tramos toma los códigos de su municipio si son, como mucho, estos. */
const CODIGOS_DEL_MUNICIPIO_COMO_MUCHO = 3;
/** Letras mínimas de la calle: sin sitio, 3; con población o código postal, una basta («calle Pi 5», «N-240 2»). */
const LETRAS_MINIMAS_SIN_SITIO = 3;
const LETRAS_MINIMAS_CON_SITIO = 1;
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

/** Una vía que casa con una lectura, antes de mirar el número. */
type Acierto = {
  via: Via;
  sitio: Sitio;
  tramos: Tramo[];
  tipoBien: boolean;
  articuloBien: boolean;
  lectura: PartesDeCalle;
};
type AciertoConTramos = Acierto & { usados: Tramo[] };

/** Dónde buscar: un intervalo de códigos de vía y su sitio, o `null` si es la provincia o España entera. */
type Intervalo = { desde: number; hasta: number; sitio: Sitio | null };

/** El código postal escrito (si es de 5 cifras), y la provincia: la del código postal o la escrita. */
function codigoYProvincia(codigoEscrito: string | undefined, provinciaEscrita: string | undefined) {
  const escrito = codigoEscrito?.trim() ?? '';
  const codigoPostal = esCincoCifras(escrito) ? Number(escrito) : undefined;
  const textoDeProvincia = codigoPostal ? escrito.slice(0, 2) : codigoDeProvincia(provinciaEscrita ?? '');
  return { escrito, codigoPostal, provincia: textoDeProvincia ? Number(textoDeProvincia) : undefined };
}

/** ¿Está el portal en el tramo de su lado (impares o pares)? */
const enElTramo = (portal: number | undefined) => (tramo: Tramo) =>
  portal !== undefined &&
  tramo.paridad === (portal % 2 === 1 ? 1 : 2) &&
  tramo.desde <= portal &&
  portal <= tramo.hasta;

/** De dónde sale la base en cada momento: `null` si no hay. Si devuelve otra, la búsqueda se adapta (se ha reimportado). */
export type OrigenDeLaBase = () => Base | null;

export class Buscador {
  readonly #origen: OrigenDeLaBase;
  #ultimaBase: Base | null = null;
  /** Las vías de los últimos municipios pedidos en el autocompletado (de la base de ahora). */
  readonly #viasDeMunicipio = new Map<number, Candidata[]>();

  constructor(origen: OrigenDeLaBase) {
    this.#origen = origen;
  }

  /** La atribución de la base que hay, que pide la licencia del INE, o `null` si no hay base. */
  atribucion(): string | null {
    return this.#laBase()?.atribucion ?? null;
  }

  /** Busca una dirección ya separada en sus campos. */
  buscar(consulta: Consulta): Resultado {
    return paraLaApi(
      this.#buscarConCapital({
        ...consulta,
        calle: conLosSignosEnSuForma(consulta.calle),
        poblacion: consulta.poblacion === undefined ? undefined : conLosSignosEnSuForma(consulta.poblacion),
      }),
    );
  }

  /**
   * Busca lo escrito tal cual («calle del arenal 5 madrid»): se prueban los cortes posibles (qué es calle y qué es
   * sitio) y valen los que casan de verdad en el callejero. De todos, solo los del **mejor nivel**: si dos lecturas
   * igual de buenas dan cosas distintas, a elegir. Las pistas (los demás campos) valen si el texto no trae sitio.
   */
  buscarTexto(escrito: string, pistasEscritas: Pistas = {}): Resultado {
    const texto = conLosSignosEnSuForma(escrito);
    const pistas = {
      ...pistasEscritas,
      poblacion: pistasEscritas.poblacion === undefined ? undefined : conLosSignosEnSuForma(pistasEscritas.poblacion),
    };
    const base = this.#laBase();
    if (!base) return SIN_BASE;
    const esta = (resultado: Resultado) => resultado.estado === 'encontrada' || resultado.estado === 'elegir';
    // El orden no importa. Tal cual; si no está, el piso escrito delante, detrás del número; y el número delante de la
    // calle (o tras el sitio escrito delante), al final: «5 calle del arenal madrid», «madrid 5 calle del arenal». En
    // este último, sin buscar en toda España: el sitio movido no es parte del nombre de la calle.
    const intentos = [this.#buscarTalCual(base, texto, pistas, true)];
    const conLosPisos = conLosPisosDetrasDelNumero(texto);
    if (conLosPisos) intentos.push(this.#buscarTalCual(base, conLosPisos, pistas, true));
    const numero = conElNumeroAlFinal(conLosPisos ?? texto);
    if (numero && (!numero.antes || esUnSitio(base, numero.antes)))
      intentos.push(this.#buscarTalCual(base, numero.texto, pistas, false));
    // La primera lectura que la encuentra; si ninguna, la primera con parecidas; si no, lo de tal cual.
    return (
      intentos.find(esta) ??
      intentos.find((resultado) => resultado.estado === 'parecidas') ??
      (intentos[0] as Resultado)
    );
  }

  /** Lo escrito, en el orden en que está. */
  #buscarTalCual(base: Base, texto: string, pistas: Pistas, tambienEnEspana: boolean): Resultado {
    // Sin número ni código postal, si lo escrito es entero un sitio («Pozuelo», «Alcalá de Henares Madrid»), no es una calle.
    if (!/\d/.test(texto) && esUnSitio(base, texto)) return paraLaApi(NINGUNA);
    const cortes = cortesPosibles(texto, pistas).slice(0, CORTES_A_PROBAR);
    // Las lecturas forzadas (el sitio delante) no cuentan como sitio: en «Puerta del Sol, 1» no se ha escrito «Puerta» como pueblo.
    const sinSitio = cortes.every(
      (corte) => corte.penalizacion || (!corte.poblacion && !corte.provincia && !corte.codigoPostal),
    );
    let demasiadasEnEspana = false;
    if (tambienEnEspana && sinSitio) {
      const { resultado, demasiadas } = this.#buscarEnEspana(texto, cortes.length);
      if (resultado) return resultado;
      demasiadasEnEspana = demasiadas;
    }
    const mejor = this.#elMejorCorte(base, texto, pistas, cortes);
    // La calle existe, en demasiados sitios para elegir, y ninguna otra lectura la encuentra: que se escriba la población.
    return demasiadasEnEspana && mejor.estado === 'ninguna' ? { ...mejor, pista: 'falta-poblacion' } : mejor;
  }

  /**
   * Sin ningún sitio, «calle y número»: en toda España. Si hay de 1 a 8 con ese número en sus tramos, se pregunta
   * (nunca se rellena sola: no se ha dicho dónde). `null` si hay que seguir con las lecturas forzadas.
   */
  #buscarEnEspana(texto: string, cuantosCortes: number): { resultado: Resultado | null; demasiadas: boolean } {
    const enEspana = this.#buscarCalle({ calle: texto }, true);
    if (nivelDelNumero(enEspana.puntuacion) === NUMERO_EN_SU_TRAMO) {
      if (enEspana.estado === 'encontrada' || enEspana.estado === 'elegir')
        return { resultado: paraLaApi({ ...enEspana, estado: 'elegir' }), demasiadas: false };
      // Existe, pero en demasiados sitios para elegir: que se escriba la población (no «no la encuentro»).
      if (cuantosCortes === 0)
        return { resultado: { ...paraLaApi(NINGUNA), pista: 'falta-poblacion' }, demasiadas: true };
      return { resultado: null, demasiadas: true };
    }
    return { resultado: cuantosCortes === 0 ? paraLaApi(NINGUNA) : null, demasiadas: false };
  }

  #elMejorCorte(base: Base, texto: string, pistas: Pistas, cortes: Corte[]): Resultado {
    let mejor = SIN_PUNTUACION;
    let encontradas: Encontrada[] = [];
    let demasiadasConElNumero = false;
    for (const corte of cortes) {
      const puntuada = this.#buscarConCapital(corte);
      // Con el número exacto en demasiadas (más de 8): ninguna lectura con el número fuera de los tramos puede ganar.
      if (puntuada.estado === 'ninguna' && nivelDelNumero(puntuada.puntuacion) === NUMERO_EN_SU_TRAMO)
        demasiadasConElNumero = true;
      if (corte.penalizacion && !valeElSitioDelante(puntuada.puntuacion)) continue;
      if (puntuada.estado !== 'encontrada' && puntuada.estado !== 'elegir') continue;
      const puntuacion = puntuada.puntuacion + (corte.penalizacion ?? 0);
      if (puntuacion < mejor) {
        mejor = puntuacion;
        encontradas = [...puntuada.resultados];
      } else if (puntuacion === mejor) {
        encontradas.push(...puntuada.resultados);
      }
    }
    if (demasiadasConElNumero && nivelDelNumero(mejor) >= NUMERO_FUERA_DE_TRAMO) return paraLaApi(NINGUNA);
    if (encontradas.length === 0) {
      // Ninguna tal cual: las que se le parecen, para elegir.
      const parecidas = this.#parecidas(base, texto, pistas);
      return parecidas.length > 0 ? { estado: 'parecidas', resultados: parecidas } : paraLaApi(NINGUNA);
    }
    const decision = decidir(unaVezCadaVia(sinRepetir(encontradas)));
    // El mejor nivel es con el tipo de vía equivocado o en toda la provincia: se pregunta, no se rellena sola.
    const dudosa = conTipoEquivocado(mejor) || nivelDelSitio(mejor) === SITIO_PROVINCIA;
    return paraLaApi(dudosa && decision.estado === 'encontrada' ? { ...decision, estado: 'elegir' } : decision);
  }

  /**
   * «calle del arenal, 5 madrid»: «madrid» puede ser la provincia o la capital. Se lee como se lee en voz alta:
   * primero la capital (el municipio que se llama como la provincia); si ahí no está, la provincia entera.
   */
  #buscarConCapital(consulta: Consulta): Puntuada {
    const provincia = consulta.provincia?.trim();
    if (consulta.poblacion?.trim() || consulta.codigoPostal?.trim() || !provincia) return this.#buscarCalle(consulta);
    const enLaCapital = this.#buscarCalle({ ...consulta, poblacion: provincia });
    if (enLaCapital.estado === 'sin-base') return enLaCapital;
    // En la capital no está: la provincia entera.
    if (enLaCapital.estado !== 'encontrada' && enLaCapital.estado !== 'elegir') return this.#buscarCalle(consulta);
    // La capital vale si su número está en un tramo. Si no (el número fuera de sus tramos, o solo como lugar), compite
    // con la provincia entera: gana la mejor (aunque sean tantas que no se pueda elegir: nada); a la par, la capital.
    if (nivelDelNumero(enLaCapital.puntuacion) < NUMERO_FUERA_DE_TRAMO) return enLaCapital;
    const enLaProvincia = this.#buscarCalle(consulta);
    return enLaProvincia.puntuacion < enLaCapital.puntuacion ? enLaProvincia : enLaCapital;
  }

  /** Busca la calle de la consulta en su sitio (o en toda España, con `enEspana`), con todas sus lecturas. */
  #buscarCalle(consulta: Consulta, enEspana = false): Puntuada {
    const principal = separarCalle(consulta.calle);
    const lecturas = lecturasPosibles(principal);
    const sitioDado = Boolean(consulta.poblacion?.trim() || consulta.codigoPostal?.trim());
    const conClave = lecturas.todas
      .map((lectura) => ({ lectura, clave: claveDeCalle(lectura.nombre) }))
      .filter(({ clave }) => tieneLetrasSuficientes(clave, sitioDado));
    if (conClave.length === 0) return NINGUNA_PUNTUADA;
    const base = this.#laBase();
    if (!base) return { estado: 'sin-base', resultados: [], puntuacion: SIN_PUNTUACION };

    const { codigoPostal, provincia } = codigoYProvincia(consulta.codigoPostal, consulta.provincia);
    const poblacion = consulta.poblacion?.trim();
    if (!poblacion && provincia === undefined && !enEspana) return NINGUNA_PUNTUADA;
    const sitios = poblacion ? sitiosQueSeLlaman(base, poblacion, provincia) : null;
    if (sitios?.length === 0) return NINGUNA_PUNTUADA;

    const aciertos = this.#aciertos(base, conClave, intervalosDeBusqueda(sitios, provincia), codigoPostal);
    if (aciertos.length === 0)
      return this.#comoLugar(base, principal, sitios, provincia, codigoPostal) ?? NINGUNA_PUNTUADA;
    return elegirEntreLosAciertos(aciertos, principal, lecturas);
  }

  /** Las vías que casan con alguna lectura en los intervalos dados (cada vía, con la primera lectura que la encuentra). */
  #aciertos(
    base: Base,
    conClave: { lectura: PartesDeCalle; clave: string }[],
    intervalos: Intervalo[],
    codigoPostal: number | undefined,
  ): Acierto[] {
    const aciertos: Acierto[] = [];
    const vistas = new Set<number>();
    for (const { lectura, clave } of conClave) {
      const articulo = articuloDeCalle(lectura.nombre);
      for (const { desde, hasta, sitio } of intervalos) {
        for (const via of base.vias(clave, desde, hasta)) {
          if (vistas.has(via.id)) continue;
          vistas.add(via.id);
          const tramos = tramosDeLaVia(base, via.id, codigoPostal);
          if (tramos.length === 0) continue;
          aciertos.push({
            via,
            sitio: sitio ?? sitioDeLaProvincia(base, via.id, codigoPostal),
            tramos,
            // El tipo y el artículo escritos («Las Huertas») son preferencias, no filtros: si alguna vía casa con
            // ellos, se quedan esas; si no, todas.
            tipoBien: !lectura.clase || claseDelTipo(via.tipo) === lectura.clase,
            articuloBien: !articulo || articuloDeCalle(via.nombre) === articulo,
            lectura,
          });
        }
      }
    }
    return aciertos;
  }

  /**
   * Lo escrito como calle es un **lugar** del sitio: en las aldeas, la dirección es el lugar y el número, y en el
   * callejero esos tramos no tienen calle. El código postal sale de los tramos de sus unidades poblacionales: uno → se
   * rellena; varios → a elegir. Cuenta peor que cualquier calle (`LUGAR_COMO_CALLE`).
   */
  #comoLugar(
    base: Base,
    partes: PartesDeCalle,
    sitios: Sitio[] | null,
    provincia: number | undefined,
    codigoPostal: number | undefined,
  ): Puntuada | null {
    const clave = claveDeLugar(partes.nombre);
    if (clave.length < 3) return null;
    const permitidos = sitios ? new Set(sitios.map((sitio) => sitio.municipio)) : null;
    const enLaProvincia = (municipio: number) => provincia === undefined || Math.floor(municipio / 1000) === provincia;
    const encontradas: Encontrada[] = [];
    for (const lugar of base.lugares(clave)) {
      if (permitidos ? !permitidos.has(lugar.municipio) : !enLaProvincia(lugar.municipio)) continue;
      const codigos = base.codigosDelLugar(clave, lugar.municipio).filter((cp) => !codigoPostal || cp === codigoPostal);
      for (const cp of codigos) {
        encontradas.push({
          calle: escribirCalle({
            nombre: nombreBienEscrito(conTildesDe(partes.nombre, lugar.nombre)),
            numero: partes.numero?.toUpperCase(),
            sinNumero: partes.sinNumero,
            resto: partes.resto,
          }),
          codigoPostal: codigoPostalConCeros(cp),
          poblacion: base.nombres.get(lugar.municipio) ?? '',
          provincia: provinciaDelMunicipio(lugar.municipio),
        });
      }
    }
    if (encontradas.length === 0) return null;
    return { ...decidir(sinRepetir(encontradas)), puntuacion: LUGAR_COMO_CALLE };
  }

  /**
   * Las calles y los lugares del sitio escrito que más se parecen a la calle escrita (una errata: «arenla» ~ «arenal»,
   * o las palabras empiezan igual), con el código postal del número si está en un tramo (o el único de la vía).
   */
  #parecidas(base: Base, texto: string, pistas: Pistas): Direccion[] {
    const puntuadas = new Map<string, { direccion: Encontrada; parecido: number }>();
    const guardar = (clave: string, cuanto: number, direccion: () => Encontrada) => {
      const anterior = puntuadas.get(clave);
      if (anterior && anterior.parecido >= cuanto) return;
      puntuadas.set(clave, { direccion: direccion(), parecido: cuanto });
    };
    for (const corte of cortesPosibles(texto, pistas).slice(0, CORTES_PARA_PARECIDAS)) {
      const poblacion = corte.poblacion?.trim();
      if (!poblacion) continue;
      const codigo = corte.codigoPostal && esCincoCifras(corte.codigoPostal) ? corte.codigoPostal : '';
      const textoDeProvincia = codigo ? codigo.slice(0, 2) : codigoDeProvincia(corte.provincia ?? '');
      const provincia = textoDeProvincia ? Number(textoDeProvincia) : undefined;
      // La población tal cual o, si no existe, las que más se le parecen («pozuleo» → Pozuelo de Alarcón).
      let sitios = sitiosQueSeLlaman(base, poblacion, provincia).slice(0, SITIOS_PARA_PARECIDAS);
      // Con el sitio fuera de su sitio (delante, o entre la calle y el número), solo un municipio escrito entero: así el
      // orden no cambia lo que se ofrece, sin leer «Puerta del Sol 1» como la calle «Sol» en un pueblo «Puerta».
      if (corte.penalizacion) sitios = sitios.filter((sitio) => sitio.como === SITIO_MUNICIPIO);
      else if (sitios.length === 0) sitios = municipiosParecidos(base, poblacion, provincia);
      const partes = separarCalle(corte.calle);
      const buscada = claveDeCalle(partes.nombre);
      if (contarLetras(buscada) < 3) continue;
      for (const sitio of sitios) {
        for (const via of this.#viasDelMunicipio(base, sitio.municipio)) {
          const cuanto = parecido(buscada, via.clave);
          if (cuanto >= PARECIDO_MINIMO) guardar(`v${via.id}`, cuanto, () => viaParecida(base, via, sitio, partes));
        }
        for (const lugar of base.lugaresDelMunicipio(sitio.municipio)) {
          const cuanto = parecido(claveDeLugar(partes.nombre), lugar.clave);
          if (cuanto >= PARECIDO_MINIMO)
            guardar(`l${sitio.municipio}:${lugar.clave}`, cuanto, () => lugarParecido(base, lugar, sitio, partes));
        }
      }
    }
    const ordenadas = [...puntuadas.values()].sort((a, b) => b.parecido - a.parecido);
    // Solo las que se acercan a la mejor: con una errata en el pueblo, las del pueblo que se le parece sí; las de
    // otros que se le parecen menos, no.
    const suelo = Math.max(PARECIDO_MINIMO, (ordenadas[0]?.parecido ?? 0) - DISTANCIA_A_LA_MEJOR);
    return ordenadas
      .filter((p) => p.parecido >= suelo)
      .slice(0, PARECIDAS_COMO_MUCHO)
      .map(({ direccion }) => sinVia(direccion));
  }

  /**
   * El autocompletado mientras se escribe la calle (`autocompletado.ts`): en el sitio de los campos (población, código
   * postal o provincia), las vías que siguen valiendo con lo escrito, las `limite` primeras y cuántas son. Sin sitio y
   * con pocas letras no se sugiere (en toda España, «Calle M» son miles).
   */
  sugerir(consulta: ConsultaDeSugerencias, limite = 8): Sugerencias {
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
      if (provincia && Math.floor(municipio / 1000) !== Number(provincia)) continue;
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

  /** Las vías de un municipio, preparadas para comparar (se guardan las de los últimos). */
  #viasDelMunicipio(base: Base, municipio: number): Candidata[] {
    const guardadas = this.#viasDeMunicipio.get(municipio);
    if (guardadas) return guardadas;
    const desde = municipio * VIAS_POR_MUNICIPIO;
    const vias = base.todasLasVias(desde, desde + VIAS_POR_MUNICIPIO - 1).map(candidata);
    this.#viasDeMunicipio.set(municipio, vias);
    if (this.#viasDeMunicipio.size > MUNICIPIOS_GUARDADOS) {
      const masAntiguo = this.#viasDeMunicipio.keys().next().value;
      if (masAntiguo !== undefined) this.#viasDeMunicipio.delete(masAntiguo);
    }
    return vias;
  }

  /** La base de ahora; si es otra (se ha vuelto a importar), lo guardado de la anterior ya no vale. */
  #laBase(): Base | null {
    const base = this.#origen();
    if (base !== this.#ultimaBase) {
      this.#viasDeMunicipio.clear();
      this.#ultimaBase = base;
    }
    return base;
  }
}

/** ¿Tiene la clave letras suficientes? Con el sitio dado vale una letra o cifra («calle Pi 5», «N-240 2»). */
function tieneLetrasSuficientes(clave: string, sitioDado: boolean): boolean {
  return sitioDado
    ? contarLetrasYCifras(clave) >= LETRAS_MINIMAS_CON_SITIO
    : contarLetras(clave) >= LETRAS_MINIMAS_SIN_SITIO;
}

/** Una lectura con el sitio delante solo vale con un municipio por su nombre entero, y nunca como lugar. */
function valeElSitioDelante(puntuacion: number): boolean {
  return nivelDelSitio(puntuacion) === SITIO_MUNICIPIO && puntuacion < LUGAR_COMO_CALLE;
}

/** Los intervalos de códigos de vía donde buscar: cada sitio; sin sitios, la provincia; sin provincia, España. */
function intervalosDeBusqueda(sitios: Sitio[] | null, provincia: number | undefined): Intervalo[] {
  if (sitios)
    return sitios.map((sitio) => ({
      desde: sitio.municipio * VIAS_POR_MUNICIPIO,
      hasta: sitio.municipio * VIAS_POR_MUNICIPIO + VIAS_POR_MUNICIPIO - 1,
      sitio,
    }));
  if (provincia === undefined) return [{ desde: 0, hasta: Number.MAX_SAFE_INTEGER, sitio: null }];
  const desde = provincia * VIAS_POR_PROVINCIA;
  return [{ desde, hasta: desde + VIAS_POR_PROVINCIA - 1, sitio: null }];
}

/**
 * Los tramos de una vía, solo los del código postal escrito. Sin tramos (el 16 % de las vías), los códigos postales
 * de su municipio si son 1 a 3 (uno: se sabe; dos o tres: a elegir), sin número que casar.
 */
function tramosDeLaVia(base: Base, via: number, codigoPostal: number | undefined): Tramo[] {
  let tramos = base.tramos(via);
  if (tramos.length === 0) {
    const codigos = base.codigosDelMunicipio(municipioDeLaVia(via));
    if (codigos.length <= CODIGOS_DEL_MUNICIPIO_COMO_MUCHO)
      tramos = codigos.map((cp) => ({ paridad: -1, desde: 0, hasta: -1, cp }));
  }
  return codigoPostal ? tramos.filter((tramo) => tramo.cp === codigoPostal) : tramos;
}

/** El sitio de una vía encontrada buscando sin población: en la provincia, o acotado por el código postal escrito. */
function sitioDeLaProvincia(base: Base, via: number, codigoPostal: number | undefined): Sitio {
  const municipio = municipioDeLaVia(via);
  const como = codigoPostal ? SITIO_CODIGO_POSTAL : SITIO_PROVINCIA;
  return { municipio, nombre: base.nombres.get(municipio) ?? '', como };
}

/**
 * De todos los aciertos, los mejores, por este orden: el número (los que lo tienen en un tramo de su lado; si
 * ninguno, los que lo llevan en el nombre; si no, todos, con el número fuera de tramo), la lectura más concreta, el
 * tipo escrito y el artículo escrito.
 */
function elegirEntreLosAciertos(aciertos: Acierto[], principal: PartesDeCalle, lecturas: Lecturas): Puntuada {
  let { usados, nivelDelNumeroLeido } = porElNumero(aciertos, principal);
  // La más concreta gana: si casa «Sector 57», nº 3, no vale «Sector», nº 57.
  if (usados.some((a) => lecturas.conElNumeroEnElNombre.has(a.lectura)))
    usados = usados.filter((a) => lecturas.conElNumeroEnElNombre.has(a.lectura));
  // El tipo escrito ordena: si alguna es de ese tipo, esas.
  const conSuTipo = usados.some((a) => a.tipoBien);
  if (conSuTipo) usados = usados.filter((a) => a.tipoBien);
  usados = porElArticulo(usados);
  const nivelDelSitioLeido = Math.min(...usados.map((a) => a.sitio.como));
  const encontradas = sinRepetir(
    usados.flatMap(({ via, sitio, usados: tramos, tipoBien, lectura }) =>
      tramos.map((tramo) => direccionDe(via, sitio, lectura, tramo.cp, tipoBien)),
    ),
  );
  const decision = decidir(encontradas);
  // No se rellena sola, se pregunta, si el tipo escrito no casaba («Plaza del Arenal» y solo hay «Calle del
  // Arenal») o si solo se ha encontrado buscando en toda la provincia.
  const dudosa = !conSuTipo || nivelDelSitioLeido === SITIO_PROVINCIA;
  const estado = dudosa && decision.estado === 'encontrada' ? 'elegir' : decision.estado;
  return { ...decision, estado, puntuacion: puntuar(nivelDelNumeroLeido, nivelDelSitioLeido, !conSuTipo) };
}

/**
 * El número: los aciertos que lo tienen en un tramo de su lado (impares o pares), con el portal de su lectura (en
 * «Iglesia 4 1», la lectura «Iglesia 4» tiene el portal 1). Si ninguno, los que lo llevan en el nombre, como sin
 * número; si tampoco, todos, con el número fuera de tramo. Sin número o «s/n», todos.
 */
function porElNumero(
  aciertos: Acierto[],
  principal: PartesDeCalle,
): { usados: AciertoConTramos[]; nivelDelNumeroLeido: number } {
  const todos = aciertos.map((a) => ({ ...a, usados: a.tramos }));
  if (principal.portal === undefined) return { usados: todos, nivelDelNumeroLeido: SIN_NUMERO_PEDIDO };
  const enSuTramo = aciertos
    .map((a) => ({ ...a, usados: a.tramos.filter(enElTramo(a.lectura.portal)) }))
    .filter((a) => a.usados.length > 0);
  if (enSuTramo.length > 0) return { usados: enSuTramo, nivelDelNumeroLeido: NUMERO_EN_SU_TRAMO };
  const conElNumeroEnElNombre = todos.filter((a) => a.lectura.portal === undefined);
  if (conElNumeroEnElNombre.length > 0)
    return { usados: conElNumeroEnElNombre, nivelDelNumeroLeido: SIN_NUMERO_PEDIDO };
  return { usados: todos, nivelDelNumeroLeido: NUMERO_FUERA_DE_TRAMO };
}

/** El artículo escrito distingue dentro de un mismo municipio («Las Huertas» y «Huertas»); entre pueblos, no. */
function porElArticulo(aciertos: AciertoConTramos[]): AciertoConTramos[] {
  const conSuArticulo = new Set(aciertos.filter((a) => a.articuloBien).map((a) => municipioDeLaVia(a.via.id)));
  return aciertos.filter((a) => a.articuloBien || !conSuArticulo.has(municipioDeLaVia(a.via.id)));
}

/** Una vía parecida a la escrita, con el código postal del número si está en un tramo (o el único de la vía). */
function viaParecida(base: Base, via: Candidata, sitio: Sitio, partes: PartesDeCalle): Encontrada {
  const tramos = base.tramos(via.id);
  const delNumero = partes.portal === undefined ? [] : tramos.filter(enElTramo(partes.portal));
  const codigos = [...new Set((delNumero.length > 0 ? delNumero : tramos).map((tramo) => tramo.cp))];
  const cp = codigos.length === 1 ? (codigos[0] ?? 0) : 0;
  const conElNombreOficial = { ...partes, nombre: nombreOficialHablado(via.nombre) };
  const direccion = direccionDe(
    { id: via.id, tipo: via.tipo, nombre: via.nombre },
    sitio,
    conElNombreOficial,
    cp,
    false,
  );
  return { ...direccion, codigoPostal: cp ? direccion.codigoPostal : null };
}

/** Un lugar parecido al escrito, con su código postal si tiene uno. */
function lugarParecido(
  base: Base,
  lugar: { clave: string; nombre: string },
  sitio: Sitio,
  partes: PartesDeCalle,
): Encontrada {
  const codigos = base.codigosDelLugar(lugar.clave, sitio.municipio);
  const [unico] = codigos;
  return {
    calle: escribirCalle({ nombre: lugar.nombre, numero: partes.numero?.toUpperCase(), resto: partes.resto }),
    codigoPostal: codigos.length === 1 && unico ? codigoPostalConCeros(unico) : null,
    poblacion: sitio.nombre,
    provincia: provinciaDelMunicipio(sitio.municipio),
  };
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
