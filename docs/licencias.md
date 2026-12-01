# Licencias y fuentes

[← Volver al README](../README.md)

## El código

El código es propio: no lleva código de nadie más.

Copyright © 2026 Elías Martín ([Eliaxs1900](https://github.com/Eliaxs1900)). Licencia cedida con arreglo a la **EUPL v. 1.2** (Licencia Pública de la Unión
Europea), aprobada por la Comisión Europea en la
[Decisión de Ejecución (UE) 2017/863](https://eur-lex.europa.eu/legal-content/ES/TXT/?uri=CELEX:32017D0863). Es la que
recomienda el Esquema Nacional de Interoperabilidad (Real Decreto 4/2010, artículo 16) para el software de las
administraciones públicas.

- **Se puede:** usar la librería para cualquier fin, también comercial y en organismos públicos; copiarla, cambiarla
  y repartirla.
- **Se pide:** conservar los avisos de autor y de licencia; y, si se reparte una versión cambiada, publicarla con la
  misma licencia (o una compatible de su apéndice), con su código fuente y diciendo qué se cambió y cuándo.

Los textos oficiales: [LICENCIA](../LICENCIA), en castellano (el anexo de la Decisión, tal como sale en el Diario
Oficial de la UE, L 128, 19-5-2017), y [LICENSE](../LICENSE), en inglés (el de [SPDX](https://spdx.org/licenses/EUPL-1.2.html)).
Según su artículo 13, todas las versiones lingüísticas aprobadas por la Comisión tienen idéntico valor.

Lo que no es código propio sigue con su licencia: los datos del INE que van en el repositorio (abajo).

No tiene dependencias en tiempo de ejecución: solo usa Node (`node:sqlite`, `node:fs`…).

## Los datos del INE

Todo lo que la librería sabe de calles sale del **Instituto Nacional de Estadística (INE)**:

| Fuente                                               | Qué es                                                              | Dónde está en este repositorio                                                                   |
| ---------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Callejero del Censo Electoral (`caj_esp_MMAAAA.zip`) | Las vías de España, sus tramos de numeración y sus códigos postales | No está: cada uno lo descarga e importa (`npx encuentrame importar`)                             |
| El mismo callejero, un trozo                         | Las calles de las pruebas, tal cual vienen                          | `test/fixtures/ine-callejero.zip` (lo hace `herramientas/hacer-fixture.py`)                      |
| El mismo callejero, a trozos                         | Los datos de la demo, que se cargan en el navegador                 | No está en el repositorio (170 MB): `npx encuentrame exportar --trozos`, en `demo/datos/espana/` |
| Relación de tipos de vía (`TiposVia.csv`)            | Los tipos de vía y sus sinónimos en cada lengua                     | `src/tipos-via.ts`, agrupado por clases y con correcciones a mano (`herramientas/tipos-via.py`)  |

Los publica el INE en su [página del callejero](https://www.ine.es/dyngs/DAB/es/index.htm?cid=1390). Según su
[aviso legal](https://ine.es/dyngs/AYU/es/index.htm?cid=125), la información estadística del INE se puede reutilizar
con la licencia **Creative Commons Reconocimiento 4.0 (CC BY 4.0)**, también para usos comerciales, con estas
condiciones:

- **citar la fuente**;
- **no dar a entender** que el INE participa en el uso, lo patrocina o lo apoya;
- **mantener la fecha de actualización** de los datos cuando la traen.

La librería transforma los datos (normaliza los nombres y agrupa los tipos de vía), así que lo que se enseñe con ellos
es «elaboración propia con datos del INE». Una forma correcta de citarlo:

> Fuente: INE, Callejero del Censo Electoral (julio de 2026). Elaboración propia.

`Callejero#atribucion()` da la fuente con la fecha de la base que se está usando: «INE, Callejero del Censo Electoral
(julio de 2026)».

El callejero del censo trae los portales con gente empadronada. Una nave o un local pueden no estar en ningún tramo:
entonces sale la vía con sus códigos postales.

## La demo y las imágenes del README

La demo (`demo/`) y los GIFs de `docs/imagenes/` usan la propia librería, así que lo que se ve son datos del INE, con
su cita. Los GIFs salen de `herramientas/hacer-gifs.mjs` (los fotogramas, y el GIF con `--gif`, con ffmpeg). Llevan:

- **datos del INE**: toda España a trozos (`npx encuentrame exportar --trozos`), con licencia CC BY 4.0, como el
  resto, y su cita al pie de la demo y en cada dirección encontrada;
- la fuente **[Inter](https://rsms.me/inter/)**, © The Inter Project Authors, con licencia **SIL Open Font License 1.1**,
  que permite usarla para cualquier fin. Va en `demo/fuentes/` (la variante latina, de
  [@fontsource-variable/inter](https://fontsource.org/fonts/inter) 5.3.0) con su licencia, `OFL.txt`;
- los iconos (el pin y las teclas), dibujados para este repositorio en `demo/pintar.js`.

## Las herramientas de desarrollo

Solo se usan para desarrollar, probar o publicar; no van en el paquete:

| Herramienta                                                                                                               | Para qué                                           | Licencia         |
| ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------- |
| [Biome](https://biomejs.dev/)                                                                                             | Formato y revisión del código                      | MIT o Apache-2.0 |
| [TypeScript](https://www.typescriptlang.org/)                                                                             | Comprobar los tipos y compilar `dist/`             | Apache-2.0       |
| TypeScript 5.9 (`typescript-api`)                                                                                         | Comprobar el TSDoc de la API (la 7 no trae su API) | Apache-2.0       |
| `@types/node`                                                                                                             | Los tipos de Node                                  | MIT              |
| [Vite](https://vite.dev/)                                                                                                 | Servir el ejemplo de StackBlitz                    | MIT              |
| [GitHub Actions](https://github.com/actions) (`checkout`, `setup-node`, `cache`, `upload-pages-artifact`, `deploy-pages`) | Publicar la página (`.github/workflows/`)          | MIT              |
