# La demo

Un ejemplo de formulario con la librería: escribes una dirección de cualquier sitio de España y, mientras escribes,
salen las calles que siguen valiendo y, en cuanto te paras, encima, la dirección entera si ya se encuentra (o las
posibles, o las parecidas). Al elegir una, o al salir del campo si la dirección es una sola, se rellenan el código
postal, la población y la provincia. Si hay que elegir, sale la lista con «Dejarlo como está» (también con el teclado:
Esc, o el tabulador y ↩). Hasta que el callejero está cargado, los campos y los botones no se pueden usar. Los campos, la
maquetación y el diseño son solo de la demo: cada aplicación pone los suyos. Los GIFs del README salen de esta misma
página (`fotograma.html`), así que se ven igual.

## Abrirla

```bash
npm run build && node herramientas/servir-demo.mjs --base callejero.db
```

Y en el navegador, `http://127.0.0.1:8787/demo/`. La primera vez saca de la base los trozos de toda España en
`demo/datos/espana/` (170 MB, no van al repositorio).

## Con otra versión de la librería

La página no sabe en qué lengua está hecha la librería: le hace las consultas del [contrato](../docs/contrato.md)
(`{ operacion, argumentos }`) y pinta las respuestas. Quién contesta lo dice la dirección:

- **Sin nada:** la versión JavaScript en el propio navegador, con toda España a trozos (`datos/espana/`) en un Worker.
  Se cambian con `?modulo=` (el módulo de la librería) y `?trozos=` (la carpeta de los trozos, con o sin `/` al
  final).
- **`?datos=datos.json`:** unos datos de una pieza (`npx encuentrame exportar --salida`), por ejemplo solo unos
  municipios.
- **`?motor=http://127.0.0.1:8787`:** cualquier versión (Python, Java…) que atienda `POST /consulta` en esa dirección.

Los GIFs, igual: `node herramientas/hacer-gifs.mjs --motor http://… --salida <carpeta>` saca los fotogramas de las
escenas (`escenas.mjs`) con esa versión.

## Qué hay

| Fichero          | Qué es                                                                          |
| ---------------- | ------------------------------------------------------------------------------- |
| `index.html`     | La demo interactiva                                                             |
| `fotograma.html` | Un momento de una escena, para los GIFs                                         |
| `pintar.js`      | Cómo se ve un momento; lo comparten las dos páginas                             |
| `interactiva.js` | El teclado, el ratón y las consultas de la demo                                 |
| `portal.js`      | El número ya escrito, que se conserva al elegir la calle                        |
| `motores.js`     | Quién contesta: la versión JavaScript en el navegador, o cualquiera por HTTP    |
| `trabajador.js`  | El Worker que carga los trozos de toda España                                   |
| `escenas.mjs`    | Lo que se teclea en cada GIF                                                    |
| `estilo.css`     | El aspecto, claro y oscuro, con la fuente Inter (`fuentes/`, licencia OFL)      |
| `datos/espana/`  | Los trozos de toda España (`npx encuentrame exportar --trozos`; INE, CC BY 4.0) |
