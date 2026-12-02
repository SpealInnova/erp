/* global boton, formularioSucio:writable */
/* ------------------------------------------------------------------
   Filas compactas que se expanden: lo común de las listas de Proyectos,
   Clientes y Cotizaciones.

   Una lista (crearLista) recuerda qué fila está abierta: se conserva al
   volver de una ficha o al recargar. Solo hay una abierta a la vez, porque
   los campos del panel usan los mismos id que la ficha. Si el panel tiene
   datos sin guardar, se pregunta antes de perderlos.

   Usa funciones de la aplicación (se llaman al pintar, cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const UN_DIA_MS = 24 * 60 * 60 * 1000;
  const MESES = [
    "ene",
    "feb",
    "mar",
    "abr",
    "may",
    "jun",
    "jul",
    "ago",
    "sep",
    "oct",
    "nov",
    "dic",
  ];

  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  function celda(clase, ...hijos) {
    const c = crear("div", `pcard-celda ${clase}`);
    c.append(...hijos);
    return c;
  }

  function hoyLocal() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }

  // Fecha de la BD tal cual (AAAA-MM-DD), sin correrla por zona horaria.
  function deISO(valor) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor ? String(valor) : "");
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }

  function diasEntre(desde, hasta) {
    return Math.round((hasta - desde) / UN_DIA_MS);
  }

  function fechaCorta(d) {
    if (!d) return "—";
    const anio = d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`;
    return `${d.getDate()} ${MESES[d.getMonth()]}${anio}`;
  }

  function plural(n, uno, varios) {
    return `${n} ${n === 1 ? uno : varios}`;
  }

  // Pesos en corto para la fila ($12,5 M); el valor completo va en el título.
  function pesosCortos(valor) {
    if (Math.abs(valor) < 1e6) return `$${Math.round(valor).toLocaleString("es-CO")}`;
    return `$${(valor / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 1 })} M`;
  }

  function pesosCompletos(valor) {
    return `$${Math.round(valor).toLocaleString("es-CO")}`;
  }

  // Un bloque del panel con su título.
  function seccion(titulo, clase = "") {
    const s = crear("section", `pdet-bloque ${clase}`.trim());
    s.append(crear("h4", "", titulo));
    return s;
  }

  // Las piezas de la ficha traen su propia tarjeta y márgenes: en el panel
  // pasan a ser un bloque.
  function ajustarPieza(pieza) {
    pieza.className = "pdet-bloque";
    pieza.removeAttribute("style");
    const titulo = pieza.querySelector("h3");
    if (titulo) titulo.replaceWith(crear("h4", "", titulo.textContent));
    return pieza;
  }

  // "nombre" completa la pregunta: "…cambios sin guardar en <este proyecto>".
  function crearLista({ nombre }) {
    let abierta = null; // id de la fila expandida
    let filas = [];

    function puedeDescartar() {
      if (!formularioSucio) return true;
      const continuar = window.confirm(
        `Tienes cambios sin guardar en ${nombre}. Si continúas, se perderán. ¿Deseas continuar?`
      );
      if (continuar) formularioSucio = false;
      return continuar;
    }

    /**
     * Una fila con su panel:
     *  - id: del registro.
     *  - alAbrir(): botón "Abrir" (la ficha).
     *  - pintarPanel(contenedor): llena el panel cada vez que se expande.
     * Devuelve { id, art, mostrar, pintar }.
     */
    function crearFila({ id, alAbrir, pintarPanel }) {
      const art = crear("article", "pcard");
      const cab = crear("div", "pcard-cab");
      const acciones = crear("div", "pcard-acciones");
      const abrir = boton("Abrir", alAbrir, true);
      const det = crear("div", "pcard-det");
      det.id = `pcard-det-${id}`;
      det.hidden = true;
      const chevron = crear("button", "boton-icono pcard-chev", "›");
      chevron.type = "button";
      chevron.setAttribute("aria-controls", det.id);
      chevron.setAttribute("aria-expanded", "false");
      acciones.append(abrir, chevron);
      cab.append(acciones);
      art.append(cab, det);

      // Solo se reemplazan las celdas: el foco de los botones no se pierde.
      function pintar({ semaforo, textoAbrir, textoDetalle, celdas }) {
        art.dataset.semaforo = semaforo;
        abrir.setAttribute("aria-label", textoAbrir);
        chevron.setAttribute("aria-label", textoDetalle);
        cab.querySelectorAll(":scope > .pcard-celda").forEach((c) => c.remove());
        acciones.before(...celdas);
      }

      function mostrar(visible) {
        abierta = visible ? id : null;
        det.hidden = !visible;
        art.classList.toggle("abierta", visible);
        chevron.setAttribute("aria-expanded", String(visible));
        det.replaceChildren();
        if (!visible) return;
        const contenido = crear("div", "pdet");
        det.append(contenido);
        pintarPanel(contenido);
      }

      function alternar() {
        if (!puedeDescartar()) return;
        if (!det.hidden) {
          mostrar(false);
          return;
        }
        filas.filter((otra) => otra.id === abierta).forEach((otra) => otra.mostrar(false));
        mostrar(true);
      }
      chevron.addEventListener("click", alternar);
      // toda la fila abre y cierra; no al seleccionar texto ni en sus botones
      cab.addEventListener("click", (evento) => {
        if (evento.target.closest("button, a") || String(window.getSelection())) return;
        alternar();
      });

      const fila = { id, art, mostrar, pintar };
      filas.push(fila);
      return fila;
    }

    return {
      crearFila,
      puedeDescartar,
      abierta: () => abierta,
      // Antes de pintar otra página: las filas anteriores ya no existen.
      vaciar() {
        filas = [];
      },
      // La que estaba abierta sigue abierta al volver a la lista o recargarla.
      reabrir() {
        filas.find((f) => f.id === abierta)?.mostrar(true);
      },
      // El registro del panel ya no existe (se eliminó).
      olvidar() {
        formularioSucio = false;
        abierta = null;
      },
    };
  }

  window.filasExpandibles = {
    ajustarPieza,
    celda,
    crear,
    crearLista,
    deISO,
    diasEntre,
    fechaCorta,
    hoyLocal,
    pesosCompletos,
    pesosCortos,
    plural,
    seccion,
  };
})();
