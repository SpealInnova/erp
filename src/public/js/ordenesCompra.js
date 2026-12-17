/* global
   alerta, api, bloqueModoVersion, boton, botonCancelar, celda, confirmarCreacion,
   construirCampo, contenido, encabezado, estadoPill, formatearMoneda, guardarDocumento,
   marcarMenu, montarListado, mostrarCargando, mostrarErroresValidacion, notaSinPermisoEstado,
   obtenerProveedores, obtenerRequisiciones, opcionesSegunPermiso, pill, puede,
   renderPanelVersiones, renderSeccionEvidencias, textoTipoRequisicion */
/* exported vistaOrdenCompraForm, vistaOrdenesCompra */
// Órdenes de compra: lista, formulario e ítems. Fase 2b: cada línea va ligada a
// su línea de requisición (hasta su saldo por comprar) o es un cargo adicional;
// precio, descuento e IVA por línea; recepción en almacén (almacenCompras.js).

const ESTADOS_ORDEN_COMPRA = [
  { valor: "pte_aprobar", texto: "Pendiente de aprobar" },
  { valor: "aprobada_pte_pago", texto: "Aprobada, pendiente de pago" },
  { valor: "paga", texto: "Pagada" },
  { valor: "contabilizada", texto: "Contabilizada" },
];

function textoEstadoOrdenCompra(valor) {
  const encontrado = ESTADOS_ORDEN_COMPRA.find((e) => e.valor === valor);
  return encontrado ? encontrado.texto : valor;
}

function tipoPillOrdenCompra(valor) {
  if (valor === "paga" || valor === "contabilizada") return "good";
  if (valor === "pte_aprobar") return "warn";
  return "info";
}

// Valor de la OC: la misma regla y redondeos que src/dominio/valorOrdenCompra.js.
const IVAS_OC = [19, 5, 0];
const IVA_OC_POR_DEFECTO = 19;
const ESTADOS_OC_APROBADA = ["aprobada_pte_pago", "paga", "contabilizada"];

function redondearOC(valor) {
  return Math.round((Number(valor) || 0) * 100) / 100;
}

function valorLineaOC(linea) {
  const cantidad = Number(linea.cantidad) || 0;
  const precio = Number(linea.precio_unitario) || 0;
  const neto = redondearOC(precio * (1 - (Number(linea.descuento_pct) || 0) / 100));
  const bruto = redondearOC(cantidad * precio);
  const subtotal = redondearOC(cantidad * neto);
  const iva = redondearOC((subtotal * (Number(linea.iva_pct) || 0)) / 100);
  return { bruto, descuento: redondearOC(bruto - subtotal), subtotal, iva, total: redondearOC(subtotal + iva) };
}

function totalesOC(lineas) {
  const totales = { bruto: 0, descuento: 0, subtotal: 0, iva: 0, total: 0 };
  lineas.forEach((linea) => {
    const valor = valorLineaOC(linea);
    Object.keys(totales).forEach((campo) => (totales[campo] = redondearOC(totales[campo] + valor[campo])));
  });
  return totales;
}

const pesosOC = (valor) => `$${formatearMoneda(Number(valor) || 0)}`;

// Clase de una línea de la OC: la de su línea de requisición (inventario,
// servicio o material nuevo), un cargo adicional o una línea anterior a la 2b.
function claseLineaOC(linea, lineaRequisicion) {
  if (linea.requisicion_item_id) {
    if (linea.inventario_item_id) return "inventario";
    return lineaRequisicion?.tipo_linea || "nuevo";
  }
  return Number(linea.no_inventariable) ? "cargo" : "legado";
}

// Línea nueva de la OC desde una línea de requisición, con su saldo por comprar.
function lineaOCDesdeRequisicion(lineaRequisicion) {
  return {
    requisicion_item_id: lineaRequisicion.id,
    inventario_item_id: lineaRequisicion.inventario_item_id || null,
    codigo: lineaRequisicion.codigo || "",
    descripcion: lineaRequisicion.descripcion,
    unidad: lineaRequisicion.unidad,
    cantidad: String(lineaRequisicion.por_comprar),
    maximo: lineaRequisicion.por_comprar,
    precio_unitario: "0",
    descuento_pct: "0",
    iva_pct: String(IVA_OC_POR_DEFECTO),
    recibido: 0,
    clase: lineaRequisicion.tipo_linea,
  };
}

async function obtenerRequisicionDetalle(id) {
  const r = await api("GET", `/requisiciones/${id}`);
  return r.status === 200 ? r.cuerpo.requisicion : null;
}

async function vistaOrdenesCompra() {
  marcarMenu("ordenes-compra");
  const nuevo = boton("Nueva orden de compra", () => (window.location.hash = "#/ordenes-compra/nuevo"));
  contenido.replaceChildren(encabezado("Órdenes de compra", [nuevo]));
  await montarListado({
    clave: "ordenes-compra",
    api: "/ordenes-compra",
    campo: "ordenes",
    titulo: "órdenes de compra",
    buscar: "Buscar por número, proveedor, requisición o proyecto",
    estados: ESTADOS_ORDEN_COMPRA,
    vacio: "Aún no hay órdenes de compra registradas.",
    pintar: tablaOrdenesCompra,
  });
}

function tablaOrdenesCompra(ordenes) {
  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  const tabla = document.createElement("table");
  const thead = document.createElement("thead");
  const filaCabecera = document.createElement("tr");
  ["Número", "Proveedor", "Destino", "Estado", ""].forEach((texto) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = texto;
    filaCabecera.append(th);
  });
  thead.append(filaCabecera);

  const tbody = document.createElement("tbody");
  ordenes.forEach((o) => {
    const fila = document.createElement("tr");
    [
      o.numero_oc,
      o.proveedor_nombre || "—",
      // Fase 7c: el proyecto o, si no es de proyecto, el tipo de la requisición.
      o.destino || o.proyecto_codigo || "—",
      estadoPill(textoEstadoOrdenCompra(o.estado), tipoPillOrdenCompra(o.estado)),
    ].forEach((valor) => {
      fila.append(celda(valor));
    });
    const accion = document.createElement("td");
    const editar = boton(
      "Ver / Editar",
      () => (window.location.hash = `#/ordenes-compra/${o.id}`),
      true
    );
    editar.setAttribute("aria-label", `Ver orden de compra ${o.numero_oc}`);
    accion.append(editar);
    fila.append(accion);
    tbody.append(fila);
  });

  tabla.append(thead, tbody);
  tarjeta.append(tabla);
  return tarjeta;
}

// opciones.modoVersion: corrige la OC como nueva versión, en cualquier estado.
async function vistaOrdenCompraForm(id, opciones = {}) {
  const modoVersion = Boolean(id && opciones.modoVersion);
  marcarMenu("ordenes-compra");
  mostrarCargando();

  const [proveedores, requisiciones] = await Promise.all([obtenerProveedores(), obtenerRequisiciones()]);
  let orden = null;
  if (id) {
    const r = await api("GET", `/ordenes-compra/${id}`);
    if (r.status !== 200) {
      contenido.replaceChildren(encabezado("Orden de compra"), alerta("error", "No se encontró la orden de compra."));
      return;
    }
    orden = r.cuerpo.orden;
  }
  // Una requisición cerrada ya no lleva órdenes de compra nuevas.
  const requisicionesAbiertas = requisiciones.filter((r) => r.estado !== "cerrada");
  if (!id && (proveedores.length === 0 || requisicionesAbiertas.length === 0)) {
    contenido.replaceChildren(
      encabezado("Nueva orden de compra"),
      alerta("error", "Primero crea al menos un proveedor y una requisición abierta.")
    );
    return;
  }

  const editable = modoVersion || !id || orden.estado === "pte_aprobar";
  const opcionesProveedores = proveedores.map((p) => ({ valor: String(p.id), texto: p.razon_social }));
  const opcionesRequisiciones = [
    { valor: "", texto: "— Elige la requisición —" },
    ...requisicionesAbiertas.map((r) => ({
      valor: String(r.id),
      texto: `${r.numero_requisicion} · ${
        r.proyecto_id
          ? r.proyecto_codigo || r.proyecto_nombre || ""
          : `${textoTipoRequisicion(r.tipo)} (${r.centro_costo_codigo || "—"})`
      }`,
    })),
  ];

  contenido.replaceChildren();
  const volver = modoVersion
    ? boton("Cancelar nueva versión", () => (window.location.hash = `#/ordenes-compra/${id}`), true)
    : boton("Volver a órdenes de compra", () => (window.location.hash = "#/ordenes-compra"), true);
  contenido.append(
    encabezado(
      id
        ? `${modoVersion ? "Nueva versión de la orden de compra" : "Orden de compra"} ${orden.numero_oc}${orden.version > 1 ? ` · v${orden.version}` : ""}`
        : "Nueva orden de compra",
      [volver]
    )
  );

  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  const mensaje = document.createElement("div");
  const form = document.createElement("form");
  form.noValidate = true;
  const grid = document.createElement("div");
  grid.className = "formulario-grid";

  const camposCabecera = id
    ? [
        { nombre: "requisicion", etiqueta: "Requisición", tipo: "estatico" },
        editable
          ? { nombre: "proveedor_id", etiqueta: "Proveedor", tipo: "select", requerido: true, opciones: opcionesProveedores }
          : { nombre: "proveedor", etiqueta: "Proveedor", tipo: "estatico" },
      ]
    : [
        { nombre: "requisicion_id", etiqueta: "Requisición", tipo: "select", requerido: true, opciones: opcionesRequisiciones },
        { nombre: "proveedor_id", etiqueta: "Proveedor", tipo: "select", requerido: true, opciones: opcionesProveedores },
      ];

  camposCabecera.forEach((config) => {
    let valor = "";
    if (orden) {
      if (config.nombre === "requisicion") {
        valor = requisiciones.find((r) => r.id === orden.requisicion_id)?.numero_requisicion || "—";
      } else if (config.nombre === "proveedor") {
        valor = proveedores.find((p) => p.id === orden.proveedor_id)?.razon_social || "—";
      } else if (config.nombre === "proveedor_id") {
        valor = String(orden.proveedor_id);
      }
    }
    grid.append(construirCampo(config, valor));
  });

  if (!editable) {
    const aviso = document.createElement("p");
    aviso.className = "subtitulo";
    aviso.textContent = "Solo se puede editar una orden de compra en estado pendiente de aprobar.";
    grid.append(aviso);
  }

  const subtituloItems = document.createElement("h3");
  subtituloItems.textContent = "Ítems";
  subtituloItems.style.marginTop = "24px";

  // Ancho de cada columna (estilos.css); la descripción toma el resto.
  const ANCHOS_OC = {
    Cantidad: "col-s num",
    Unidad: "col-xxs",
    "Precio unitario": "col-m num",
    "Desc. %": "col-xs num",
    "IVA %": "col-s num",
    Total: "col-m num",
    Recibido: "col-m num",
    "": "col-m",
  };
  const tablaItems = document.createElement("table");
  tablaItems.className = "tabla-items tabla-lineas tabla-lineas--oc";
  const theadItems = document.createElement("thead");
  const filaCabeceraItems = document.createElement("tr");
  ["Código y descripción", "Cantidad", "Unidad", "Precio unitario", "Desc. %", "IVA %", "Total", editable ? "" : "Recibido"].forEach(
    (texto) => {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = texto;
      th.className = ANCHOS_OC[texto] || "";
      filaCabeceraItems.append(th);
    }
  );
  theadItems.append(filaCabeceraItems);
  const tbodyItems = document.createElement("tbody");
  tablaItems.append(theadItems, tbodyItems);

  const totalGeneral = document.createElement("p");
  totalGeneral.className = "subtitulo";
  const bloqueAgregar = document.createElement("div");
  bloqueAgregar.style.display = "flex";
  bloqueAgregar.style.flexWrap = "wrap";
  bloqueAgregar.style.gap = "8px";
  bloqueAgregar.style.alignItems = "center";
  bloqueAgregar.style.marginTop = "12px";

  // Líneas de la requisición (con lo ya comprado) y líneas de la OC.
  let lineasRequisicion = [];
  let items = [];

  async function cargarRequisicion(requisicionId) {
    const requisicion = requisicionId ? await obtenerRequisicionDetalle(requisicionId) : null;
    lineasRequisicion = requisicion ? requisicion.items : [];
    return requisicion;
  }

  if (orden) {
    await cargarRequisicion(orden.requisicion_id);
    items = orden.items.map((i) => {
      const lineaRequisicion = lineasRequisicion.find((l) => l.id === i.requisicion_item_id);
      return {
        ...i,
        cantidad: String(Number(i.cantidad)),
        precio_unitario: String(Number(i.precio_unitario)),
        descuento_pct: String(Number(i.descuento_pct)),
        iva_pct: String(Number(i.iva_pct)),
        // por_comprar ya descuenta esta OC: admite eso más lo que ya tenía.
        maximo: lineaRequisicion ? redondearOC(Number(lineaRequisicion.por_comprar) + Number(i.cantidad)) : null,
        clase: claseLineaOC(i, lineaRequisicion),
      };
    });
  }

  function recalcularTotalGeneral() {
    const t = totalesOC(items);
    totalGeneral.textContent = `Bruto ${pesosOC(t.bruto)} · Descuento ${pesosOC(t.descuento)} · Subtotal ${pesosOC(t.subtotal)} · IVA ${pesosOC(t.iva)} · Total ${pesosOC(t.total)}`;
  }

  function nota(texto) {
    const p = document.createElement("div");
    p.className = "subtitulo";
    p.style.margin = "4px 0 0";
    p.textContent = texto;
    return p;
  }

  // Celda del código y la descripción según la clase de la línea.
  function celdaDescripcion(item) {
    const { campoBuscarItem, dialogoCrearItem, puedeCrearItem } = window.selectorInventario;
    const td = document.createElement("td");
    const fija = !editable || ["inventario", "servicio"].includes(item.clase);
    if (fija || (item.clase === "nuevo" && Number(item.recibido) > 0)) {
      td.append(item.codigo ? `${item.codigo} · ${item.descripcion}` : item.descripcion);
      if (item.clase === "servicio") td.append(nota("Servicio o no inventariable"));
      if (item.clase === "cargo") td.append(nota("Cargo adicional"));
      return td;
    }
    if (item.clase === "nuevo") {
      // Material nuevo: la OC le pone el código (y se lo pone a la requisición).
      const elegido = nota("");
      const pintarElegido = () => {
        elegido.textContent = item.inventario_item_id
          ? `Código elegido: ${item.codigo}`
          : "Material nuevo: elige o crea su código del inventario.";
      };
      td.append(
        item.descripcion,
        campoBuscarItem({
          etiqueta: `Código del inventario para ${item.descripcion}`,
          elegido: item.inventario_item_id ? { id: item.inventario_item_id, codigo: item.codigo } : null,
          alElegir: (i) => {
            item.inventario_item_id = i?.id || null;
            item.codigo = i?.codigo || "";
            pintarElegido();
          },
        }),
        elegido
      );
      if (puedeCrearItem()) {
        const crearItem = boton(
          "Crear ítem",
          () =>
            dialogoCrearItem({
              descripcion: item.descripcion,
              unidad: item.unidad,
              alCrear: (nuevo) => {
                item.inventario_item_id = nuevo.id;
                item.codigo = nuevo.codigo;
                redibujarItems();
              },
            }),
          true
        );
        crearItem.setAttribute("aria-label", `Crear ítem del inventario para ${item.descripcion}`);
        crearItem.style.marginTop = "6px";
        td.append(crearItem);
      }
      pintarElegido();
      return td;
    }
    // Cargo adicional o línea anterior a la 2b: descripción a mano.
    const input = document.createElement("input");
    input.type = "text";
    input.setAttribute("aria-label", item.clase === "cargo" ? "Descripción del cargo adicional" : "Descripción");
    input.value = item.descripcion || "";
    input.addEventListener("input", () => (item.descripcion = input.value));
    td.append(input);
    if (item.clase === "cargo") td.append(nota("Cargo adicional (flete, transporte): no entra al almacén."));
    return td;
  }

  function construirFilaItemOC(item, onEliminar) {
    const fila = document.createElement("tr");
    const tdTotal = document.createElement("td");
    tdTotal.className = "item-total num";
    const actualizarTotal = () => (tdTotal.textContent = formatearMoneda(valorLineaOC(item).total));
    const alCambiar = () => {
      actualizarTotal();
      recalcularTotalGeneral();
    };

    function celdaNumero(nombre, etiqueta, { minimo = "0", maximo } = {}) {
      const td = document.createElement("td");
      td.className = "num";
      if (!editable) {
        td.textContent =
          nombre === "precio_unitario" ? formatearMoneda(Number(item[nombre])) : String(Number(item[nombre]));
        return td;
      }
      const input = document.createElement("input");
      input.type = "number";
      input.step = "0.01";
      input.min = minimo;
      if (maximo !== undefined && maximo !== null) input.max = String(maximo);
      input.setAttribute("aria-label", etiqueta);
      input.value = item[nombre] ?? "";
      input.addEventListener("input", () => {
        item[nombre] = input.value;
        alCambiar();
      });
      td.append(input);
      return td;
    }

    const tdCantidad = celdaNumero("cantidad", "Cantidad", { minimo: "0.01", maximo: item.maximo });
    if (editable && item.maximo !== null && item.maximo !== undefined) {
      tdCantidad.append(nota(`hasta ${Number(item.maximo)}`));
    }

    let tdIva;
    if (editable) {
      tdIva = document.createElement("td");
      tdIva.className = "num";
      const select = document.createElement("select");
      select.setAttribute("aria-label", "IVA %");
      const actual = Number(item.iva_pct);
      (IVAS_OC.includes(actual) ? IVAS_OC : [...IVAS_OC, actual]).forEach((valor) => {
        const opcion = document.createElement("option");
        opcion.value = String(valor);
        opcion.textContent = `${valor} %`;
        select.append(opcion);
      });
      select.value = String(actual);
      select.addEventListener("change", () => {
        item.iva_pct = select.value;
        alCambiar();
      });
      tdIva.append(select);
    } else {
      tdIva = celdaNumero("iva_pct", "IVA %");
    }

    const tdUnidad = document.createElement("td");
    tdUnidad.textContent = item.unidad || "—";

    fila.append(
      celdaDescripcion(item),
      tdCantidad,
      tdUnidad,
      celdaNumero("precio_unitario", "Precio unitario"),
      celdaNumero("descuento_pct", "Descuento %", { maximo: 100 }),
      tdIva,
      tdTotal
    );
    actualizarTotal();

    const tdAccion = document.createElement("td");
    if (editable) {
      // Una línea con algo recibido no se quita (el servidor también lo exige).
      if (Number(item.recibido) > 0) tdAccion.textContent = `Recibido ${Number(item.recibido)}`;
      else tdAccion.append(boton("Quitar", onEliminar, true));
    } else {
      tdAccion.className = "num";
      tdAccion.textContent = item.inventario_item_id ? String(Number(item.recibido || 0)) : "—";
    }
    fila.append(tdAccion);
    return fila;
  }

  // Para agregar: una línea de la requisición que aún no está, o un cargo adicional.
  function pintarAgregar() {
    bloqueAgregar.replaceChildren();
    if (!editable) return;
    const disponibles = lineasRequisicion.filter(
      (l) => Number(l.por_comprar) > 0 && !items.some((i) => i.requisicion_item_id === l.id)
    );
    if (disponibles.length > 0) {
      const selector = document.createElement("select");
      selector.setAttribute("aria-label", "Línea de la requisición para agregar");
      disponibles.forEach((l) => {
        const opcion = document.createElement("option");
        opcion.value = String(l.id);
        opcion.textContent = `${l.codigo ? `${l.codigo} · ` : ""}${l.descripcion} (por comprar ${Number(l.por_comprar)} ${l.unidad})`;
        selector.append(opcion);
      });
      const agregar = boton(
        "Agregar línea de la requisición",
        () => {
          const linea = disponibles.find((l) => String(l.id) === selector.value);
          if (linea) items.push(lineaOCDesdeRequisicion(linea));
          redibujarItems();
        },
        true
      );
      bloqueAgregar.append(selector, agregar);
    }
    bloqueAgregar.append(
      boton(
        "Agregar cargo adicional",
        () => {
          items.push({
            no_inventariable: true,
            descripcion: "",
            unidad: "",
            cantidad: "1",
            precio_unitario: "0",
            descuento_pct: "0",
            iva_pct: String(IVA_OC_POR_DEFECTO),
            recibido: 0,
            clase: "cargo",
          });
          redibujarItems();
        },
        true
      )
    );
  }

  const vacio = document.createElement("p");
  vacio.className = "subtitulo";

  function redibujarItems() {
    tbodyItems.replaceChildren();
    items.forEach((item, indice) => {
      tbodyItems.append(
        construirFilaItemOC(item, () => {
          items.splice(indice, 1);
          redibujarItems();
        })
      );
    });
    const conRequisicion = id || form.elements.requisicion_id?.value;
    vacio.textContent =
      items.length > 0
        ? ""
        : conRequisicion
          ? "Sin líneas: agrega una línea de la requisición o un cargo adicional."
          : "Elige la requisición: sus líneas por comprar se llenan solas.";
    pintarAgregar();
    recalcularTotalGeneral();
  }

  const bloqueItems = document.createElement("div");
  bloqueItems.className = "tarjeta-ancha tabla-desplazable";
  bloqueItems.style.boxShadow = "none";
  bloqueItems.style.padding = "0";
  bloqueItems.append(tablaItems, vacio, bloqueAgregar);

  const guardar = document.createElement("button");
  guardar.type = "submit";
  guardar.className = "boton boton-pequeno";
  guardar.style.marginTop = "16px";
  guardar.textContent = modoVersion
    ? `Guardar como versión ${(orden.version || 1) + 1}`
    : id
      ? "Guardar cambios"
      : "Crear orden de compra";

  if (modoVersion) {
    form.append(bloqueModoVersion(orden.version || 1));
    if (orden.estado === "aprobada_pte_pago") {
      form.append(
        alerta("aviso", "Esta OC ya está aprobada: si cambias ítems o proveedor, volverá a quedar pendiente de aprobar.")
      );
    }
  }
  form.append(grid, subtituloItems, bloqueItems, totalGeneral);
  if (editable) {
    form.append(
      nota(
        "Cada línea llega hasta lo que falta por comprar en la requisición. Lo que se le debe al proveedor va con IVA; el costo del proyecto, antes de IVA."
      ),
      guardar
    );
  }
  if (!id) form.append(botonCancelar("#/ordenes-compra"));
  tarjeta.append(mensaje, form);
  contenido.append(tarjeta);
  redibujarItems();

  // Nueva OC: al elegir la requisición se llenan sus líneas por comprar.
  if (!id) {
    form.elements.requisicion_id.addEventListener("change", async (evento) => {
      const requisicion = await cargarRequisicion(evento.target.value);
      items = lineasRequisicion.filter((l) => Number(l.por_comprar) > 0).map(lineaOCDesdeRequisicion);
      mensaje.replaceChildren();
      if (requisicion && items.length === 0) {
        mensaje.append(alerta("aviso", `La requisición ${requisicion.numero_requisicion} ya está comprada completa.`));
      }
      redibujarItems();
    });
  }

  // Revisa las líneas antes de enviar; devuelve el error o null.
  function errorEnLineas() {
    if (items.length === 0) return "La orden de compra necesita al menos una línea.";
    for (const [indice, item] of items.entries()) {
      const n = `Línea ${indice + 1}`;
      if (!(Number(item.cantidad) > 0) || item.precio_unitario === "" || Number(item.precio_unitario) < 0) {
        return `${n}: completa la cantidad y el precio unitario.`;
      }
      if (item.maximo !== null && item.maximo !== undefined && Number(item.cantidad) > Number(item.maximo)) {
        return `${n}: la cantidad pasa lo que falta por comprar (${Number(item.maximo)}).`;
      }
      if (item.clase === "nuevo" && !item.inventario_item_id) {
        return `${n}: "${item.descripcion}" es un material nuevo: elige o crea su código del inventario.`;
      }
      if ((item.clase === "cargo" || item.clase === "legado") && !item.descripcion?.trim()) {
        return `${n}: escribe la descripción.`;
      }
    }
    return null;
  }

  function lineasParaEnviar() {
    return items.map((item) => {
      const linea = {
        cantidad: Number(item.cantidad),
        precio_unitario: Number(item.precio_unitario),
        descuento_pct: Number(item.descuento_pct) || 0,
        iva_pct: Number(item.iva_pct) || 0,
      };
      if (item.id) linea.id = item.id;
      if (item.clase === "cargo") return { ...linea, no_inventariable: true, descripcion: item.descripcion.trim() };
      if (item.clase === "legado") return { ...linea, descripcion: item.descripcion.trim() };
      linea.requisicion_item_id = item.requisicion_item_id;
      if (item.inventario_item_id) linea.inventario_item_id = item.inventario_item_id;
      return linea;
    });
  }

  if (editable) {
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();

      const datos = {};
      camposCabecera
        .filter((c) => c.tipo !== "estatico")
        .forEach((config) => {
          const valor = form.elements[config.nombre].value.trim();
          if (valor !== "") datos[config.nombre] = valor;
        });

      const faltantes = camposCabecera.filter(
        (c) => c.tipo !== "estatico" && c.requerido && !datos[c.nombre]
      );
      if (faltantes.length > 0) {
        mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
        return;
      }
      const error = errorEnLineas();
      if (error) {
        mensaje.append(alerta("error", error));
        return;
      }
      datos.items = lineasParaEnviar();
      if (!id && !confirmarCreacion("esta orden de compra")) return;

      guardar.disabled = true;
      try {
        const r = await guardarDocumento("ordenes-compra", { id, modoVersion, datos, form, mensaje });
        if (!r) return;
        if (r.status === 200 || r.status === 201) {
          if (modoVersion) {
            window.location.hash = `#/ordenes-compra/${id}`;
            return;
          }
          window.location.hash = id ? `#/ordenes-compra/${id}` : "#/ordenes-compra";
          if (id) vistaOrdenCompraForm(id);
          return;
        }
        if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
          const mensajes = mostrarErroresValidacion(form, camposCabecera, r.cuerpo.detalles);
          mensaje.append(alerta("error", mensajes.join(" · ")));
        } else {
          mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar la orden de compra."));
        }
      } catch (error) {
        if (error.message !== "sesion-expirada") {
          mensaje.append(alerta("error", "No hay conexión con el servidor."));
        }
      } finally {
        guardar.disabled = false;
      }
    });
  }

  if (modoVersion) return;
  if (id) {
    const bloqueEstado = document.createElement("div");
    bloqueEstado.style.marginTop = "24px";
    bloqueEstado.style.paddingTop = "24px";
    bloqueEstado.style.borderTop = "1px solid var(--borde)";

    const subtituloEstado = document.createElement("p");
    subtituloEstado.className = "subtitulo";
    subtituloEstado.textContent = `Estado actual: ${textoEstadoOrdenCompra(orden.estado)}`;
    bloqueEstado.append(subtituloEstado);
    // Fase 7c: quién la aprueba sale del nivel de su total con IVA (lo calcula el servidor).
    const nivel = orden.aprobacion?.nivel;
    const quienAprueba = nivel
      ? `La aprueba ${nivel.cargo} (nivel desde ${pesosOC(
          nivel.monto_desde
        )} con IVA) o el Gerente General, y no puede ser quien la creó.`
      : "No hay un nivel de aprobación para este monto: la aprueba el Gerente General.";
    if (orden.estado === "pte_aprobar") {
      const notaNivel = document.createElement("p");
      notaNivel.className = "subtitulo";
      notaNivel.dataset.destino = "nivel_aprobacion";
      notaNivel.textContent = quienAprueba;
      bloqueEstado.append(notaNivel);
    }

    // Aprobar: el cargo del nivel y no haber creado la OC; pagar/contabilizar, su permiso.
    const opcionesEstado = opcionesSegunPermiso(ESTADOS_ORDEN_COMPRA, orden.estado, (destino) =>
      destino === "aprobada_pte_pago" ? Boolean(orden.aprobacion?.puede_aprobar) : puede("pagar_oc")
    );
    if (opcionesEstado.length > 1) {
      const mensajeEstado = document.createElement("div");
      const filaEstado = document.createElement("div");
      filaEstado.className = "formulario-grid";
      filaEstado.append(
        construirCampo(
          { nombre: "nuevo_estado", etiqueta: "Cambiar a", tipo: "select", opciones: opcionesEstado },
          orden.estado
        )
      );
      const botonEstado = boton("Actualizar estado", async () => {
        mensajeEstado.replaceChildren();
        const nuevoEstado = document.getElementById("nuevo_estado").value;
        const r = await api("PATCH", `/ordenes-compra/${id}/estado`, { estado: nuevoEstado });
        if (r.status === 200) {
          vistaOrdenCompraForm(id);
          return;
        }
        mensajeEstado.append(alerta("error", r.cuerpo?.error || "No se pudo cambiar el estado."));
      });
      bloqueEstado.append(filaEstado, botonEstado, mensajeEstado);
    } else if (orden.estado !== "contabilizada") {
      bloqueEstado.append(
        notaSinPermisoEstado(
          orden.estado === "pte_aprobar"
            ? "No te corresponde aprobarla."
            : "El pago y la contabilización los registran Contabilidad o el Director Administrativo y Financiero."
        )
      );
    }

    tarjeta.append(bloqueEstado);
    tarjeta.append(seccionRecepcionOC(orden));
    tarjeta.append(renderSeccionEvidencias("ordenes_compra", id, "Evidencias / soportes"));
    tarjeta.append(await renderPanelVersiones("ordenes-compra", id));
  }
}

// Recepción en almacén: su estado, las recepciones registradas y el botón para
// registrar otra (OC aprobada y con permiso; el servidor también lo exige).
function seccionRecepcionOC(orden) {
  const bloque = document.createElement("div");
  bloque.style.marginTop = "24px";
  bloque.style.paddingTop = "24px";
  bloque.style.borderTop = "1px solid var(--borde)";
  const titulo = document.createElement("h3");
  titulo.textContent = "Recepción en almacén ";
  const tipoPill = { completa: "good", parcial: "info", pendiente: "warn", no_aplica: "mute" };
  titulo.append(pill(orden.recepcion.texto, tipoPill[orden.recepcion.clave] || "mute"));
  bloque.append(titulo);

  if (orden.recepciones.length > 0) {
    const tabla = document.createElement("table");
    tabla.className = "tabla-kardex";
    const thead = document.createElement("thead");
    const cabecera = document.createElement("tr");
    ["Fecha", "Remisión o factura", "Lo recibido", "Observaciones", "Registró"].forEach((texto) => {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = texto;
      cabecera.append(th);
    });
    thead.append(cabecera);
    const tbody = document.createElement("tbody");
    orden.recepciones.forEach((r) => {
      const fila = document.createElement("tr");
      [
        r.fecha,
        r.documento_proveedor || "—",
        // Fase 7c: las líneas con inspección dicen en qué va la cuarentena.
        r.lineas
          .map(
            (l) =>
              `${l.codigo}: ${Number(l.cantidad)} ${l.unidad}${
                l.cuarentena ? ` (${l.cuarentena.texto.toLowerCase()})` : ""
              }`
          )
          .join(" · "),
        r.observaciones || "",
        r.registrado_por || "",
      ].forEach((valor) => fila.append(celda(valor)));
      tbody.append(fila);
    });
    tabla.append(thead, tbody);
    const envoltura = document.createElement("div");
    envoltura.className = "tabla-desplazable";
    envoltura.append(tabla);
    bloque.append(envoltura);
  } else if (orden.recepcion.clave !== "no_aplica") {
    const nada = document.createElement("p");
    nada.className = "subtitulo";
    nada.textContent = ESTADOS_OC_APROBADA.includes(orden.estado)
      ? "Aún no se ha recibido nada."
      : "Se recibe en almacén cuando la orden de compra esté aprobada.";
    bloque.append(nada);
  }

  const pendientes = window.comprasAlmacen.lineasPorRecibir(orden);
  if (ESTADOS_OC_APROBADA.includes(orden.estado) && pendientes.length > 0) {
    const registrar = boton("Registrar recepción", () =>
      window.comprasAlmacen.dialogoRecepcion(orden, () => vistaOrdenCompraForm(orden.id))
    );
    registrar.style.marginTop = "12px";
    bloque.append(registrar);
  }
  return bloque;
}
