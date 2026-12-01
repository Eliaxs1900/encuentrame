/**
 * El formato de los ficheros del Callejero del Censo Electoral del INE (diseño de registro «Dis_nuevo.xlsx», desde
 * julio de 2025): texto de ancho fijo en ISO-8859-1. Cada campo, por sus posiciones (contando desde 0).
 */

const campo = (linea: string, desde: number, hasta: number): string => linea.slice(desde, hasta);

/** La provincia de cualquier línea: sus dos primeras cifras. */
export const provinciaDeLaLinea = (linea: string): string => linea.slice(0, 2);

/** La unidad poblacional `0000000` es la del municipio entero; las demás, entidades y núcleos. */
const UNIDAD_DEL_MUNICIPIO = '0000000';

/** Una línea de UP (unidades poblacionales). */
export type UnidadPoblacional = {
  municipio: number;
  /** Provincia, municipio y unidad (CUN): las 12 cifras que la identifican. */
  codigo: string;
  esElMunicipio: boolean;
  /** El nombre del municipio (NMUN50) o, si falta, el corto. */
  nombreDelMunicipio: string;
  /** La entidad singular (NENTSI50) y el núcleo (NNUCLE50), tal cual. */
  entidad: string;
  nucleo: string;
};

export function leerUnidadPoblacional(linea: string): UnidadPoblacional {
  return {
    municipio: Number(campo(linea, 0, 5)),
    codigo: campo(linea, 0, 12),
    esElMunicipio: campo(linea, 5, 12) === UNIDAD_DEL_MUNICIPIO,
    nombreDelMunicipio: campo(linea, 94, 144).trim() || campo(linea, 24, 94).trim(),
    entidad: campo(linea, 384, 434).trim(),
    nucleo: campo(linea, 529, 579).trim(),
  };
}

/** Una línea de VIAS. */
export type ViaDelINE = { id: number; codigoDelTipo: string; nombre: string };

export function leerVia(linea: string): ViaDelINE {
  return {
    id: Number(campo(linea, 0, 10)),
    codigoDelTipo: campo(linea, 52, 57).trim(),
    nombre: campo(linea, 57, 107),
  };
}

/** Una línea de TRAM (tramos de numeración). */
export type TramoDelINE = {
  municipio: number;
  /** La vía: municipio × 100000 + vía del INE (CVIA). */
  via: number;
  /** Su unidad poblacional (provincia, municipio y CUN), para dar el código postal a sus lugares. */
  unidad: string;
  cp: number;
  /** Impares (1), pares (2) o sin número (0). */
  paridad: number;
  desde: number;
  hasta: number;
};

export function leerTramo(linea: string): TramoDelINE {
  const municipio = Number(campo(linea, 0, 5));
  return {
    municipio,
    via: municipio * 100_000 + Number(campo(linea, 20, 25)),
    unidad: campo(linea, 0, 5) + campo(linea, 13, 20),
    cp: Number(campo(linea, 42, 47)),
    paridad: Number(linea[47]),
    desde: Number(campo(linea, 48, 52)),
    hasta: Number(campo(linea, 53, 57)),
  };
}

/**
 * Lee los tipos de vía del INE (TiposVia.csv: `TIPO_VIA;SINONIMO;DESCRIPCION;…`), para `importarZip`.
 *
 * @param csv - El fichero ya leído (viene en latin1).
 * @returns Cada código con su nombre: «AVDA» → «AVENIDA».
 */
export function leerTiposDeVia(csv: string): Map<string, string> {
  const tipos = new Map<string, string>();
  for (const linea of csv.split(/\r?\n/).slice(1)) {
    const [codigo, , descripcion] = linea.split(';');
    if (codigo && descripcion && !tipos.has(codigo.trim())) tipos.set(codigo.trim(), descripcion.trim());
  }
  return tipos;
}
