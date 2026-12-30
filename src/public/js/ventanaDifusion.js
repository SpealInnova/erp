/* ------------------------------------------------------------------
   Ventana de los mensajes de difusión (2026-12-30). La usan el ERP
   (difusiones.js) y la página del operario (produccionOperario.js), por eso
   no depende de nada más.

   - Va encima de todo, con el fondo oscuro, y solo se cierra con
     "Entendido": ni Esc ni un clic afuera. Si el navegador la cierra de
     todas formas (Esc repetido), se vuelve a abrir.
   - Con varios mensajes, uno a la vez, del más antiguo al más nuevo
     ("1 de 3").
   - El botón se activa un segundo después de aparecer y el foco va al
     título: un Enter o un clic que ya venía no la cierra sin leerla.

   window.ventanaDifusion.mostrar(lista, { confirmar }):
     lista: [{ id, titulo, mensaje, enviado_en, enviado_por: { nombre, cargo } }]
     confirmar(difusion): promesa; null si quedó, o el texto del error (la
     ventana sigue abierta con el error y el botón para reintentar).
   ------------------------------------------------------------------ */
(function () {
  const ESPERA_BOTON_MS = 1000;
  const FORMATO = new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "medium",
    timeStyle: "short",
  });

  let cola = [];
  let confirmarActual = null;
  let total = 0;
  let dialogo = null;

  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined && texto !== null) el.textContent = texto;
    return el;
  }

  function textoFecha(valor) {
    const fecha = new Date(valor);
    return Number.isNaN(fecha.getTime()) ? "" : FORMATO.format(fecha);
  }

  function remitente(d) {
    const quien = d.enviado_por || {};
    return [quien.nombre, quien.cargo].filter(Boolean).join(" · ");
  }

  function pintar() {
    const d = cola[0];
    const numero = total - cola.length + 1;
    dialogo.replaceChildren();
    dialogo.setAttribute("aria-labelledby", "difusion-titulo");
    dialogo.setAttribute("aria-describedby", "difusion-mensaje");

    const cabecera = crear("div", "difusion-cabecera");
    cabecera.append(crear("span", "difusion-etiqueta", "📢 Mensaje de difusión"));
    if (total > 1) cabecera.append(crear("span", "difusion-contador", `${numero} de ${total}`));

    const titulo = crear("h2", "difusion-titulo", d.titulo);
    titulo.id = "difusion-titulo";
    titulo.tabIndex = -1;

    const meta = crear("p", "difusion-remitente");
    const de = remitente(d);
    meta.textContent = [de && `De: ${de}`, textoFecha(d.enviado_en)].filter(Boolean).join(" — ");

    const mensaje = crear("div", "difusion-mensaje", d.mensaje);
    mensaje.id = "difusion-mensaje";

    const error = crear("p", "difusion-error");
    error.setAttribute("role", "alert");
    error.hidden = true;

    const entendido = crear("button", "boton difusion-entendido", "Entendido");
    entendido.type = "button";
    entendido.disabled = true;
    setTimeout(() => (entendido.disabled = false), ESPERA_BOTON_MS);
    entendido.addEventListener("click", async () => {
      entendido.disabled = true;
      error.hidden = true;
      let problema;
      try {
        problema = await confirmarActual(d);
      } catch {
        problema = "No se pudo guardar. Revisa la conexión e intenta de nuevo.";
      }
      if (problema) {
        error.textContent = problema;
        error.hidden = false;
        entendido.disabled = false;
        return;
      }
      cola.shift();
      if (cola.length) {
        pintar();
      } else {
        cerrar();
      }
    });

    dialogo.append(cabecera, titulo, meta, mensaje, error, entendido);
    titulo.focus();
  }

  function cerrar() {
    const d = dialogo;
    dialogo = null;
    total = 0;
    d.close();
    d.remove();
  }

  function crearDialogo() {
    const d = crear("dialog", "difusion-ventana");
    d.setAttribute("aria-modal", "true");
    // Esc: no cierra.
    d.addEventListener("cancel", (evento) => evento.preventDefault());
    // Si el navegador la cerró igual, vuelve mientras queden mensajes.
    d.addEventListener("close", () => {
      if (dialogo === d && cola.length) setTimeout(() => d.isConnected && d.showModal(), 0);
    });
    document.body.append(d);
    d.showModal();
    return d;
  }

  function mostrar(lista, { confirmar }) {
    const nuevos = (lista || []).filter((d) => !cola.some((c) => c.id === d.id));
    if (!nuevos.length) return;
    confirmarActual = confirmar;
    cola = [...cola, ...nuevos];
    total += nuevos.length;
    if (dialogo) {
      // Ya hay uno abierto: solo cambia el "1 de N".
      const contador = dialogo.querySelector(".difusion-contador");
      const numero = total - cola.length + 1;
      if (contador) contador.textContent = `${numero} de ${total}`;
      else {
        dialogo
          .querySelector(".difusion-cabecera")
          ?.append(crear("span", "difusion-contador", `${numero} de ${total}`));
      }
      return;
    }
    dialogo = crearDialogo();
    pintar();
  }

  window.ventanaDifusion = { mostrar, abierta: () => Boolean(dialogo) };
})();
