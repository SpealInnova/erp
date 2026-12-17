/* global CARGOS, alerta, api, boton, construirCampo, contenido, encabezado, formatearMoneda,
   marcarMenu, mostrarCargando, pill, puede */
/* ------------------------------------------------------------------
   Configuración de compras (Fase 7c), en el módulo Compras:

   - #/compras/centros-costo: los centros de costo de las requisiciones que no
     son de un proyecto (reposición, mantenimiento, administrativas). Los
     administra el Director Administrativo y Financiero
     (gestionar_centros_costo); no se eliminan, se desactivan.
   - #/compras/niveles-aprobacion: qué cargo aprueba una OC según su total con
     IVA. Los configuran el admin y el Gerente General
     (configurar_aprobaciones); el nivel desde $0 no se quita.
   - #/comercial/niveles-aprobacion (Fase 7d): lo mismo para las cotizaciones,
     con los límites de descuento y margen de cada nivel.

   Los consulta cualquiera con sesión. Las reglas son del servidor
   (src/servicios/centrosCosto.js y nivelesAprobacion.js).
   ------------------------------------------------------------------ */
(function () {
  const { crear } = window.filasExpandibles;
  const pesos = (valor) => `$${formatearMoneda(Number(valor) || 0)}`;

  function tabla(columnas, filas) {
    const tarjeta = crear("div", "tarjeta-ancha tabla-desplazable");
    const t = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    columnas.forEach((texto) => {
      const th = crear("th", "", texto);
      th.scope = "col";
      cabecera.append(th);
    });
    const thead = crear("thead");
    thead.append(cabecera);
    const cuerpo = crear("tbody");
    filas.forEach((celdas) => {
      const fila = crear("tr");
      celdas.forEach((c) => {
        const td = crear("td", c?.clase || "");
        td.append(c?.contenido ?? c ?? "");
        fila.append(td);
      });
      cuerpo.append(fila);
    });
    t.append(thead, cuerpo);
    tarjeta.append(t);
    return tarjeta;
  }

  // Formulario en una tarjeta: campos, botón y mensaje. alGuardar(datos) devuelve la respuesta.
  function formulario({ titulo, campos, valores = {}, textoGuardar, alGuardar, alListo }) {
    const tarjeta = crear("div", "tarjeta-ancha");
    tarjeta.append(crear("h3", "", titulo));
    const mensaje = crear("div");
    const form = crear("form");
    form.noValidate = true;
    const grid = crear("div", "formulario-grid");
    campos.forEach((c) => grid.append(construirCampo(c, valores[c.nombre] ?? "")));
    const guardar = crear("button", "boton boton-pequeno", textoGuardar);
    guardar.type = "submit";
    form.append(grid, guardar);
    tarjeta.append(mensaje, form);
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const datos = {};
      campos.forEach((c) => {
        const elemento = form.elements[c.nombre];
        datos[c.nombre] = c.tipo === "checkbox" ? elemento.checked : elemento.value.trim();
      });
      const faltan = campos.filter((c) => c.requerido && datos[c.nombre] === "");
      if (faltan.length > 0) {
        mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
        return;
      }
      guardar.disabled = true;
      try {
        const r = await alGuardar(datos);
        if (r.status === 200 || r.status === 201 || r.status === 204) {
          await alListo();
          return;
        }
        mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar."));
      } finally {
        guardar.disabled = false;
      }
    });
    return tarjeta;
  }

  // ------------------------------------------------------------ Centros de costo

  async function vistaCentrosCosto(editarId = null) {
    marcarMenu("centros-costo");
    mostrarCargando();
    const r = await api("GET", "/centros-costo");
    contenido.replaceChildren(encabezado("Centros de costo"));
    contenido.append(
      crear(
        "p",
        "subtitulo",
        "Las requisiciones de reposición, mantenimiento y administrativas se cargan a un centro de costo; las de proyecto, a su proyecto. Un centro inactivo no se elige en requisiciones nuevas."
      )
    );
    if (r.status !== 200) {
      contenido.append(alerta("error", "No se pudieron cargar los centros de costo."));
      return;
    }
    const centros = r.cuerpo.centros;
    const editable = puede("gestionar_centros_costo");
    const recargar = () => vistaCentrosCosto();
    contenido.append(
      tabla(
        ["Código", "Nombre", "Estado", ""],
        centros.map((c) => [
          { contenido: c.codigo, clase: "nowrap" },
          c.nombre,
          { contenido: c.activo ? pill("Activo", "good") : pill("Inactivo", "mute") },
          {
            contenido: editable
              ? (() => {
                  const b = boton("Editar", () => vistaCentrosCosto(c.id), true);
                  b.setAttribute("aria-label", `Editar el centro de costo ${c.codigo}`);
                  return b;
                })()
              : "",
          },
        ])
      )
    );
    if (!editable) {
      contenido.append(
        alerta(
          "aviso",
          "Los centros de costo los administra el Director Administrativo y Financiero."
        )
      );
      return;
    }
    const enEdicion = centros.find((c) => c.id === editarId);
    contenido.append(
      enEdicion
        ? formulario({
            titulo: `Editar ${enEdicion.codigo}`,
            campos: [
              { nombre: "nombre", etiqueta: "Nombre", requerido: true },
              {
                nombre: "activo",
                etiqueta: "Estado",
                tipo: "select",
                opciones: [
                  { valor: "1", texto: "Activo" },
                  { valor: "0", texto: "Inactivo" },
                ],
              },
            ],
            valores: { nombre: enEdicion.nombre, activo: enEdicion.activo ? "1" : "0" },
            textoGuardar: "Guardar cambios",
            alGuardar: (datos) =>
              api("PUT", `/centros-costo/${enEdicion.id}`, {
                nombre: datos.nombre,
                activo: datos.activo === "1",
              }),
            alListo: recargar,
          })
        : formulario({
            titulo: "Nuevo centro de costo",
            campos: [
              { nombre: "codigo", etiqueta: "Código (p. ej. MTO)", requerido: true },
              { nombre: "nombre", etiqueta: "Nombre", requerido: true },
            ],
            textoGuardar: "Crear centro de costo",
            alGuardar: (datos) => api("POST", "/centros-costo", datos),
            alListo: recargar,
          })
    );
  }

  // -------------------------------------------------------- Niveles de aprobación

  // Fase 7d: también los de las cotizaciones (módulo Comercial), con sus límites de descuento y
  // margen: un nivel de cotización aplica si el total llega a su monto, si algún descuento pasa
  // su límite o si el margen queda por debajo del suyo.
  const DOCUMENTOS_NIVEL = {
    orden_compra: {
      menu: "niveles-aprobacion",
      titulo: "Niveles de aprobación de órdenes de compra",
      explicacion:
        "Cada orden de compra la aprueba el cargo del nivel que corresponde a su total con IVA (el de mayor monto que no lo pase). El Gerente General aprueba cualquiera; nadie aprueba una orden que creó.",
      ruta: "#/compras/niveles-aprobacion",
    },
    cotizacion: {
      menu: "niveles-aprobacion-cotizacion",
      titulo: "Niveles de aprobación de cotizaciones",
      explicacion:
        "Cada cotización en aprobación la decide el cargo del nivel de mayor monto que le aplique. Un nivel aplica si el total con IVA llega a su monto, si algún ítem tiene un descuento mayor a su límite o si el margen queda por debajo del suyo (el margen sale del costo de los ítems, que se pide para pasar a aprobación). El Gerente General decide cualquiera.",
      ruta: "#/comercial/niveles-aprobacion",
    },
  };
  const porcentaje = (v) =>
    v === null || v === undefined
      ? "—"
      : `${Number(v).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %`;
  const numeroONulo = (v) => (v === undefined || v === "" ? null : Number(v));

  async function vistaNivelesAprobacion(documento = "orden_compra", editarId = null) {
    const doc = DOCUMENTOS_NIVEL[documento];
    const deCotizacion = documento === "cotizacion";
    marcarMenu(doc.menu);
    mostrarCargando();
    const r = await api("GET", `/niveles-aprobacion?documento=${documento}`);
    contenido.replaceChildren(encabezado(doc.titulo));
    contenido.append(crear("p", "subtitulo", doc.explicacion));
    if (r.status !== 200) {
      contenido.append(alerta("error", "No se pudieron cargar los niveles."));
      return;
    }
    const niveles = r.cuerpo.niveles;
    const editable = puede("configurar_aprobaciones");
    const recargar = () => vistaNivelesAprobacion(documento);
    contenido.append(
      tabla(
        [
          "Desde (total con IVA)",
          ...(deCotizacion ? ["O descuento mayor a", "O margen menor a"] : []),
          "La aprueba",
          "",
        ],
        niveles.map((n) => {
          const acciones = crear("span");
          if (editable) {
            const editar = boton("Editar", () => vistaNivelesAprobacion(documento, n.id), true);
            editar.setAttribute("aria-label", `Editar el nivel desde ${pesos(n.monto_desde)}`);
            acciones.append(editar);
            if (Number(n.monto_desde) > 0) {
              const quitar = boton(
                "Quitar",
                async () => {
                  if (!window.confirm(`¿Quitar el nivel desde ${pesos(n.monto_desde)}?`)) return;
                  const rq = await api("DELETE", `/niveles-aprobacion/${n.id}`);
                  if (rq.status === 204) {
                    await recargar();
                    return;
                  }
                  contenido.append(alerta("error", rq.cuerpo?.error || "No se pudo quitar."));
                },
                true
              );
              quitar.setAttribute("aria-label", `Quitar el nivel desde ${pesos(n.monto_desde)}`);
              acciones.append(" ", quitar);
            }
          }
          const base = Number(n.monto_desde) === 0;
          return [
            { contenido: pesos(n.monto_desde), clase: "nowrap" },
            ...(deCotizacion
              ? [
                  base ? "Aplica siempre" : porcentaje(n.descuento_desde),
                  base ? "" : porcentaje(n.margen_hasta),
                ]
              : []),
            n.cargo,
            { contenido: acciones },
          ];
        })
      )
    );
    if (!editable) {
      contenido.append(
        alerta("aviso", "Los niveles los configuran el Gerente General y el administrador.")
      );
      return;
    }
    const opcionesCargo = CARGOS.map((c) => ({ valor: c, texto: c }));
    // El nivel desde $0 no cambia su monto ni lleva límites (aplica siempre).
    const campos = (conMonto) => [
      ...(conMonto
        ? [
            {
              nombre: "monto_desde",
              etiqueta: "Desde (total con IVA)",
              tipo: "number",
              requerido: true,
            },
          ]
        : []),
      ...(deCotizacion && conMonto
        ? [
            {
              nombre: "descuento_desde",
              etiqueta: "O si un descuento es mayor a (%)",
              tipo: "number",
            },
            { nombre: "margen_hasta", etiqueta: "O si el margen es menor a (%)", tipo: "number" },
          ]
        : []),
      {
        nombre: "cargo",
        etiqueta: "Cargo que aprueba",
        tipo: "select",
        requerido: true,
        opciones: opcionesCargo,
      },
    ];
    const limites = (datos) =>
      deCotizacion && datos.monto_desde !== undefined
        ? {
            descuento_desde: numeroONulo(datos.descuento_desde),
            margen_hasta: numeroONulo(datos.margen_hasta),
          }
        : {};
    const texto = (v) => (v === null || v === undefined ? "" : String(v));
    const enEdicion = niveles.find((n) => n.id === editarId);
    contenido.append(
      enEdicion
        ? formulario({
            titulo: `Editar el nivel desde ${pesos(enEdicion.monto_desde)}`,
            campos: campos(Number(enEdicion.monto_desde) > 0),
            valores: {
              monto_desde: String(enEdicion.monto_desde),
              descuento_desde: texto(enEdicion.descuento_desde),
              margen_hasta: texto(enEdicion.margen_hasta),
              cargo: enEdicion.cargo,
            },
            textoGuardar: "Guardar cambios",
            alGuardar: (datos) =>
              api("PUT", `/niveles-aprobacion/${enEdicion.id}`, {
                ...(datos.monto_desde !== undefined
                  ? { monto_desde: Number(datos.monto_desde) }
                  : {}),
                ...limites(datos),
                cargo: datos.cargo,
              }),
            alListo: recargar,
          })
        : formulario({
            titulo: "Nuevo nivel",
            campos: campos(true),
            textoGuardar: "Agregar nivel",
            alGuardar: (datos) =>
              api("POST", "/niveles-aprobacion", {
                documento,
                monto_desde: Number(datos.monto_desde),
                ...limites(datos),
                cargo: datos.cargo,
              }),
            alListo: recargar,
          })
    );
  }

  window.vistaCentrosCosto = () => vistaCentrosCosto();
  window.vistaNivelesAprobacion = (documento) => vistaNivelesAprobacion(documento);
})();
