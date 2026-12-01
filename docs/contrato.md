# El contrato de todas las versiones

[← Volver al README](../README.md)

«encuentrame» puede tener versiones en otras lenguas (Python, Java…). Todas cumplen este contrato, y así comparten lo que
hay alrededor: la [demo](../demo/), los GIFs del README y las pruebas que dicen si una versión responde igual que esta,
que es la de referencia.

## Las operaciones

Toda pregunta es una **consulta**: `{ "operacion": …, "argumentos": […] }`. Son cuatro:

| `operacion`   | `argumentos`                                                                         | Responde       |
| ------------- | ------------------------------------------------------------------------------------ | -------------- |
| `buscarTexto` | `[texto]` o `[texto, pistas]`; `pistas`: `{ codigoPostal?, poblacion?, provincia? }` | un resultado   |
| `buscar`      | `[{ calle, codigoPostal?, poblacion?, provincia? }]`                                 | un resultado   |
| `sugerir`     | `[{ texto, codigoPostal?, poblacion?, provincia? }]` o con un segundo, el límite (8) | sugerencias    |
| `atribucion`  | `[]`                                                                                 | texto o `null` |

Lo que responden, en JSON y **con los campos en este orden** (las pruebas comparan el JSON carácter a carácter):

- **Dirección:** `{ "calle", "codigoPostal", "poblacion", "provincia" }`. `codigoPostal` es `null` si hay varios.
- **Resultado:** `{ "estado", "resultados" }` y, si hace falta, `"pista": "falta-poblacion"`. `estado` es `encontrada`,
  `elegir`, `parecidas`, `ninguna` o `sin-base` (ver [la API](api.md)).
- **Sugerencias:** `{ "estado", "total", "resultados" }`, con `estado` `ok`, `falta-sitio` o `sin-base`.

Ejemplo:

```json
{ "operacion": "buscarTexto", "argumentos": ["c/ del arenal 5, 2ºB madrid"] }
```

```json
{
  "estado": "encontrada",
  "resultados": [
    { "calle": "C/ del Arenal, 5, 2ºB", "codigoPostal": "28013", "poblacion": "Madrid", "provincia": "Madrid" }
  ]
}
```

## Las tres formas de preguntar

Cada versión ofrece las consultas de una de estas formas, o de varias:

1. **En el navegador:** un módulo que se carga en la página con los datos en memoria. La de JavaScript es
   `encuentrame/navegador` (`new CallejeroEnMemoria(datos)`).
2. **Por HTTP:** `POST /consulta` con la consulta en el cuerpo (JSON, UTF-8) devuelve la respuesta en JSON. Con
   `Access-Control-Allow-Origin: *`, para que la demo pueda preguntar desde otra dirección. La de JavaScript:
   `npx encuentrame servir --base callejero.db [--puerto 8787]`.
3. **Por la terminal, en tanda:** una consulta por línea por la entrada estándar (JSON Lines) y una respuesta por
   línea por la salida, en el mismo orden. La de JavaScript: `npx encuentrame consultas --base callejero.db`.

## Los datos

- **La base completa** la importa cada versión del zip del INE como quiera (SQLite, otra base…), pero tiene que dar
  las mismas filas: las tablas de la versión 5 están en `src/esquema.ts`.
- **Los datos en memoria** (para el navegador o para pruebas) son un JSON con el formato de `DatosDelCallejero`
  (`src/buscador/base-en-memoria.ts`): listas compactas de municipios, vías, tramos, lugares y códigos postales. Los
  saca `npx encuentrame exportar --base callejero.db [--municipios 28079,08019] --salida datos.json`, y cualquier
  versión puede leerlos.
- **El orden cuenta:** las consultas a la base devuelven las filas en el orden de los índices de SQLite
  (`base-en-memoria.ts` explica cuál en cada caso). Una versión que lo cambie puede dar otras respuestas cuando hay
  empates o topes.

## Lo que comparten

- **La demo** (`demo/`): la página interactiva habla con cualquier versión por HTTP (`demo/?motor=http://…`), y los
  GIFs se hacen con cualquiera (`node herramientas/hacer-gifs.mjs --motor http://…`).
- **Las pruebas de que responde igual:** `herramientas/comun.mjs` tiene el corpus: `consultasDePrueba` genera unas
  622.000 consultas (una de cada 25 vías, escrita de doce formas) y `compararVersiones` compara las respuestas de dos
  versiones, carácter a carácter. `herramientas/comparar-memoria.mjs` lo usa para la base SQLite contra la del
  navegador. Una versión nueva tiene que dar
  `distintas: 0`, y la prueba exhaustiva (`herramientas/callejero-exhaustivo.mjs`), los mismos 5.936.185 veredictos.
