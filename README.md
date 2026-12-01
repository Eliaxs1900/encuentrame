<h1 align="center">«encuentrame»</h1>

<p align="center"><strong>El parser de direcciones de confianza.</strong></p>

<p align="center">
  Escribes la dirección como te salga, con prisas y con erratas.<br>
  Te devuelve la buena: la calle bien escrita, el código postal, la población y la provincia.
</p>

<p align="center">
  <img src="docs/imagenes/escribir-con-erratas.gif" width="760"
       alt="Arriba, la dirección que se quiere encontrar: C/ del Arenal, 5, 2ºB, 28013 Madrid. Abajo se escribe «c/ del arneal» y ninguna calle coincide; se corrige a «arenal», se escribe «madird» y salen las parecidas; se corrige a «madrid» y la dirección sale encima de las calles. Se elige, se rellenan el código postal, la población y la provincia, se escribe el número y la dirección queda encontrada.">
</p>

> **Sin tilde a propósito.** Se lee «encuéntrame», pero npm no admite tildes en el nombre de un paquete.

## Para qué sirve

Pedir una dirección en un formulario es fácil; que llegue bien, no. La gente escribe «c/ del arenal 5 madrid», se come
una letra, no se sabe el código postal o pone la provincia donde va la población. Y una dirección mal escrita es un
envío que no llega.

«encuentrame» lee lo que se escribe y lo busca en una copia del **Callejero del Censo Electoral del INE**, que tiene todas
las calles de España con sus números y sus códigos postales. Solo da por buena una dirección que existe de verdad.

## De confianza

- **No se inventa nada.** Si duda, no elige: devuelve las posibles (la calle y la plaza Mayor) o las que se parecen,
  para que elija la persona.
- **Está medida con toda España.** Se ha buscado cada calle de España con números escrita con cada forma de su tipo de
  vía: 5,9 millones de búsquedas. El 99,86 % dan justo lo esperado y solo 4 dan un código postal equivocado, las cuatro
  en la misma calle. [Cómo se midió](docs/calidad.md).
- **No le pregunta a nadie.** La copia del callejero está en tu servidor, en una base SQLite, o en el navegador de quien
  escribe. Ninguna dirección sale de ahí.
- **Es rápida.** 0,18 ms de media por búsqueda: se puede buscar a cada letra.

## Pruébala

**[Pruébala aquí](https://eliaxs1900.github.io/encuentrame/demo/)** con cualquier calle de España. Funciona en tu
navegador: lo que escribes no sale de él.

Para probar la API desde el código, **[ábrela en StackBlitz](https://stackblitz.com/github/Eliaxs1900/encuentrame/tree/main/ejemplos/stackblitz?file=main.js)**:
escribes una dirección o cambias el código y ves lo que responde, con toda España.

Para tenerla en local, en una copia del repositorio: `npm install`,
`node src/terminal.ts importar --salida callejero.db` y `node herramientas/servir-demo.mjs --base callejero.db`; luego,
`http://127.0.0.1:8787/demo/`.

## Empezar

Necesitas Node 26 o más. No tiene dependencias.

```bash
npm install github:Eliaxs1900/encuentrame
npx encuentrame importar --salida callejero.db
```

`importar` descarga el callejero del INE (unos 50 MB) y en unos segundos lo convierte en una base de unos 96 MB. El INE
lo publica en enero y en julio: `npx encuentrame comprobar` dice si tu copia está al día y `npx encuentrame
actualizar` la pone al día. Nada se actualiza solo si no lo pides.

```js
import { Callejero } from 'encuentrame';

const callejero = new Callejero('callejero.db');
callejero.buscarTexto('c/ del arenal 5, 2ºB madrid');
// → { estado: 'encontrada',
//     resultados: [{ calle: 'C/ del Arenal, 5, 2ºB', codigoPostal: '28013', poblacion: 'Madrid', provincia: 'Madrid' }] }
```

En el navegador, sin servidor, `CallejeroPorTrozos` busca en toda España y descarga solo los trozos del callejero que
necesita. Está en [la API](docs/api.md#en-el-navegador).

## Qué te contesta

`buscarTexto` devuelve un `estado` y, según el estado, una dirección o varias:

| `estado`     | Qué quiere decir                             | Qué puedes hacer                                 |
| ------------ | -------------------------------------------- | ------------------------------------------------ |
| `encontrada` | Hay una y solo una                           | Rellenar los campos                              |
| `elegir`     | Hay de 2 a 8 posibles                        | Que elija la persona                             |
| `parecidas`  | Tal cual no está, pero alguna se le parece   | Ofrecerlas                                       |
| `ninguna`    | No hay ninguna, o hay demasiadas para elegir | Pedir más datos: la población o el código postal |

**Cuando duda, no elige.** En Madrid hay calle Mayor y plaza Mayor, las dos con un 3: devuelve las dos y elige la
persona.

<p align="center">
  <img src="docs/imagenes/elegir-entre-varias.gif" width="760"
       alt="Se busca la Plaza Mayor, 3 de Madrid. Se escribe «mayor 3 madrid» y, al pararse, salen dos posibles: la plaza Mayor, 3 (28012) y la calle Mayor, 3 (28013). Al buscar, se baja con las flechas, se elige la plaza y se rellenan el código postal, la población y la provincia.">
</p>

**Mientras se escribe, sugiere calles** (`sugerir`): las que siguen valiendo con lo escrito, de toda España o de la
población que se haya puesto. La avinguda de Madrid es de Barcelona, y que se llame «Madrid» no la despista.

<p align="center">
  <img src="docs/imagenes/pegar-y-completar.gif" width="760"
       alt="Se busca la Avinguda de Madrid, 3 de Barcelona. Se pega «Avinguda de Madrid» y salen las de toda España; se escribe «barcelona» y salen dos posibles, una por código postal. Se elige la del 08028 y se rellenan el código postal, la población y la provincia; se escribe el 3 y la dirección queda encontrada.">
</p>

Todo lo demás está en [la API](docs/api.md).

## Estado

Versión 0.0.1: primera iteración de la API pública. Si algo no funciona o echas algo en falta, abre un
[issue](https://github.com/Eliaxs1900/encuentrame/issues).

## Licencias y fuentes

- **El código:** EUPL v. 1.2. Copyright © 2026 Elías Martín ([Eliaxs1900](https://github.com/Eliaxs1900)). El texto
  oficial está en [LICENCIA](LICENCIA) y, en inglés, en [LICENSE](LICENSE).
- **Los datos:** del INE (Callejero del Censo Electoral y Relación de tipos de vía), con licencia
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es), también los que van en el repositorio. Quien los
  use ha de citar la fuente: `atribucion()` da el texto, por ejemplo «INE, Callejero del Censo Electoral (julio de
  2026)».

El detalle de cada fuente está en [docs/licencias.md](docs/licencias.md).
