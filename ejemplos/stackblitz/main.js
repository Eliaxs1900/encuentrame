// Prueba la API de «encuentrame» con toda España: cambia las consultas y guarda; la página vuelve a preguntar.
// `probar('buscarTexto', texto)` llama a `callejero.buscarTexto(texto)` y pinta la llamada y lo que responde (la
// librería de verdad, docs/api.md, con el callejero del INE cargado a trozos).
import { probar } from './callejero.js';

// Lo escrito tal cual, con erratas: «parecidas» si no está tal cual.
await probar('buscarTexto', 'c/ del arneal 5, 2ºB madird');

// Varias posibles: «elegir».
await probar('buscarTexto', 'mayor 3 madrid');

// Con pistas de otros campos.
await probar('buscarTexto', 'passeig de gracia 43', { poblacion: 'Barcelona' });

// Mientras se escribe: las calles que siguen valiendo.
await probar('sugerir', { texto: 'calle del aren', poblacion: 'Madrid' });

// La cita que pide la licencia del INE.
await probar('atribucion');
