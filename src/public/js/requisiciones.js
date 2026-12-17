/* global
   alerta, api, boton, botonCancelar, celda, confirmarCreacion, construirCampo, contenido,
   encabezado, estadoPill, identificacionDiseno, marcaProyectoInactivo, marcarMenu, montarListado,
   mostrarCargando, mostrarErroresValidacion, obtenerProyectos, renderSeccionEvidencias */
/* Las líneas usan el selector del inventario (selectorInventario.js) y la entrega,
   la ventana de almacenCompras.js (Fase 2b). */
/* exported textoTipoRequisicion, vistaRequisicionForm, vistaRequisiciones */
// Requisiciones: lista, formulario e ítems.

// Fase 7c: tipo de requisición y centro de costo (src/dominio/tiposRequisicion.js). La de
// proyecto lleva el proyecto; las demás, un centro de costo.
const OPCIONES_TIPO_REQUISICION = [
  { valor: "proyecto", texto: "De proyecto" },
  { valor: "reposicion", texto: "Reposición de almacén" },
  { valor: "mantenimiento", texto: "Mantenimiento" },
  { valor: "administrativa", texto: "Administrativa" },
];
const textoTipoRequisicion = (tipo) =>
  OPCIONES_TIPO_REQUISICION.find((o) => o.valor === tipo)?.texto || tipo || "—";
const textoCentroCosto = (r) =>
  r.centro_costo_codigo ? `${r.centro_costo_codigo} · ${r.centro_costo_nombre || ""}`.trim() : "—";

// Lo que se muestra como destino: el proyecto o el tipo con su centro de costo.
function destinoRequisicion(r) {
  if (r.proyecto_id) return r.proyecto_nombre || r.proyecto_codigo || "—";
  return `${textoTipoRequisicion(r.tipo)} (${textoCentroCosto(r)})`;
}

const ESTADOS_REQUISICION = [
  { valor: "solicitada", texto: "Solicitada" },
  { valor: "en_cotizacion", texto: "En cotización" },
  { valor: "convertida_oc", texto: "Convertida a OC" },
  { valor: "cerrada", texto: "Cerrada" },
];

function textoEstadoRequisicion(valor) {
  const encontrado = ESTADOS_REQUISICION.find((e) => e.valor === valor);
  return encontrado ? encontrado.texto : valor;
}

function tipoPillRequisicion(valor) {
  if (valor === "cerrada") return "good";
  if (valor === "convertida_oc") return "info";
  if (valor === "solicitada") return "mute";
  return "warn";
}

const OPCIONES_PROCEDENCIA = [
  { valor: "nacional", texto: "Nacional" },
  { valor: "importacion", texto: "Importación" },
  { valor: "almacen", texto: "Almacén" },
];

function textoProcedencia(valor) {
  const encontrado = OPCIONES_PROCEDENCIA.find((o) => o.valor === valor);
  return encontrado ? encontrado.texto : valor;
}

async function vistaRequisiciones() {
  marcarMenu("requisiciones");
  const nuevo = boton("Nueva requisición", () => (window.location.hash = "#/requisiciones/nuevo"));
  contenido.replaceChildren(encabezado("Requisiciones", [nuevo]));
  await montarListado({
    clave: "requisiciones",
    api: "/requisiciones",
    campo: "requisiciones",
    titulo: "requisiciones",
    buscar: "Buscar por número o proyecto",
    estados: ESTADOS_REQUISICION,
    vacio: "Aún no hay requisiciones registradas.",
    pintar: tablaRequisiciones,
  });
}

function tablaRequisiciones(requisiciones) {
  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  const tabla = document.createElement("table");
  const thead = document.createElement("thead");
  const filaCabecera = document.createElement("tr");
  ["Número", "Destino", "Procedencia", "Estado", ""].forEach((texto) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = texto;
    filaCabecera.append(th);
  });
  thead.append(filaCabecera);

  const tbody = document.createElement("tbody");
  requisiciones.forEach((r) => {
    const fila = document.createElement("tr");
    [
      r.numero_requisicion,
      destinoRequisicion(r),
      textoProcedencia(r.procedencia),
      estadoPill(textoEstadoRequisicion(r.estado), tipoPillRequisicion(r.estado)),
    ].forEach((valor) => {
      fila.append(celda(valor));
    });
    const accion = document.createElement("td");
    const editar = boton(
      "Ver / Editar",
      () => (window.location.hash = `#/requisiciones/${r.id}`),
      true
    );
    editar.setAttribute("aria-label", `Ver requisición ${r.numero_requisicion}`);
    accion.append(editar);
    fila.append(accion);
    tbody.append(fila);
  });

  tabla.append(thead, tbody);
  tarjeta.append(tabla);
  return tarjeta;
}

// Línea nueva: por defecto, un ítem del inventario.
function lineaRequisicionVacia() {
  return { tipo_linea: "inventario", inventario_item_id: null, codigo: "", descripcion: "", cantidad: "1", unidad: "" };
}

// Línea que viene de la BOM (Fase 2c): código, descripción y unidad de la BOM;
// la cantidad llega hasta lo que falta por pedir ("maximo").
function lineaDesdeBom(lineaBom, cantidad, maximo) {
  return {
    tipo_linea: "bom",
    bom_item_id: lineaBom.id,
    inventario_item_id: lineaBom.inventario_item_id,
    codigo: lineaBom.codigo || "",
    descripcion: lineaBom.descripcion,
    unidad: lineaBom.unidad,
    bom_expediente: lineaBom.codigo_expediente,
    bom_identificacion: identificacionDiseno(lineaBom), // Fase 7b: código · modelo · Rev. N
    cantidad: String(cantidad),
    maximo,
  };
}

// Fila de una línea de la BOM: no cambia de tipo ni de ítem, solo la cantidad.
function filaLineaBom(item, { alQuitar }) {
  const { numero } = window.selectorInventario;
  const fila = document.createElement("tr");
  fila.className = "fila-bom";
  const tdTipo = document.createElement("td");
  tdTipo.textContent = "De la BOM";
  const tdItem = document.createElement("td");
  const titulo = document.createElement("b");
  titulo.textContent = item.codigo ? `${item.codigo} · ${item.descripcion}` : item.descripcion;
  const detalle = document.createElement("div");
  detalle.className = "subtitulo";
  detalle.style.margin = "4px 0 0";
  detalle.textContent = `${item.bom_expediente || "BOM"} · hasta ${numero(item.maximo)} ${item.unidad}${
    item.codigo ? "" : " · material nuevo, sin código"
  }${item.bom_identificacion ? ` (${item.bom_identificacion})` : ""}`;
  tdItem.append(titulo, detalle);
  const tdCantidad = document.createElement("td");
  const cantidad = document.createElement("input");
  cantidad.type = "number";
  cantidad.step = "0.01";
  cantidad.min = "0.01";
  cantidad.max = String(item.maximo);
  cantidad.setAttribute("aria-label", `Cantidad de ${item.codigo || item.descripcion}`);
  cantidad.value = item.cantidad ?? "";
  cantidad.addEventListener("input", () => (item.cantidad = cantidad.value));
  tdCantidad.append(cantidad);
  const tdUnidad = document.createElement("td");
  tdUnidad.textContent = item.unidad;
  const tdAccion = document.createElement("td");
  tdAccion.append(boton("Quitar", alQuitar, true));
  fila.append(tdTipo, tdItem, tdCantidad, tdUnidad, tdAccion);
  return fila;
}

// Fila editable: tipo de línea, ítem (o descripción), cantidad y unidad.
// alRedibujar(): cuando cambia el tipo de la línea. conBom: el proyecto tiene BOM,
// así que un material fuera de ella pide el motivo (Fase 2c).
function filaLineaRequisicion(item, { alQuitar, alRedibujar, conBom = false }) {
  if (item.tipo_linea === "bom") return filaLineaBom(item, { alQuitar });
  const { TIPOS_LINEA, campoBuscarItem } = window.selectorInventario;
  const fila = document.createElement("tr");

  const tdTipo = document.createElement("td");
  const tipo = document.createElement("select");
  tipo.setAttribute("aria-label", "Tipo de línea");
  TIPOS_LINEA.forEach((t) => {
    const opcion = document.createElement("option");
    opcion.value = t.valor;
    opcion.textContent = t.texto;
    tipo.append(opcion);
  });
  tipo.value = item.tipo_linea;
  tipo.addEventListener("change", () => {
    item.tipo_linea = tipo.value;
    item.inventario_item_id = null;
    item.codigo = "";
    if (tipo.value === "inventario") {
      item.descripcion = "";
      item.unidad = "";
    }
    alRedibujar();
  });
  tdTipo.append(tipo);

  const tdItem = document.createElement("td");
  const tdUnidad = document.createElement("td");
  if (item.tipo_linea === "inventario") {
    const detalle = document.createElement("div");
    detalle.className = "subtitulo";
    detalle.style.margin = "4px 0 0";
    const pintarDetalle = () => {
      detalle.textContent = item.inventario_item_id ? item.descripcion : "Escribe el código y elígelo de la lista.";
      tdUnidad.textContent = item.unidad || "—";
    };
    tdItem.append(
      campoBuscarItem({
        etiqueta: "Ítem del inventario",
        elegido: item.inventario_item_id ? { id: item.inventario_item_id, codigo: item.codigo } : null,
        alElegir: (elegido) => {
          item.inventario_item_id = elegido?.id || null;
          item.codigo = elegido?.codigo || "";
          item.descripcion = elegido?.descripcion || "";
          item.unidad = elegido?.unidad || "";
          pintarDetalle();
        },
      }),
      detalle
    );
    pintarDetalle();
  } else {
    const descripcion = document.createElement("input");
    descripcion.type = "text";
    descripcion.setAttribute("aria-label", "Descripción");
    descripcion.value = item.descripcion || "";
    descripcion.addEventListener("input", () => (item.descripcion = descripcion.value));
    tdItem.append(descripcion);
    const unidad = document.createElement("input");
    unidad.type = "text";
    unidad.setAttribute("aria-label", "Unidad");
    unidad.value = item.unidad || "";
    unidad.addEventListener("input", () => (item.unidad = unidad.value));
    tdUnidad.append(unidad);
  }
  if (conBom && item.tipo_linea !== "servicio") {
    const motivo = document.createElement("input");
    motivo.type = "text";
    motivo.className = "motivo-fuera-bom";
    motivo.placeholder = "Motivo (fuera de la BOM)";
    motivo.setAttribute("aria-label", "Motivo fuera de la BOM");
    motivo.value = item.motivo_fuera_bom || "";
    motivo.addEventListener("input", () => (item.motivo_fuera_bom = motivo.value));
    tdItem.append(motivo);
  }

  const tdCantidad = document.createElement("td");
  const cantidad = document.createElement("input");
  cantidad.type = "number";
  cantidad.step = "0.01";
  cantidad.min = "0.01";
  cantidad.setAttribute("aria-label", "Cantidad");
  cantidad.value = item.cantidad ?? "";
  cantidad.addEventListener("input", () => (item.cantidad = cantidad.value));
  tdCantidad.append(cantidad);

  const tdAccion = document.createElement("td");
  tdAccion.append(boton("Quitar", alQuitar, true));
  fila.append(tdTipo, tdItem, tdCantidad, tdUnidad, tdAccion);
  return fila;
}

// Fila de solo lectura con lo comprado, recibido y entregado de la línea. Bajo la
// descripción, de dónde viene: la BOM o el motivo de pedirla fuera de ella (Fase 2c).
function filaLineaRequisicionLectura(item) {
  const { TEXTO_TIPO_LINEA, numero } = window.selectorInventario;
  const fila = document.createElement("tr");
  const conCodigo = Boolean(item.inventario_item_id);
  [
    item.codigo || "—",
    item.descripcion,
    TEXTO_TIPO_LINEA[item.tipo_linea] || "",
    numero(item.cantidad),
    item.unidad,
    numero(item.comprado),
    // Fase 7c: lo que llegó y espera a Calidad no está en el almacén todavía.
    conCodigo
      ? `${numero(item.recibido)}${
          Number(item.en_cuarentena) > 0 ? ` (+${numero(item.en_cuarentena)} en cuarentena)` : ""
        }`
      : "—",
    conCodigo ? numero(item.entregado) : "—",
  ].forEach((valor, indice) => {
    const td = document.createElement("td");
    td.textContent = valor ?? "";
    let origen = "";
    if (item.bom_item_id) {
      // Fase 3b: la versión del diseño con la que se pidió; "anterior" si ya subió. Fase 7b: el
      // diseño se identifica con código · modelo · Rev. N.
      const anterior = item.version_diseno && item.version_diseno < item.version_vigente;
      const diseno = identificacionDiseno({
        codigo_diseno: item.bom_codigo_diseno,
        modelo: item.bom_modelo,
        version_diseno: item.version_diseno,
      });
      origen = `De la BOM (${[item.bom_expediente || "expediente", diseno].filter(Boolean).join(" · ")}${anterior ? ", versión anterior" : ""})`;
    }
    else if (item.motivo_fuera_bom) origen = `Fuera de la BOM: ${item.motivo_fuera_bom}`;
    if (indice === 1 && origen) {
      const nota = document.createElement("div");
      nota.className = "subtitulo origen-linea";
      nota.style.margin = "2px 0 0";
      nota.textContent = origen;
      td.append(nota);
    }
    fila.append(td);
  });
  return fila;
}

// Valida y arma las líneas para el API; devuelve { error } o { lineas }.
// conBom: el proyecto tiene BOM (un material fuera de ella lleva motivo).
function lineasParaEnviar(items, procedencia, conBom = false) {
  const { numero } = window.selectorInventario;
  for (const [indice, item] of items.entries()) {
    const n = `Línea ${indice + 1}`;
    if (item.tipo_linea === "bom") {
      if (!(Number(item.cantidad) > 0)) return { error: `${n}: escribe la cantidad.` };
      if (Number(item.cantidad) > Number(item.maximo)) {
        return { error: `${n}: de la BOM falta por pedir ${numero(item.maximo)} ${item.unidad}.` };
      }
      if (procedencia === "almacen" && !item.inventario_item_id) {
        return { error: `${n}: una requisición desde almacén solo lleva ítems del inventario (con código).` };
      }
      continue;
    }
    if (conBom && item.tipo_linea !== "servicio" && !item.motivo_fuera_bom?.trim()) {
      return { error: `${n}: no está en la lista de materiales del proyecto. Escribe el motivo (fuera de la BOM).` };
    }
    if (item.tipo_linea === "inventario" && !item.inventario_item_id) {
      return { error: `${n}: elige el ítem del inventario (escribe su código y elígelo de la lista).` };
    }
    if (item.tipo_linea !== "inventario" && (!item.descripcion?.trim() || !item.unidad?.trim())) {
      return { error: `${n}: completa la descripción y la unidad.` };
    }
    if (!(Number(item.cantidad) > 0)) return { error: `${n}: escribe la cantidad.` };
    if (procedencia === "almacen" && item.tipo_linea !== "inventario") {
      return { error: `${n}: una requisición desde almacén solo lleva ítems del inventario (con código).` };
    }
  }
  const motivo = (item) =>
    conBom && item.tipo_linea !== "servicio" ? { motivo_fuera_bom: item.motivo_fuera_bom.trim() } : {};
  return {
    lineas: items.map((item) => {
      if (item.tipo_linea === "bom") return { bom_item_id: item.bom_item_id, cantidad: Number(item.cantidad) };
      if (item.tipo_linea === "inventario") {
        return { inventario_item_id: item.inventario_item_id, cantidad: Number(item.cantidad), ...motivo(item) };
      }
      return {
        descripcion: item.descripcion.trim(),
        unidad: item.unidad.trim(),
        cantidad: Number(item.cantidad),
        no_inventariable: item.tipo_linea === "servicio",
        ...motivo(item),
      };
    }),
  };
}

async function vistaRequisicionForm(id) {
  marcarMenu("requisiciones");
  mostrarCargando();

  let requisicion = null;
  if (id) {
    const r = await api("GET", `/requisiciones/${id}`);
    if (r.status !== 200) {
      contenido.replaceChildren(encabezado("Requisición"), alerta("error", "No se encontró la requisición."));
      return;
    }
    requisicion = r.cuerpo.requisicion;
  }
  // "#/requisiciones/nuevo?reposicion=1&item=ID": la abre el aviso de stock mínimo
  // del almacén, con el ítem y una cantidad sugerida.
  const consulta = new URLSearchParams(id ? "" : window.location.hash.split("?")[1] || "");
  const esReposicion = consulta.get("reposicion") === "1";
  let itemAlmacen = null;
  if (consulta.get("item")) {
    const r = await api("GET", `/inventario/items/${encodeURIComponent(consulta.get("item"))}`);
    if (r.status === 200) itemAlmacen = r.cuerpo.item;
  }
  // "#/requisiciones/nuevo?proyecto=ID&expediente=ID": la abre la BOM de un modelo del
  // proyecto, con lo que le falta por pedir a ese proyecto (Fases 2c y 3a). Sin proyecto,
  // el proyecto donde se diseñó el modelo. "?proyecto=ID&bom=1": toda la BOM del proyecto.
  let bomInicial = null;
  if (consulta.get("expediente") || (consulta.get("bom") === "1" && consulta.get("proyecto"))) {
    const expedienteId = consulta.get("expediente");
    let proyectoBom = consulta.get("proyecto");
    if (!proyectoBom) {
      const r = await api("GET", `/expedientes-diseno/${encodeURIComponent(expedienteId)}/bom`);
      if (r.status === 200) proyectoBom = r.cuerpo.expediente.proyecto_id;
    }
    if (proyectoBom) {
      const r = await api("GET", `/proyectos/${encodeURIComponent(proyectoBom)}/bom`);
      if (r.status === 200) {
        bomInicial = {
          proyecto_id: proyectoBom,
          lineas: r.cuerpo.lineas.filter(
            (l) => !expedienteId || String(l.expediente_id) === String(expedienteId)
          ),
        };
      }
    }
  }

  // proyectos activos y, al editar, el de la requisición aunque ya esté cerrado
  const proyectos = await obtenerProyectos(requisicion?.proyecto_id);
  // Centros de costo activos (Fase 7c), más el de la requisición aunque esté inactivo.
  const rCentros = await api("GET", "/centros-costo?activos=1");
  const centros = rCentros.status === 200 ? rCentros.cuerpo.centros : [];
  if (requisicion?.centro_costo_id && !centros.some((c) => c.id === requisicion.centro_costo_id)) {
    centros.push({
      id: requisicion.centro_costo_id,
      codigo: requisicion.centro_costo_codigo,
      nombre: `${requisicion.centro_costo_nombre} (inactivo)`,
    });
  }
  const opcionesCentros = [
    { valor: "", texto: "— Elige el centro de costo —" },
    ...centros.map((c) => ({ valor: String(c.id), texto: `${c.codigo} · ${c.nombre}` })),
  ];
  const centroAlmacen = centros.find((c) => c.codigo === "ALM");

  // Con órdenes de compra o entregas, sus líneas ya no cambian (409 en el servidor).
  const conEnlaces = Boolean(
    requisicion?.items.some((i) => Number(i.comprado) > 0 || Number(i.entregado) > 0)
  );
  const editable = !id || (requisicion.estado === "solicitada" && !conEnlaces);
  const opcionesProyectos = proyectos.map((p) => ({
    valor: String(p.id),
    texto: p.nombre_proyecto + marcaProyectoInactivo(p),
  }));
  if (opcionesProyectos.length === 0) opcionesProyectos.push({ valor: "", texto: "— Sin proyectos activos —" });

  contenido.replaceChildren();
  const volver = boton("Volver a requisiciones", () => (window.location.hash = "#/requisiciones"), true);
  contenido.append(
    encabezado(id ? `Requisición ${requisicion.numero_requisicion}` : "Nueva requisición", [volver])
  );

  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  const mensaje = document.createElement("div");
  const form = document.createElement("form");
  form.noValidate = true;
  const grid = document.createElement("div");
  grid.className = "formulario-grid";

  const conProyecto = requisicion ? requisicion.tipo === "proyecto" : null;
  const campoCentro = {
    nombre: "centro_costo_id",
    etiqueta: "Centro de costo",
    tipo: "select",
    requerido: true,
    opciones: opcionesCentros,
  };
  const camposCabecera = id
    ? [
        { nombre: "numero_requisicion", etiqueta: "Número de requisición", tipo: "estatico" },
        { nombre: "tipo_txt", etiqueta: "Tipo", tipo: "estatico" },
        conProyecto
          ? { nombre: "proyecto", etiqueta: "Proyecto", tipo: "estatico" }
          : editable
            ? campoCentro
            : { nombre: "centro_txt", etiqueta: "Centro de costo", tipo: "estatico" },
        editable
          ? { nombre: "procedencia", etiqueta: "Procedencia", tipo: "select", requerido: true, opciones: OPCIONES_PROCEDENCIA }
          : { nombre: "procedencia_txt", etiqueta: "Procedencia", tipo: "estatico" },
      ]
    : [
        { nombre: "numero_requisicion", etiqueta: "Número de requisición", requerido: true },
        { nombre: "tipo", etiqueta: "Tipo de requisición", tipo: "select", requerido: true, opciones: OPCIONES_TIPO_REQUISICION },
        { nombre: "proyecto_id", etiqueta: "Proyecto", tipo: "select", requerido: true, opciones: opcionesProyectos },
        campoCentro,
        { nombre: "procedencia", etiqueta: "Procedencia", tipo: "select", requerido: true, opciones: OPCIONES_PROCEDENCIA },
      ];

  // "?reposicion=1" (aviso de stock mínimo) o sin proyectos activos: reposición del almacén.
  const tipoInicial = esReposicion || proyectos.length === 0 ? "reposicion" : "proyecto";
  camposCabecera.forEach((config) => {
    let valor = "";
    if (requisicion) {
      if (config.nombre === "numero_requisicion") {
        valor = requisicion.numero_requisicion;
      } else if (config.nombre === "tipo_txt") {
        valor = textoTipoRequisicion(requisicion.tipo);
      } else if (config.nombre === "proyecto") {
        valor = proyectos.find((p) => p.id === requisicion.proyecto_id)?.nombre_proyecto || "—";
      } else if (config.nombre === "centro_costo_id") {
        valor = String(requisicion.centro_costo_id || "");
      } else if (config.nombre === "centro_txt") {
        valor = textoCentroCosto(requisicion);
      } else if (config.nombre === "procedencia" || config.nombre === "procedencia_txt") {
        valor = config.tipo === "estatico" ? textoProcedencia(requisicion.procedencia) : requisicion.procedencia;
      }
    } else if (config.nombre === "tipo") {
      valor = tipoInicial;
    } else if (config.nombre === "centro_costo_id" && esReposicion && centroAlmacen) {
      valor = String(centroAlmacen.id);
    } else if (bomInicial && config.nombre === "proyecto_id") {
      valor = String(bomInicial.proyecto_id);
    }
    grid.append(construirCampo(config, valor));
  });

  // Al crear: el proyecto solo en las de proyecto; el centro de costo, en las demás.
  const selectTipo = id ? null : grid.querySelector("#tipo");
  const tipoActual = () => (requisicion ? requisicion.tipo : selectTipo.value);
  if (selectTipo) {
    const campoProyecto = grid.querySelector("#proyecto_id").closest(".campo");
    const campoCentroCosto = grid.querySelector("#centro_costo_id").closest(".campo");
    const selectCentro = grid.querySelector("#centro_costo_id");
    const aplicarTipo = () => {
      campoProyecto.hidden = tipoActual() !== "proyecto";
      campoCentroCosto.hidden = tipoActual() === "proyecto";
      // La reposición va casi siempre al centro del almacén.
      if (tipoActual() === "reposicion" && !selectCentro.value && centroAlmacen) {
        selectCentro.value = String(centroAlmacen.id);
      }
    };
    selectTipo.addEventListener("change", aplicarTipo);
    aplicarTipo();
  }

  if (!editable) {
    const aviso = document.createElement("p");
    aviso.className = "subtitulo";
    aviso.textContent = conEnlaces
      ? "Ya tiene órdenes de compra o entregas de almacén: sus líneas no cambian."
      : "Solo se puede editar una requisición en estado solicitada.";
    grid.append(aviso);
  }

  const subtituloItems = document.createElement("h3");
  subtituloItems.textContent = "Ítems";
  subtituloItems.style.marginTop = "24px";

  // Ancho de cada columna (estilos.css); la descripción toma el resto.
  const ANCHOS_EDITABLE = { Tipo: "col-xl", Cantidad: "col-s", Unidad: "col-m", "": "col-m" };
  const ANCHOS_LECTURA = {
    Código: "col-l",
    Tipo: "col-m",
    Cantidad: "col-xs",
    Unidad: "col-xxs",
    Comprado: "col-xs",
    Recibido: "col-xs",
    Entregado: "col-xs",
  };
  const tablaItems = document.createElement("table");
  tablaItems.className = "tabla-items tabla-lineas";
  const theadItems = document.createElement("thead");
  const filaCabeceraItems = document.createElement("tr");
  (editable
    ? ["Tipo", "Ítem o descripción", "Cantidad", "Unidad", ""]
    : ["Código", "Descripción", "Tipo", "Cantidad", "Unidad", "Comprado", "Recibido", "Entregado"]
  ).forEach((texto) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = texto;
    th.className = (editable ? ANCHOS_EDITABLE : ANCHOS_LECTURA)[texto] || "";
    filaCabeceraItems.append(th);
  });
  theadItems.append(filaCabeceraItems);
  const tbodyItems = document.createElement("tbody");
  tablaItems.append(theadItems, tbodyItems);

  // Lista de materiales del proyecto (Fase 2c): sus líneas se piden hasta lo que
  // falta; un material fuera de ella lleva motivo.
  let bomProyecto = [];
  const conBom = () => bomProyecto.length > 0;
  // Lo que ya pide esta requisición cuenta como pedido: al editarla vuelve a estar disponible.
  const propias = new Map();
  (requisicion?.items || [])
    .filter((i) => i.bom_item_id)
    .forEach((i) => propias.set(i.bom_item_id, (propias.get(i.bom_item_id) || 0) + Number(i.cantidad)));
  const maximoDe = (l) => Number(l.por_pedir) + (propias.get(l.id) || 0);

  let items = [lineaRequisicionVacia()];
  if (requisicion) {
    items = requisicion.items.map((i) => ({
      ...i,
      tipo_linea: i.bom_item_id ? "bom" : i.tipo_linea,
      cantidad: String(Number(i.cantidad)),
      maximo: Number(i.cantidad), // se corrige al cargar la BOM
    }));
  } else if (bomInicial) {
    const conSaldo = bomInicial.lineas.filter((l) => l.por_pedir > 0);
    if (conSaldo.length) items = conSaldo.map((l) => lineaDesdeBom(l, l.por_pedir, l.por_pedir));
  } else if (itemAlmacen) {
    items = [
      {
        tipo_linea: "inventario",
        inventario_item_id: itemAlmacen.id,
        codigo: itemAlmacen.codigo,
        descripcion: itemAlmacen.descripcion,
        cantidad: String(itemAlmacen.cantidad_sugerida),
        unidad: itemAlmacen.unidad,
      },
    ];
  }

  const controlesBom = document.createElement("div");
  controlesBom.className = "controles-bom";

  // Una línea vacía (la del inicio) sobra al traer líneas de la BOM.
  function quitarVacias() {
    items = items.filter((i) => i.tipo_linea === "bom" || i.inventario_item_id || i.descripcion?.trim());
  }

  function pintarControlesBom() {
    controlesBom.replaceChildren();
    if (!editable || !conBom()) return;
    const { numero } = window.selectorInventario;
    const usadas = new Set(items.filter((i) => i.tipo_linea === "bom").map((i) => Number(i.bom_item_id)));
    const libres = bomProyecto.filter((l) => !usadas.has(Number(l.id)) && maximoDe(l) > 0);
    const texto = document.createElement("p");
    texto.className = "subtitulo";
    texto.textContent = libres.length
      ? `Lista de materiales del proyecto: ${libres.length} ${libres.length === 1 ? "línea" : "líneas"} por pedir. Lo que no esté en ella necesita un motivo.`
      : "Lo de la lista de materiales ya está pedido o en esta requisición. Lo que no esté en ella necesita un motivo.";
    controlesBom.append(texto);
    if (!libres.length) return;
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Línea de la BOM");
    libres.forEach((l) => {
      const opcion = document.createElement("option");
      opcion.value = String(l.id);
      opcion.textContent = `${l.codigo || "Nuevo"} · ${l.descripcion} · faltan ${numero(maximoDe(l))} ${l.unidad} · ${l.codigo_expediente} (${identificacionDiseno(l)})`;
      select.append(opcion);
    });
    const agregarUna = boton("Agregar de la BOM", () => {
      const l = libres.find((x) => String(x.id) === select.value);
      quitarVacias();
      items.push(lineaDesdeBom(l, maximoDe(l), maximoDe(l)));
      redibujarItems();
    }, true);
    const agregarTodo = boton("Agregar todo lo que falta por pedir", () => {
      quitarVacias();
      libres.forEach((l) => items.push(lineaDesdeBom(l, maximoDe(l), maximoDe(l))));
      redibujarItems();
    }, true);
    controlesBom.append(select, agregarUna, agregarTodo);
  }

  async function cargarBom(proyectoId) {
    bomProyecto = [];
    // Un proyecto eliminado no sale en el selector y no tiene BOM que consultar (404).
    if (proyectoId && proyectos.some((p) => Number(p.id) === Number(proyectoId))) {
      const r = await api("GET", `/proyectos/${proyectoId}/bom`);
      if (r.status === 200) bomProyecto = r.cuerpo.lineas;
    }
    items.forEach((i) => {
      if (i.tipo_linea !== "bom") return;
      const l = bomProyecto.find((x) => Number(x.id) === Number(i.bom_item_id));
      if (l) {
        i.maximo = maximoDe(l);
        i.bom_expediente = l.codigo_expediente;
        i.bom_identificacion = identificacionDiseno(l);
      }
    });
  }

  function redibujarItems() {
    tbodyItems.replaceChildren();
    items.forEach((item, indice) => {
      if (!editable) {
        tbodyItems.append(filaLineaRequisicionLectura(item));
        return;
      }
      tbodyItems.append(
        filaLineaRequisicion(item, {
          alQuitar: () => {
            items.splice(indice, 1);
            if (items.length === 0) items.push(lineaRequisicionVacia());
            redibujarItems();
          },
          alRedibujar: redibujarItems,
          conBom: conBom(),
        })
      );
    });
    pintarControlesBom();
  }

  if (editable) {
    const selectProyecto = grid.querySelector("#proyecto_id");
    const proyectoActual = () =>
      requisicion
        ? requisicion.proyecto_id
        : tipoActual() === "proyecto"
          ? selectProyecto?.value
          : null;
    await cargarBom(proyectoActual());
    if (!id) {
      // Otro proyecto: sus líneas de la BOM son otras. El prellenado de "?proyecto=ID" también
      // dispara "change" con el mismo proyecto: entonces las líneas que vienen de la BOM se quedan.
      let proyectoCargado = proyectoActual();
      const alCambiarProyecto = async () => {
        const nuevo = proyectoActual();
        if (String(nuevo ?? "") === String(proyectoCargado ?? "")) return;
        proyectoCargado = nuevo;
        items = items.filter((i) => i.tipo_linea !== "bom");
        if (items.length === 0) items.push(lineaRequisicionVacia());
        await cargarBom(proyectoActual());
        redibujarItems();
      };
      selectProyecto?.addEventListener("change", alCambiarProyecto);
      selectTipo.addEventListener("change", alCambiarProyecto);
    }
  }
  redibujarItems();

  const bloqueItems = document.createElement("div");
  bloqueItems.className = "tarjeta-ancha tabla-desplazable";
  bloqueItems.style.boxShadow = "none";
  bloqueItems.style.padding = "0";
  bloqueItems.append(tablaItems);

  if (editable) {
    bloqueItems.append(controlesBom);
    const agregar = boton("Agregar ítem", () => {
      items.push(lineaRequisicionVacia());
      redibujarItems();
    }, true);
    agregar.style.marginTop = "12px";
    const nota = document.createElement("p");
    nota.className = "subtitulo";
    nota.textContent =
      "Del inventario: escribe el código o la descripción y elige el ítem. Desde almacén solo van ítems del inventario, y al crearla se avisa a almacén.";
    bloqueItems.append(agregar, nota);
  }

  const guardar = document.createElement("button");
  guardar.type = "submit";
  guardar.className = "boton boton-pequeno";
  guardar.style.marginTop = "16px";
  guardar.textContent = id ? "Guardar cambios" : "Crear requisición";

  form.append(grid, subtituloItems, bloqueItems);
  if (editable) form.append(guardar);
  if (!id) form.append(botonCancelar("#/requisiciones"));
  tarjeta.append(mensaje, form);
  contenido.append(tarjeta);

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

      const procedencia = datos.procedencia || requisicion?.procedencia;
      const { error, lineas } = lineasParaEnviar(items, procedencia, conBom());
      if (error) {
        mensaje.append(alerta("error", error));
        return;
      }
      datos.items = lineas;

      // Lo que no corresponde al tipo no se envía (el servidor lo rechazaría).
      const deProyecto = tipoActual() === "proyecto";
      if (!id) {
        if (deProyecto) delete datos.centro_costo_id;
        else delete datos.proyecto_id;
      }
      const sobra = deProyecto ? "centro_costo_id" : "proyecto_id";
      const faltantes = camposCabecera.filter(
        (c) => c.tipo !== "estatico" && c.requerido && !datos[c.nombre] && c.nombre !== sobra
      );
      if (faltantes.length > 0) {
        mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
        return;
      }
      if (!id && !confirmarCreacion("esta requisición")) return;

      guardar.disabled = true;
      try {
        const r = id
          ? await api("PUT", `/requisiciones/${id}`, datos)
          : await api("POST", "/requisiciones", datos);
        if (r.status === 200 || r.status === 201) {
          window.location.hash = id ? `#/requisiciones/${id}` : "#/requisiciones";
          if (id) vistaRequisicionForm(id);
          return;
        }
        if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
          const mensajes = mostrarErroresValidacion(form, camposCabecera, r.cuerpo.detalles);
          mensaje.append(alerta("error", mensajes.join(" · ")));
        } else {
          mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar la requisición."));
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

  if (id) {
    const bloqueEstado = document.createElement("div");
    bloqueEstado.style.marginTop = "24px";
    bloqueEstado.style.paddingTop = "24px";
    bloqueEstado.style.borderTop = "1px solid var(--borde)";

    const subtituloEstado = document.createElement("p");
    subtituloEstado.className = "subtitulo";
    subtituloEstado.textContent = `Estado actual: ${textoEstadoRequisicion(requisicion.estado)}`;
    bloqueEstado.append(subtituloEstado);

    const mensajeEstado = document.createElement("div");
    const filaEstado = document.createElement("div");
    filaEstado.className = "formulario-grid";
    filaEstado.append(
      construirCampo(
        { nombre: "nuevo_estado", etiqueta: "Cambiar a", tipo: "select", opciones: ESTADOS_REQUISICION },
        requisicion.estado
      )
    );
    const botonEstado = boton("Actualizar estado", async () => {
      mensajeEstado.replaceChildren();
      const nuevoEstado = document.getElementById("nuevo_estado").value;
      const r = await api("PATCH", `/requisiciones/${id}/estado`, { estado: nuevoEstado });
      if (r.status === 200) {
        vistaRequisicionForm(id);
        return;
      }
      mensajeEstado.append(alerta("error", r.cuerpo?.error || "No se pudo cambiar el estado."));
    });

    bloqueEstado.append(filaEstado, botonEstado, mensajeEstado);

    // Entrega desde almacén al proyecto (con permiso; el servidor también lo exige).
    const { puedeRegistrarInventario } = window.selectorInventario;
    const porEntregar = window.comprasAlmacen.lineasPorEntregar(requisicion);
    // Fase 7c: se entregan las de proyecto, mantenimiento y administrativas; la reposición no.
    if (requisicion.tipo !== "reposicion" && requisicion.estado !== "cerrada" && puedeRegistrarInventario() && porEntregar.length > 0) {
      const entregar = boton("Entregar desde almacén", () =>
        window.comprasAlmacen.dialogoEntrega(requisicion, () => vistaRequisicionForm(id))
      );
      entregar.style.marginTop = "16px";
      bloqueEstado.append(entregar);
    }
    tarjeta.append(bloqueEstado);
    tarjeta.append(renderSeccionEvidencias("requisiciones", id, "Evidencias / soportes"));
  }
}
