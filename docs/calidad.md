# Calidad: lo medido

[← Volver al README](../README.md)

Medido en un Mac (12 hilos) con la publicación del INE de julio de 2026: la prueba exhaustiva y la aleatoria, el
1-dic-2026 con las tablas v7; las demás, el 30-nov-2026. Cada cambio del reconocimiento se compara con la exhaustiva y
con la aleatoria anteriores: los falsos positivos no pueden subir ni ninguna búsqueda ir a peor. La exhaustiva siempre
escribe la calle antes que el sitio; el orden libre solo lo prueba la aleatoria.

## La prueba exhaustiva

`herramientas/callejero-exhaustivo.mjs` escribe cada vía con números (con tramos) «`<forma> <nombre> <número>,
<municipio>`»:

- una vez por cada forma de su tipo en el diccionario: para una CALLE, «calle», «c», «carre», «carrer», «kale»,
  «kalea», «karri», «karrica» y «rua»;
- con un número real de uno de sus tramos.

Lo esperado lo calcula mirando la base, no el código que se prueba.

|                                         |                              |
| --------------------------------------- | ---------------------------: |
| Vías probadas                           |                      758.245 |
| Búsquedas                               |                    5.936.185 |
| Aciertos                                |                  **99,86 %** |
| Útil (la buena, o la buena para elegir) |                  **99,99 %** |
| Fallos de verdad                        |                          844 |
| Falsos positivos (un código postal mal) | **4**, los 4 en la misma vía |

Lo que queda:

| Búsquedas | Qué                                                              | Ejemplo                                                |
| --------: | ---------------------------------------------------------------- | ------------------------------------------------------ |
|       228 | Tipo `CARACTER` del INE (nadie lo escribe; no es un fallo)       | «caracter El Seg, Alpera»                              |
|       193 | Número dentro del nombre                                         | «lugar Huerta 1 del Valle, Écija»                      |
|       156 | El tipo compuesto se queda con todo el nombre                    | «camino Hondo 1, Hurones»                              |
|       142 | Direcciones rústicas de polígono y parcela                       | «lugar Pol., 107, Parcela 93-G, Daimiel»               |
|        46 | Otros                                                            | «calle Extramuros, San Martín de la Virgen de Moncayo» |
|        34 | Forma que pide punto, con más números o con el tipo vasco detrás | «via Pullegi Bidea 1, Oiartzun»                        |
|        17 | Paréntesis en el nombre                                          | «camino Sevilla (de) 3, Sanlúcar de Barrameda»         |
|        13 | Nombre que acaba en un número largo                              | «lugar El Pilar 24105 1, El Almendro»                  |
|        11 | «Num.» delante de un número                                      | «lugar Huerta Num. 15, Antequera»                      |
|         4 | Falsos positivos                                                 | «lugar Cortijo la Fresneda 1, Antequera»               |

## Las vías sin tramos

148.025 vías no tienen tramos. Salen con los códigos postales de su municipio (`municipio_cp`): uno se rellena, dos o tres
se dan a elegir y más de tres no rellenan nada. Cada vía se buscó sin número y con número, en total 295.968
búsquedas.

| Su municipio tiene… |   Vías | Sin número                  | Con número                          |
| ------------------- | -----: | --------------------------- | ----------------------------------- |
| 1 CP                | 67.307 | 98,5 % su CP                | 95,0 % su CP; 4,1 % a elegir con él |
| 2 o 3 CP            | 31.283 | 98,6 % a elegir con el suyo | 98,5 % a elegir con el suyo         |
| Más de 3            | 49.394 | No se rellena (lo previsto) | Igual                               |

131 búsquedas (0,04 %) dan otro código postal. No se han revisado una a una; un ejemplo es una calle que se llama
como otro municipio: «calle Muro de Alcoy, Alacant» sale en Muro de Alcoy.

## La prueba aleatoria

`herramientas/callejero-aleatorio.mjs`: 5.000 direcciones reales al azar (con semilla fija: siempre las mismas),
cada una escrita de ocho maneras, con mayúsculas y minúsculas mezcladas, pistas en los campos y textos que no deben
encontrar nada.

|                                                                        |             Aciertos | Falsos positivos |
| ---------------------------------------------------------------------- | -------------------: | ---------------: |
| Todos los formatos                                                     | 98,7 % (99,3 % útil) |                0 |
| Datos mínimos (calle y número, y como mucho un dato más), dos semillas |      81,2 % y 81,2 % |          36 y 44 |

Los falsos positivos de los datos mínimos son los mismos que en la 0.0.1. El orden libre los subió a 62 y 78, y se
arreglaron el 1-dic-2026 con las reglas del sitio entre la calle y el número (`trocear.ts`, `pareceUnaCalleEntera`).

**Ojo:** la aleatoria y la exhaustiva dan por buena una dirección si el código postal y el pueblo son los esperados.
Una calle equivocada del mismo pueblo y con el mismo código cuenta como acierto: así se coló «Alameda, 17 - 32570
Maside», que rellenaba una calle «Maside» en vez de la calle Alameda.

En los datos mínimos, tres de cada cuatro búsquedas que no aciertan son un `elegir`. Sin municipio (solo la
provincia, o nada), la librería pregunta aunque en la provincia solo haya una posible: es a propósito. Con el municipio
escrito, los datos mínimos aciertan entre el 96 % y el 99 %.

## Velocidad

Por búsqueda: media 0,18 ms, p50 0,05 ms, p95 0,44 ms, p99 2,06 ms. La prueba exhaustiva entera tarda minuto y medio
con 12 hilos.

## Los tests

- **`npm test`:** 127 pruebas: con un trozo del callejero del INE (`test/fixtures/ine-callejero.zip`), la orden de
  terminal, el contrato (por HTTP y en tanda), la API pública y su documentación (TSDoc).
- **`CALLEJERO_REAL=callejero.db npm test`:** 148 pruebas, que suman los casos reales contra toda España.
