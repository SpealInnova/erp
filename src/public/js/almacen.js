/* global alerta, api, apiSubirArchivo, boton, botonCancelar, confirmarCreacion, construirCampo, contenido,
   encabezado, formatearMoneda, marcarMenu, montarListado, mostrarCargando,
   mostrarErroresValidacion, obtenerProyectos, obtenerUsuarios, pill, puede */
/* ------------------------------------------------------------------
   Almacén (FO-AM-001): Inventario, Movimientos y Préstamos.

   - #/almacen: una fila por ítem (filasExpandibles.js) con su estado de stock
     ("Solicitar" al llegar al mínimo). El panel registra movimientos, muestra
     el kardex y edita los datos del ítem.
   - #/almacen/items/nuevo y #/almacen/items/<id>: crear un ítem y su ficha.
   - #/almacen/carga-inicial: carga el inventario desde el Excel FO-AM-001.
   - #/almacen/movimientos: el registro de entradas y salidas (?proyecto=ID o
     ?item=ID lo filtran).
   - #/almacen/prestamos: herramientas prestadas, con su devolución.

   Las reglas (costo promedio, stock, préstamos) son del servidor
   (src/dominio/inventario.js); los botones de registrar solo aparecen con
   permiso, y el servidor también lo exige.

   Usa funciones de la aplicación (se llaman al pintar, cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const { celda, crear, crearLista, deISO, fechaCorta, hoyLocal, seccion } =
    window.filasExpandibles;
  const listaItems = crearLista({ nombre: "este ítem" });

  const TIPOS = [
    { valor: "material", texto: "Material" },
    { valor: "equipo", texto: "Equipo" },
    { valor: "herramienta", texto: "Herramienta" },
    { valor: "gas", texto: "Gas" },
  ];
  const TEXTO_TIPO = Object.fromEntries(TIPOS.map((t) => [t.valor, t.texto]));
  const TIPOS_MOVIMIENTO = [
    { valor: "entrada", texto: "Entrada" },
    { valor: "salida", texto: "Salida" },
    { valor: "ajuste", texto: "Ajuste" },
    { valor: "prestamo", texto: "Préstamo" },
    { valor: "devolucion", texto: "Devolución" },
  ];
  const TEXTO_MOVIMIENTO = Object.fromEntries(TIPOS_MOVIMIENTO.map((t) => [t.valor, t.texto]));
  const PILL_MOVIMIENTO = {
    entrada: "good",
    salida: "info",
    ajuste: "warn",
    prestamo: "mute",
    devolucion: "good",
  };
  const PILL_ESTADO = { solicitar: "warn", sin_minimo: "mute", ok: "good" };
  // Columnas alineadas a la derecha en las tablas del almacén.
  const COLUMNAS_NUMERICAS = ["Cantidad", "Costo unit.", "Saldo", "Entrada", "Salida", "Pendiente"];

  // Qué explica el formulario según el tipo de movimiento.
  const AYUDA_MOVIMIENTO = {
    entrada:
      "Suma al almacén y recalcula el costo promedio. Sin costo, entra al promedio actual. Con proyecto, es lo que el proyecto devuelve.",
    salida:
      "Sale al costo promedio y, con proyecto, suma a su consumido. Sin proyecto es consumo interno: escribe para qué fue.",
    ajuste:
      "Corrige lo que hay (conteo físico, daño, pérdida): positivo suma, negativo resta. No cambia el costo. Escribe el motivo.",
    prestamo:
      "La herramienta pasa a prestada hasta que se registre su devolución (pestaña Préstamos).",
  };

  // ¿Puede registrar en ítems de este tipo? (sin tipo: en alguno)
  function puedeRegistrar(tipo) {
    if (puede("registrar_inventario")) return true;
    return puede("registrar_inventario_gases") && (!tipo || tipo === "gas");
  }

  const numero = (valor) =>
    (Number(valor) || 0).toLocaleString("es-CO", { maximumFractionDigits: 2 });
  const cantidadTexto = (valor, unidad) => `${numero(valor)} ${unidad || ""}`.trim();
  const pesos = (valor) => `$${formatearMoneda(Number(valor) || 0)}`;
  const ubicacionTexto = (i) => [i.area, i.bloque, i.nivel].filter(Boolean).join(" · ");
  const fecha = (valor) => fechaCorta(deISO(valor));

  function hoyISO() {
    const d = hoyLocal();
    const dos = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
  }

  // Cantidad con signo según lo que hace en el almacén.
  function cantidadConSigno(m) {
    const valor = Number(m.cantidad);
    if (m.tipo === "salida" || m.tipo === "prestamo") return -valor;
    return valor;
  }

  let ubicaciones = null;
  async function cargarUbicaciones() {
    if (!ubicaciones) {
      const r = await api("GET", "/inventario/ubicaciones");
      ubicaciones = r.status === 200 ? r.cuerpo : { areas: [], bloques: [], niveles: [] };
    }
    return ubicaciones;
  }

  // ------------------------------------------------------------ Inventario

  async function vistaInventario() {
    marcarMenu("almacen-inventario");
    const botones = puedeRegistrar()
      ? [
          boton("Carga inicial", () => (window.location.hash = "#/almacen/carga-inicial"), true),
          boton("Nuevo ítem", () => (window.location.hash = "#/almacen/items/nuevo")),
        ]
      : [];
    contenido.replaceChildren(encabezado("Inventario", botones));
    await montarListado({
      clave: "inventario",
      api: "/inventario/items",
      campo: "items",
      titulo: "ítems de inventario",
      buscar: "Buscar por código, descripción, marca o categoría",
      estados: TIPOS,
      filtroEstado: { parametro: "tipo", etiqueta: "Filtrar por tipo", todos: "Todos los tipos" },
      filtro: { parametro: "por_solicitar", texto: "Por solicitar" },
      vacio: "Aún no hay ítems en el inventario.",
      pintar: filasInventario,
      puedeRecargar: listaItems.puedeDescartar,
    });
  }

  function celdasItem(i) {
    const estado = celda(
      "pcard-estado",
      pill(i.estado_stock.texto, PILL_ESTADO[i.estado_stock.clave])
    );
    const datos = celda(
      "pcard-datos",
      crear("div", "pcard-cod", i.codigo),
      crear("h3", "pcard-nom", i.descripcion),
      crear(
        "div",
        "pcard-cli",
        [TEXTO_TIPO[i.tipo], i.marca, i.categoria].filter(Boolean).join(" · ")
      )
    );
    datos.title = i.descripcion;
    const ubicacion = celda(
      "pcard-ubicacion",
      crear("div", "pcard-dato pcard-recorta", ubicacionTexto(i) || "Sin ubicación"),
      crear("div", "pcard-nota pcard-recorta", i.estado || "")
    );
    const cantidad = celda(
      "pcard-cantidad",
      crear("div", "pcard-dato", cantidadTexto(i.cantidad, i.unidad)),
      crear(
        "div",
        "pcard-nota",
        [
          Number(i.prestada) > 0 ? `${numero(i.prestada)} prestada` : "",
          Number(i.en_cuarentena) > 0 ? `${numero(i.en_cuarentena)} en cuarentena` : "",
        ]
          .filter(Boolean)
          .join(" · ") || "en almacén"
      )
    );
    const minimo = celda(
      "pcard-minimo",
      crear("div", "pcard-dato", i.stock_minimo === null ? "—" : numero(i.stock_minimo)),
      crear("div", "pcard-nota", "mínimo")
    );
    const costo = celda(
      "pcard-valor",
      crear("div", "pcard-dato", pesos(i.costo_promedio)),
      crear("div", "pcard-nota", "costo promedio")
    );
    ubicacion.title = [ubicacionTexto(i), i.estado].filter(Boolean).join(" · ");
    return [estado, datos, ubicacion, cantidad, minimo, costo];
  }

  function filasInventario(items, recargar) {
    listaItems.vaciar();
    const lista = crear("div", "pcards pcards--inventario");
    items.forEach((item) => {
      const fila = listaItems.crearFila({
        id: item.id,
        alAbrir: () => (window.location.hash = `#/almacen/items/${item.id}`),
        pintarPanel: (contenedor) => panelItem(contenedor, item.id, recargar),
      });
      fila.pintar({
        semaforo: item.estado_stock.clave === "solicitar" ? "en_riesgo" : "a_tiempo",
        textoAbrir: `Abrir ${item.codigo}`,
        textoDetalle: `Ver detalle de ${item.codigo}`,
        celdas: celdasItem(item),
      });
      lista.append(fila.art);
    });
    listaItems.reabrir();
    return lista;
  }

  // Panel del ítem (en la lista y en su ficha). alCambiar(): después de guardar.
  async function panelItem(contenedor, id, alCambiar) {
    contenedor.replaceChildren(crear("p", "subtitulo", "Cargando…"));
    const [ri, rk] = await Promise.all([
      api("GET", `/inventario/items/${id}`),
      api("GET", `/inventario/movimientos?item_id=${id}&tamanoPagina=10`),
    ]);
    if (ri.status !== 200) {
      contenedor.replaceChildren(alerta("error", "No se pudo cargar el ítem."));
      return;
    }
    const item = ri.cuerpo.item;
    const kardex = rk.status === 200 ? rk.cuerpo : { movimientos: [], total: 0 };
    const bloques = [];
    if (item.estado_stock.clave === "solicitar") bloques.push(avisoSolicitar(item));
    if (puedeRegistrar(item.tipo)) bloques.push(await seccionMovimiento(item, alCambiar));
    bloques.push(seccionInspeccion(item));
    bloques.push(seccionKardex(item, kardex));
    bloques.push(await seccionDatos(item, alCambiar));
    contenedor.replaceChildren(...bloques);
  }

  // Fase 7c: "Requiere inspección al recibir" (lo marcan almacén o Calidad) y lo que está en
  // cuarentena esperando la decisión de Calidad.
  // Guardar la casilla no repinta el panel: nada más depende de ella.
  function seccionInspeccion(item) {
    const bloque = seccion("Inspección al recibir");
    bloque.dataset.destino = "inspeccion";
    const mensaje = crear("div");
    const editable = puedeRegistrar(item.tipo) || puede("liberar_cuarentena");
    const etiqueta = crear("label", "campo-casilla");
    const casilla = crear("input");
    casilla.type = "checkbox";
    casilla.id = "requiere_inspeccion";
    casilla.checked = Boolean(item.requiere_inspeccion);
    casilla.disabled = !editable;
    etiqueta.append(
      casilla,
      "Requiere inspección al recibir: lo que llega queda en cuarentena hasta que Calidad lo libere"
    );
    casilla.addEventListener("change", async () => {
      mensaje.replaceChildren();
      casilla.disabled = true;
      const r = await api("PUT", `/inventario/items/${item.id}`, {
        requiere_inspeccion: casilla.checked,
      });
      casilla.disabled = false;
      if (r.status === 200) {
        mensaje.append(alerta("ok", "Guardado."));
        return;
      }
      casilla.checked = !casilla.checked;
      mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar."));
    });
    bloque.append(etiqueta, mensaje);
    if (Number(item.en_cuarentena) > 0) {
      const nota = crear(
        "p",
        "subtitulo",
        `En cuarentena: ${cantidadTexto(item.en_cuarentena, item.unidad)} (no disponible). `
      );
      const enlace = crear("a", "", "Ver la cuarentena");
      enlace.href = "#/almacen/cuarentena";
      nota.append(enlace);
      bloque.append(nota);
    }
    return bloque;
  }

  function avisoSolicitar(item) {
    const caja = alerta(
      "aviso",
      `${item.estado_stock.texto}: hay ${cantidadTexto(item.cantidad, item.unidad)} y el mínimo es ${numero(item.stock_minimo)}.`
    );
    const enlace = crear("a", "", "Crear requisición de reposición");
    enlace.href = `#/requisiciones/nuevo?reposicion=1&item=${item.id}`;
    enlace.style.marginLeft = "8px";
    caja.append(enlace);
    return caja;
  }

  async function seccionMovimiento(item, alCambiar) {
    const bloque = seccion("Registrar movimiento");
    const [proyectos, usuarios] = await Promise.all([obtenerProyectos(), obtenerUsuarios()]);
    const tipos = TIPOS_MOVIMIENTO.filter(
      (t) => t.valor !== "devolucion" && (t.valor !== "prestamo" || item.tipo === "herramienta")
    );
    const form = crear("form");
    form.noValidate = true;
    form.setAttribute("aria-label", `Registrar movimiento de ${item.codigo}`);
    const grid = crear("div", "formulario-grid");
    const mensaje = crear("div");
    const ayuda = crear("p", "subtitulo");

    const campos = {
      tipo: construirCampo(
        { nombre: "mov_tipo", etiqueta: "Tipo", tipo: "select", opciones: tipos },
        "salida"
      ),
      cantidad: construirCampo(
        {
          nombre: "mov_cantidad",
          etiqueta: `Cantidad (${item.unidad})`,
          tipo: "number",
          requerido: true,
        },
        ""
      ),
      costo: construirCampo(
        { nombre: "mov_costo", etiqueta: "Costo unitario sin IVA", tipo: "number" },
        ""
      ),
      proyecto: construirCampo(
        {
          nombre: "mov_proyecto",
          etiqueta: "Proyecto",
          tipo: "select",
          opciones: [
            { valor: "", texto: "— Sin proyecto —" },
            ...proyectos.map((p) => ({
              valor: String(p.id),
              texto: `${p.codigo_pry} · ${p.nombre_proyecto}`,
            })),
          ],
        },
        ""
      ),
      persona: construirCampo(
        {
          nombre: "mov_persona",
          etiqueta: "Entregado a",
          tipo: "select",
          opciones: [
            { valor: "", texto: "— Otra persona o nadie —" },
            ...usuarios.map((u) => ({ valor: String(u.id), texto: u.nombre })),
          ],
        },
        ""
      ),
      otra: construirCampo({ nombre: "mov_otra", etiqueta: "Otra persona (nombre)" }, ""),
      prevista: construirCampo(
        { nombre: "mov_prevista", etiqueta: "Devolución prevista", tipo: "date" },
        ""
      ),
      fecha: construirCampo({ nombre: "mov_fecha", etiqueta: "Fecha", tipo: "date" }, hoyISO()),
      observaciones: construirCampo({ nombre: "mov_observaciones", etiqueta: "Observaciones" }, ""),
    };
    const entradaCantidad = campos.cantidad.querySelector("input");
    entradaCantidad.step = "0.01";
    campos.costo.querySelector("input").step = "0.01";
    campos.costo.querySelector("input").min = "0";
    campos.costo.querySelector("input").placeholder = `Promedio: ${pesos(item.costo_promedio)}`;
    grid.append(...Object.values(campos));

    // Qué campos usa cada tipo.
    const USA = {
      entrada: ["cantidad", "costo", "proyecto", "fecha", "observaciones"],
      salida: ["cantidad", "proyecto", "persona", "otra", "fecha", "observaciones"],
      ajuste: ["cantidad", "fecha", "observaciones"],
      prestamo: ["cantidad", "proyecto", "persona", "otra", "prevista", "fecha", "observaciones"],
    };
    const selectorTipo = campos.tipo.querySelector("select");
    function aplicarTipo() {
      const tipo = selectorTipo.value;
      Object.entries(campos).forEach(([clave, campo]) => {
        campo.hidden = clave !== "tipo" && !USA[tipo].includes(clave);
      });
      campos.observaciones.querySelector("label").textContent =
        tipo === "ajuste" ? "Motivo del ajuste *" : "Observaciones";
      entradaCantidad.min = tipo === "ajuste" ? "" : "0";
      ayuda.textContent = AYUDA_MOVIMIENTO[tipo];
    }
    selectorTipo.addEventListener("change", aplicarTipo);
    aplicarTipo();

    const guardar = crear("button", "boton boton-pequeno", "Registrar movimiento");
    guardar.type = "submit";
    form.append(grid, ayuda, guardar);
    bloque.append(mensaje, form);

    const valor = (nombre) => form.elements[nombre].value.trim();
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const tipo = valor("mov_tipo");
      const cantidad = Number(valor("mov_cantidad"));
      if (!valor("mov_cantidad") || !Number.isFinite(cantidad) || cantidad === 0) {
        mensaje.append(alerta("error", "Escribe la cantidad."));
        return;
      }
      const datos = { tipo, cantidad };
      const usa = (clave) => USA[tipo].includes(clave);
      if (usa("costo") && valor("mov_costo") !== "")
        datos.costo_unitario = Number(valor("mov_costo"));
      if (usa("proyecto") && valor("mov_proyecto"))
        datos.proyecto_id = Number(valor("mov_proyecto"));
      if (usa("persona") && valor("mov_persona"))
        datos.entregado_a_id = Number(valor("mov_persona"));
      else if (usa("otra") && valor("mov_otra")) datos.entregado_a = valor("mov_otra");
      if (usa("prevista") && valor("mov_prevista"))
        datos.devolucion_prevista = valor("mov_prevista");
      if (valor("mov_fecha")) datos.fecha = valor("mov_fecha");
      if (valor("mov_observaciones")) datos.observaciones = valor("mov_observaciones");

      guardar.disabled = true;
      try {
        const r = await api("POST", `/inventario/items/${item.id}/movimientos`, datos);
        if (r.status === 201) {
          await alCambiar();
          return;
        }
        mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo registrar el movimiento."));
      } catch (error) {
        if (error.message !== "sesion-expirada") {
          mensaje.append(alerta("error", "No hay conexión con el servidor."));
        }
      } finally {
        guardar.disabled = false;
      }
    });
    return bloque;
  }

  // Últimos movimientos del ítem, con el saldo y el costo que dejó cada uno.
  function seccionKardex(item, { movimientos, total }) {
    const bloque = seccion(`Kardex (${total})`);
    if (movimientos.length === 0) {
      bloque.append(crear("p", "subtitulo", "Aún no tiene movimientos."));
      return bloque;
    }
    const tabla = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    [
      "Fecha",
      "Tipo",
      "Cantidad",
      "Costo unit.",
      "Saldo",
      "Proyecto / persona",
      "Observaciones",
    ].forEach((texto) => {
      const th = crear("th", COLUMNAS_NUMERICAS.includes(texto) ? "num" : "", texto);
      th.scope = "col";
      cabecera.append(th);
    });
    const cuerpo = crear("tbody");
    movimientos.forEach((m) => {
      const fila = crear("tr");
      const signo = cantidadConSigno(m);
      const tipo = crear("td");
      tipo.append(pill(TEXTO_MOVIMIENTO[m.tipo], PILL_MOVIMIENTO[m.tipo]));
      fila.append(
        crear("td", "", fecha(m.fecha)),
        tipo,
        crear("td", "num", `${signo > 0 ? "+" : ""}${numero(signo)}`),
        crear("td", "num", Number(m.costo_unitario) ? pesos(m.costo_unitario) : "—"),
        crear("td", "num", numero(m.saldo)),
        crear("td", "", [m.codigo_pry, m.persona].filter(Boolean).join(" · ") || "—"),
        crear("td", "", m.observaciones || "")
      );
      cuerpo.append(fila);
    });
    const thead = crear("thead");
    thead.append(cabecera);
    tabla.append(thead, cuerpo);
    const envoltura = crear("div", "tabla-desplazable");
    envoltura.append(tabla);
    bloque.append(envoltura);
    if (total > movimientos.length) {
      const enlace = crear("a", "", `Ver los ${total} movimientos`);
      enlace.href = `#/almacen/movimientos?item=${item.id}`;
      bloque.append(enlace);
    }
    return bloque;
  }

  // Campos del ítem: los mismos al crear y al editar.
  async function camposItem() {
    const { areas, bloques, niveles } = await cargarUbicaciones();
    const conVacio = (lista) => [{ valor: "", texto: "—" }, ...lista];
    // Quien solo registra gases solo crea ítems de gas.
    const tipos = puede("registrar_inventario") ? TIPOS : TIPOS.filter((t) => t.valor === "gas");
    return [
      { nombre: "tipo", etiqueta: "Tipo", tipo: "select", requerido: true, opciones: tipos },
      { nombre: "codigo", etiqueta: "Código", requerido: true },
      { nombre: "descripcion", etiqueta: "Descripción", requerido: true },
      { nombre: "categoria", etiqueta: "Categoría" },
      { nombre: "marca", etiqueta: "Marca" },
      { nombre: "unidad", etiqueta: "Unidad de medida", requerido: true },
      { nombre: "estado", etiqueta: "Estado (nuevo, usado…)" },
      { nombre: "area", etiqueta: "Área", tipo: "select", opciones: conVacio(areas) },
      { nombre: "bloque", etiqueta: "Bloque", tipo: "select", opciones: conVacio(bloques) },
      {
        nombre: "nivel",
        etiqueta: "Estante y posición",
        tipo: "select",
        opciones: conVacio(niveles),
      },
      { nombre: "stock_minimo", etiqueta: "Stock mínimo", tipo: "number", numero: true },
      { nombre: "novedad", etiqueta: "Novedad" },
    ];
  }

  // Lee el formulario. nuevo: omite lo vacío; al editar, lo vacío borra el dato.
  function leerCampos(form, campos, nuevo) {
    const datos = {};
    campos.forEach((c) => {
      const valor = form.elements[c.nombre].value.trim();
      if (c.numero) {
        if (valor !== "") datos[c.nombre] = Number(valor);
        else if (!nuevo) datos[c.nombre] = null;
        return;
      }
      if (valor !== "" || !nuevo) datos[c.nombre] = valor;
    });
    return datos;
  }

  async function seccionDatos(item, alCambiar) {
    const bloque = seccion("Datos del ítem");
    const campos = await camposItem();
    const editable = puedeRegistrar(item.tipo);
    const form = crear("form");
    form.noValidate = true;
    const grid = crear("div", "formulario-grid");
    campos.forEach((c) => {
      const config = editable ? c : { ...c, tipo: "estatico", requerido: false };
      let valor = item[c.nombre] ?? "";
      if (!editable && c.nombre === "tipo") valor = TEXTO_TIPO[item.tipo];
      if (c.numero && valor !== "") valor = String(Number(valor));
      grid.append(construirCampo(config, valor));
    });
    // Un tipo que la persona no puede registrar no aparece en el selector: se conserva.
    const selectorTipo = grid.querySelector("#tipo");
    if (editable && selectorTipo && selectorTipo.value !== item.tipo) {
      selectorTipo.append(crear("option", "", TEXTO_TIPO[item.tipo]));
      selectorTipo.lastChild.value = item.tipo;
      selectorTipo.value = item.tipo;
    }
    const mensaje = crear("div");
    form.append(grid);
    bloque.append(mensaje, form);
    if (!editable) return bloque;

    const acciones = crear("div", "dialogo-acciones");
    const guardar = crear("button", "boton boton-pequeno", "Guardar cambios");
    guardar.type = "submit";
    acciones.append(guardar);
    if (Number(item.cantidad) === 0 && Number(item.prestada) === 0) {
      const eliminar = boton(
        "Eliminar ítem",
        async () => {
          if (!window.confirm(`¿Eliminar el ítem ${item.codigo}? Su kardex se conserva.`)) return;
          const r = await api("DELETE", `/inventario/items/${item.id}`);
          if (r.status !== 204) {
            mensaje.replaceChildren(alerta("error", r.cuerpo?.error || "No se pudo eliminar."));
            return;
          }
          listaItems.olvidar();
          window.location.hash = "#/almacen";
          await alCambiar();
        },
        true
      );
      eliminar.classList.add("boton-peligro");
      acciones.append(eliminar);
    }
    form.append(acciones);

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const datos = leerCampos(form, campos, false);
      guardar.disabled = true;
      try {
        const r = await api("PUT", `/inventario/items/${item.id}`, datos);
        if (r.status === 200) {
          await alCambiar();
          return;
        }
        if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
          const mensajes = mostrarErroresValidacion(form, campos, r.cuerpo.detalles);
          mensaje.append(alerta("error", mensajes.join(" · ")));
        } else {
          mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar el ítem."));
        }
      } finally {
        guardar.disabled = false;
      }
    });
    return bloque;
  }

  async function vistaNuevoItem() {
    marcarMenu("almacen-inventario");
    const volver = boton("Volver al inventario", () => (window.location.hash = "#/almacen"), true);
    contenido.replaceChildren(encabezado("Nuevo ítem de inventario", [volver]));
    if (!puedeRegistrar()) {
      contenido.append(alerta("error", "Tu cargo no puede crear ítems de inventario."));
      return;
    }
    const campos = [
      ...(await camposItem()),
      { nombre: "cantidad_inicial", etiqueta: "Cantidad inicial", tipo: "number", numero: true },
      {
        nombre: "costo_inicial",
        etiqueta: "Costo unitario inicial sin IVA",
        tipo: "number",
        numero: true,
      },
    ];
    const tarjeta = crear("div", "tarjeta-ancha");
    const mensaje = crear("div");
    const form = crear("form");
    form.noValidate = true;
    const grid = crear("div", "formulario-grid");
    campos.forEach((c) => grid.append(construirCampo(c, "")));
    grid.querySelectorAll('input[type="number"]').forEach((i) => {
      i.step = "0.01";
      i.min = "0";
    });
    const nota = crear(
      "p",
      "subtitulo",
      "La cantidad inicial queda en el kardex como la primera entrada. Después, la cantidad y el costo solo cambian con movimientos."
    );
    const guardar = crear("button", "boton boton-pequeno", "Crear ítem");
    guardar.type = "submit";
    form.append(grid, nota, guardar, botonCancelar("#/almacen"));
    tarjeta.append(mensaje, form);
    contenido.append(tarjeta);

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const datos = leerCampos(form, campos, true);
      const faltan = campos.filter((c) => c.requerido && !datos[c.nombre]);
      if (faltan.length) {
        mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
        return;
      }
      if (!confirmarCreacion("este ítem")) return;
      guardar.disabled = true;
      try {
        const r = await api("POST", "/inventario/items", datos);
        if (r.status === 201) {
          window.location.hash = `#/almacen/items/${r.cuerpo.item.id}`;
          return;
        }
        if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
          const mensajes = mostrarErroresValidacion(form, campos, r.cuerpo.detalles);
          mensaje.append(alerta("error", mensajes.join(" · ")));
        } else {
          mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo crear el ítem."));
        }
      } finally {
        guardar.disabled = false;
      }
    });
  }

  async function vistaFichaItem(id) {
    marcarMenu("almacen-inventario");
    mostrarCargando();
    const r = await api("GET", `/inventario/items/${id}`);
    const volver = boton("Volver al inventario", () => (window.location.hash = "#/almacen"), true);
    if (r.status !== 200) {
      contenido.replaceChildren(
        encabezado("Ítem de inventario", [volver]),
        alerta("error", "No se encontró el ítem.")
      );
      return;
    }
    const item = r.cuerpo.item;
    const panel = crear("div", "pdet");
    contenido.replaceChildren(encabezado(`${item.codigo} · ${item.descripcion}`, [volver]), panel);
    await panelItem(panel, item.id, () => vistaFichaItem(id));
  }

  // ----------------------------------------------------------- Movimientos

  function tablaMovimientos(movimientos) {
    const tarjeta = crear("div", "tarjeta-ancha");
    const tabla = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    [
      "Fecha",
      "Código",
      "Descripción",
      "Marca",
      "Unidad",
      "Tipo",
      "Entrada",
      "Salida",
      "Costo unit.",
      "Saldo",
      "Proyecto",
      "Entregado a",
      "Observaciones",
      "Registró",
    ].forEach((texto) => {
      const th = crear("th", COLUMNAS_NUMERICAS.includes(texto) ? "num" : "", texto);
      th.scope = "col";
      cabecera.append(th);
    });
    const cuerpo = crear("tbody");
    movimientos.forEach((m) => {
      const signo = cantidadConSigno(m);
      const fila = crear("tr");
      const codigo = crear("td", "nowrap");
      const enlace = crear("a", "", m.codigo);
      enlace.href = `#/almacen/items/${m.item_id}`;
      codigo.append(enlace);
      const tipo = crear("td");
      tipo.append(pill(TEXTO_MOVIMIENTO[m.tipo], PILL_MOVIMIENTO[m.tipo]));
      const proyecto = crear("td", "nowrap");
      if (m.proyecto_id) {
        const a = crear("a", "", m.codigo_pry);
        a.href = `#/proyectos/${m.proyecto_id}`;
        proyecto.append(a);
      }
      fila.append(
        crear("td", "nowrap", fecha(m.fecha)),
        codigo,
        crear("td", "", m.descripcion),
        crear("td", "", m.marca || ""),
        crear("td", "", m.unidad),
        tipo,
        crear("td", "num", signo > 0 ? numero(signo) : ""),
        crear("td", "num", signo < 0 ? numero(-signo) : ""),
        crear("td", "num", Number(m.costo_unitario) ? pesos(m.costo_unitario) : "—"),
        crear("td", "num", numero(m.saldo)),
        proyecto,
        crear("td", "", m.persona || ""),
        crear("td", "", m.observaciones || ""),
        crear("td", "", m.registrado_por || "")
      );
      cuerpo.append(fila);
    });
    const thead = crear("thead");
    thead.append(cabecera);
    tabla.append(thead, cuerpo);
    tarjeta.append(tabla);
    return tarjeta;
  }

  async function vistaMovimientos() {
    marcarMenu("almacen-movimientos");
    const consulta = new URLSearchParams(window.location.hash.split("?")[1] || "");
    const extra = {
      proyecto_id: consulta.get("proyecto") || "",
      item_id: consulta.get("item") || "",
    };
    contenido.replaceChildren(encabezado("Movimientos de almacén"));
    if (extra.proyecto_id || extra.item_id) {
      const aviso = alerta(
        "aviso",
        extra.proyecto_id
          ? "Solo los movimientos de un proyecto."
          : "Solo los movimientos de un ítem."
      );
      const todos = crear("a", "", "Ver todos");
      todos.href = "#/almacen/movimientos";
      todos.style.marginLeft = "8px";
      aviso.append(todos);
      contenido.append(aviso);
    }
    await montarListado({
      clave: `movimientos-${extra.proyecto_id}-${extra.item_id}`,
      api: "/inventario/movimientos",
      campo: "movimientos",
      titulo: "movimientos",
      buscar: "Buscar por código o descripción",
      estados: TIPOS_MOVIMIENTO,
      filtroEstado: {
        parametro: "tipo",
        etiqueta: "Filtrar por tipo",
        todos: "Todos los movimientos",
      },
      extra,
      vacio: "Aún no hay movimientos registrados.",
      pintar: tablaMovimientos,
    });
  }

  // ------------------------------------------------------------- Préstamos

  function dialogoDevolucion(prestamo, alCambiar) {
    const dialogo = crear("dialog", "dialogo");
    dialogo.setAttribute("aria-label", `Registrar devolución de ${prestamo.codigo}`);
    const cabecera = crear("div", "dialogo-cabecera");
    const titulos = crear("div");
    titulos.append(
      crear("p", "subtitulo", "Registrar devolución"),
      crear("h3", "", `${prestamo.codigo} · ${prestamo.descripcion}`)
    );
    cabecera.append(titulos);
    const cuerpo = crear("div", "dialogo-cuerpo");
    const mensaje = crear("div");
    const form = crear("form");
    form.noValidate = true;
    form.dataset.sucioVigilado = "1"; // tiene sus propios Guardar y Cancelar
    const grid = crear("div", "formulario-grid");
    const cantidad = construirCampo(
      {
        nombre: "dev_cantidad",
        etiqueta: `Cantidad (${prestamo.unidad})`,
        tipo: "number",
        requerido: true,
      },
      String(Number(prestamo.pendiente))
    );
    cantidad.querySelector("input").step = "0.01";
    grid.append(
      cantidad,
      construirCampo(
        { nombre: "dev_observaciones", etiqueta: "Observaciones (estado en que vuelve)" },
        ""
      )
    );
    const acciones = crear("div", "dialogo-acciones");
    const guardar = crear("button", "boton boton-pequeno", "Registrar devolución");
    guardar.type = "submit";
    acciones.append(
      guardar,
      boton("Cancelar", () => dialogo.close(), true)
    );
    form.append(
      crear(
        "p",
        "subtitulo",
        `Prestada a ${prestamo.persona || "—"} el ${fecha(prestamo.fecha)}; falta devolver ${cantidadTexto(prestamo.pendiente, prestamo.unidad)}.`
      ),
      grid,
      acciones
    );
    cuerpo.append(mensaje, form);
    dialogo.append(cabecera, cuerpo);

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const datos = {
        tipo: "devolucion",
        prestamo_id: prestamo.id,
        cantidad: Number(form.elements.dev_cantidad.value),
      };
      const observaciones = form.elements.dev_observaciones.value.trim();
      if (observaciones) datos.observaciones = observaciones;
      guardar.disabled = true;
      try {
        const r = await api("POST", `/inventario/items/${prestamo.item_id}/movimientos`, datos);
        if (r.status === 201) {
          dialogo.close();
          await alCambiar();
          return;
        }
        mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo registrar la devolución."));
      } finally {
        guardar.disabled = false;
      }
    });
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();
    form.elements.dev_cantidad.focus();
  }

  function tablaPrestamos(prestamos, recargar) {
    const tarjeta = crear("div", "tarjeta-ancha");
    const tabla = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    ["Herramienta", "Prestada a", "Proyecto", "Desde", "Devolver el", "Pendiente", ""].forEach(
      (texto) => {
        const th = crear("th", COLUMNAS_NUMERICAS.includes(texto) ? "num" : "", texto);
        th.scope = "col";
        cabecera.append(th);
      }
    );
    const cuerpo = crear("tbody");
    prestamos.forEach((p) => {
      const fila = crear("tr");
      if (p.vencido) fila.className = "fila-vencida";
      const herramienta = crear("td");
      const enlace = crear("a", "", p.codigo);
      enlace.href = `#/almacen/items/${p.item_id}`;
      herramienta.append(enlace, crear("div", "subtitulo", p.descripcion));
      const devolver = crear("td");
      devolver.append(p.devolucion_prevista ? fecha(p.devolucion_prevista) : "Sin fecha");
      if (p.vencido) devolver.append(" ", pill("Vencido", "crit"));
      const accion = crear("td");
      if (puedeRegistrar("herramienta")) {
        const registrar = boton("Registrar devolución", () => dialogoDevolucion(p, recargar), true);
        registrar.setAttribute(
          "aria-label",
          `Registrar devolución de ${p.codigo} (${p.persona || "sin persona"})`
        );
        accion.append(registrar);
      }
      fila.append(
        herramienta,
        crear("td", "", p.persona || "—"),
        crear("td", "", p.codigo_pry || "—"),
        crear("td", "", fecha(p.fecha)),
        devolver,
        crear("td", "num", cantidadTexto(p.pendiente, p.unidad)),
        accion
      );
      cuerpo.append(fila);
    });
    const thead = crear("thead");
    thead.append(cabecera);
    tabla.append(thead, cuerpo);
    tarjeta.append(tabla);
    return tarjeta;
  }

  async function vistaPrestamos() {
    marcarMenu("almacen-prestamos");
    contenido.replaceChildren(encabezado("Préstamos de herramientas"));
    await montarListado({
      clave: "prestamos",
      api: "/inventario/prestamos",
      campo: "prestamos",
      titulo: "préstamos",
      buscar: "Buscar por herramienta o persona",
      filtro: { parametro: "vencidos", texto: "Solo vencidos" },
      vacio: "No hay herramientas prestadas.",
      pintar: tablaPrestamos,
    });
  }

  // ------------------------------------------------------------ Carga inicial

  // #/almacen/carga-inicial: sube el Excel FO-AM-001 (o la plantilla), lo revisa sin guardar
  // y, si no tiene errores, lo carga todo en una sola operación (todo o nada).
  const RUTA_PLANTILLA = "/plantillas/carga-inicial-inventario.xlsx";

  function tablaFilasCarga(columnas, filas) {
    const tarjeta = crear("div", "tarjeta-ancha");
    const tabla = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    columnas.forEach((texto) => {
      const th = crear("th", COLUMNAS_NUMERICAS.includes(texto) ? "num" : "", texto);
      th.scope = "col";
      cabecera.append(th);
    });
    const thead = crear("thead");
    thead.append(cabecera);
    const cuerpo = crear("tbody");
    filas.forEach((celdas) => {
      const fila = crear("tr");
      celdas.forEach(([valor, clase]) => fila.append(crear("td", clase || "", valor ?? "")));
      cuerpo.append(fila);
    });
    tabla.append(thead, cuerpo);
    tarjeta.append(tabla);
    return tarjeta;
  }

  // Errores y advertencias: hoja, fila del Excel, código y qué pasa.
  function tablaProblemas(problemas) {
    return tablaFilasCarga(
      ["Hoja", "Fila", "Código", "Qué pasa"],
      problemas.map((p) => [
        [p.hoja || "Archivo"],
        [p.fila ? String(p.fila) : "", "nowrap"],
        [p.codigo || "", "nowrap"],
        [p.mensaje],
      ])
    );
  }

  function textoResumen(resumen) {
    const partes = TIPOS.filter((t) => resumen.por_tipo[t.valor] > 0).map(
      (t) => `${resumen.por_tipo[t.valor]} ${t.texto.toLowerCase()}`
    );
    return `${resumen.items} ítems (${partes.join(", ") || "ninguno"}) · ${
      resumen.con_existencias
    } con existencias · valor ${pesos(resumen.valor_total)} sin IVA`;
  }

  function pintarRevision(destino, revision, alCargar) {
    destino.replaceChildren();
    const { errores, advertencias, filas, resumen } = revision;
    destino.append(crear("p", "subtitulo", `${revision.archivo}: ${textoResumen(resumen)}`));
    if (errores.length > 0) {
      destino.append(
        alerta(
          "error",
          `El archivo tiene ${errores.length} ${errores.length === 1 ? "error" : "errores"}. Corrígelo en el Excel y vuelve a revisarlo: mientras haya errores no se carga nada.`
        ),
        tablaProblemas(errores)
      );
    }
    if (advertencias.length > 0) {
      destino.append(
        alerta(
          "aviso",
          `${advertencias.length} ${advertencias.length === 1 ? "advertencia" : "advertencias"} (no impiden la carga):`
        ),
        tablaProblemas(advertencias)
      );
    }
    if (filas.length > 0) {
      const MAXIMO = 200;
      destino.append(
        crear(
          "h3",
          "",
          filas.length > MAXIMO ? `Ítems del archivo (primeros ${MAXIMO})` : "Ítems del archivo"
        ),
        tablaFilasCarga(
          [
            "Tipo",
            "Código",
            "Descripción",
            "Unidad",
            "Cantidad",
            "Costo unit.",
            "Mínimo",
            "Ubicación",
          ],
          filas
            .slice(0, MAXIMO)
            .map((f) => [
              [TEXTO_TIPO[f.tipo]],
              [f.codigo, "nowrap"],
              [f.descripcion],
              [f.unidad],
              [numero(f.cantidad), "num"],
              [f.costo ? pesos(f.costo) : "—", "num"],
              [f.stock_minimo === null ? "" : numero(f.stock_minimo), "num"],
              [ubicacionTexto(f)],
            ])
        )
      );
    }
    if (errores.length === 0 && filas.length > 0) {
      const cargar = boton(`Cargar ${filas.length} ítems`, () => alCargar(cargar));
      destino.append(cargar);
    }
  }

  async function vistaCargaInicial() {
    marcarMenu("almacen-inventario");
    const volver = boton("Volver al inventario", () => (window.location.hash = "#/almacen"), true);
    contenido.replaceChildren(encabezado("Carga inicial del inventario", [volver]));
    if (!puedeRegistrar()) {
      contenido.append(
        alerta("error", "La carga inicial la hace almacén (o, para los gases, su coordinador).")
      );
      return;
    }

    const pasos = crear("div", "tarjeta");
    const plantilla = crear("a", "", "Descargar la plantilla de carga (Excel)");
    plantilla.href = RUTA_PLANTILLA;
    plantilla.download = "carga-inicial-inventario.xlsx";
    const paso1 = crear("p", "", "1. Llena la plantilla, una hoja por tipo: ");
    paso1.append(
      plantilla,
      ". También sirve el FO-AM-001 oficial; agrégale la columna COSTO UNITARIO (SIN IVA) para que el inventario quede valorizado."
    );
    pasos.append(
      paso1,
      crear(
        "p",
        "",
        "2. Súbela y revísala: el ERP marca cada fila con problema (código repetido o que ya existe, datos que faltan, ubicación fuera de la lista). Nada se guarda al revisar."
      ),
      crear(
        "p",
        "",
        '3. Sin errores, carga todo de una vez: cada ítem queda creado y, si trae cantidad, con su entrada "Carga inicial" en el kardex a su costo.'
      )
    );

    const form = crear("form", "tarjeta");
    const etiqueta = crear("label", "", "Archivo de Excel (.xlsx)");
    const input = crear("input");
    input.type = "file";
    input.id = "archivo-carga-inicial";
    input.accept = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    etiqueta.htmlFor = input.id;
    const revisar = crear("button", "boton boton-pequeno", "Revisar archivo");
    revisar.type = "submit";
    const mensaje = crear("div");
    form.append(etiqueta, input, revisar, mensaje);
    const resultado = crear("div");
    contenido.append(pasos, form, resultado);

    const conArchivo = () => {
      const datos = new FormData();
      datos.append("archivo", input.files[0]);
      return datos;
    };

    async function cargar(botonCargar) {
      const total = botonCargar.textContent.replace("Cargar ", "");
      if (
        !window.confirm(`¿Confirmas cargar ${total} al almacén? No se puede deshacer en bloque.`)
      ) {
        return;
      }
      botonCargar.disabled = true;
      revisar.disabled = true;
      const esperando = crear("p", "subtitulo", `Cargando ${total}… puede tardar hasta un minuto.`);
      botonCargar.after(esperando);
      try {
        const r = await apiSubirArchivo("/inventario/carga-inicial", conArchivo());
        if (r.status === 201) {
          const ir = crear("a", "", "Ver el inventario");
          ir.href = "#/almacen";
          const listo = alerta("ok", `Carga inicial lista: ${textoResumen(r.cuerpo.resumen)}. `);
          listo.append(ir);
          resultado.replaceChildren(listo);
          form.reset();
          return;
        }
        if (r.cuerpo?.detalle?.errores) {
          pintarRevision(
            resultado,
            {
              archivo: input.files[0].name,
              errores: r.cuerpo.detalle.errores,
              advertencias: [],
              filas: [],
              resumen: { items: 0, por_tipo: {}, con_existencias: 0, valor_total: 0 },
            },
            cargar
          );
          resultado.prepend(alerta("error", r.cuerpo.error));
          return;
        }
        resultado.prepend(alerta("error", r.cuerpo?.error || "No se pudo hacer la carga."));
        botonCargar.disabled = false;
      } catch (error) {
        if (error.message !== "sesion-expirada") {
          resultado.prepend(alerta("error", "No hay conexión con el servidor."));
        }
        botonCargar.disabled = false;
      } finally {
        esperando.remove();
        revisar.disabled = false;
      }
    }

    // Otro archivo: la revisión anterior ya no vale.
    input.addEventListener("change", () => resultado.replaceChildren());

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      resultado.replaceChildren();
      if (!input.files[0]) {
        mensaje.append(alerta("error", "Elige el archivo de Excel primero."));
        return;
      }
      revisar.disabled = true;
      mensaje.append(crear("p", "subtitulo", "Revisando el archivo…"));
      try {
        const r = await apiSubirArchivo("/inventario/carga-inicial/revision", conArchivo());
        mensaje.replaceChildren();
        if (r.status !== 200) {
          mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo revisar el archivo."));
          return;
        }
        pintarRevision(resultado, r.cuerpo, cargar);
      } catch (error) {
        mensaje.replaceChildren();
        if (error.message !== "sesion-expirada") {
          mensaje.append(alerta("error", "No hay conexión con el servidor."));
        }
      } finally {
        revisar.disabled = false;
      }
    });
  }

  window.vistaAlmacenInventario = vistaInventario;
  window.vistaAlmacenCargaInicial = vistaCargaInicial;
  window.vistaAlmacenNuevoItem = vistaNuevoItem;
  window.vistaAlmacenItem = vistaFichaItem;
  window.vistaAlmacenMovimientos = vistaMovimientos;
  window.vistaAlmacenPrestamos = vistaPrestamos;
})();
