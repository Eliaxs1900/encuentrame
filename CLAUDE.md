# encuentrame: notas para sesiones de Claude Code

- **Qué es:** el parser de direcciones españolas, con una copia del callejero del INE. Lee también `CLAUDE.local.md`
  si está (lo que no va en el repositorio).
- **Idioma:** todo en castellano: identificadores, API, estados, campos, columnas de la base, ficheros, comentarios,
  mensajes y docs. Sin tildes ni eñes en los identificadores (`codigoPostal`, `anadir`).
- **Código fácil:** funciones cortas que hacen una cosa, nombres que se leen como frases, constantes con nombre en vez
  de números sueltos y nada repetido (lo común de las herramientas está en `herramientas/comun.mjs`).
- **TSDoc en la API pública:** todo lo que sale de los puntos de entrada lleva su comentario, con `@param nombre - …`
  por parámetro y `@returns …` si devuelve algo. Lo comprueba `npm run tsdoc` (y `npm test`). Lo de dentro, con un
  comentario corto cuando el nombre no lo dice todo.
- **Ejemplos y pruebas:** en el README, la API, la demo y las pruebas que se inventan, solo calles conocidas de Madrid y
  Barcelona (la calle Mayor, la del Arenal, el passeig de Gràcia…). Cuando lo que se prueba o se mide es una vía
  concreta del callejero (la calidad, un nombre en otra lengua), se cita tal como la trae el INE: son datos públicos.
  Nunca direcciones de nadie, ni las usadas para probar a mano.
- **Stack:** Node ≥ 26 (lo probado), TypeScript que Node ejecuta tal cual (solo sintaxis borrable, imports con `.ts`), sin
  dependencias en tiempo de ejecución. `npm run build` compila a `dist/` con sus `.d.ts`. Se compila con TypeScript 7;
  la 5.9 (`typescript-api`) solo está por su API, para el TSDoc. Las dos traen un `tsc`: usa `npm run typecheck` y
  `npm run build`, que llaman a la 7, no `npx tsc`.
- **Comprobar:**
  - `npm run typecheck`, `npm run lint` (Biome; también da formato al Markdown), `npm run tsdoc` y `npm test`;
  - con la base real: `CALLEJERO_REAL=/ruta/callejero.db npm test`;
  - si el cambio toca el reconocimiento, también la exhaustiva (`herramientas/callejero-exhaustivo.mjs`). Compárala
    con la anterior: los falsos positivos no pueden subir.
- **Red:** solo se descarga la página y el fichero público del INE (`importar`, `comprobar` y `actualizar`). Nada más
  sale de la máquina: ninguna dirección.
- **No se suben** las bases (`*.db`) ni los zips del INE.
- **Trabajo:** en una rama, con un PR contra `main`. No se mergea sin el «sí» de Elías.
