/* global alerta, api, boton, construirCampo, contenido, encabezado, marcarMenu, montarListado,
   obtenerUsuarios, pill */
/* ------------------------------------------------------------------
   Almacén y compras conectadas (Fase 2b).

   - dialogoRecepcion: registra lo que llega de una OC aprobada (parcial o
     total). Cada línea con código entra al almacén al neto sin IVA.
   - dialogoEntrega: entrega desde el almacén las líneas de una requisición a
     su proyecto, o a su centro de costo si es de mantenimiento o administrativa
     (Fase 7c; salida al costo promedio).
   - Fase 7c: las líneas de un ítem que requiere inspección se reciben en
     cuarentena (cuarentena.js, #/almacen/cuarentena).
   - #/almacen/por-recibir y #/almacen/por-entregar: las OC y requisiciones con
     algo pendiente, con el botón para registrarlo ahí mismo.

   Las reglas (saldos, stock, permisos) son del servidor
   (src/servicios/recepcionesOc.js y entregasRequisicion.js); los botones solo
   aparecen con permiso.
   ------------------------------------------------------------------ */
(function () {
  const { crear, deISO, fechaCorta, hoyLocal } = window.filasExpandibles;
  const { numero, puedeRegistrarInventario } = window.selectorInventario;

  const redondear = (valor) => Math.round((Number(valor) || 0) * 100) / 100;
  const cantidadTexto = (valor, unidad) => `${numero(valor)} ${unidad || ""}`.trim();
  const fecha = (valor) => (valor ? fechaCorta(deISO(valor)) : "—");

  function hoyISO() {
    const d = hoyLocal();
    const dos = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  }

  // Ventana con cabecera, mensaje, formulario y Guardar / Cancelar.
  function crearDialogo({ etiqueta, antetitulo, titulo, textoGuardar }) {
    const dialogo = crear("dialog", "dialogo");
    dialogo.setAttribute("aria-label", etiqueta);
    const cabecera = crear("div", "dialogo-cabecera");
    const titulos = crear("div");
    titulos.append(crear("p", "subtitulo", antetitulo), crear("h3", "", titulo));
    cabecera.append(titulos);
    const cuerpo = crear("div", "dialogo-cuerpo");
    const mensaje = crear("div");
    const form = crear("form");
    form.noValidate = true;
    form.dataset.sucioVigilado = "1"; // tiene sus propios Guardar y Cancelar
    const guardar = crear("button", "boton boton-pequeno", textoGuardar);
    guardar.type = "submit";
    const acciones = crear("div", "dialogo-acciones");
    acciones.append(
      guardar,
      boton("Cancelar", () => dialogo.close(), true)
    );
    cuerpo.append(mensaje, form);
    dialogo.append(cabecera, cuerpo);
    dialogo.addEventListener("close", () => dialogo.remove());
    return { dialogo, form, mensaje, guardar, acciones };
  }

  // Tabla de líneas con una cantidad por línea (inputs con nombre cant_<id>).
  function tablaCantidades(lineas, { columnaSaldo, etiquetaCantidad }) {
    const envoltura = crear("div", "tabla-desplazable");
    const tabla = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    ["Código", "Descripción", columnaSaldo, "Cantidad"].forEach((texto, i) => {
      const th = crear("th", i >= 2 ? "num" : "", texto);
      th.scope = "col";
      cabecera.append(th);
    });
    const cuerpo = crear("tbody");
    lineas.forEach((l) => {
      const entrada = crear("input");
      entrada.type = "number";
      entrada.name = `cant_${l.id}`;
      entrada.step = "0.01";
      entrada.min = "0";
      entrada.max = String(l.saldo);
      entrada.value = String(l.sugerida);
      entrada.setAttribute("aria-label", `${etiquetaCantidad} de ${l.codigo}`);
      const celdaCantidad = crear("td", "num");
      celdaCantidad.append(entrada);
      const fila = crear("tr");
      const descripcion = crear("td", "", l.descripcion);
      if (l.marca) descripcion.append(" ", pill(l.marca.texto, l.marca.tipo));
      fila.append(
        crear("td", "nowrap", l.codigo),
        descripcion,
        crear("td", "num", cantidadTexto(l.saldo, l.unidad)),
        celdaCantidad
      );
      cuerpo.append(fila);
    });
    const thead = crear("thead");
    thead.append(cabecera);
    tabla.append(thead, cuerpo);
    envoltura.append(tabla);
    return envoltura;
  }

  // Lee las cantidades mayores que 0: [{ id, cantidad }].
  function leerCantidades(form, lineas) {
    return lineas
      .map((l) => ({ id: l.id, cantidad: Number(form.elements[`cant_${l.id}`].value) || 0 }))
      .filter((l) => l.cantidad > 0);
  }

  async function enviar({ ruta, datos, mensaje, guardar, dialogo, alCambiar, error }) {
    guardar.disabled = true;
    try {
      const r = await api("POST", ruta, datos);
      if (r.status === 201) {
        dialogo.close();
        await alCambiar(r.cuerpo);
        return;
      }
      mensaje.append(alerta("error", r.cuerpo?.error || error));
    } catch (e) {
      if (e.message !== "sesion-expirada") {
        mensaje.append(alerta("error", "No hay conexión con el servidor."));
      }
    } finally {
      guardar.disabled = false;
    }
  }

  // ------------------------------------------------------------ Recepción

  // Líneas con código y algo por recibir que el cargo puede registrar.
  function lineasPorRecibir(orden) {
    return orden.items
      .filter((i) => i.inventario_item_id && puedeRegistrarInventario(i.tipo_item))
      .map((i) => {
        const saldo = redondear(Number(i.cantidad) - Number(i.recibido || 0));
        const marca = i.requiere_inspeccion ? { texto: "Requiere inspección", tipo: "warn" } : null;
        return { ...i, saldo, sugerida: saldo, marca };
      })
      .filter((i) => i.saldo > 0);
  }

  // orden: el detalle de GET /ordenes-compra/:id. alCambiar(): al registrar.
  function dialogoRecepcion(orden, alCambiar) {
    const lineas = lineasPorRecibir(orden);
    const { dialogo, form, mensaje, guardar, acciones } = crearDialogo({
      etiqueta: `Registrar recepción de ${orden.numero_oc}`,
      antetitulo: "Registrar recepción",
      titulo: `${orden.numero_oc}${orden.proveedor_nombre ? ` · ${orden.proveedor_nombre}` : ""}`,
      textoGuardar: "Registrar recepción",
    });
    const grid = crear("div", "formulario-grid");
    grid.append(
      construirCampo(
        { nombre: "rec_fecha", etiqueta: "Fecha", tipo: "date", requerido: true },
        hoyISO()
      ),
      construirCampo({ nombre: "rec_documento", etiqueta: "Remisión o factura del proveedor" }, ""),
      construirCampo({ nombre: "rec_observaciones", etiqueta: "Observaciones" }, "")
    );
    form.append(
      grid,
      crear(
        "p",
        "subtitulo",
        "Cada línea entra al almacén al precio neto sin IVA. Escribe lo que llegó; 0 si no llegó nada de esa línea."
      ),
      lineas.some((l) => l.requiere_inspeccion)
        ? alerta(
            "aviso",
            "Las líneas que requieren inspección quedan en cuarentena: no estarán disponibles hasta que Calidad las libere."
          )
        : "",
      tablaCantidades(lineas, {
        columnaSaldo: "Por recibir",
        etiquetaCantidad: "Cantidad recibida",
      }),
      acciones
    );

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const cantidades = leerCantidades(form, lineas);
      if (cantidades.length === 0) {
        mensaje.append(alerta("error", "Escribe la cantidad recibida de al menos una línea."));
        return;
      }
      const datos = {
        fecha: form.elements.rec_fecha.value,
        items: cantidades.map((c) => ({ orden_compra_item_id: c.id, cantidad: c.cantidad })),
      };
      const documento = form.elements.rec_documento.value.trim();
      const observaciones = form.elements.rec_observaciones.value.trim();
      if (documento) datos.documento_proveedor = documento;
      if (observaciones) datos.observaciones = observaciones;
      await enviar({
        ruta: `/ordenes-compra/${orden.id}/recepciones`,
        datos,
        mensaje,
        guardar,
        dialogo,
        alCambiar,
        error: "No se pudo registrar la recepción.",
      });
    });
    document.body.append(dialogo);
    dialogo.showModal();
    form.elements.rec_fecha.focus();
  }

  async function abrirRecepcion(ordenId, alCambiar) {
    const r = await api("GET", `/ordenes-compra/${ordenId}`);
    if (r.status === 200) dialogoRecepcion(r.cuerpo.orden, alCambiar);
  }

  // -------------------------------------------------------------- Entrega

  // Líneas con código y algo por entregar; sugiere lo que alcanza en el almacén.
  function lineasPorEntregar(requisicion) {
    return requisicion.items
      .filter((i) => i.inventario_item_id && puedeRegistrarInventario(i.tipo_item))
      .map((i) => {
        const saldo = redondear(i.por_entregar);
        const enAlmacen = Math.max(redondear(i.en_almacen), 0);
        const marca =
          Number(i.en_cuarentena) > 0
            ? { texto: `${numero(i.en_cuarentena)} en cuarentena`, tipo: "warn" }
            : null;
        return { ...i, saldo, sugerida: Math.min(saldo, enAlmacen), marca };
      })
      .filter((i) => i.saldo > 0);
  }

  // requisicion: el detalle de GET /requisiciones/:id. alCambiar(): al registrar.
  async function dialogoEntrega(requisicion, alCambiar) {
    const lineas = lineasPorEntregar(requisicion);
    const usuarios = await obtenerUsuarios();
    const { dialogo, form, mensaje, guardar, acciones } = crearDialogo({
      etiqueta: `Entregar la requisición ${requisicion.numero_requisicion}`,
      antetitulo: "Entregar desde almacén",
      titulo: `Requisición ${requisicion.numero_requisicion}`,
      textoGuardar: "Registrar entrega",
    });
    const grid = crear("div", "formulario-grid");
    grid.append(
      construirCampo(
        { nombre: "ent_fecha", etiqueta: "Fecha", tipo: "date", requerido: true },
        hoyISO()
      ),
      construirCampo(
        {
          nombre: "ent_persona",
          etiqueta: "Entregado a",
          tipo: "select",
          opciones: [
            { valor: "", texto: "— Otra persona —" },
            ...usuarios.map((u) => ({ valor: String(u.id), texto: u.nombre })),
          ],
        },
        String(requisicion.solicitante_id || "")
      ),
      construirCampo({ nombre: "ent_otra", etiqueta: "Otra persona (nombre)" }, ""),
      construirCampo({ nombre: "ent_observaciones", etiqueta: "Observaciones" }, "")
    );
    const avisoAlmacen = lineas.some((l) => l.sugerida < l.saldo)
      ? alerta(
          "aviso",
          "Hay líneas sin stock suficiente: se sugiere solo lo que hay en el almacén."
        )
      : "";
    form.append(
      grid,
      crear(
        "p",
        "subtitulo",
        requisicion.proyecto_id
          ? "Sale del almacén al costo promedio y suma al consumido del proyecto. 0 si no se entrega esa línea."
          : `Sale del almacén al costo promedio y se carga al centro de costo ${
              requisicion.centro_costo_codigo || "de la requisición"
            }. 0 si no se entrega esa línea.`
      ),
      avisoAlmacen,
      tablaCantidades(lineas, {
        columnaSaldo: "Por entregar",
        etiquetaCantidad: "Cantidad a entregar",
      }),
      acciones
    );

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const cantidades = leerCantidades(form, lineas);
      if (cantidades.length === 0) {
        mensaje.append(alerta("error", "Escribe la cantidad a entregar de al menos una línea."));
        return;
      }
      const datos = {
        fecha: form.elements.ent_fecha.value,
        items: cantidades.map((c) => ({ requisicion_item_id: c.id, cantidad: c.cantidad })),
      };
      const persona = form.elements.ent_persona.value;
      const otra = form.elements.ent_otra.value.trim();
      const observaciones = form.elements.ent_observaciones.value.trim();
      if (persona) datos.entregado_a_id = Number(persona);
      else if (otra) datos.entregado_a = otra;
      if (observaciones) datos.observaciones = observaciones;
      await enviar({
        ruta: `/requisiciones/${requisicion.id}/entregas`,
        datos,
        mensaje,
        guardar,
        dialogo,
        alCambiar,
        error: "No se pudo registrar la entrega.",
      });
    });
    document.body.append(dialogo);
    dialogo.showModal();
    form.elements.ent_fecha.focus();
  }

  async function abrirEntrega(requisicionId, alCambiar) {
    const r = await api("GET", `/requisiciones/${requisicionId}`);
    if (r.status === 200) await dialogoEntrega(r.cuerpo.requisicion, alCambiar);
  }

  // ------------------------------------------------- Por recibir / entregar

  function tabla(columnas, filas) {
    const tarjeta = crear("div", "tarjeta-ancha");
    const t = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    columnas.forEach((texto) => {
      const th = crear("th", texto === "Líneas" ? "num" : "", texto);
      th.scope = "col";
      cabecera.append(th);
    });
    const thead = crear("thead");
    thead.append(cabecera);
    const cuerpo = crear("tbody");
    filas.forEach((celdas) => {
      const fila = crear("tr");
      celdas.forEach((c) => {
        const td = crear("td", c.clase || "");
        td.append(c.contenido ?? "");
        fila.append(td);
      });
      cuerpo.append(fila);
    });
    t.append(thead, cuerpo);
    tarjeta.append(t);
    return tarjeta;
  }

  function enlace(texto, href) {
    const a = crear("a", "", texto);
    a.href = href;
    return a;
  }

  function tablaPorRecibir(ordenes, recargar) {
    return tabla(
      ["OC", "Proveedor", "Requisición", "Proyecto", "Aprobada", "Líneas", ""],
      ordenes.map((o) => {
        const accion = puedeRegistrarInventario()
          ? boton("Registrar recepción", () => abrirRecepcion(o.id, recargar), true)
          : "";
        if (accion) accion.setAttribute("aria-label", `Registrar recepción de ${o.numero_oc}`);
        return [
          { contenido: enlace(o.numero_oc, `#/ordenes-compra/${o.id}`), clase: "nowrap" },
          { contenido: o.proveedor },
          { contenido: enlace(o.numero_requisicion, `#/requisiciones/${o.requisicion_id}`) },
          { contenido: o.codigo_pry },
          { contenido: fecha(o.aprobada), clase: "nowrap" },
          { contenido: numero(o.lineas_por_recibir), clase: "num" },
          { contenido: accion },
        ];
      })
    );
  }

  async function vistaPorRecibir() {
    marcarMenu("almacen-por-recibir");
    contenido.replaceChildren(encabezado("Por recibir"));
    contenido.append(
      crear(
        "p",
        "subtitulo",
        "Órdenes de compra aprobadas con líneas del inventario que aún no llegan, de la más antigua a la más reciente."
      )
    );
    await montarListado({
      clave: "por-recibir",
      api: "/inventario/por-recibir",
      campo: "ordenes",
      titulo: "órdenes por recibir",
      buscar: "Buscar por OC, proveedor, requisición o proyecto",
      vacio: "No hay órdenes de compra por recibir.",
      pintar: tablaPorRecibir,
    });
  }

  function tablaPorEntregar(requisiciones, recargar) {
    return tabla(
      ["Requisición", "Destino", "Procedencia", "Solicitó", "Creada", "Líneas", ""],
      requisiciones.map((r) => {
        const accion = puedeRegistrarInventario()
          ? boton("Entregar", () => abrirEntrega(r.id, recargar), true)
          : "";
        if (accion)
          accion.setAttribute("aria-label", `Entregar la requisición ${r.numero_requisicion}`);
        const estado = crear("span");
        estado.append(
          r.procedencia === "almacen" ? pill("Desde almacén", "info") : pill("Comprada", "mute")
        );
        return [
          { contenido: enlace(r.numero_requisicion, `#/requisiciones/${r.id}`), clase: "nowrap" },
          {
            contenido: r.proyecto_id
              ? `${r.codigo_pry} · ${r.nombre_proyecto}`
              : `${r.destino} · ${r.centro_costo_codigo || "—"}`,
          },
          { contenido: estado },
          { contenido: r.solicitante_nombre || "—" },
          { contenido: fecha(r.creada), clase: "nowrap" },
          { contenido: numero(r.lineas_por_entregar), clase: "num" },
          { contenido: accion },
        ];
      })
    );
  }

  async function vistaPorEntregar() {
    marcarMenu("almacen-por-entregar");
    contenido.replaceChildren(encabezado("Por entregar"));
    contenido.append(
      crear(
        "p",
        "subtitulo",
        "Requisiciones de proyecto, mantenimiento y administrativas con líneas del inventario por entregar: las que salen del almacén y las compradas que ya llegaron (lo que está en cuarentena aún no)."
      )
    );
    await montarListado({
      clave: "por-entregar",
      api: "/inventario/por-entregar",
      campo: "requisiciones",
      titulo: "requisiciones por entregar",
      buscar: "Buscar por requisición, proyecto o centro de costo",
      vacio: "No hay requisiciones por entregar.",
      pintar: tablaPorEntregar,
    });
  }

  window.comprasAlmacen = {
    dialogoRecepcion,
    dialogoEntrega,
    lineasPorRecibir,
    lineasPorEntregar,
    crearDialogo,
    enviar,
    hoyISO,
  };
  window.vistaAlmacenPorRecibir = vistaPorRecibir;
  window.vistaAlmacenPorEntregar = vistaPorEntregar;
})();
