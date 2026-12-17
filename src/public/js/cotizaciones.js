/* global
   alerta, api, bloqueModoVersion, boton, botonCancelar, confirmarCreacion, construirCampo,
   contenido, encabezado, guardarDocumento, marcarMenu, montarListado, mostrarCargando,
   mostrarErroresValidacion, nombreClienteDe, notaSinPermisoEstado, obtenerClientes,
   obtenerProyectos, obtenerUsuarios, opcionesSegunPermiso, renderPanelVersiones */
/* exported
   bloqueEstadoCotizacion, formularioCotizacion, tipoPillCotizacion, vistaCotizacionForm,
   vistaCotizaciones */
// Cotizaciones: lista, formulario e ítems.

const ESTADOS_COTIZACION = [
  { valor: "borrador", texto: "Borrador" },
  { valor: "revision", texto: "Revisión" },
  { valor: "aprobacion", texto: "Aprobación" },
  { valor: "enviada", texto: "Enviada" },
  { valor: "aceptada", texto: "Aceptada" },
  { valor: "rechazada", texto: "Rechazada" },
];

function textoEstadoCotizacion(valor) {
  const encontrado = ESTADOS_COTIZACION.find((e) => e.valor === valor);
  return encontrado ? encontrado.texto : valor;
}

function tipoPillCotizacion(valor) {
  if (valor === "aceptada") return "good";
  if (valor === "rechazada") return "crit";
  if (valor === "borrador") return "mute";
  return "info";
}

function calcularTotalItem(item) {
  const cantidad = Number(item.cantidad) || 0;
  const valorUnitario = Number(item.valor_unitario) || 0;
  const descuento = Number(item.descuento_porcentaje) || 0;
  const iva = Number(item.iva_porcentaje) || 0;
  const baseConDescuento = cantidad * valorUnitario * (1 - descuento / 100);
  return baseConDescuento * (1 + iva / 100);
}

function formatearMoneda(valor) {
  return valor.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// Fase 7d: un ítem sin costo estimado (vacío) no deja calcular el margen.
const sinCostoItem = (item) =>
  item.costo_unitario === null ||
  item.costo_unitario === undefined ||
  String(item.costo_unitario).trim() === "";

// Venta antes de IVA, costo estimado y margen de los ítems (la misma cuenta de
// src/dominio/margenCotizacion.js; el servidor decide con la suya).
function resumenMargenItems(items) {
  let venta = 0;
  let costo = 0;
  let faltan = 0;
  let descuentoMax = 0;
  items.forEach((item) => {
    const cantidad = Number(item.cantidad) || 0;
    const descuento = Number(item.descuento_porcentaje) || 0;
    venta += cantidad * (Number(item.valor_unitario) || 0) * (1 - descuento / 100);
    descuentoMax = Math.max(descuentoMax, descuento);
    if (sinCostoItem(item)) faltan += 1;
    else costo += cantidad * Number(item.costo_unitario);
  });
  const margen = faltan || venta <= 0 ? null : ((venta - costo) / venta) * 100;
  return { venta, costo, faltan, margen, descuentoMax };
}

function textoResumenMargen(items) {
  const r = resumenMargenItems(items);
  const partes = [`Venta antes de IVA: $${formatearMoneda(r.venta)}`];
  if (r.faltan) {
    partes.push(
      `Margen: falta el costo de ${r.faltan === 1 ? "1 ítem" : `${r.faltan} ítems`}`
    );
  } else {
    partes.push(`Costo estimado: $${formatearMoneda(r.costo)}`);
    partes.push(
      r.margen === null ? "Margen: sin venta" : `Margen: ${r.margen.toFixed(2).replace(".", ",")} %`
    );
  }
  if (r.descuentoMax > 0) partes.push(`Descuento máximo: ${r.descuentoMax} %`);
  return partes.join(" · ");
}

// Fase 7d: requisitos del cliente (src/dominio/requisitosCotizacion.js).
const TIPOS_REQUISITO_COTIZACION = [
  { valor: "tecnico", texto: "Técnico" },
  { valor: "comercial", texto: "Comercial" },
  { valor: "contractual", texto: "Contractual" },
];
const textoTipoRequisito = (valor) =>
  (TIPOS_REQUISITO_COTIZACION.find((t) => t.valor === valor) || {}).texto || valor;

async function vistaCotizaciones() {
  marcarMenu("cotizaciones");
  const nuevo = boton("Nueva cotización", () => (window.location.hash = "#/cotizaciones/nuevo"));
  contenido.replaceChildren(encabezado("Cotizaciones", [nuevo]));
  await montarListado({
    clave: "cotizaciones",
    api: "/cotizaciones",
    campo: "cotizaciones",
    titulo: "cotizaciones",
    buscar: "Buscar por número o cliente",
    estados: ESTADOS_COTIZACION,
    filtro: { parametro: "faltantes", texto: "Con datos por completar" },
    vacio: "Aún no hay cotizaciones registradas.",
    // filas que se expanden y se editan ahí mismo (cotizacionesLista.js)
    pintar: window.filasCotizaciones,
    puedeRecargar: window.puedeDescartarCotizacion,
  });
}

const ETIQUETAS_ITEM_COTIZACION = {
  descripcion: "Descripción",
  cantidad: "Cantidad",
  valor_unitario: "Valor unitario",
  costo_unitario: "Costo unitario",
  descuento_porcentaje: "Descuento %",
  iva_porcentaje: "IVA %",
};

function construirFilaItem(item, editable, onCambio, onEliminar) {
  const fila = document.createElement("tr");

  function celdaInput(nombre, tipo, valor, min) {
    const td = document.createElement("td");
    if (!editable) {
      td.textContent = nombre === "costo_unitario" && valor === "" ? "Sin costo" : valor;
      if (nombre === "valor_unitario") td.classList.toggle("item-en-cero", Number(valor) === 0);
      if (nombre === "costo_unitario") td.classList.toggle("item-sin-costo", valor === "");
      return td;
    }
    const input = document.createElement("input");
    input.type = tipo;
    input.name = nombre;
    input.setAttribute("aria-label", ETIQUETAS_ITEM_COTIZACION[nombre]);
    input.value = valor;
    if (tipo === "number") {
      input.step = "0.01";
      input.min = min ?? "0";
    }
    input.required = nombre === "descripcion" || nombre === "cantidad" || nombre === "valor_unitario";
    const marcarCero = () => {
      if (nombre === "costo_unitario") td.classList.toggle("item-sin-costo", input.value === "");
      if (nombre !== "valor_unitario") return;
      td.classList.toggle("item-en-cero", Number(input.value) === 0);
    };
    input.addEventListener("input", () => {
      item[nombre] = tipo === "number" ? input.value : input.value;
      marcarCero();
      onCambio();
    });
    marcarCero();
    td.append(input);
    return td;
  }

  fila.append(
    celdaInput("descripcion", "text", item.descripcion || ""),
    celdaInput("cantidad", "number", item.cantidad ?? "1", "0.0001"),
    celdaInput("valor_unitario", "number", item.valor_unitario ?? "0"),
    // Fase 7d: costo unitario estimado sin IVA (vacío = sin costo; pasar a aprobación lo pide)
    celdaInput("costo_unitario", "number", item.costo_unitario ?? ""),
    celdaInput("descuento_porcentaje", "number", item.descuento_porcentaje ?? "0"),
    celdaInput("iva_porcentaje", "number", item.iva_porcentaje ?? "19")
  );

  const tdTotal = document.createElement("td");
  tdTotal.className = "item-total";
  tdTotal.textContent = formatearMoneda(calcularTotalItem(item));
  fila.append(tdTotal);

  const tdAccion = document.createElement("td");
  if (editable) {
    const quitar = boton("Quitar", onEliminar, true);
    tdAccion.append(quitar);
  }
  fila.append(tdAccion);

  fila._actualizarTotal = () => {
    tdTotal.textContent = formatearMoneda(calcularTotalItem(item));
  };

  return fila;
}

// Formulario de la cotización (nueva, ficha, nueva versión y fila expandida de la lista).
// Devuelve [mensaje, form]; alGuardar() se llama cuando el servidor la guardó.
// opciones.modoVersion: corrige la cotización como nueva versión, en cualquier estado.
// proyectos: activos, para la cotización adicional de un proyecto (Fase 4: queda ligada a él y,
// aceptada, suma a su presupuesto).
function formularioCotizacion(opciones) {
  const {
    cotizacion = null,
    modoVersion = false,
    clientes,
    usuarios,
    proyectos = [],
    alGuardar,
  } = opciones;
  const id = cotizacion?.id;
  const editable = modoVersion || !id || cotizacion.estado === "borrador";
  const opcionesClientes = clientes.map((c) => ({ valor: String(c.id), texto: c.nombre_razon_social }));
  const opcionesUsuarios = usuarios.map((u) => ({ valor: String(u.id), texto: u.nombre }));

  const mensaje = document.createElement("div");
  const form = document.createElement("form");
  form.noValidate = true;
  const grid = document.createElement("div");
  grid.className = "formulario-grid";

  const camposCabecera = id
    ? [
        { nombre: "cliente", etiqueta: "Cliente", tipo: "estatico" },
        editable
          ? {
              nombre: "asesor_comercial_id",
              etiqueta: "Asesor comercial",
              tipo: "select",
              requerido: true,
              opciones: opcionesUsuarios,
            }
          : { nombre: "asesor", etiqueta: "Asesor comercial", tipo: "estatico" },
        editable
          ? { nombre: "fecha_validez", etiqueta: "Fecha de validez", tipo: "date" }
          : { nombre: "fecha_validez_txt", etiqueta: "Fecha de validez", tipo: "estatico" },
      ]
    : [
        {
          nombre: "cliente_id",
          etiqueta: "Cliente",
          tipo: "select",
          requerido: true,
          opciones: opcionesClientes,
        },
        {
          nombre: "asesor_comercial_id",
          etiqueta: "Asesor comercial",
          tipo: "select",
          requerido: true,
          opciones: opcionesUsuarios,
        },
        { nombre: "fecha_validez", etiqueta: "Fecha de validez", tipo: "date" },
        {
          nombre: "proyecto_id",
          etiqueta: "Proyecto (cotización adicional)",
          tipo: "select",
          opciones: [
            { valor: "", texto: "Ninguno: el proyecto se crea al aceptarla" },
            ...proyectos.map((p) => ({
              valor: String(p.id),
              texto: `${p.codigo_pry} — ${p.nombre_proyecto}`,
            })),
          ],
        },
      ];

  camposCabecera.forEach((config) => {
    let valor = "";
    if (cotizacion) {
      if (config.nombre === "cliente") valor = nombreClienteDe(clientes, cotizacion.cliente_id);
      else if (config.nombre === "asesor") valor = nombreClienteDe(usuarios.map((u) => ({
        id: u.id, nombre_razon_social: u.nombre,
      })), cotizacion.asesor_comercial_id);
      else if (config.nombre === "asesor_comercial_id") valor = String(cotizacion.asesor_comercial_id);
      else if (config.nombre === "fecha_validez" || config.nombre === "fecha_validez_txt") {
        valor = cotizacion.fecha_validez ? cotizacion.fecha_validez.substring(0, 10) : "";
      }
    }
    grid.append(construirCampo(config, valor));
  });

  // La cotización adicional es del cliente del proyecto.
  if (!id) {
    grid.querySelector("#proyecto_id")?.addEventListener("change", (evento) => {
      const proyecto = proyectos.find((p) => String(p.id) === evento.target.value);
      const cliente = grid.querySelector("#cliente_id");
      if (proyecto) cliente.value = String(proyecto.cliente_id);
      cliente.disabled = Boolean(proyecto);
    });
  }

  if (!editable) {
    const avisoSoloLectura = document.createElement("p");
    avisoSoloLectura.className = "subtitulo";
    avisoSoloLectura.textContent =
      "Solo se puede editar una cotización en estado borrador. Para corregirla, crea una nueva versión (abajo).";
    grid.append(avisoSoloLectura);
  }
  if (!id) {
    const avisoEnvio = document.createElement("p");
    avisoEnvio.className = "subtitulo";
    avisoEnvio.textContent =
      "Para enviarla al cliente harán falta la fecha de validez, todos los ítems con valor y los datos del cliente completos.";
    grid.append(avisoEnvio);
  }

  const subtituloItems = document.createElement("h3");
  subtituloItems.textContent = "Ítems";
  subtituloItems.style.marginTop = "24px";

  const tablaItems = document.createElement("table");
  tablaItems.className = "tabla-items tabla-cotizacion";
  const theadItems = document.createElement("thead");
  const filaCabeceraItems = document.createElement("tr");
  [
    "Descripción",
    "Cantidad",
    "Valor unitario",
    "Costo unitario",
    "Descuento %",
    "IVA %",
    "Total",
    "",
  ].forEach((texto) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = texto;
    filaCabeceraItems.append(th);
  });
  theadItems.append(filaCabeceraItems);
  const tbodyItems = document.createElement("tbody");
  tablaItems.append(theadItems, tbodyItems);

  const totalGeneral = document.createElement("p");
  totalGeneral.className = "subtitulo";
  // Fase 7d: venta, costo y margen (el valor y el costo son sin IVA).
  const resumenMargen = document.createElement("p");
  resumenMargen.className = "subtitulo";
  resumenMargen.dataset.destino = "margen";

  const itemVacio = () => ({
    descripcion: "",
    cantidad: "1",
    valor_unitario: "0",
    costo_unitario: "",
    descuento_porcentaje: "0",
    iva_porcentaje: "19",
  });
  const items = cotizacion
    ? cotizacion.items.map((i) => ({ ...i, costo_unitario: i.costo_unitario ?? "" }))
    : [itemVacio()];

  function recalcularTotalGeneral() {
    const total = items.reduce((acc, item) => acc + calcularTotalItem(item), 0);
    totalGeneral.textContent = `Total: $${formatearMoneda(total)}`;
    resumenMargen.textContent = textoResumenMargen(items);
  }

  function redibujarItems() {
    tbodyItems.replaceChildren();
    items.forEach((item, indice) => {
      const fila = construirFilaItem(
        item,
        editable,
        recalcularTotalGeneral,
        () => {
          items.splice(indice, 1);
          form.dispatchEvent(new Event("change")); // cuenta como cambio sin guardar
          if (items.length === 0) items.push(itemVacio());
          redibujarItems();
          recalcularTotalGeneral();
        }
      );
      tbodyItems.append(fila);
    });
  }

  redibujarItems();
  recalcularTotalGeneral();

  const bloqueItems = document.createElement("div");
  bloqueItems.className = "tarjeta-ancha";
  bloqueItems.style.boxShadow = "none";
  bloqueItems.style.padding = "0";
  bloqueItems.append(tablaItems);

  if (editable) {
    const agregar = boton("Agregar ítem", () => {
      items.push(itemVacio());
      form.dispatchEvent(new Event("change"));
      redibujarItems();
      recalcularTotalGeneral();
    }, true);
    agregar.style.marginTop = "12px";
    bloqueItems.append(agregar);
  }

  const guardar = document.createElement("button");
  guardar.type = "submit";
  guardar.className = "boton boton-pequeno";
  guardar.style.marginTop = "16px";
  guardar.textContent = modoVersion
    ? `Guardar como versión ${(cotizacion.version || 1) + 1}`
    : id
      ? "Guardar cambios"
      : "Crear cotización";

  // Fase 7d: requisitos del cliente (técnicos, comerciales y contractuales).
  const requisitos = (cotizacion?.requisitos || []).map((r) => ({ ...r }));
  const bloqueRequisitos = document.createElement("div");
  bloqueRequisitos.dataset.destino = "requisitos_cliente";
  const subtituloRequisitos = document.createElement("h3");
  subtituloRequisitos.textContent = "Requisitos del cliente";
  subtituloRequisitos.style.marginTop = "24px";
  const ayudaRequisitos = document.createElement("p");
  ayudaRequisitos.className = "subtitulo";
  ayudaRequisitos.textContent =
    "Lo que pide el cliente. Los técnicos pasan al expediente de diseño con «Cargar los de la cotización»; todos se ven en la ficha del proyecto.";
  const tablaRequisitos = document.createElement("table");
  tablaRequisitos.className = "tabla-items tabla-requisitos";
  const cuerpoRequisitos = document.createElement("tbody");
  function redibujarRequisitos() {
    cuerpoRequisitos.replaceChildren();
    if (!editable && requisitos.length === 0) {
      const fila = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 2;
      td.textContent = "Sin requisitos registrados.";
      fila.append(td);
      cuerpoRequisitos.append(fila);
      return;
    }
    requisitos.forEach((requisito, indice) => {
      const fila = document.createElement("tr");
      const tdTipo = document.createElement("td");
      const tdTexto = document.createElement("td");
      if (!editable) {
        tdTipo.textContent = textoTipoRequisito(requisito.tipo);
        tdTexto.textContent = requisito.descripcion;
        fila.append(tdTipo, tdTexto);
        cuerpoRequisitos.append(fila);
        return;
      }
      const tipo = document.createElement("select");
      tipo.setAttribute("aria-label", "Tipo de requisito");
      TIPOS_REQUISITO_COTIZACION.forEach((t) => {
        const opcion = document.createElement("option");
        opcion.value = t.valor;
        opcion.textContent = t.texto;
        tipo.append(opcion);
      });
      tipo.value = requisito.tipo;
      tipo.addEventListener("change", () => (requisito.tipo = tipo.value));
      const texto = document.createElement("input");
      texto.type = "text";
      texto.maxLength = 255;
      texto.setAttribute("aria-label", "Requisito");
      texto.value = requisito.descripcion || "";
      texto.addEventListener("input", () => (requisito.descripcion = texto.value));
      tdTipo.append(tipo);
      tdTexto.append(texto);
      const tdQuitar = document.createElement("td");
      tdQuitar.append(
        boton(
          "Quitar",
          () => {
            requisitos.splice(indice, 1);
            form.dispatchEvent(new Event("change"));
            redibujarRequisitos();
          },
          true
        )
      );
      fila.append(tdTipo, tdTexto, tdQuitar);
      cuerpoRequisitos.append(fila);
    });
  }
  tablaRequisitos.append(cuerpoRequisitos);
  redibujarRequisitos();
  bloqueRequisitos.append(subtituloRequisitos, ayudaRequisitos, tablaRequisitos);
  if (editable) {
    const agregarRequisito = boton(
      "Agregar requisito",
      () => {
        requisitos.push({ tipo: "tecnico", descripcion: "" });
        form.dispatchEvent(new Event("change"));
        redibujarRequisitos();
        cuerpoRequisitos.querySelector("tr:last-child input")?.focus();
      },
      true
    );
    agregarRequisito.style.marginTop = "12px";
    bloqueRequisitos.append(agregarRequisito);
  }

  if (modoVersion) form.append(bloqueModoVersion(cotizacion.version || 1));
  form.append(grid, subtituloItems, bloqueItems, totalGeneral, resumenMargen, bloqueRequisitos);
  if (editable) form.append(guardar);
  if (!id) form.append(botonCancelar("#/cotizaciones"));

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

      const itemsInvalidos = items.some(
        (item) => !item.descripcion || !item.cantidad || Number(item.valor_unitario) < 0
      );
      if (itemsInvalidos) {
        mensaje.append(alerta("error", "Completa descripción, cantidad y valor unitario de cada ítem."));
        return;
      }
      datos.items = items.map((item) => ({
        descripcion: item.descripcion,
        cantidad: Number(item.cantidad),
        valor_unitario: Number(item.valor_unitario),
        costo_unitario: sinCostoItem(item) ? null : Number(item.costo_unitario),
        descuento_porcentaje: Number(item.descuento_porcentaje) || 0,
        iva_porcentaje: Number(item.iva_porcentaje) || 0,
      }));
      datos.requisitos = requisitos
        .filter((r) => r.descripcion && r.descripcion.trim())
        .map((r) => ({ tipo: r.tipo, descripcion: r.descripcion.trim() }));

      const faltantes = camposCabecera.filter(
        (c) => c.tipo !== "estatico" && c.requerido && !datos[c.nombre]
      );
      if (faltantes.length > 0) {
        mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
        return;
      }
      if (!id && !confirmarCreacion("esta cotización")) return;

      guardar.disabled = true;
      try {
        const r = await guardarDocumento("cotizaciones", { id, modoVersion, datos, form, mensaje });
        if (!r) return;
        if (r.status === 200 || r.status === 201) {
          await alGuardar();
          return;
        }
        if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
          const mensajes = mostrarErroresValidacion(form, camposCabecera, r.cuerpo.detalles);
          mensaje.append(alerta("error", mensajes.join(" · ")));
        } else {
          mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar la cotización."));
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

  return [mensaje, form];
}

// Cambio de estado; alCambiar() se llama cuando el servidor lo aceptó. Lo usan
// la ficha y la fila expandida de la lista.
function bloqueEstadoCotizacion(cotizacion, { alCambiar }) {
  const bloque = document.createElement("div");
  bloque.style.marginTop = "24px";
  bloque.style.paddingTop = "24px";
  bloque.style.borderTop = "1px solid var(--borde)";

  const subtitulo = document.createElement("p");
  subtitulo.className = "subtitulo";
  subtitulo.textContent = `Estado actual: ${textoEstadoCotizacion(cotizacion.estado)}`;
  bloque.append(subtitulo);

  // Fase 7d: quién la aprueba según su nivel (monto, descuento y margen), con el motivo.
  const aprobacion = cotizacion.aprobacion;
  const cargo = aprobacion?.nivel?.cargo || "el Gerente General";
  if (aprobacion?.nivel && ["borrador", "revision", "aprobacion"].includes(cotizacion.estado)) {
    const quien = document.createElement("p");
    quien.className = "subtitulo";
    quien.dataset.destino = "nivel_aprobacion";
    const motivos = aprobacion.motivos.length ? ` (${aprobacion.motivos.join("; ")})` : "";
    quien.textContent = `${cotizacion.estado === "aprobacion" ? "La decide" : "La aprobará"} ${cargo}${motivos} o el Gerente General.`;
    bloque.append(quien);
  }

  // En "aprobación", solo el cargo de su nivel decide (enviar o devolver).
  const opcionesEstado = opcionesSegunPermiso(
    ESTADOS_COTIZACION,
    cotizacion.estado,
    () => cotizacion.estado !== "aprobacion" || Boolean(aprobacion?.puede_aprobar)
  );
  if (opcionesEstado.length <= 1) {
    bloque.append(
      notaSinPermisoEstado(
        `La decisión sobre esta cotización la toma ${cargo} o el Gerente General.`
      )
    );
    return bloque;
  }
  const mensaje = document.createElement("div");
  const fila = document.createElement("div");
  fila.className = "formulario-grid";
  fila.append(
    construirCampo(
      { nombre: "nuevo_estado", etiqueta: "Cambiar a", tipo: "select", opciones: opcionesEstado },
      cotizacion.estado
    )
  );
  const actualizar = boton("Actualizar estado", async () => {
    mensaje.replaceChildren();
    const estado = document.getElementById("nuevo_estado").value;
    const r = await api("PATCH", `/cotizaciones/${cotizacion.id}/estado`, { estado });
    if (r.status === 200) {
      alCambiar();
      return;
    }
    mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo cambiar el estado."));
  });
  bloque.append(fila, actualizar, mensaje);
  return bloque;
}

// opciones.modoVersion: corrige la cotización como nueva versión, en cualquier estado.
async function vistaCotizacionForm(id, opciones = {}) {
  const modoVersion = Boolean(id && opciones.modoVersion);
  marcarMenu("cotizaciones");
  mostrarCargando();

  const [clientes, usuarios, proyectos] = await Promise.all([
    obtenerClientes(),
    obtenerUsuarios(),
    id ? [] : obtenerProyectos(),
  ]);
  let cotizacion = null;
  if (id) {
    const r = await api("GET", `/cotizaciones/${id}`);
    if (r.status !== 200) {
      contenido.replaceChildren(
        encabezado("Cotización"),
        alerta("error", "No se encontró la cotización.")
      );
      return;
    }
    cotizacion = r.cuerpo.cotizacion;
  } else if (clientes.length === 0) {
    contenido.replaceChildren(
      encabezado("Nueva cotización"),
      alerta("error", "Primero crea al menos un cliente.")
    );
    return;
  }

  const volver = modoVersion
    ? boton("Cancelar nueva versión", () => (window.location.hash = `#/cotizaciones/${id}`), true)
    : boton("Volver a cotizaciones", () => (window.location.hash = "#/cotizaciones"), true);
  const version = cotizacion?.version > 1 ? ` · v${cotizacion.version}` : "";
  contenido.replaceChildren(
    encabezado(
      id
        ? `${modoVersion ? "Nueva versión de la cotización" : "Cotización"} ${cotizacion.numero_cotizacion}${version}`
        : "Nueva cotización",
      [volver]
    )
  );

  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  const [mensaje, form] = formularioCotizacion({
    cotizacion,
    modoVersion,
    clientes,
    usuarios,
    proyectos,
    alGuardar: () => {
      if (id && !modoVersion) return vistaCotizacionForm(id);
      window.location.hash = id ? `#/cotizaciones/${id}` : "#/cotizaciones";
      return undefined;
    },
  });
  tarjeta.append(mensaje, form);
  if (id) contenido.append(window.faltantesDeCotizacion(cotizacion, form, { modoVersion }));
  contenido.append(tarjeta);
  if (!id || modoVersion) return;
  const proyecto = window.bloqueProyectoCotizacion(cotizacion, {
    alCambiar: () => vistaCotizacionForm(id),
  });
  proyecto.style.marginTop = "24px";
  tarjeta.append(
    bloqueEstadoCotizacion(cotizacion, { alCambiar: () => vistaCotizacionForm(id) }),
    proyecto,
    await renderPanelVersiones("cotizaciones", id)
  );
}
