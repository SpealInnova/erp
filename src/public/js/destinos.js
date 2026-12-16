/* global alerta, boton, enrutar */
/* ------------------------------------------------------------------
   "Ir a…" de una actividad: lleva a la pantalla donde se hace, resalta el
   campo o la sección y muestra arriba de qué actividad se viene, con
   "Marcar como finalizada" y "Volver al proyecto".

   Dónde se hace cada actividad lo decide el servidor
   (src/dominio/destinosActividades.js): llega en actividad.destino
   ({ tipo, texto, enlace, seMarcaSola }). Aquí solo se navega y se pinta.

   El enlace lleva ?resaltar=<campo o data-destino>; la actividad de la
   que se viene queda en sessionStorage mientras dure la pestaña del navegador.
   ------------------------------------------------------------------ */
(function () {
  const CLAVE = "erp-destino-actividad";
  const DURACION_RESALTADO_MS = 2600;

  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  const normal = (hash) => decodeURIComponent(String(hash || "").replace(/^#/, ""));

  function leerOrigen() {
    try {
      return JSON.parse(window.sessionStorage.getItem(CLAVE) || "null");
    } catch {
      return null;
    }
  }

  function guardarOrigen(origen) {
    try {
      if (origen) window.sessionStorage.setItem(CLAVE, JSON.stringify(origen));
      else window.sessionStorage.removeItem(CLAVE);
    } catch {
      // almacenamiento no disponible: se navega igual, sin el aviso
    }
  }

  // proyecto: { id, codigo_pry }
  function irADestino(actividad, proyecto) {
    const { destino } = actividad;
    if (!destino) return;
    guardarOrigen({
      enlace: destino.enlace,
      actividadId: actividad.id,
      descripcion: actividad.descripcion,
      seMarcaSola: Boolean(destino.seMarcaSola),
      proyectoId: proyecto.id,
      codigo: proyecto.codigo_pry,
    });
    // El mismo enlace no dispara hashchange: se vuelve a pintar la ruta.
    if (normal(window.location.hash) === normal(destino.enlace)) enrutar();
    else window.location.hash = destino.enlace;
  }

  // Lo que hay que resaltar: un data-destino, un campo (id = nombre) o su contenedor .campo.
  function buscarObjetivo(contenido, valor) {
    const marcado = contenido.querySelector(`[data-destino="${CSS.escape(valor)}"]`);
    if (marcado) return { caja: marcado, control: null };
    const control =
      document.getElementById(valor) || contenido.querySelector(`[name="${CSS.escape(valor)}"]`);
    if (!control || !contenido.contains(control)) return null;
    return { caja: control.closest(".campo") || control, control };
  }

  // Abre la pestaña y los <details> que lo esconden.
  function hacerVisible(elemento) {
    const panel = elemento.closest('[role="tabpanel"]');
    if (panel && panel.hidden) {
      document.getElementById(panel.getAttribute("aria-labelledby"))?.click();
    }
    let detalles = elemento.closest("details");
    while (detalles) {
      detalles.open = true;
      detalles = detalles.parentElement?.closest("details");
    }
  }

  function resaltar(caja, control) {
    hacerVisible(caja);
    caja.classList.add("destino-resaltado");
    caja.scrollIntoView({ block: "center" });
    const foco =
      control && !control.disabled
        ? control
        : caja.querySelector("input:not([type=hidden]), select, textarea, button");
    foco?.focus({ preventScroll: true });
    window.setTimeout(() => caja.classList.remove("destino-resaltado"), DURACION_RESALTADO_MS);
  }

  function avisoDeOrigen(origen) {
    const aviso = crear("section", "destino-aviso");
    aviso.setAttribute("aria-label", "Actividad de la que vienes");
    const texto = crear("p");
    texto.append(
      "Actividad ",
      crear("b", "", `«${origen.descripcion}»`),
      ` de ${origen.codigo || "el proyecto"}. `,
      origen.seMarcaSola
        ? "Se marca sola cuando quede guardado aquí."
        : "Al terminar aquí, márcala como finalizada."
    );
    const acciones = crear("div", "destino-aviso-acciones");
    const mensaje = crear("div");
    const volver = boton(
      "Volver al proyecto",
      () => (window.location.hash = `#/proyectos/${origen.proyectoId}`),
      true
    );
    if (!origen.seMarcaSola) {
      const finalizar = boton("Marcar como finalizada", async () => {
        finalizar.disabled = true;
        // Si se finaliza tarde pide la causa; una crítica queda por aprobar (Fase 7a).
        const r = await window.actividadesCriticas.guardar(origen.proyectoId, origen.actividadId, {
          estado: "completada",
        });
        if (r.cancelado) {
          finalizar.disabled = false;
          return;
        }
        if (r.status !== 200) {
          finalizar.disabled = false;
          mensaje.replaceChildren(
            alerta("error", r.cuerpo?.error || "No se pudo marcar la actividad.")
          );
          return;
        }
        guardarOrigen(null);
        finalizar.remove();
        const porAprobar = r.cuerpo.actividad?.estado === window.actividadesCriticas.POR_APROBAR;
        texto.replaceChildren(
          "Listo: ",
          crear("b", "", `«${origen.descripcion}»`),
          porAprobar
            ? ` es crítica: quedó por aprobar en ${origen.codigo || "el proyecto"}.`
            : ` quedó finalizada en ${origen.codigo || "el proyecto"}.`
        );
        mensaje.replaceChildren();
        volver.focus();
      });
      acciones.append(finalizar);
    }
    acciones.append(volver);
    aviso.append(texto, acciones, mensaje);
    return aviso;
  }

  // La llama el enrutador (inicio.js) después de pintar cada ruta.
  function alLlegar(consulta) {
    const contenido = document.getElementById("contenido");
    if (!contenido) return;
    const origen = leerOrigen();
    if (origen && normal(origen.enlace) === normal(window.location.hash)) {
      contenido.querySelector(".destino-aviso")?.remove();
      contenido.prepend(avisoDeOrigen(origen));
    }
    const valor = new URLSearchParams(consulta).get("resaltar");
    if (!valor) return;
    const objetivo = buscarObjetivo(contenido, valor);
    if (objetivo) resaltar(objetivo.caja, objetivo.control);
  }

  window.destinos = { irADestino, alLlegar };
})();
