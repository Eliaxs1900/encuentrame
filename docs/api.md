# La API

[← Volver al README](../README.md)

Todo sale de `encuentrame`. Las piezas que no usan nada de Node también salen de `encuentrame/calle` y
`encuentrame/provincias`, y funcionan en el navegador.

## Buscar una dirección

```js
import { Callejero } from 'encuentrame';

const callejero = new Callejero('callejero.db');

// Lo escrito tal cual: la librería decide qué es calle, número, piso, población, provincia y código postal.
callejero.buscarTexto('c/ del arenal nº5 pozuelo de alarcon madrid');

// Con pistas: lo que ya hay en otros campos del formulario (valen si el texto no trae sitio).
callejero.buscarTexto('calle del arenal 5', { poblacion: 'Madrid' });

// Por campos, ya separados.
callejero.buscar({ calle: 'Calle del Arenal, 5', poblacion: 'Madrid', codigoPostal: '28013' });
```

`buscarTexto` y `buscar` devuelven `{ estado, resultados }`:

| `estado`     | Qué quiere decir                                                                | Qué hacer                       |
| ------------ | ------------------------------------------------------------------------------- | ------------------------------- |
| `encontrada` | Una sola dirección casa: misma vía, mismo número dentro de su tramo             | Rellenar                        |
| `elegir`     | De 2 a 8 posibles (la calle y la plaza Mayor; una vía con dos códigos postales) | Preguntar                       |
| `parecidas`  | Ninguna casa tal cual, y estas se le parecen (una errata)                       | Ofrecerlas, nunca rellenar solo |
| `ninguna`    | Nada, o más de 8 (la calle Mayor de toda una provincia)                         | Pedir más datos                 |
| `sin-base`   | No hay base importada                                                           | Seguir sin callejero            |

Cada resultado es `{ calle, codigoPostal, poblacion, provincia }`. `codigoPostal` es `null` si hay varios y no se sabe
cuál. Con `ninguna`, `pista: 'falta-poblacion'` avisa de que la calle existe, pero en demasiados sitios: hay que
escribir la población.

## Autocompletar mientras se escribe

```js
callejero.sugerir({ texto: 'passeig de gr', poblacion: 'Barcelona' });
// → { estado: 'ok', total: 36, resultados: [{ calle: 'Passeig Gracia', codigoPostal: null, poblacion: 'Barcelona', … }, …] }
```

Cada letra descarta lo que ya no puede ser. El sitio puede ir en su campo o escrito en el propio texto, al final o
tras una coma («calle del arenal, madrid»). `sugerir` devuelve `{ estado, total, resultados }`:

- `ok`;
- `falta-sitio`, si no hay población ni provincia y lo escrito es demasiado corto para buscar en toda España;
- `sin-base`.

## Citar la fuente

`callejero.atribucion()` da el texto que pide la licencia del INE: «INE, Callejero del Censo Electoral (julio de
2026)». Más en [las licencias](licencias.md).

## Mantener la base al día

El INE publica el callejero dos veces al año, en enero y en julio. Ponerlo al día lo decides tú:

```bash
npx encuentrame comprobar --base callejero.db    # ¿hay una publicación más nueva? No descarga nada
npx encuentrame actualizar --base callejero.db   # si la hay, la descarga e importa
```

Lo mismo desde el código:

- `comprobarVersion(ruta)` mira una vez la página del INE y dice qué publicación tiene la base, cuál es la última y
  si está al día (`motivo`: `al-dia`, `hay-otra`, `vieja`, `otra-version` o `sin-base`);
- `actualizarSiToca(ruta)` comprueba y, si hay una publicación nueva (o la base tiene más de un año, o es de otra
  versión de las tablas), la descarga e importa. Cambia el fichero al terminar, así que quien la está usando no nota
  nada. Si falla, se queda la base anterior y `ultimoFallo()` dice cuándo y por qué.

```js
import { actualizarSiToca, comprobarVersion } from 'encuentrame';

const { alDia, ine } = await comprobarVersion('callejero.db');
if (!alDia) await actualizarSiToca('callejero.db');
```

`empezarActualizaciones` lo hace solo, pero viene **apagada**: hay que encenderla con `{ activo: true }`. Encendida,
no pregunta al INE mientras no toque: solo desde el mes en que debería salir la publicación siguiente, una vez al día
hasta que sale.

Para importar a mano: `importarZip` (un zip ya descargado), `descargarEImportar` e `infoDeLaBase` (qué publicación
tiene la base y cuándo se importó).

## Las piezas sueltas

```js
import { separarCalle } from 'encuentrame/calle';

separarCalle('C/ Mayor 3, 2ºB'); // { tipo: 'C/', clase: 'calle', nombre: 'Mayor', numero: '3', portal: 3, resto: '2ºB' }
```

Desde el punto de entrada también salen:

- `claveDeCalle`: el nombre como lo compara el callejero, sin tildes, mayúsculas ni partículas («Puerta del Sol» →
  «puerta sol»);
- `escribirCalle` y `nombreBienEscrito`: la calle bien escrita;
- `cortesPosibles`: qué es calle y qué es sitio en lo escrito;
- `CLASES_TIPO_VIA`: el diccionario de tipos de vía del INE, con 195 clases y 530 formas en castellano, catalán,
  gallego, euskera y asturiano.

`encuentrame/provincias` trae las provincias por su código postal y por su nombre (también «Orense», «Vizcaya»…).

## En el navegador

`encuentrame/navegador` no usa nada de Node, y lo que se escribe no sale del navegador. Busca igual que en Node, con
otra copia del callejero: los datos que saca `npx encuentrame exportar` de la base importada.

**Toda España, a trozos.** La base entera no cabe en el navegador (906.335 vías y 1,5 millones de tramos), así que se
exporta a trozos y se descargan solo los que hacen falta: al empezar, lo común (1,2 MB comprimido: municipios, lugares
y códigos postales), y después la provincia de la población escrita (de 0,1 a 1,4 MB) o, sin población, el trozo de
toda España con las calles que empiezan por lo escrito.

```bash
npx encuentrame exportar --base callejero.db --trozos datos/espana   # 280 ficheros JSON, 170 MB sin comprimir
```

`CallejeroPorTrozos` pide cada trozo por su nombre y busca de forma síncrona, como con la SQLite: el trozo se carga en
un Worker, con `XMLHttpRequest` síncrono, para no parar la página.

```js
// En un Worker:
import { CallejeroPorTrozos } from 'encuentrame/navegador';

const callejero = new CallejeroPorTrozos((nombre) => {
  const peticion = new XMLHttpRequest();
  peticion.open('GET', `datos/espana/${nombre}.json`, false);
  peticion.send();
  return JSON.parse(peticion.responseText);
});
callejero.buscarTexto('mayor 3 madrid'); // la misma API que en Node
```

La demo lo hace así (`demo/trabajador.js`). Responde lo mismo que la SQLite en las 622.680 consultas del corpus.

**Unos municipios, de una pieza.** Si basta con unos pocos, `--municipios` los exporta en un solo JSON que se carga
entero con `CallejeroEnMemoria` (Madrid y Barcelona capitales son 1,7 MB, 430 KB comprimidos). Los demás municipios se
siguen reconociendo como población, aunque sus calles no estén.

```js
import { CallejeroEnMemoria } from 'encuentrame/navegador';

const datos = await (await fetch('madrid-barcelona.json')).json();
const callejero = new CallejeroEnMemoria(datos);
```

## Desde la terminal

```bash
encuentrame importar [--salida callejero.db] [--provincia 28,08] [--zip caj_esp_MMAAAA.zip --tipos TiposVia.csv]
encuentrame buscar   --base callejero.db "calle del arenal 5 madrid" [--cp 28013] [--poblacion Madrid]
encuentrame sugerir  --base callejero.db "passeig de gr" --poblacion Barcelona
encuentrame info     --base callejero.db
encuentrame comprobar  --base callejero.db
encuentrame actualizar --base callejero.db
encuentrame exportar --base callejero.db --municipios 28079,08019 --salida datos.json
encuentrame exportar --base callejero.db --trozos datos/espana
encuentrame servir   --base callejero.db --puerto 8787
encuentrame consultas --base callejero.db < consultas.jsonl
```

`buscar` y `sugerir` escriben el resultado en JSON. `servir` y `consultas` atienden las consultas del
[contrato común a todas las versiones](contrato.md), por HTTP y en tanda.
