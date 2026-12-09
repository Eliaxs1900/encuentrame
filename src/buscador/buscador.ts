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
import { type Candidata, candidata, nombreOficialHablado } from '../autocompletado.ts';
import { type PartesDeCalle, separarCalle } from '../calle.ts';
import { claseDelTipo } from '../diccionario-tipos.ts';
import { municipioDeLaVia, VIAS_POR_MUNICIPIO, VIAS_POR_PROVINCIA } from '../esquema.ts';
import {
  articuloDeCalle,
  claveDeCalle,
  claveDeLugar,
  conTildesDe,
  escribirCalle,
  nombreBienEscrito,
} from '../nombres.ts';
import { codigoDeProvincia, numeroDeProvincia, provinciaDelMunicipio } from '../provincias.ts';
import {
  codigoPostalConCeros,
  conLosSignosEnSuForma,
  contarLetras,
  contarLetrasYCifras,
  esCincoCifras,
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
  MAXIMO_PARA_ELEGIR,
  NINGUNA,
  NUMERO_EN_SU_TRAMO,
  NUMERO_FUERA_DE_TRAMO,
  nivelDelNumero,
  nivelDelSitio,
  puntuar,
  SIN_NUMERO_PEDIDO,
  SITIO_MUNICIPIO,
  SITIO_PROVINCIA,
} from './puntuacion.ts';
import { direccionDe, paraLaApi, sinRepetir, sinVia, unaVezCadaVia } from './resultado.ts';
import {
  codigoYProvincia,
  esUnSitio,
  municipiosParecidos,
  type Sitio,
  sitioDeLaProvincia,
  sitiosQueSeLlaman,
} from './sitios.ts';
import { Sugeridor } from './sugerencias.ts';

/**
 * Una decisión con su puntuación (`puntuacion.ts`): de varias lecturas, gana la más baja. `enUnHueco`: el número no
 * está en ningún tramo, pero cae entre el primero y el último de su lado (un portal sin vecinos, que el censo no trae).
 */
type Puntuada = Decision & { puntuacion: number; enUnHueco?: boolean };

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
/** Poblaciones escritas que se miran para las parecidas. */
const SITIOS_PARA_PARECIDAS = 5;
/** Las vías de cuántos municipios se guardan para el autocompletado (se escribe letra a letra en el mismo sitio). */
const MUNICIPIOS_GUARDADOS = 16;
/** Sin sitio dado, una vía sin tramos toma los códigos de su municipio si son, como mucho, estos. */
const CODIGOS_DEL_MUNICIPIO_COMO_MUCHO = 3;
/** Letras mínimas de la calle: sin sitio, 3; con población o código postal, una basta («calle Pi 5», «N-240 2»). */
const LETRAS_MINIMAS_SIN_SITIO = 3;
const LETRAS_MINIMAS_CON_SITIO = 1;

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

/** ¿Está el portal en el tramo de su lado (impares o pares)? */
const enElTramo = (portal: number | undefined) => (tramo: Tramo) =>
  portal !== undefined &&
  tramo.paridad === (portal % 2 === 1 ? 1 : 2) &&
  tramo.desde <= portal &&
  portal <= tramo.hasta;

/** ¿Cae el portal entre el primer tramo y el último de su lado, aunque no esté en ninguno? */
function entreSusTramos(tramos: Tramo[], portal: number | undefined): boolean {
  if (portal === undefined) return false;
  const suLado = tramos.filter((tramo) => tramo.paridad === (portal % 2 === 1 ? 1 : 2));
  return suLado.some((tramo) => tramo.hasta < portal) && suLado.some((tramo) => portal < tramo.desde);
}

/** De dónde sale la base en cada momento: `null` si no hay. Si devuelve otra, la búsqueda se adapta (se ha reimportado). */
export type OrigenDeLaBase = () => Base | null;

export class Buscador {
  readonly #origen: OrigenDeLaBase;
  #ultimaBase: Base | null = null;
  /** Las vías de los últimos municipios pedidos (de la base de ahora), para las parecidas y el autocompletado. */
  readonly #viasDeMunicipio = new Map<number, Candidata[]>();
  readonly #sugeridor: Sugeridor;

  constructor(origen: OrigenDeLaBase) {
    this.#origen = origen;
    this.#sugeridor = new Sugeridor(
      () => this.#laBase(),
      (base, municipio) => this.#viasDelMunicipio(base, municipio),
    );
  }

  /**
   * La cita que pide la licencia del INE, con la fecha de la base que hay.
   *
   * @returns «INE, Callejero del Censo Electoral (julio de 2026)», o `null` si no hay base.
   */
  atribucion(): string | null {
    return this.#laBase()?.atribucion ?? null;
  }

  /**
   * Busca una dirección ya separada en sus campos.
   *
   * @param consulta - La calle con su número y su piso, y la población, el código postal o la provincia que haya.
   * @returns El estado (`encontrada`, `elegir`, `parecidas`, `ninguna` o `sin-base`) y las direcciones.
   */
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
   *
   * @param escrito - La dirección como se haya escrito, en cualquier orden y con erratas.
   * @param pistasEscritas - Lo que haya en los demás campos del formulario: código postal, población, provincia.
   * @returns El estado (`encontrada`, `elegir`, `parecidas`, `ninguna` o `sin-base`), las direcciones y, si la calle
   *   está en demasiados sitios, `pista: 'falta-poblacion'`.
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
    // Si lo de detrás del número ya es un sitio entero, estaba en su orden: «Ronda 69 Almería» no es la calle Almería.
    // También con el código postal escrito: no basta para descartar la lectura mala, porque el pueblo es el mismo
    // («Alameda, 17 - 32570 Maside» no es una calle «Maside» de Maside, sino la calle Alameda).
    const numero = conElNumeroAlFinal(conLosPisos ?? texto);
    if (numero && (!numero.antes || esUnSitio(base, numero.antes)) && !esUnSitio(base, numero.despues))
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
      // Con el sitio en medio, si lo de delante también es un sitio, la lectura es la del sitio delante: «Alcúdia
      // Torrent 9» es la calle Torrent de Alcúdia, no la calle Alcúdia de Torrent.
      if (corte.sitioEnMedio && esUnSitio(base, calleSinElNumero(corte.calle))) continue;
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
    if (enLaProvincia.puntuacion >= enLaCapital.puntuacion) return enLaCapital;
    if (!enLaCapital.enUnHueco || (enLaProvincia.estado !== 'encontrada' && enLaProvincia.estado !== 'elegir'))
      return enLaProvincia;
    // Gana la provincia, pero el número de la capital cae en un hueco entre sus tramos: el censo no trae los portales
    // sin vecinos (el 28 de la Gran Vía de Madrid). Puede ser la capital o un pueblo: se pregunta, con la capital.
    const resultados = sinRepetir([...enLaCapital.resultados, ...enLaProvincia.resultados]);
    if (resultados.length > MAXIMO_PARA_ELEGIR) return enLaProvincia;
    return { ...enLaProvincia, estado: 'elegir', resultados };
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
    const enLaProvincia = (municipio: number) => provincia === undefined || numeroDeProvincia(municipio) === provincia;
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
      // Con el sitio entre la calle y el número, solo si se ha escrito el tipo de vía («calle del arnal madrid 5»):
      // «Federico Garcia Lorca 20» no son las parecidas de una calle «Federico Garcia» en Lorca.
      if (!poblacion || (corte.sitioEnMedio && !separarCalle(corte.calle).tipo)) continue;
      const codigo = corte.codigoPostal && esCincoCifras(corte.codigoPostal) ? corte.codigoPostal : '';
      const textoDeProvincia = codigo ? codigo.slice(0, 2) : codigoDeProvincia(corte.provincia ?? '');
      const provincia = textoDeProvincia ? Number(textoDeProvincia) : undefined;
      // La población tal cual o, si no existe, las que más se le parecen («pozuleo» → Pozuelo de Alarcón).
      let sitios = sitiosQueSeLlaman(base, poblacion, provincia).slice(0, SITIOS_PARA_PARECIDAS);
      // Con el sitio delante, solo un municipio escrito entero: así el orden no cambia lo que se ofrece, sin leer
      // «Puerta del Sol 1» como la calle «Sol» en un pueblo «Puerta».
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
   * El autocompletado mientras se escribe la calle (`sugerencias.ts`): en el sitio de los campos (población, código
   * postal o provincia), las vías que siguen valiendo con lo escrito, las `limite` primeras y cuántas son. Sin sitio y
   * con pocas letras no se sugiere (en toda España, «Calle M» son miles).
   *
   * @param consulta - Lo escrito hasta ahora, y la población, el código postal o la provincia que haya.
   * @param limite - Cuántas como mucho (un límite negativo es 0).
   * @returns `ok`, `falta-sitio` (pocas letras y sin sitio) o `sin-base`, cuántas valen y las primeras.
   */
  sugerir(consulta: ConsultaDeSugerencias, limite = 8): Sugerencias {
    return this.#sugeridor.sugerir(consulta, limite);
  }

  /**
   * Las vías de un municipio, preparadas para comparar. Se guardan las de los últimos municipios pedidos: el `Map`
   * guarda el orden, el que se vuelve a pedir pasa al final y, si sobran, sale el que lleva más tiempo sin pedirse.
   */
  #viasDelMunicipio(base: Base, municipio: number): Candidata[] {
    const guardadas = this.#viasDeMunicipio.get(municipio);
    if (guardadas) {
      this.#viasDeMunicipio.delete(municipio);
      this.#viasDeMunicipio.set(municipio, guardadas);
      return guardadas;
    }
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

/** La calle de un corte sin su número ni lo de detrás: «calle del arenal 5, 2ºB» → «calle del arenal». */
function calleSinElNumero(calle: string): string {
  const { tipo, nombre } = separarCalle(calle);
  return [tipo, nombre].filter(Boolean).join(' ');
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
  const enUnHueco =
    nivelDelNumeroLeido === NUMERO_FUERA_DE_TRAMO && usados.some((a) => entreSusTramos(a.tramos, a.lectura.portal));
  return { ...decision, estado, puntuacion: puntuar(nivelDelNumeroLeido, nivelDelSitioLeido, !conSuTipo), enUnHueco };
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
