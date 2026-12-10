/* global alerta, api, boton, construirCampo, pill */
/* ------------------------------------------------------------------
   Lista de materiales (BOM) del expediente de diseño (Fase 2c).

   Cada línea es un ítem del inventario (código) o un material nuevo (sin
   código: lo toma cuando Compras lo compra). Cantidad por equipo. Muestra lo
   pedido en requisiciones y lo que falta por pedir; desde la Fase 3a el modelo
   lo usan varios proyectos, y cada uno pide cantidad × sus equipos.

   Con el expediente pendiente se edita libremente; liberado, cada cambio cita
   un cambio de diseño aprobado. Las reglas las aplica el servidor
   (src/dominio/bom.js); aquí solo se pintan y se piden.

   Usa funciones de la aplicación (se llaman al pintar, cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const { crear, plural } = window.filasExpandibles;
  const { numero, campoBuscarItem } = window.selectorInventario;

  const TIPOS = [
    { valor: "inventario", texto: "Del inventario" },
    { valor: "nuevo", texto: "Material nuevo" },
  ];
  const ANCHOS = {
    "Por equipo": "col-s",
    Pedido: "col-xs",
    "Por pedir": "col-xs",
    "En almacén": "col-xs",
    "": "col-acciones-bom",
  };

  const nombreLinea = (l) => (l.codigo ? `${l.codigo} ${l.descripcion}` : l.descripcion);

  async function cambiosAprobados(expedienteId) {
    const r = await api("GET", `/expedientes-diseno/${expedienteId}/cambios-diseno`);
    return r.status === 200 ? r.cuerpo.cambios.filter((c) => c.estado === "aprobado") : [];
  }

  // Código y descripción (o el material nuevo), y debajo la posición en el plano y el
  // cambio de diseño que agregó o cambió la línea.
  function celdaMaterial(linea) {
    const td = crear("td");
    if (linea.codigo) {
      td.append(crear("b", "", linea.codigo), crear("div", "muted", linea.descripcion));
    } else {
      td.append(
        crear("b", "", linea.descripcion),
        crear("div", "muted", "Material nuevo, sin código")
      );
    }
    const notas = [
      linea.observaciones,
      linea.cambio_numero && `Cambio de diseño N.º ${linea.cambio_numero}`,
    ].filter(Boolean);
    if (notas.length) td.append(crear("div", "bom-notas", notas.join(" · ")));
    return td;
  }

  /**
   * Monta la sección. alCambiar(): cambió la BOM (para refrescar el resumen).
   * Devuelve el elemento.
   */
  async function seccionBomExpediente({ expedienteId, alCambiar = () => {} }) {
    const tarjeta = crear("div", "tarjeta-ancha seccion-bom");
    tarjeta.style.marginTop = "24px";
    tarjeta.setAttribute("aria-label", "Lista de materiales (BOM)");
    // "Ir a Salidas de diseño" con ?resaltar=bom (destinos.js) resalta esta sección.
    tarjeta.dataset.destino = "bom";

    let datos = null;
    let cambios = [];
    let editando = null; // línea que se edita (o null: se agrega)

    async function cargar() {
      const r = await api("GET", `/expedientes-diseno/${expedienteId}/bom`);
      if (r.status !== 200) {
        tarjeta.replaceChildren(alerta("error", "No se pudo cargar la lista de materiales."));
        return;
      }
      datos = r.cuerpo;
      cambios = datos.expediente.liberado ? await cambiosAprobados(expedienteId) : [];
      pintar();
    }

    async function recargar(mensajeOk) {
      editando = null;
      await cargar();
      if (mensajeOk) tarjeta.querySelector(".bom-mensaje")?.append(alerta("ok", mensajeOk));
      alCambiar();
    }

    function editable() {
      const { estado_liberacion: estado, liberado } = datos.expediente;
      return estado === "pendiente" || (liberado && cambios.length > 0);
    }

    function cabecera() {
      const { lineas, resumen, expediente } = datos;
      const cab = crear("div", "bom-cabecera");
      cab.append(crear("h3", "", "Lista de materiales (BOM)"));
      const texto = lineas.length
        ? `${plural(resumen.lineas, "línea", "líneas")} · ${
            resumen.por_pedir ? `${resumen.por_pedir} por pedir` : "todo pedido"
          }`
        : "Sin materiales aún";
      cab.append(crear("span", "muted", texto));
      if (expediente.liberado) {
        // Una requisición por proyecto activo que aún tiene algo por pedir.
        const porProyecto = new Map();
        lineas.forEach((l) =>
          (l.por_proyecto || [])
            .filter((p) => p.activo && p.por_pedir > 0)
            .forEach((p) => porProyecto.set(p.proyecto_id, p.codigo_pry))
        );
        porProyecto.forEach((codigo, proyectoId) => {
          const enlace = crear("a", "boton boton-pequeno", `Crear requisición para ${codigo}`);
          enlace.href = `#/requisiciones/nuevo?proyecto=${proyectoId}&expediente=${expedienteId}`;
          cab.append(enlace);
        });
      }
      return cab;
    }

    function ayuda() {
      const { expediente } = datos;
      const p = crear(
        "p",
        "subtitulo ayuda-seccion",
        "Materiales por equipo, con su código del inventario o como material nuevo (toma el código cuando Compras lo compra). Cada proyecto que usa el modelo pide la cantidad por equipo × sus equipos; su requisición se llena desde aquí cuando el diseño está liberado."
      );
      const nodos = [p];
      if (expediente.liberado && cambios.length === 0) {
        nodos.push(
          alerta(
            "aviso",
            "El diseño está liberado: para cambiar la lista de materiales, registra y aprueba un cambio de diseño (paso Cambios)."
          )
        );
      } else if (!expediente.liberado && expediente.estado_liberacion !== "pendiente") {
        nodos.push(
          alerta("aviso", "El expediente está rechazado: la lista de materiales no cambia.")
        );
      }
      return nodos;
    }

    function tabla() {
      const conAcciones = editable();
      const t = crear("table", "tabla-items tabla-lineas tabla-bom");
      const thead = crear("thead");
      const tr = crear("tr");
      const columnas = [
        "Material",
        "Por equipo",
        "Pedido",
        "Por pedir",
        "En almacén",
        ...(conAcciones ? [""] : []),
      ];
      columnas.forEach((c) => {
        const th = crear("th", ANCHOS[c] || "", c);
        th.scope = "col";
        tr.append(th);
      });
      thead.append(tr);
      const tbody = crear("tbody");
      if (datos.lineas.length === 0) {
        const vacia = crear("tr");
        const td = crear("td", "muted", "Agrega los materiales del diseño.");
        td.colSpan = columnas.length;
        vacia.append(td);
        tbody.append(vacia);
      }
      datos.lineas.forEach((l) => {
        const fila = crear("tr");
        fila.append(
          celdaMaterial(l),
          crear("td", "num", `${numero(l.cantidad)} ${l.unidad}`),
          (() => {
            // Lo pedido en total y, debajo, lo de cada proyecto que usa el modelo.
            const td = crear("td", "num", numero(l.pedido));
            (l.por_proyecto || []).forEach((p) =>
              td.append(
                crear(
                  "div",
                  "bom-notas",
                  `${p.codigo_pry}: ${numero(p.pedido)} de ${numero(p.requerido)} (${plural(p.equipos, "equipo", "equipos")})`
                )
              )
            );
            return td;
          })(),
          (() => {
            const td = crear("td", "num");
            td.append(l.por_pedir > 0 ? pill(numero(l.por_pedir), "warn") : pill("0", "good"));
            return td;
          })(),
          crear("td", "num", l.en_almacen === null ? "—" : numero(l.en_almacen))
        );
        if (conAcciones) {
          const acciones = crear("td", "celda-acciones");
          const editar = boton(
            "Editar",
            () => {
              editando = l;
              pintar();
              tarjeta.querySelector("#bom_cantidad")?.focus();
            },
            true
          );
          editar.setAttribute("aria-label", `Editar ${nombreLinea(l)}`);
          const quitar = boton("Quitar", () => quitarLinea(l), true);
          quitar.setAttribute("aria-label", `Quitar ${nombreLinea(l)}`);
          acciones.append(editar, quitar);
          fila.append(acciones);
        }
        tbody.append(fila);
      });
      t.append(thead, tbody);
      const envoltura = crear("div", "tabla-desplazable");
      envoltura.append(t);
      return envoltura;
    }

    function cambioElegido(form) {
      const select = form?.elements?.bom_cambio;
      return select ? Number(select.value) || null : null;
    }

    async function quitarLinea(linea) {
      const mensaje = tarjeta.querySelector(".bom-mensaje");
      mensaje.replaceChildren();
      const cambioId = cambioElegido(tarjeta.querySelector("form.bom-form"));
      if (datos.expediente.liberado && !cambioId) {
        mensaje.append(alerta("error", "Elige el cambio de diseño aprobado antes de quitar."));
        return;
      }
      if (!window.confirm(`¿Quitar ${nombreLinea(linea)} de la lista de materiales?`)) return;
      const r = await api(
        "DELETE",
        `/expedientes-diseno/${expedienteId}/bom/${linea.id}${cambioId ? `?cambio_id=${cambioId}` : ""}`
      );
      if (r.status === 204) {
        await recargar("Línea quitada.");
        return;
      }
      mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo quitar la línea."));
    }

    function formulario() {
      const form = crear("form", "bom-form");
      form.noValidate = true;
      form.dataset.sucioVigilado = "1"; // tiene sus propios botones
      const previa = editando;
      let tipo = previa ? previa.tipo_linea : "inventario";
      let item = previa?.inventario_item_id
        ? {
            id: previa.inventario_item_id,
            codigo: previa.codigo,
            descripcion: previa.descripcion,
            unidad: previa.unidad,
          }
        : null;

      form.append(crear("h4", "", previa ? `Editar ${nombreLinea(previa)}` : "Agregar material"));
      const grid = crear("div", "formulario-grid");
      if (datos.expediente.liberado) {
        grid.append(
          construirCampo(
            {
              nombre: "bom_cambio",
              etiqueta: "Cambio de diseño aprobado",
              tipo: "select",
              requerido: true,
              opciones: [
                { valor: "", texto: "— Elige el cambio —" },
                ...cambios.map((c) => ({
                  valor: String(c.id),
                  texto: `N.º ${c.numero}${c.descripcion ? ` · ${String(c.descripcion).slice(0, 60)}` : ""}`,
                })),
              ],
            },
            cambios.length === 1 ? String(cambios[0].id) : ""
          )
        );
      }
      const campoTipo = construirCampo(
        { nombre: "bom_tipo", etiqueta: "Tipo de material", tipo: "select", opciones: TIPOS },
        tipo
      );
      grid.append(campoTipo);
      const zonaMaterial = crear("div", "bom-material");
      grid.append(zonaMaterial);

      function pintarMaterial() {
        zonaMaterial.replaceChildren();
        if (tipo === "inventario") {
          const etiqueta = crear("label", "", "Ítem del inventario *");
          const nota = crear("div", "muted", item ? `${item.descripcion} (${item.unidad})` : "");
          const selector = campoBuscarItem({
            etiqueta: "Ítem del inventario",
            elegido: item,
            alElegir: (elegido) => {
              item = elegido;
              nota.textContent = elegido ? `${elegido.descripcion} (${elegido.unidad})` : "";
            },
          });
          const campo = crear("div", "campo");
          campo.append(etiqueta, selector, nota);
          zonaMaterial.append(campo);
        } else {
          const descripcion = construirCampo(
            { nombre: "bom_descripcion", etiqueta: "Descripción del material", requerido: true },
            previa && !previa.inventario_item_id ? previa.descripcion : ""
          );
          const unidad = construirCampo(
            { nombre: "bom_unidad", etiqueta: "Unidad", requerido: true },
            previa && !previa.inventario_item_id ? previa.unidad : ""
          );
          zonaMaterial.append(descripcion, unidad);
        }
      }
      campoTipo.querySelector("select").addEventListener("change", (e) => {
        tipo = e.target.value;
        pintarMaterial();
      });
      pintarMaterial();

      const cantidad = construirCampo(
        {
          nombre: "bom_cantidad",
          etiqueta: "Cantidad por equipo",
          tipo: "number",
          requerido: true,
        },
        previa ? String(previa.cantidad) : ""
      );
      const entrada = cantidad.querySelector("input");
      entrada.step = "0.01";
      entrada.min = "0.01";
      grid.append(
        cantidad,
        construirCampo(
          { nombre: "bom_observaciones", etiqueta: "Observaciones (posición en el plano)" },
          previa?.observaciones || ""
        )
      );
      const acciones = crear("div", "dialogo-acciones");
      const guardar = crear(
        "button",
        "boton boton-pequeno",
        previa ? "Guardar línea" : "Agregar a la BOM"
      );
      guardar.type = "submit";
      acciones.append(guardar);
      if (previa) {
        acciones.append(
          boton(
            "Cancelar edición",
            () => {
              editando = null;
              pintar();
            },
            true
          )
        );
      }
      form.append(grid, acciones);

      form.addEventListener("submit", async (evento) => {
        evento.preventDefault();
        const mensaje = tarjeta.querySelector(".bom-mensaje");
        mensaje.replaceChildren();
        const cuerpo = {
          cantidad: form.elements.bom_cantidad.value,
          observaciones: form.elements.bom_observaciones.value.trim(),
        };
        if (datos.expediente.liberado) cuerpo.cambio_id = cambioElegido(form);
        if (tipo === "inventario") {
          if (!item) {
            mensaje.append(alerta("error", "Elige el ítem del inventario por su código."));
            return;
          }
          cuerpo.inventario_item_id = item.id;
        } else {
          cuerpo.descripcion = form.elements.bom_descripcion.value.trim();
          cuerpo.unidad = form.elements.bom_unidad.value.trim();
        }
        if (!(Number(cuerpo.cantidad) > 0)) {
          mensaje.append(alerta("error", "La cantidad por equipo debe ser mayor que cero."));
          return;
        }
        guardar.disabled = true;
        try {
          const ruta = `/expedientes-diseno/${expedienteId}/bom${previa ? `/${previa.id}` : ""}`;
          const r = await api(previa ? "PUT" : "POST", ruta, cuerpo);
          if (r.status === 200 || r.status === 201) {
            await recargar(previa ? "Línea guardada." : "Material agregado.");
            return;
          }
          const detalle = Array.isArray(r.cuerpo?.detalles)
            ? r.cuerpo.detalles.map((d) => d.message).join(" · ")
            : r.cuerpo?.error;
          mensaje.append(alerta("error", detalle || "No se pudo guardar la línea."));
        } finally {
          guardar.disabled = false;
        }
      });
      return form;
    }

    function pintar() {
      const mensaje = crear("div", "bom-mensaje");
      tarjeta.replaceChildren(cabecera(), ...ayuda(), mensaje, tabla());
      if (editable()) tarjeta.append(formulario());
    }

    await cargar();
    return tarjeta;
  }

  window.seccionBomExpediente = seccionBomExpediente;
})();
