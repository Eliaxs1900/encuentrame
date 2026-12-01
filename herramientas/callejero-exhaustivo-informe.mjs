#!/usr/bin/env node
// Informe de la prueba exhaustiva: node herramientas/callejero-exhaustivo-informe.mjs <dir de salida> → <dir>/informe.md
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VEREDICTOS_UTILES } from './comun.mjs';

const carpeta = process.argv[2];
if (!carpeta) {
  console.error('Uso: node herramientas/callejero-exhaustivo-informe.mjs <dir de salida>');
  process.exit(2);
}
const total = JSON.parse(readFileSync(join(carpeta, 'resumen.json'), 'utf8'));
const ORDEN = [
  'OK',
  'ENCONTRADA_CON_AMBIGUEDAD',
  'ELEGIR_INNECESARIO',
  'PARECIDAS_CON_LA_BUENA',
  'NINGUNA',
  'PARECIDAS_SIN_LA_BUENA',
  'ELEGIR_SIN_LA_BUENA',
  'FALSO_POSITIVO',
  'ERROR',
];
const CORTOS = {
  OK: 'nº OK',
  ENCONTRADA_CON_AMBIGUEDAD: 'encontrada ambig.',
  ELEGIR_INNECESARIO: 'elegir innec.',
  PARECIDAS_CON_LA_BUENA: 'parecidas+buena',
  NINGUNA: 'ninguna',
  PARECIDAS_SIN_LA_BUENA: 'parecidas−buena',
  ELEGIR_SIN_LA_BUENA: 'elegir−buena',
  FALSO_POSITIVO: 'falso positivo',
  ERROR: 'error',
};
const cifra = (x) => x.toLocaleString('es-ES');
const porcentaje = (a, b) => (b ? `${((100 * a) / b).toFixed(2).replace('.', ',')} %` : '—');
const suma = (fila) => Object.values(fila).reduce((a, b) => a + b, 0);
const utiles = (fila) => Object.entries(fila).reduce((a, [v, n]) => a + (VEREDICTOS_UTILES.has(v) ? n : 0), 0);
const columnas = ORDEN.filter((v) => total.veredictos[v]);
const aciertoDe = (fila) => (fila.OK ?? 0) / suma(fila);

function tabla(
  titulo,
  filas,
  { minimo = 0, orden = 'nombre', limite = Number.POSITIVE_INFINITY, etiqueta = 'Grupo' } = {},
) {
  const lista = Object.entries(filas).filter(([, fila]) => suma(fila) >= minimo);
  if (orden === 'acierto') lista.sort((a, b) => aciertoDe(a[1]) - aciertoDe(b[1]) || suma(b[1]) - suma(a[1]));
  else lista.sort((a, b) => a[0].localeCompare(b[0]));
  const vistas = lista.slice(0, limite);
  const lineas = [
    `\n### ${titulo}\n`,
    `| ${etiqueta} | Búsquedas | OK | Útil | ${columnas.map((c) => CORTOS[c]).join(' | ')} |`,
    `|---|---:|---:|---:|${columnas.map(() => '---:').join('|')}|`,
  ];
  for (const [clave, fila] of vistas)
    lineas.push(
      `| ${clave} | ${cifra(suma(fila))} | ${porcentaje(fila.OK ?? 0, suma(fila))} | ${porcentaje(utiles(fila), suma(fila))} | ${columnas.map((c) => cifra(fila[c] ?? 0)).join(' | ')} |`,
    );
  if (lista.length > vistas.length) lineas.push(`\n(${lista.length - vistas.length} filas más en resumen.json)`);
  return lineas.join('\n');
}

// Patrones de los fallos (lo que no es útil), sacados de fallos.jsonl.
const sinNumeroNiSitio = (texto) => texto.replace(/ \d+, [^,]+$/, '').replace(/, [^,]+$/, '');
const PATRONES = {
  'código de carretera en el nombre (M-30, N-II…)': (texto) =>
    /\b[A-Z]{1,4}-?[0-9IVX]{1,4}\b/.test(texto) && /\b[A-Z]{1,4}-[0-9IVX]/.test(texto),
  'número dentro del nombre': (texto) => /\d/.test(texto.replace(/ \d+, [^,]+$/, '')),
  'paréntesis o guion en el nombre': (texto) => /[()]|\s-|-\s/.test(texto),
  'nombre de una sola palabra': (texto) => sinNumeroNiSitio(texto).split(/\s+/).length <= 2,
};
const porPatron = {};
const lineasDeFallos = readFileSync(join(carpeta, 'fallos.jsonl'), 'utf8').split('\n').filter(Boolean);
for (const linea of lineasDeFallos) {
  const fallo = JSON.parse(linea);
  if (VEREDICTOS_UTILES.has(fallo.veredicto)) continue;
  const patron = Object.entries(PATRONES).find(([, casa]) => casa(fallo.texto))?.[0] ?? 'otros';
  porPatron[patron] = (porPatron[patron] ?? 0) + 1;
}

const busquedas = total.busquedas;
const ok = total.veredictos.OK ?? 0;
const md = [];
md.push('# Prueba exhaustiva del diccionario de tipos de vía\n');
md.push(
  'Cada vía del callejero (INE) escrita con **cada forma de su tipo** que trae `CLASES_TIPO_VIA` ' +
    '(`src/tipos-via.ts`): «`<forma> <nombre> <número>, <municipio>`», con un número real de uno de sus ' +
    'tramos (sin número si la vía no tiene numeración) y el municipio con su primer nombre. Lo esperado sale de la ' +
    'base, no del código que se prueba; los veredictos son los de `herramientas/comun.mjs`. Una forma vale para ' +
    'cualquier vía cuyo tipo esté en una de sus clases.\n',
);
md.push(
  `- Vías en la base: **${cifra(total.vias)}**; probadas: **${cifra(total.vias - total.sinTramos - total.descartadas)}**.`,
);
md.push(
  `- Sin tramos (sin CP que comprobar, no se prueban): ${cifra(total.sinTramos)}; descartadas porque el nombre escrito no conserva la clave: ${cifra(total.descartadas)}.`,
);
md.push(
  `- Vías con un tipo que no está en el diccionario (se escriben con su propio tipo): ${cifra(total.fueraDelDiccionario)}.`,
);
md.push(
  `- Búsquedas: **${cifra(busquedas)}** en ${(total.segundos / 60).toFixed(1).replace('.', ',')} min (${total.hilos ?? '?'} hilos, escritura «${total.estilo ?? 'tal-cual'}»).`,
);
md.push(
  `- **OK: ${porcentaje(ok, busquedas)}** · útil (OK, encontrada con ambigüedad, elegir innecesario o parecidas con la buena): **${porcentaje(utiles(total.veredictos), busquedas)}** · falsos positivos: **${cifra(total.veredictos.FALSO_POSITIVO ?? 0)}**.\n`,
);
md.push('## Veredictos\n');
md.push('| Veredicto | Búsquedas | % |\n|---|---:|---:|');
for (const v of columnas)
  md.push(`| ${v} | ${cifra(total.veredictos[v])} | ${porcentaje(total.veredictos[v], busquedas)} |`);
md.push('\n## Fallos (lo que no es útil) por patrón del nombre\n');
md.push('| Patrón | Búsquedas |\n|---|---:|');
for (const [patron, n] of Object.entries(porPatron).sort((a, b) => b[1] - a[1])) md.push(`| ${patron} | ${cifra(n)} |`);
md.push('\n## Por grupos');
md.push(tabla('Por rasgo', total.porRasgo, { etiqueta: 'Rasgo' }));
md.push(
  tabla('Formas del diccionario con peor OK (≥ 200 búsquedas)', total.porForma, {
    minimo: 200,
    orden: 'acierto',
    limite: 60,
    etiqueta: 'Clase|forma',
  }),
);
md.push(
  tabla('Tipos de la base con peor OK (≥ 200 búsquedas)', total.porTipo, {
    minimo: 200,
    orden: 'acierto',
    limite: 40,
    etiqueta: 'Tipo',
  }),
);
md.push(tabla('Por provincia', total.porProvincia, { etiqueta: 'Provincia' }));
md.push('\n## Ejemplos\n');
for (const veredicto of ORDEN.filter((v) => v !== 'OK' && total.ejemplos[v]?.length)) {
  md.push(`\n### ${veredicto}\n`);
  for (const e of total.ejemplos[veredicto].slice(0, 8)) {
    const salio = e.salio.length ? `: ${e.salio.slice(0, 2).join(' · ')}` : '';
    md.push(`- \`${e.texto}\` → ${e.estado} (esperadas ${e.verdad}; buena ${e.buena})${salio}`);
  }
}
if (total.ejemplosDescartadas.length) {
  md.push('\n### Descartadas por el generador\n');
  for (const d of total.ejemplosDescartadas.slice(0, 10)) md.push(`- ${d.nombre} → «${d.escrito}» (clave ${d.clave})`);
}
md.push(
  `\nTodos los fallos, uno por línea: \`fallos.jsonl\` (${cifra(lineasDeFallos.length)} líneas). Recuentos completos: \`resumen.json\`.`,
);
writeFileSync(join(carpeta, 'informe.md'), `${md.join('\n')}\n`);
console.log(join(carpeta, 'informe.md'));
