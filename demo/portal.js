// El número de portal: el ya escrito, para no perderlo al elegir la calle de la lista, y si una dirección lo lleva. Lo
// usan la demo interactiva y los GIFs (herramientas/hacer-gifs.mjs).

/**
 * El primer número suelto que no es del nombre de la calle elegida («8 de Marzo») ni un código postal, con su letra o
 * «bis» si la lleva; o «s/n».
 */
export function numeroEscrito(escrito, calle) {
  const delNombre = new Set(calle.match(/\d+/g) ?? []);
  for (const [, cifras = '', extra] of escrito.matchAll(/(?<![\p{L}\d])(\d{1,4})(?:\s?(bis|\p{L}))?(?![\p{L}\d])/giu)) {
    if (delNombre.has(cifras)) continue;
    return extra ? `${cifras}${extra.length > 1 ? ` ${extra.toLowerCase()}` : extra.toUpperCase()}` : cifras;
  }
  return /(?<!\p{L})s\/n(?!\p{L})/iu.test(escrito) ? 's/n' : undefined;
}

/** ¿Lleva número la dirección? («C/ del Arenal, 5» sí; «C/ del Arenal», no: el número va detrás de la coma). */
export const conNumero = (calle) => /,\s*(\d|s\/n)/i.test(calle);
