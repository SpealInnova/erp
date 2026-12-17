/* global alerta, boton, construirCampo, contenido, encabezado, marcarMenu, montarListado,
   pill, puede */
/* ------------------------------------------------------------------
   Cuarentena (Fase 7c, inspección al recibir): #/almacen/cuarentena.

   Lo que llega de un ítem que requiere inspección no entra al kardex: queda en
   cuarentena hasta que Calidad (permiso liberar_cuarentena), otra persona que
   quien lo recibió, decide cuánto acepta y cuánto rechaza (con el motivo). Lo
   aceptado entra al almacén al neto sin IVA de la OC; lo rechazado vuelve a
   quedar pendiente en la OC y aparece en "Rechazadas: por devolver al proveedor".

   Las reglas son del servidor (src/dominio/cuarentena.js); el botón "Decidir"
   solo aparece con el permiso.
   ------------------------------------------------------------------ */
(function () {
  const { crear, deISO, fechaCorta } = window.filasExpandibles;
  const { numero } = window.selectorInventario;
  const { crearDialogo, enviar } = window.comprasAlmacen;

  const redondear = (valor) => Math.round((Number(valor) || 0) * 100) / 100;
  const cantidadTexto = (valor, unidad) => `${numero(valor)} ${unidad || ""}`.trim();
  const fecha = (valor) => (valor ? fechaCorta(deISO(String(valor).slice(0, 10))) : "—");
  const TIPO_PILL = { en_cuarentena: "warn", aceptada: "good", rechazada: "crit", parcial: "info" };

  function enlace(texto, href) {
    const a = crear("a", "", texto);
    a.href = href;
    return a;
  }

  // La decisión de Calidad sobre una línea: aceptada + rechazada = recibida.
  function dialogoDecision(linea, alCambiar) {
    const { dialogo, form, mensaje, guardar, acciones } = crearDialogo({
      etiqueta: `Decidir la cuarentena de ${linea.codigo}`,
      antetitulo: "Inspección al recibir",
      titulo: `${linea.codigo} · ${linea.descripcion}`,
      textoGuardar: "Registrar decisión",
    });
    const grid = crear("div", "formulario-grid");
    grid.append(
      construirCampo(
        {
          nombre: "cua_aceptada",
          etiqueta: `Cantidad aceptada (${linea.unidad || ""})`.replace(" ()", ""),
          tipo: "number",
          requerido: true,
        },
        String(linea.cantidad)
      ),
      construirCampo(
        {
          nombre: "cua_rechazada",
          etiqueta: `Cantidad rechazada (${linea.unidad || ""})`.replace(" ()", ""),
          tipo: "number",
          requerido: true,
        },
        "0"
      ),
      construirCampo({ nombre: "cua_motivo", etiqueta: "Motivo del rechazo" }, ""),
      construirCampo({ nombre: "cua_observaciones", etiqueta: "Observaciones" }, "")
    );
    const aceptada = grid.querySelector("#cua_aceptada");
    const rechazada = grid.querySelector("#cua_rechazada");
    const campoMotivo = grid.querySelector("#cua_motivo").closest(".campo");
    [aceptada, rechazada].forEach((entrada) => {
      entrada.step = "0.01";
      entrada.min = "0";
      entrada.max = String(linea.cantidad);
    });
    // Lo que no se acepta se rechaza; el motivo solo con algo rechazado.
    const alCambiarAceptada = () => {
      rechazada.value = String(Math.max(redondear(linea.cantidad - Number(aceptada.value)), 0));
      campoMotivo.hidden = !(Number(rechazada.value) > 0);
    };
    const alCambiarRechazada = () => {
      aceptada.value = String(Math.max(redondear(linea.cantidad - Number(rechazada.value)), 0));
      campoMotivo.hidden = !(Number(rechazada.value) > 0);
    };
    aceptada.addEventListener("input", alCambiarAceptada);
    rechazada.addEventListener("input", alCambiarRechazada);
    campoMotivo.hidden = true;

    form.append(
      crear(
        "p",
        "subtitulo",
        `Recibido: ${cantidadTexto(linea.cantidad, linea.unidad)} de ${linea.numero_oc} (${
          linea.proveedor
        }), el ${fecha(linea.fecha_recepcion)}. Lo aceptado entra al almacén; lo rechazado queda pendiente en la orden y por devolver al proveedor.`
      ),
      grid,
      acciones
    );
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const datos = {
        cantidad_aceptada: Number(aceptada.value) || 0,
        cantidad_rechazada: Number(rechazada.value) || 0,
      };
      if (
        redondear(datos.cantidad_aceptada + datos.cantidad_rechazada) !== redondear(linea.cantidad)
      ) {
        mensaje.append(
          alerta(
            "error",
            `Lo aceptado más lo rechazado debe ser ${cantidadTexto(linea.cantidad, linea.unidad)}.`
          )
        );
        return;
      }
      const motivo = form.elements.cua_motivo.value.trim();
      const observaciones = form.elements.cua_observaciones.value.trim();
      if (datos.cantidad_rechazada > 0) {
        if (!motivo) {
          mensaje.append(alerta("error", "Escribe el motivo del rechazo."));
          return;
        }
        datos.motivo_rechazo = motivo;
      }
      if (observaciones) datos.observaciones = observaciones;
      await enviar({
        ruta: `/inventario/cuarentena/${linea.id}/decision`,
        datos,
        mensaje,
        guardar,
        dialogo,
        alCambiar,
        error: "No se pudo registrar la decisión.",
      });
    });
    document.body.append(dialogo);
    dialogo.showModal();
    aceptada.focus();
  }

  function tablaCuarentena(lineas, recargar) {
    const tarjeta = crear("div", "tarjeta-ancha tabla-desplazable");
    const tabla = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    ["Recibido", "Ítem", "OC", "Proveedor", "Cantidad", "Estado", "Decisión", ""].forEach(
      (texto) => {
        const th = crear("th", texto === "Cantidad" ? "num" : "", texto);
        th.scope = "col";
        cabecera.append(th);
      }
    );
    const thead = crear("thead");
    thead.append(cabecera);
    const cuerpo = crear("tbody");
    lineas.forEach((l) => {
      const fila = crear("tr");
      fila.dataset.cuarentena = String(l.id);
      const item = crear("td");
      item.append(enlace(l.codigo, `#/almacen/items/${l.inventario_item_id}`), ` ${l.descripcion}`);
      const decision = crear("td");
      if (l.decidido_en) {
        const partes = [
          `Aceptado ${cantidadTexto(l.cantidad_aceptada, l.unidad)}`,
          Number(l.cantidad_rechazada) > 0
            ? `rechazado ${cantidadTexto(l.cantidad_rechazada, l.unidad)}: ${l.motivo_rechazo}`
            : "",
          `${l.decidido_por_nombre || "—"}, ${fecha(l.decidido_en)}`,
        ].filter(Boolean);
        decision.textContent = partes.join(" · ");
      } else {
        decision.textContent = `Recibió ${l.recibido_por || "—"}`;
      }
      const accion = crear("td");
      if (!l.decidido_en && puede("liberar_cuarentena")) {
        const decidir = boton("Decidir", () => dialogoDecision(l, recargar), true);
        decidir.setAttribute("aria-label", `Decidir la cuarentena de ${l.codigo}`);
        accion.append(decidir);
      }
      fila.append(
        crear("td", "nowrap", fecha(l.fecha_recepcion)),
        item,
        (() => {
          const td = crear("td", "nowrap");
          td.append(enlace(l.numero_oc, `#/ordenes-compra/${l.orden_compra_id}`));
          return td;
        })(),
        crear("td", "", l.proveedor),
        crear("td", "num", cantidadTexto(l.cantidad, l.unidad)),
        (() => {
          const td = crear("td");
          td.append(pill(l.estado_texto, TIPO_PILL[l.estado] || "mute"));
          return td;
        })(),
        decision,
        accion
      );
      cuerpo.append(fila);
    });
    tabla.append(thead, cuerpo);
    tarjeta.append(tabla);
    return tarjeta;
  }

  async function vistaCuarentena() {
    marcarMenu("almacen-cuarentena");
    contenido.replaceChildren(encabezado("Cuarentena"));
    contenido.append(
      crear(
        "p",
        "subtitulo",
        "Lo recibido de los ítems que requieren inspección: no está disponible hasta que Calidad lo libere. Quien lo recibió no lo decide."
      )
    );
    if (!puede("liberar_cuarentena")) {
      contenido.append(
        alerta("aviso", "La inspección la decide el Jefe del Sistema Integrado de Gestión.")
      );
    }
    await montarListado({
      clave: "cuarentena",
      api: "/inventario/cuarentena",
      campo: "lineas",
      titulo: "líneas en cuarentena",
      buscar: "Buscar por código, descripción, OC o proveedor",
      vacio: "No hay nada en cuarentena.",
      estados: [
        { valor: "rechazada", texto: "Rechazadas: por devolver al proveedor" },
        { valor: "decidida", texto: "Ya decididas" },
      ],
      filtroEstado: { etiqueta: "Qué mostrar", todos: "Por decidir" },
      pintar: tablaCuarentena,
    });
  }

  window.vistaAlmacenCuarentena = vistaCuarentena;
})();
