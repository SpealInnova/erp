/* global alerta, api, boton, construirCampo, formatearMoneda, obtenerProyectos, pill,
   textoEstadoCotizacion, tipoPillCotizacion */
/* ------------------------------------------------------------------
   Cotizaciones del proyecto y presupuesto automático (Fase 4, decisiones
   del 2026-12-10).

   Cada cotización es de un solo proyecto; un proyecto puede tener varias (la
   de origen y las adicionales). El presupuesto es la suma, antes de IVA, de
   las cotizaciones aceptadas del proyecto y no se edita a mano; sin
   cotizaciones aceptadas sigue siendo manual.

   - seccionCotizacionesProyecto: sección de la ficha del proyecto (pestaña
     "Datos y versiones"), con Ligar, Nueva cotización adicional y Quitar.
   - bloqueProyectoCotizacion: bloque "Proyecto" de la cotización; una
     aceptada sin proyecto ofrece Crear proyecto o Ligar a uno del cliente.

   Las reglas son del servidor (src/dominio/comercialEntrega.js); aquí solo se
   pintan y se piden. Usa funciones de la aplicación (se llaman al pintar,
   cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const { crear } = window.filasExpandibles;

  const pesos = (valor) => `$${formatearMoneda(Number(valor) || 0)}`;
  const activo = (proyecto) => !["cerrado", "cancelado"].includes(proyecto.estado);
  const TIPOS_REQUISITO = {
    tecnico: "Técnico",
    comercial: "Comercial",
    contractual: "Contractual",
  };

  // Fase 7d (fila 3.1): lo que el cliente pidió en las cotizaciones del proyecto (sin las
  // rechazadas), por tipo y con la cotización de la que viene.
  function bloqueRequisitosCliente(requisitos) {
    const bloque = crear("div", "requisitos-cliente");
    bloque.dataset.destino = "requisitos_cliente";
    bloque.style.marginTop = "16px";
    bloque.append(crear("h4", "", "Requisitos del cliente"));
    if (!requisitos.length) {
      bloque.append(
        crear("p", "muted", "Las cotizaciones del proyecto no tienen requisitos del cliente.")
      );
      return bloque;
    }
    const t = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    ["Tipo", "Requisito", "Cotización"].forEach((texto) => {
      const th = crear("th", "", texto);
      th.scope = "col";
      cabecera.append(th);
    });
    const thead = crear("thead");
    thead.append(cabecera);
    const cuerpo = crear("tbody");
    requisitos.forEach((r) => {
      const fila = crear("tr");
      const enlace = crear("a", "", r.numero_cotizacion);
      enlace.href = `#/cotizaciones/${r.cotizacion_id}`;
      const tdCot = crear("td");
      tdCot.append(
        enlace,
        " ",
        pill(textoEstadoCotizacion(r.estado), tipoPillCotizacion(r.estado))
      );
      fila.append(
        crear("td", "", TIPOS_REQUISITO[r.tipo] || r.tipo),
        crear("td", "", r.descripcion),
        tdCot
      );
      cuerpo.append(fila);
    });
    t.append(thead, cuerpo);
    const envoltura = crear("div", "tabla-desplazable");
    envoltura.append(t);
    bloque.append(envoltura);
    return bloque;
  }

  // Petición con su mensaje de error; devuelve el cuerpo si salió bien (200).
  async function pedir(metodo, ruta, datos, mensaje, error) {
    try {
      const r = await api(metodo, ruta, datos);
      if (r.status === 200) return r.cuerpo;
      mensaje.replaceChildren(alerta("error", r.cuerpo?.error || error));
    } catch (e) {
      if (e.message !== "sesion-expirada") {
        mensaje.replaceChildren(alerta("error", "No hay conexión con el servidor."));
      }
    }
    return null;
  }

  // Diálogo con un selector; alElegir(valor) devuelve true si salió bien.
  function dialogoElegir({ etiqueta, antetitulo, titulo, textoGuardar, campo, alElegir }) {
    const { crearDialogo } = window.comprasAlmacen;
    const { dialogo, form, mensaje, guardar, acciones } = crearDialogo({
      etiqueta,
      antetitulo,
      titulo,
      textoGuardar,
    });
    form.append(construirCampo({ ...campo, tipo: "select", requerido: true }, ""), acciones);
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const valor = form.elements[campo.nombre].value;
      if (!valor) {
        mensaje.append(alerta("error", `Elige ${campo.etiqueta.toLowerCase()}.`));
        return;
      }
      guardar.disabled = true;
      try {
        if (await alElegir(valor, mensaje)) dialogo.close();
      } finally {
        guardar.disabled = false;
      }
    });
    document.body.append(dialogo);
    dialogo.showModal();
  }

  // ------------------------------------------------- Ficha del proyecto

  function filaCotizacion(cotizacion, { conAcciones, quitar }) {
    const tr = crear("tr");
    const codigo = crear("td");
    const enlace = crear("a", "", cotizacion.numero_cotizacion);
    enlace.href = `#/cotizaciones/${cotizacion.id}`;
    codigo.append(enlace);
    if (cotizacion.version > 1) codigo.append(` · v${cotizacion.version}`);
    const estado = crear("td");
    estado.append(
      pill(textoEstadoCotizacion(cotizacion.estado), tipoPillCotizacion(cotizacion.estado))
    );
    const valor = crear("td", "", pesos(cotizacion.subtotal));
    const marca = crear("td");
    if (cotizacion.origen) marca.append(pill("Origen", "info"));
    if (cotizacion.por_revisar) marca.append(" ", pill("Por revisar", "warn"));
    const accion = crear("td");
    if (conAcciones && !cotizacion.origen && !cotizacion.por_revisar) {
      const quitarBoton = boton("Quitar", () => quitar(cotizacion), true);
      quitarBoton.setAttribute("aria-label", `Quitar ${cotizacion.numero_cotizacion}`);
      accion.append(quitarBoton);
    }
    tr.append(codigo, estado, valor, marca, accion);
    return tr;
  }

  function tablaCotizaciones(cotizaciones, opciones) {
    const envoltura = crear("div", "tabla-desplazable");
    const tabla = crear("table", "tabla-items tabla-lineas");
    const cabecera = crear("tr");
    ["Cotización", "Estado", "Valor antes de IVA", "", ""].forEach((texto) =>
      cabecera.append(crear("th", "", texto))
    );
    const cuerpo = crear("tbody");
    cotizaciones.forEach((c) => cuerpo.append(filaCotizacion(c, opciones)));
    const thead = crear("thead");
    thead.append(cabecera);
    tabla.append(thead, cuerpo);
    envoltura.append(tabla);
    return envoltura;
  }

  function bloquePresupuesto(presupuesto, { conAcciones, usarCalculado }) {
    const bloque = crear("div", "presupuesto-proyecto");
    if (!presupuesto.automatico) {
      bloque.append(
        crear(
          "p",
          "muted",
          "Sin cotizaciones aceptadas: el presupuesto se digita en los datos del proyecto."
        )
      );
      return bloque;
    }
    bloque.append(
      crear(
        "p",
        "",
        `Presupuesto (de las cotizaciones): ${pesos(presupuesto.de_cotizaciones)} antes de IVA.`
      )
    );
    if (presupuesto.por_revisar) {
      const actual = presupuesto.actual === null ? "vacío" : pesos(presupuesto.actual);
      bloque.append(
        alerta(
          "error",
          `Por revisar: el presupuesto del proyecto (${actual}) no cuadra con las cotizaciones aceptadas.`
        )
      );
      if (conAcciones) bloque.append(boton("Usar el valor de las cotizaciones", usarCalculado));
    }
    return bloque;
  }

  // alCambiar(): el presupuesto cambió (la ficha pinta de nuevo sus datos).
  async function seccionCotizacionesProyecto({ proyecto, alCambiar = async () => {} }) {
    const tarjeta = crear("div", "tarjeta-ancha seccion-cotizaciones");
    tarjeta.style.marginTop = "24px";
    tarjeta.setAttribute("aria-label", "Cotizaciones del proyecto");
    // "Ir a Cotizaciones del proyecto" de una actividad (destinos.js) resalta esta sección.
    tarjeta.dataset.destino = "cotizaciones";
    const mensaje = crear("div");
    const conAcciones = activo(proyecto);
    const base = `/proyectos/${proyecto.id}/cotizaciones`;

    async function despuesDeCambiar(cuerpo, texto) {
      pintar(cuerpo);
      mensaje.replaceChildren(alerta("ok", texto));
      document.dispatchEvent(
        new CustomEvent("actividades-cambiaron", { detail: { proyectoId: proyecto.id } })
      );
      await alCambiar();
    }

    function ligar(disponibles) {
      dialogoElegir({
        etiqueta: "Ligar cotización al proyecto",
        antetitulo: "Ligar cotización",
        titulo: proyecto.codigo_pry,
        textoGuardar: "Ligar cotización",
        campo: {
          nombre: "ligar_cotizacion",
          etiqueta: "Cotización aceptada del cliente",
          opciones: [
            { valor: "", texto: "— Elige la cotización —" },
            ...disponibles.map((c) => ({
              valor: String(c.id),
              texto: `${c.numero_cotizacion} · ${pesos(c.subtotal)} antes de IVA`,
            })),
          ],
        },
        alElegir: async (valor, mensajeDialogo) => {
          const cuerpo = await pedir(
            "POST",
            base,
            { cotizacion_id: Number(valor) },
            mensajeDialogo,
            "No se pudo ligar la cotización."
          );
          if (!cuerpo) return false;
          await despuesDeCambiar(cuerpo, "Cotización ligada; el presupuesto se recalculó.");
          return true;
        },
      });
    }

    async function quitar(cotizacion) {
      if (!window.confirm(`¿Quitar la cotización ${cotizacion.numero_cotizacion} del proyecto?`)) {
        return;
      }
      const cuerpo = await pedir(
        "DELETE",
        `${base}/${cotizacion.id}`,
        undefined,
        mensaje,
        "No se pudo quitar la cotización."
      );
      if (cuerpo)
        await despuesDeCambiar(cuerpo, "Cotización quitada; el presupuesto se recalculó.");
    }

    async function usarCalculado() {
      const cuerpo = await pedir(
        "POST",
        `${base}/presupuesto`,
        {},
        mensaje,
        "No se pudo actualizar el presupuesto."
      );
      if (cuerpo) await despuesDeCambiar(cuerpo, "Presupuesto actualizado con las cotizaciones.");
    }

    function pintar({ cotizaciones, presupuesto, disponibles, requisitos = [] }) {
      const cabecera = crear("div", "bom-cabecera");
      cabecera.append(crear("h3", "", "Cotizaciones"));
      cabecera.append(
        crear(
          "span",
          "muted",
          cotizaciones.length
            ? `${cotizaciones.length} ${cotizaciones.length === 1 ? "cotización" : "cotizaciones"}`
            : "Sin cotizaciones"
        )
      );
      if (conAcciones) {
        if (disponibles.length) {
          cabecera.append(boton("Ligar cotización", () => ligar(disponibles), true));
        }
        const nueva = crear(
          "a",
          "boton boton-pequeno boton-secundario",
          "Nueva cotización adicional"
        );
        nueva.href = `#/cotizaciones/nuevo?proyecto=${proyecto.id}`;
        cabecera.append(nueva);
      }
      const ayuda = crear(
        "p",
        "subtitulo ayuda-seccion",
        "La cotización de origen y las adicionales del proyecto. Cada cotización es de un solo proyecto. El presupuesto es la suma, antes de IVA, de las aceptadas: se recalcula solo al ligar, aceptar, versionar o quitar una cotización."
      );
      tarjeta.replaceChildren(
        cabecera,
        ayuda,
        mensaje,
        bloquePresupuesto(presupuesto, { conAcciones, usarCalculado })
      );
      if (cotizaciones.length) {
        tarjeta.append(tablaCotizaciones(cotizaciones, { conAcciones, quitar }));
      }
      if (cotizaciones.some((c) => c.por_revisar)) {
        tarjeta.append(
          crear(
            "p",
            "muted",
            "Por revisar: la cotización es de origen de varios proyectos (dato anterior a la Fase 4) y no suma al presupuesto."
          )
        );
      }
      tarjeta.append(bloqueRequisitosCliente(requisitos));
    }

    const r = await api("GET", base);
    if (r.status === 200) pintar(r.cuerpo);
    else tarjeta.append(alerta("error", "No se pudieron cargar las cotizaciones del proyecto."));
    return tarjeta;
  }

  // ------------------------------------------------- Detalle de la cotización

  // Proyectos de la cotización; una aceptada sin proyecto ofrece crearlo o ligarla.
  // alCambiar(): la cotización quedó ligada (se pinta de nuevo).
  function bloqueProyectoCotizacion(cotizacion, { alCambiar }) {
    const bloque = crear("div", "seccion-proyecto-cotizacion");
    bloque.append(crear("h4", "", "Proyecto"));
    const proyectos = cotizacion.proyectos || [];
    if (proyectos.length) {
      const chips = crear("div", "chips-docs");
      proyectos.forEach((p) => {
        const enlace = crear("a", "chip-doc", p.codigo_pry);
        enlace.href = `#/proyectos/${p.id}`;
        chips.append(enlace);
      });
      bloque.append(chips);
      return bloque;
    }
    if (cotizacion.estado !== "aceptada") {
      bloque.append(crear("p", "subtitulo", "Sin proyecto enlazado."));
      return bloque;
    }
    const mensaje = crear("div");
    bloque.append(
      alerta("error", "Esta cotización no tiene proyecto."),
      mensaje,
      boton(
        "Crear proyecto",
        () => (window.location.hash = `#/proyectos/nuevo?cotizacion=${cotizacion.id}`)
      ),
      boton(
        "Ligar a un proyecto del cliente",
        async () => {
          const delCliente = (await obtenerProyectos()).filter(
            (p) => Number(p.cliente_id) === Number(cotizacion.cliente_id)
          );
          if (!delCliente.length) {
            mensaje.replaceChildren(
              alerta("error", "El cliente no tiene proyectos activos. Crea el proyecto.")
            );
            return;
          }
          dialogoElegir({
            etiqueta: "Ligar la cotización a un proyecto",
            antetitulo: "Ligar a un proyecto",
            titulo: cotizacion.numero_cotizacion,
            textoGuardar: "Ligar al proyecto",
            campo: {
              nombre: "ligar_proyecto",
              etiqueta: "Proyecto del cliente",
              opciones: [
                { valor: "", texto: "— Elige el proyecto —" },
                ...delCliente.map((p) => ({
                  valor: String(p.id),
                  texto: `${p.codigo_pry} — ${p.nombre_proyecto}`,
                })),
              ],
            },
            alElegir: async (valor, mensajeDialogo) => {
              const cuerpo = await pedir(
                "POST",
                `/proyectos/${valor}/cotizaciones`,
                { cotizacion_id: cotizacion.id },
                mensajeDialogo,
                "No se pudo ligar la cotización."
              );
              if (!cuerpo) return false;
              await alCambiar();
              return true;
            },
          });
        },
        true
      )
    );
    return bloque;
  }

  window.seccionCotizacionesProyecto = seccionCotizacionesProyecto;
  window.bloqueProyectoCotizacion = bloqueProyectoCotizacion;
})();
