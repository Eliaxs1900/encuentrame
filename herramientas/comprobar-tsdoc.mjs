#!/usr/bin/env node
/**
 * Comprueba la documentación (TSDoc) de la API pública, como hace javadoc: todo lo que sale de los puntos de entrada del
 * paquete (`exports` de package.json) lleva su comentario `/** … *\/`:
 *
 * - cada función, clase, constante y tipo, con lo que es;
 * - cada función, método y constructor, con un `@param nombre - …` por parámetro (con su nombre y el guion de TSDoc) y
 *   `@returns …` si devuelve algo;
 * - cada método y propiedad pública de las clases, también los heredados.
 *
 * Usa la API de TypeScript 5.9 (`typescript-api`), que la 7 ya no trae. Sale con 1 y dice qué falta y dónde. Lo pasa
 * `npm test` (test/tsdoc.test.ts).
 *
 *     node herramientas/comprobar-tsdoc.mjs [carpeta del paquete]
 */
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import ts from 'typescript-api';

const RAIZ = resolve(process.argv[2] ?? '.');
const paquete = JSON.parse(readFileSync(resolve(RAIZ, 'package.json'), 'utf8'));
/** `./dist/calle.d.ts` → `src/calle.ts`. */
const ENTRADAS = Object.values(paquete.exports).map(({ types }) =>
  resolve(RAIZ, types.replace(/^\.\/dist\//, 'src/').replace(/\.d\.ts$/, '.ts')),
);

const programa = ts.createProgram(ENTRADAS, {
  allowImportingTsExtensions: true,
  noEmit: true,
  strict: true,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
});
const checker = programa.getTypeChecker();
const problemas = [];
const vistas = new Set();

/** Dónde está una declaración: `src/calle.ts:12`. */
function donde(nodo) {
  const fuente = nodo.getSourceFile();
  const { line } = fuente.getLineAndCharacterOfPosition(nodo.getStart());
  return `${relative(RAIZ, fuente.fileName)}:${line + 1}`;
}

/** El texto de un comentario o de una etiqueta, sin el guion del principio. */
const textoDe = (comentario) =>
  (typeof comentario === 'string' ? comentario : (ts.getTextOfJSDocComment(comentario) ?? ''))
    .replace(/^\s*-\s*/, '')
    .trim();

/** El comentario TSDoc de una declaración (el de su `const` si es una variable). */
function comentarioDe(nodo) {
  const conDoc = ts.isVariableDeclaration(nodo) ? nodo.parent.parent : nodo;
  return ts.getJSDocCommentsAndTags(conDoc).filter(ts.isJSDoc).at(-1) ?? null;
}

/** ¿Devuelve algo la firma? No: `void`, `undefined`, `never` ni `Promise<void>`. */
function devuelveAlgo(firma) {
  const tipo = checker.getReturnTypeOfSignature(firma);
  const nada = ts.TypeFlags.Void | ts.TypeFlags.Undefined | ts.TypeFlags.Never;
  if (tipo.flags & nada) return false;
  if (tipo.symbol?.name === 'Promise') {
    const [dentro] = checker.getTypeArguments(tipo);
    if (dentro && dentro.flags & nada) return false;
  }
  return true;
}

function falta(nodo, nombre, que) {
  problemas.push(`${donde(nodo)}  ${nombre}: ${que}`);
}

/** Los parámetros y el valor devuelto de algo que se llama: una función, un método, un constructor. */
function comprobarFirma(nodo, nombre, doc, funcion) {
  const etiquetas = doc ? (doc.tags?.filter(ts.isJSDocParameterTag) ?? []) : [];
  const documentados = new Map(etiquetas.map((etiqueta) => [etiqueta.name.getText(), etiqueta]));
  funcion.parameters.forEach((parametro, i) => {
    // Uno desestructurado ({ a, b }) se documenta con el nombre que se quiera, en su sitio.
    const suNombre = ts.isIdentifier(parametro.name) ? parametro.name.text : etiquetas[i]?.name.getText();
    const etiqueta = suNombre && documentados.get(suNombre);
    if (!etiqueta) falta(parametro, nombre, `falta @param ${suNombre ?? `(el ${i + 1}.º)`}`);
    else if (!textoDe(etiqueta.comment)) falta(parametro, nombre, `@param ${suNombre} sin explicar`);
    else if (!/^\s*-/.test(ts.getTextOfJSDocComment(etiqueta.comment) ?? ''))
      falta(parametro, nombre, `@param ${suNombre} sin el guion de TSDoc («@param ${suNombre} - …»)`);
  });
  const nombres = new Set(
    funcion.parameters.map((parametro, i) =>
      ts.isIdentifier(parametro.name) ? parametro.name.text : etiquetas[i]?.name.getText(),
    ),
  );
  for (const etiqueta of etiquetas)
    if (!nombres.has(etiqueta.name.getText()))
      falta(etiqueta, nombre, `@param ${etiqueta.name.getText()} no es un parámetro`);
  if (ts.isConstructorDeclaration(funcion)) return;
  const firma = checker.getSignatureFromDeclaration(funcion);
  const retorno = doc?.tags?.find((etiqueta) => ['returns', 'return'].includes(etiqueta.tagName.text));
  if (firma && devuelveAlgo(firma) && !textoDe(retorno?.comment)) falta(nodo, nombre, 'falta @returns');
}

/** Lo que se llama dentro de una declaración: la función, o la función flecha de una constante. */
function funcionDe(nodo) {
  if (ts.isFunctionDeclaration(nodo) || ts.isMethodDeclaration(nodo) || ts.isConstructorDeclaration(nodo)) return nodo;
  if (ts.isMethodSignature(nodo)) return nodo;
  if (ts.isVariableDeclaration(nodo) && nodo.initializer && ts.isArrowFunction(nodo.initializer))
    return nodo.initializer;
  if (ts.isPropertyDeclaration(nodo) && nodo.initializer && ts.isArrowFunction(nodo.initializer))
    return nodo.initializer;
  return null;
}

function comprobarDeclaracion(nodo, nombre) {
  if (vistas.has(nodo)) return;
  vistas.add(nodo);
  const doc = comentarioDe(nodo);
  if (!doc || !textoDe(doc.comment)) falta(nodo, nombre, 'sin comentario');
  const funcion = funcionDe(nodo);
  if (funcion) comprobarFirma(nodo, nombre, doc, funcion);
  if (ts.isClassDeclaration(nodo)) comprobarClase(nodo, nombre);
}

/** Lo público de una clase: su constructor, sus métodos y sus propiedades, también los heredados. */
function comprobarClase(clase, nombre) {
  const constructora = clase.members.find(ts.isConstructorDeclaration);
  if (constructora) comprobarDeclaracion(constructora, `${nombre} (constructor)`);
  const tipo = checker.getTypeAtLocation(clase);
  for (const propiedad of checker.getPropertiesOfType(tipo)) {
    if (propiedad.name.startsWith('#')) continue;
    for (const declaracion of propiedad.declarations ?? []) {
      const modificadores = ts.getCombinedModifierFlags(declaracion);
      if (modificadores & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) continue;
      comprobarDeclaracion(declaracion, `${nombre}.${propiedad.name}`);
    }
  }
}

for (const entrada of ENTRADAS) {
  const modulo = checker.getSymbolAtLocation(programa.getSourceFile(entrada));
  for (const exportado of checker.getExportsOfModule(modulo)) {
    const simbolo = exportado.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exportado) : exportado;
    for (const declaracion of simbolo.declarations ?? []) comprobarDeclaracion(declaracion, exportado.name);
  }
}

if (problemas.length === 0) {
  console.log(`TSDoc: ${vistas.size} declaraciones públicas, todas documentadas.`);
} else {
  console.error(
    `TSDoc: ${problemas.length} problemas en la API pública:\n${[...new Set(problemas)].sort().join('\n')}`,
  );
  process.exit(1);
}
