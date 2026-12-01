// Cómo se ve un momento de la demo, como los campos de dirección de un formulario de verdad:
// - mientras se escribe, debajo de «Dirección», las calles que siguen valiendo (`sugerir`), con lo que añade cada una a
//   lo escrito en negrita y cuántas más hay; si lo último escrito ya no casa, las de antes con un aviso; si no hay
//   ninguna, lo dice;
// - al salir del campo (o con ↩), lo que dice el callejero de la dirección entera (`buscarTexto`): encontrada, a
//   elegir, parecidas o por qué no está; nunca un hueco en blanco;
// - y los campos que se rellenan: código postal, población y provincia.
// Lo usan la página interactiva (index.html) y la de los GIFs (fotograma.html), así que se ven igual. No depende de la
// lengua de la librería: solo de las respuestas del contrato (docs/contrato.md).
//
// Es un script normal (no un módulo) para que funcione también abierto como fichero, que es como se hacen los GIFs.
// Deja sus funciones en `globalThis.DemoEncuentrame` (también `plegar`, que usa la página interactiva).
(() => {
  // Los iconos, dibujados (la fuente no trae ⌘, ⌫ ni ↩, y así no se cuela ninguna fuente del sistema).
  const trazo = (d, ancho = 22) =>
    `<svg viewBox="0 0 24 24" width="${ancho}" height="${ancho}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const TECLAS = {
    '⌫': trazo('M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7z M12 9.5l5 5 M17 9.5l-5 5'),
    '↩': trazo('M20 5v7a3 3 0 0 1-3 3H5 M9 11l-4 4 4 4'),
    '↓': trazo('M12 5v14 M6 13l6 6 6-6'),
    '↑': trazo('M12 19V5 M6 11l6-6 6 6'),
    '⇥': trazo('M4 12h14 M13 6l6 6-6 6 M21 5v14'),
    '⌘V': `${trazo('M9 9V6.5A2.5 2.5 0 1 0 6.5 9H9z M9 9h6 M9 9v6 M15 9V6.5A2.5 2.5 0 1 1 17.5 9H15z M15 9v6 M15 15h2.5A2.5 2.5 0 1 1 15 17.5V15z M15 15H9 M9 15v2.5A2.5 2.5 0 1 1 6.5 15H9z')}V`,
  };
  const PIN = trazo(
    'M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7z M12 6.6a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8z',
    18,
  );

  const conTexto = (etiqueta, texto, clase) => {
    const elemento = document.createElement(etiqueta);
    if (clase) elemento.className = clase;
    elemento.textContent = texto;
    return elemento;
  };
  /** «28013 Madrid (Madrid)». */
  const sitio = (d) =>
    `${[d.codigoPostal, d.poblacion].filter(Boolean).join(' ')}${d.provincia ? ` (${d.provincia})` : ''}`;
  // Como la librería: sin tildes ni mayúsculas, la ele geminada como «ll» y las siglas sin puntos.
  const plegar = (texto) =>
    texto
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/l[.·•‧]l|ŀl/g, 'll')
      .replace(/(?<![\p{L}\p{N}])(?:\p{L}\.){2,}/gu, (sigla) => sigla.replaceAll('.', ''));

  /** La calle, con lo que añade a lo escrito en negrita (lo escrito ya se repite en todas). */
  function conLoQueAnade(calle, escrito) {
    const palabras = plegar(escrito)
      .replace(/[^\p{L}\p{N} ]/gu, ' ')
      .split(' ')
      .filter(Boolean);
    const caja = conTexto('span', '');
    for (const trozo of calle.split(/(\s+)/)) {
      if (!trozo.trim()) {
        caja.append(trozo);
        continue;
      }
      const plegado = plegar(trozo);
      const igual = palabras.reduce((mas, p) => (plegado.startsWith(p) && p.length > mas ? p.length : mas), 0);
      caja.append(trozo.slice(0, igual), conTexto('strong', trozo.slice(igual)));
    }
    return caja;
  }

  let siguienteId = 0;
  /** Una opción: la calle en una línea y, debajo, el código postal, la población y la provincia. */
  function opcion(direccion, { activa, escrito, alElegir }) {
    const fila = conTexto('div', '', activa ? 'opcion activa' : 'opcion');
    fila.id = `opcion-${++siguienteId}`;
    fila.setAttribute('role', 'option');
    fila.setAttribute('aria-selected', String(Boolean(activa)));
    const pin = conTexto('span', '', 'pin');
    pin.innerHTML = PIN;
    const calle = escrito === undefined ? conTexto('span', direccion.calle) : conLoQueAnade(direccion.calle, escrito);
    calle.classList.add('calle');
    const textos = conTexto('span', '', 'textos');
    textos.append(calle, conTexto('span', sitio(direccion), 'sitio'));
    fila.append(pin, textos);
    if (alElegir) {
      // Que el campo no pierda el foco (y no se busque al salir): se elige con el ratón sin soltar el campo.
      fila.addEventListener('mousedown', (evento) => {
        evento.preventDefault();
        alElegir();
      });
      // Un clic sin ratón (un lector de pantalla) no trae `mousedown`.
      fila.addEventListener('click', (evento) => {
        if (evento.detail === 0) alElegir();
      });
    }
    return fila;
  }

  /** La dirección que se quiere encontrar (en los GIFs). */
  function pintarObjetivo(raiz, objetivo) {
    raiz.querySelector('[data-objetivo-calle]').textContent = objetivo.calle;
    raiz.querySelector('[data-objetivo-sitio]').textContent = `· ${objetivo.sitio}`;
  }

  /** El campo «Dirección» dibujado, con su cursor y la tecla que se pulsa (en los GIFs). */
  function pintarEntrada(entrada, { texto, cursor, tecla }) {
    entrada.replaceChildren();
    if (texto) entrada.append(document.createTextNode(texto));
    entrada.append(conTexto('span', '', cursor ? 'cursor' : 'cursor apagado'));
    if (tecla) {
      const caja = conTexto('span', '', 'tecla');
      if (TECLAS[tecla]) caja.innerHTML = TECLAS[tecla];
      else caja.textContent = tecla;
      entrada.append(caja);
    }
  }

  /** Lo que dice el callejero de la dirección entera, cuando no es una dirección ni una lista. */
  const AVISOS = {
    cargando: () => 'Cargando el callejero…',
    buscando: () => 'Buscando la dirección en el callejero…',
    ninguna: () => 'No la encuentro en el callejero, ni nada parecido. Revisa la calle y la población.',
    'falta-poblacion': () =>
      'Hay muchas calles así en España: escribe también la población (o el código postal) para encontrarla.',
    dejada: () => 'Lo he dejado como estaba.',
    'sin-base': () =>
      'No hay callejero que consultar: falta la base o es de otra versión, y hay que volver a importarla.',
    fallo: ({ motivo }) => `No se ha podido buscar: ${motivo}`,
    'sin-cargar': ({ motivo }) => `No se ha podido cargar el callejero: ${motivo}`,
  };
  const tituloDeElegir = ({ parecidas, opciones }) =>
    parecidas
      ? 'No la encuentro tal cual. ¿Es alguna de estas?'
      : opciones.length === 1
        ? '¿Es esta? Elígela o déjalo como está'
        : `Hay ${opciones.length} posibles: elige una`;

  /** Encima de las calles, mientras se escribe: lo que se sabe ya de la dirección entera. */
  const tituloDeDirecciones = ({ tipo, resultados }) =>
    tipo === 'encontrada'
      ? 'La dirección'
      : tipo === 'parecidas'
        ? 'Tal cual no está; se parecen'
        : `Hay ${resultados.length} posibles`;

  /**
   * La lista de opciones, con su rol y su nombre para el lector de pantalla (`filas` corta la lista en los GIFs). El
   * `id` lo enlaza con el campo (`aria-controls`).
   */
  function lista(direcciones, filas, crear, { id, nombre }) {
    const caja = conTexto('div', '', 'lista');
    caja.id = id;
    caja.setAttribute('role', 'listbox');
    caja.setAttribute('aria-label', nombre);
    direcciones.slice(0, filas).forEach((direccion, i) => {
      caja.append(crear(direccion, i));
    });
    return caja;
  }

  /**
   * Debajo de «Dirección»: las sugerencias mientras se escribe, o lo que dice el callejero de la dirección entera.
   * `acciones` (solo en la página interactiva): `elegirSugerencia(i)`, `elegirOpcion(i)` y `dejar()`.
   */
  function pintarDebajo(debajo, momento, acciones) {
    debajo.replaceChildren();
    const filas = Number(debajo.dataset.filas) || Number.POSITIVE_INFINITY;
    const { sugerencias, busqueda, alcance, direcciones } = momento;
    const fuera = alcance ? ` Esta demo solo trae ${alcance}.` : '';
    const enteras = direcciones?.resultados?.length ? Math.min(direcciones.resultados.length, filas) : 0;
    if (sugerencias?.abierta || enteras > 0) {
      const tarjeta = conTexto('div', '', 'desplegable');
      if (enteras > 0) {
        tarjeta.append(conTexto('p', tituloDeDirecciones(direcciones), 'titulo'));
        tarjeta.append(
          lista(
            direcciones.resultados,
            filas,
            (direccion, i) =>
              opcion(direccion, {
                activa: i === sugerencias?.activa,
                alElegir: acciones && (() => acciones.elegirDireccion(i)),
              }),
            { id: 'lista-de-direcciones', nombre: tituloDeDirecciones(direcciones) },
          ),
        );
      }
      if (sugerencias?.abierta && sugerencias.vieja)
        tarjeta.append(conTexto('p', 'Ninguna coincide con lo último escrito; estas son las de antes.', 'nota arriba'));
      if (sugerencias?.abierta && sugerencias.vacia && enteras === 0)
        tarjeta.append(
          conTexto(
            'p',
            `Ninguna calle del callejero${alcance ? '' : ' (España)'} coincide con lo escrito. Al salir del campo se busca la dirección entera y, si hay alguna parecida, se ofrece.${fuera}`,
            'nota',
          ),
        );
      if (sugerencias?.abierta && sugerencias.items.length > 0 && enteras > 0)
        tarjeta.append(conTexto('p', 'Calles', 'titulo'));
      if (sugerencias?.abierta && sugerencias.items.length > 0)
        tarjeta.append(
          lista(
            sugerencias.items,
            filas,
            (direccion, i) =>
              opcion(direccion, {
                activa: i + enteras === sugerencias.activa,
                escrito: sugerencias.escrito ?? '',
                alElegir: acciones && (() => acciones.elegirSugerencia(i)),
              }),
            { id: 'lista-de-calles', nombre: 'Calles que coinciden' },
          ),
        );
      const mas = sugerencias?.abierta ? sugerencias.total - Math.min(sugerencias.items.length, filas) : 0;
      if (mas > 0) tarjeta.append(conTexto('p', `${mas} más: sigue escribiendo para afinar`, 'nota abajo'));
      debajo.append(tarjeta);
      return;
    }
    if (!busqueda) return;
    if (busqueda.tipo === 'elegir') {
      const tarjeta = conTexto('div', '', 'desplegable');
      tarjeta.append(conTexto('p', tituloDeElegir(busqueda), 'titulo'));
      tarjeta.append(
        lista(
          busqueda.opciones,
          filas,
          (direccion, i) =>
            opcion(direccion, {
              activa: i === busqueda.activa,
              alElegir: acciones && (() => acciones.elegirOpcion(i)),
            }),
          { id: 'lista-de-opciones', nombre: tituloDeElegir(busqueda) },
        ),
      );
      const pie = conTexto('div', '', 'pie-de-lista');
      const dejar = conTexto(acciones ? 'button' : 'span', 'Dejarlo como está', 'dejar');
      if (acciones) {
        dejar.type = 'button';
        // Como las opciones: al pulsar, sin quitarle el foco al campo; con el teclado (↩ o espacio), con su clic.
        dejar.addEventListener('mousedown', (evento) => {
          evento.preventDefault();
          acciones.dejar();
        });
        dejar.addEventListener('click', (evento) => {
          if (evento.detail === 0) acciones.dejar();
        });
      }
      pie.append(dejar);
      tarjeta.append(pie);
      debajo.append(tarjeta);
      return;
    }
    if (busqueda.tipo === 'encontrada' || busqueda.tipo === 'elegida') {
      const linea = conTexto('p', '', 'encontrada');
      linea.innerHTML = PIN;
      const que = busqueda.tipo === 'encontrada' ? 'Dirección encontrada' : 'Dirección elegida';
      linea.append(conTexto('span', `${que}: ${busqueda.direccion.calle} · ${sitio(busqueda.direccion)}`));
      const cita = conTexto('p', 'Callejero: ', 'cita');
      cita.append(conTexto('span', momento.atribucion ?? ''));
      debajo.append(linea, cita);
      return;
    }
    const aviso = AVISOS[busqueda.tipo];
    if (!aviso) return;
    debajo.append(conTexto('p', aviso(busqueda) + (busqueda.tipo === 'ninguna' ? fuera : ''), 'aviso'));
  }

  /** Los campos que se rellenan: cajas en los GIFs o campos de verdad en la página interactiva. */
  function pintarCampos(cajas, campos, rellenos = {}) {
    for (const [nombre, caja] of Object.entries(cajas)) {
      const valor = campos?.[nombre] ?? '';
      if ('value' in caja) {
        if (caja.value !== valor) caja.value = valor;
      } else caja.textContent = valor;
      caja.classList.toggle('relleno', Boolean(valor && rellenos[nombre]));
    }
  }

  globalThis.DemoEncuentrame = { pintarObjetivo, pintarEntrada, pintarDebajo, pintarCampos, plegar };
})();
