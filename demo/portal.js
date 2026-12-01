// El número de portal ya escrito, para no perderlo al elegir la calle de la lista. Lo usan la demo interactiva y los
// GIFs (herramientas/hacer-gifs.mjs).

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
