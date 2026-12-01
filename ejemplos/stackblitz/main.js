// Prueba la API de «encuentrame» con toda España: cambia los textos y guarda; la página vuelve a preguntar.
// Las respuestas son las de la librería de verdad (docs/api.md), con el callejero del INE cargado a trozos.
import { abrirCallejero, mostrar } from './callejero.js';

const callejero = await abrirCallejero();

// Lo escrito tal cual, con erratas: «parecidas» si no está tal cual.
mostrar('buscarTexto', await callejero.buscarTexto('c/ del arneal 5, 2ºB madird'));

// Varias posibles: «elegir».
mostrar('buscarTexto', await callejero.buscarTexto('mayor 3 madrid'));

// Con pistas de otros campos.
mostrar('buscarTexto', await callejero.buscarTexto('passeig de gracia 43', { poblacion: 'Barcelona' }));

// Mientras se escribe: las calles que siguen valiendo.
mostrar('sugerir', await callejero.sugerir({ texto: 'calle del aren', poblacion: 'Madrid' }));

// La cita que pide la licencia del INE.
mostrar('atribucion', await callejero.atribucion());
