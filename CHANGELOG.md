# Cambios

## 0.0.1 (1-dic-2026)

Primera versión pública. Requiere Node 26 o más.

- **Búsqueda.** `buscarTexto` (lo escrito tal cual), `buscar` (por campos) y `sugerir` (mientras se escribe), con los
  estados `encontrada`, `elegir`, `parecidas`, `ninguna` y `sin-base`, y `atribucion()`, la cita que pide el INE.
- **El callejero del INE** importado a SQLite (`npx encuentrame importar`, tablas v5). Ponerlo al día lo decide quien
  lo usa: `npx encuentrame comprobar` y `npx encuentrame actualizar` (`comprobarVersion` y `actualizarSiToca`). La
  actualización automática (`empezarActualizaciones`) viene apagada.
- **En el navegador**, sin nada de Node (`encuentrame/navegador`): `CallejeroPorTrozos`, toda España cargada a trozos
  según hace falta (`npx encuentrame exportar --trozos`), y `CallejeroEnMemoria`, unos municipios de una pieza.
- **El contrato común** a las versiones en otras lenguas: las consultas `{ operacion, argumentos }`, por HTTP
  (`npx encuentrame servir`) y en tanda (`npx encuentrame consultas`), con el corpus para comprobar que una versión
  responde igual (`herramientas/comun.mjs`).
- **Piezas sueltas:** `encuentrame/calle` (separar la calle, el diccionario de tipos de vía del INE) y
  `encuentrame/provincias`.
- **La demo** y los GIFs del README, hechos con la propia librería.
- **Licencia EUPL v. 1.2.** Los datos del INE, con licencia CC BY 4.0.

Comprobado con el callejero de julio de 2026:

- **La prueba exhaustiva:** cada calle de España escrita con cada forma de su tipo de vía, 5.936.185 búsquedas: 99,86 %
  de aciertos y 4 códigos postales equivocados, los cuatro en la misma calle ([calidad](docs/calidad.md)).
- **En el navegador, lo mismo que con la SQLite:** a trozos y en memoria, en las 622.680 consultas del corpus.
- **109 pruebas**, también con la base real.
