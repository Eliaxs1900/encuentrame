# Cambios

## Sin publicar

- **El orden no importa.** La calle, el número, el piso, la población, la provincia y el código postal, en cualquier
  orden: «madrid 5 calle del arenal», «calle del arenal madrid 5», «5 calle del arenal madrid», «2ºB calle del arenal 5
  madrid». Si tal cual no está, se prueba con el número al final; la población entre la calle y el número, o delante,
  solo vale si es un municipio escrito entero y ninguna otra lectura casa. Si no está, ofrece las mismas parecidas
  esté donde esté la población. Mientras se escribe, también la población delante («madrid calle del aren»).
- **La población a medio escribir también descarta** en `sugerir`: «calle del arenal mad» ya da la de Madrid (antes,
  ninguna hasta escribir la población entera), y lo mismo tras una coma.
- **Los signos, como se escriben:** el apóstrofo (’ ´ `), la ele geminada (l·l, la «L.L» del INE) y las siglas con
  puntos («O.N.C.E.»). El nombre bien escrito pone «d'Aro», «de l'Onze», «Brussel·les» y «ONCE»; la preposición entre
  paréntesis del INE va delante («(DE)»).
- **Los nombres, bien escritos en todas las lenguas:** las partículas catalanas, baleares y gallegas en minúscula
  («Carrer de Pi i Margall», «Sant Vicenç dels Horts», «Lliçà d'Amunt», «Santa Eulària des Riu»), los números romanos
  («Carlos III», «Juan XXIII») y los tipos de vía con su tilde en su lengua («Camí», «Jardín», «Caserío»).
- **«5 y 7»** son dos portales («Calle del Arenal, 5 y 7»), no el portal «5 Y».
- **`sugerir` con el código postal** da las mismas calles se haya escrito la población o no (antes miraba solo las 500
  primeras).
- **«Escribe también la población»** (`pista: 'falta-poblacion'`) sale también con el tipo de vía escrito («calle
  mayor 3»), no solo sin él.
- **`separarCalle`:** una palabra que empieza como un piso ya no es un piso («calle mayor 3 escalona»).
- **Tablas v7:** cambian las claves de las calles y los nombres de los municipios. Una base de otra versión responde
  `sin-base`: hay que volver a importarla (`npx encuentrame actualizar` lo hace).
- **Lo que llega mal no tira nada.** Las consultas del contrato se comprueban por operación (tipos, cuántos
  argumentos, un límite de 0 o más) y dicen qué falla; un `null` en lo opcional cuenta como que no está. Por HTTP, 400
  con `{ error }` (413 si pasa de 64 KB, 500 si falla al responder), y una dirección mal codificada ya no tumba el
  servidor; el cuerpo se lee en bytes (una letra partida entre dos trozos llega entera). En tanda, una línea mala
  responde `{ error }`, las demás siguen y sale con 2. `sugerir` con un límite negativo no da ninguna.
- **La orden `encuentrame`:** el uso dice `comprobar` y `actualizar`; una opción sin valor, un `--puerto`, unos
  `--municipios` o una `--provincia` que no valen dicen cuál y salen con 2; `importar --provincia` acepta el nombre
  («madrid,barcelona»).
- **Importar:** si falla a medias, cierra y borra el `.tmp` (la base anterior se queda). Una base que no se puede abrir
  (rota o de otra versión) avisa una vez y no se reintenta hasta que el fichero cambie. «Se reintenta mañana» solo lo
  dice la actualización automática, que es la que reintenta.
- **La demo:** busca la dirección entera mientras escribes (encontrada, posibles o parecidas, encima de las calles);
  al borrar la dirección se borra todo y hay un botón «Limpiar»; los ejemplos empiezan de cero; lo que rellenó el
  callejero deja de valer de pista al escribir otra dirección; y la API en código, en StackBlitz (en otra pestaña).
- **La demo, más firme:** una respuesta de `sugerir` que llega tarde ya no vuelve a abrir la lista cerrada; tras un
  fallo se puede volver a buscar lo mismo; hasta que carga el callejero, los campos y los botones esperan, y si no
  carga lo dice («No se ha podido cargar el callejero»); con una base de otra versión, también. Al elegir una dirección
  sin número queda «, » para escribirlo detrás (antes se pegaba: «C/ del Arenal5»). Pulsar en la lista no le quita el
  foco al campo; «Dejarlo como está» va también con el teclado; para el lector de pantalla, cada lista con su nombre y
  una sola región viva. `?trozos=` vale sin la barra final. Los GIFs, rehechos con la dirección entera mientras se
  escribe.
- **La demo, el cursor donde se pincha:** en Chromium, un clic en el campo por encima o por debajo de la letra llevaba
  el cursor al principio o al final, aunque la línea ocupe todo el campo. Ahora queda donde se pincha, en los cuatro
  campos.
- **El orden libre, sin rellenar mal:** una calle que se llama como un pueblo (el nombre acaba como uno, o va delante
  del número y un sitio detrás) ya no se rellena con una calle de otro sitio. El sitio entre la calle y el número pide
  una calle entera (que no acabe en «de», «los»…, y con tipo de vía o dos palabras); el número no se mueve si detrás ya
  hay un sitio entero; con el sitio en medio, si lo de delante también es un sitio,
  gana el sitio delante; y las parecidas con el sitio en medio, solo con tipo de vía. Con datos mínimos, los falsos
  positivos de la aleatoria vuelven a los de la 0.0.1 (de 62 y 78 a 36 y 44), sin perder ningún acierto. Y una sigla con
  puntos ya no deja el nombre en minúsculas («Plaza de la ONCE»).
- **La Gran Vía de Madrid:** «gran via 28 madrid» no encontraba nada. «Gran vía» es también un tipo de vía (la de les
  Corts Catalanes), y con solo el número detrás se leía como el tipo de una calle «28». Ahora un tipo de dos palabras con
  solo el número detrás se prueba también como el nombre («gran via 28», «camino nuevo 1», «poligono industrial 13»);
  uno de una palabra, no («ronda 7», «calzada 2»: hay en muchos pueblos, y sin el pueblo escrito se rellenaría la de la
  capital). Y el censo no trae los portales sin vecinos: si el número cae en un hueco entre los tramos de la capital y
  otros pueblos de la provincia sí lo tienen, se pregunta con la capital entre ellos («calle gran via 28 madrid»), en vez
  de dejarla fuera. En la prueba exhaustiva, 163 aciertos más y 167 «ninguna» menos, con los mismos falsos positivos.
- **La API, documentada y comprobada:** cada función, clase, método y tipo que sale del paquete lleva su TSDoc (qué
  hace, `@param` por parámetro y `@returns`), y `npm run tsdoc` (también dentro de `npm test`) comprueba, como javadoc,
  que no falte ninguno, que cada `@param` sea un parámetro de verdad y que lleve el guion de TSDoc.
- **Por dentro, más limpio (responde lo mismo):** el autocompletado, en su fichero (`buscador/sugerencias.ts`); fuera
  el código que no se usaba (`mismaPoblacion`, doce abreviaturas a mano que el INE ya trae y nunca se aplicaban, una
  comprobación que siempre daba sí); lo repetido, una vez (la provincia de un municipio, la marca de una abreviatura,
  las tildes); las vías guardadas de cada municipio son de verdad las de los últimos pedidos. `OpcionesDeLosTrozos`
  sale también del punto de entrada. Pruebas nuevas: las parecidas, `falta-sitio`, exportar desde la terminal,
  `buscar` y `sugerir` por HTTP, y la de los ficheros estáticos, que no probaba nada (no había carpeta que servir).
- **La documentación, al día:** la API cuenta el orden libre, los signos, los avisos de `new Callejero(ruta,
  registrar)`, `sin-base` con una base de otra versión, exportar desde el código, las opciones de la terminal y sus
  códigos de salida; el contrato, los trozos; la calidad, las cifras de la exhaustiva con las tablas v7 y las pruebas
  de ahora. El paquete lleva `docs/` y el CHANGELOG, para que los enlaces del README funcionen también instalado.
- **StackBlitz:** cada consulta enseña la llamada entera (`callejero.buscarTexto("…")`) y su error si falla; los trozos
  ya no se mezclan entre dos publicaciones de la página.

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
