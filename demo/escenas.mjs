/**
 * Las escenas de los GIFs del README. Cada una es la dirección que se quiere encontrar (arriba, desde el principio) y
 * cómo la escribe una persona, con sus gestos: escribir, equivocarse, pararse, borrar, corregir, pegar y elegir.
 *
 * Los pasos:
 * - `['escribe', texto]`: letra a letra, a ritmo de persona;
 * - `['borra', n]`: n letras con la tecla de borrar;
 * - `['pega', texto]`: todo de golpe, como al pegar;
 * - `['espera', ms]`: se para a mirar (el cursor parpadea);
 * - `['marca', i]`: baja (o sube) con las flechas hasta la opción i de la lista que se ve (mientras se escribe, primero
 *   las direcciones enteras y luego las calles);
 * - `['elige', i]`: elige la marcada (↩): pasa al campo y se rellenan los demás;
 * - `['busca']`: ↩ sin nada marcado: busca la dirección entera.
 *
 * Lo que responde cada momento lo calcula la librería de verdad (`herramientas/hacer-gifs.mjs`), como en la demo:
 * mientras se escribe, las calles que siguen valiendo y, al pararse, la dirección entera si ya se encuentra; con ↩, la
 * dirección entera. Aquí solo está lo que se teclea.
 */
export const ESCENAS = [
  {
    // Se equivoca en la calle (no queda ninguna) y en la población (salen las parecidas); corrige, la dirección sale
    // encima de las calles, la elige (se rellenan los campos), escribe el número y la busca.
    nombre: 'escribir-con-erratas',
    objetivo: { calle: 'C/ del Arenal, 5, 2ºB', sitio: '28013 Madrid (Madrid)' },
    pasos: [
      ['espera', 1000],
      ['escribe', 'c/ del arneal'],
      ['espera', 1600],
      ['borra', 4],
      ['escribe', 'enal madird'],
      ['espera', 1400],
      ['borra', 3],
      ['escribe', 'rid'],
      ['espera', 1200],
      ['marca', 0],
      ['espera', 400],
      ['elige', 0],
      ['espera', 1000],
      ['escribe', '5, 2ºB'],
      ['espera', 500],
      ['busca'],
      ['espera', 3500],
    ],
  },
  {
    // En Madrid hay calle Mayor y plaza Mayor, las dos con un 3: no se rellena sola, se pregunta.
    nombre: 'elegir-entre-varias',
    objetivo: { calle: 'Plaza Mayor, 3', sitio: '28012 Madrid (Madrid)' },
    pasos: [
      ['espera', 1000],
      ['escribe', 'mayor 3 madrid'],
      ['espera', 1000],
      ['busca'],
      ['espera', 1400],
      ['marca', 0],
      ['marca', 1],
      ['espera', 500],
      ['marca', 0],
      ['espera', 400],
      ['elige', 0],
      ['espera', 3500],
    ],
  },
  {
    // Se pega la calle: hay muchas así en España. Con la población salen dos posibles (la avenida tiene dos códigos
    // postales); al elegir la buena se rellena todo y queda escribir el número.
    nombre: 'pegar-y-completar',
    objetivo: { calle: 'Avinguda de Madrid, 3', sitio: '08028 Barcelona (Barcelona)' },
    pasos: [
      ['espera', 1000],
      ['pega', 'Avinguda de Madrid'],
      ['espera', 1400],
      ['escribe', ', barcelona'],
      ['espera', 1200],
      ['marca', 0],
      ['marca', 1],
      ['espera', 400],
      ['elige', 1],
      ['espera', 800],
      ['escribe', '3'],
      ['espera', 500],
      ['busca'],
      ['espera', 3500],
    ],
  },
];
