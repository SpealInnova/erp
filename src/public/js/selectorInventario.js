/* global alerta, api, boton, construirCampo, mostrarErroresValidacion, puede */
/* ------------------------------------------------------------------
   Selector de ítems del inventario (Fase 2b, compras conectadas).

   - campoBuscarItem: busca por código o descripción (/inventario/items?q=)
     y elige el ítem cuando lo escrito es su código (la lista sugiere los
     códigos). Lo usan las líneas de la requisición y de la OC.
   - dialogoCrearItem: crea el ítem sin cantidad ni costo (entra con la
     recepción de la OC). Lo puede hacer almacén o el Coordinador de Compras
     (permiso crear_item_inventario); el servidor también lo exige.
   - puedeRegistrarInventario: si el cargo registra movimientos de ese tipo.

   Usa funciones de la aplicación (se llaman al pintar, cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const { crear } = window.filasExpandibles;

  const TIPOS_ITEM = [
    { valor: "material", texto: "Material" },
    { valor: "equipo", texto: "Equipo" },
    { valor: "herramienta", texto: "Herramienta" },
    { valor: "gas", texto: "Gas" },
  ];

  // Las tres clases de línea de una requisición (src/dominio/lineasCompra.js).
  const TIPOS_LINEA = [
    { valor: "inventario", texto: "Del inventario" },
    { valor: "servicio", texto: "Servicio" },
    { valor: "nuevo", texto: "Material nuevo" },
  ];
  const TEXTO_TIPO_LINEA = {
    inventario: "Inventario",
    servicio: "Servicio",
    nuevo: "Material nuevo",
  };

  // ¿Registra movimientos en ítems de este tipo? (sin tipo: en alguno)
  function puedeRegistrarInventario(tipo) {
    if (puede("registrar_inventario")) return true;
    return puede("registrar_inventario_gases") && (!tipo || tipo === "gas");
  }

  function puedeCrearItem() {
    return puedeRegistrarInventario() || puede("crear_item_inventario");
  }

  const numero = (valor) =>
    (Number(valor) || 0).toLocaleString("es-CO", { maximumFractionDigits: 2 });

  async function buscar(q) {
    const r = await api("GET", `/inventario/items?tamanoPagina=20&q=${encodeURIComponent(q)}`);
    return r.status === 200 ? r.cuerpo.items : [];
  }

  let contador = 0;

  /**
   * Campo de búsqueda de un ítem. alElegir(item) recibe el ítem del
   * inventario al elegirlo y null si se borra lo elegido.
   * elegido: el ítem que ya tiene la línea ({ id, codigo }), si lo hay.
   */
  function campoBuscarItem({ etiqueta, elegido = null, alElegir }) {
    contador += 1;
    const idLista = `buscar-item-${contador}`;
    const envoltura = crear("div", "selector-item");
    const entrada = crear("input");
    entrada.type = "search";
    entrada.autocomplete = "off";
    entrada.placeholder = "Código o descripción";
    entrada.setAttribute("list", idLista);
    entrada.setAttribute("aria-label", etiqueta);
    entrada.value = elegido?.codigo || "";
    const lista = crear("datalist");
    lista.id = idLista;
    envoltura.append(entrada, lista);

    let actual = elegido;
    let resultados = [];
    let espera = null;
    let turno = 0;

    function elegirSiCoincide() {
      const texto = entrada.value.trim().toLowerCase();
      if (actual && actual.codigo.toLowerCase() === texto) return;
      const item = resultados.find((i) => i.codigo.toLowerCase() === texto) || null;
      if (item || actual) {
        actual = item;
        alElegir(item);
      }
    }

    entrada.addEventListener("input", () => {
      clearTimeout(espera);
      elegirSiCoincide();
      const q = entrada.value.trim();
      if (q.length < 2) return;
      espera = setTimeout(async () => {
        turno += 1;
        const esteTurno = turno;
        const encontrados = await buscar(q);
        if (esteTurno !== turno) return;
        resultados = encontrados;
        lista.replaceChildren(
          ...encontrados.map((i) => {
            const opcion = crear("option", "", `${i.descripcion} (${i.unidad})`);
            opcion.value = i.codigo;
            return opcion;
          })
        );
        elegirSiCoincide();
      }, 250);
    });
    return envoltura;
  }

  /**
   * Crea un ítem del inventario sin cantidad (entra con la recepción).
   * previo: descripción y unidad que ya traía la línea. alCrear(item).
   */
  function dialogoCrearItem({ descripcion = "", unidad = "", alCrear }) {
    const dialogo = crear("dialog", "dialogo");
    dialogo.setAttribute("aria-label", "Crear ítem del inventario");
    const cabecera = crear("div", "dialogo-cabecera");
    const titulos = crear("div");
    titulos.append(
      crear("p", "subtitulo", "Material nuevo"),
      crear("h3", "", "Crear ítem del inventario")
    );
    cabecera.append(titulos);
    const cuerpo = crear("div", "dialogo-cuerpo");
    const mensaje = crear("div");
    const form = crear("form");
    form.noValidate = true;
    form.dataset.sucioVigilado = "1"; // tiene sus propios Guardar y Cancelar
    // Quien solo registra gases solo crea ítems de gas.
    const tipos =
      puede("registrar_inventario") || puede("crear_item_inventario")
        ? TIPOS_ITEM
        : TIPOS_ITEM.filter((t) => t.valor === "gas");
    const campos = [
      {
        nombre: "nuevo_tipo",
        campo: "tipo",
        etiqueta: "Tipo",
        tipo: "select",
        requerido: true,
        opciones: tipos,
      },
      { nombre: "nuevo_codigo", campo: "codigo", etiqueta: "Código", requerido: true },
      {
        nombre: "nuevo_descripcion",
        campo: "descripcion",
        etiqueta: "Descripción",
        requerido: true,
      },
      { nombre: "nuevo_unidad", campo: "unidad", etiqueta: "Unidad de medida", requerido: true },
      { nombre: "nuevo_categoria", campo: "categoria", etiqueta: "Categoría" },
      { nombre: "nuevo_marca", campo: "marca", etiqueta: "Marca" },
    ];
    const previo = { nuevo_descripcion: descripcion, nuevo_unidad: unidad };
    const grid = crear("div", "formulario-grid");
    campos.forEach((c) => grid.append(construirCampo(c, previo[c.nombre] || "")));
    const acciones = crear("div", "dialogo-acciones");
    const guardar = crear("button", "boton boton-pequeno", "Crear ítem");
    guardar.type = "submit";
    acciones.append(
      guardar,
      boton("Cancelar", () => dialogo.close(), true)
    );
    form.append(
      grid,
      crear(
        "p",
        "subtitulo",
        "El ítem se crea sin cantidad: entra al almacén cuando se reciba la orden de compra."
      ),
      acciones
    );
    cuerpo.append(mensaje, form);
    dialogo.append(cabecera, cuerpo);

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const datos = {};
      campos.forEach((c) => {
        const valor = form.elements[c.nombre].value.trim();
        if (valor !== "") datos[c.campo] = valor;
      });
      if (campos.some((c) => c.requerido && !datos[c.campo])) {
        mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
        return;
      }
      guardar.disabled = true;
      try {
        const r = await api("POST", "/inventario/items", datos);
        if (r.status === 201) {
          dialogo.close();
          alCrear(r.cuerpo.item);
          return;
        }
        if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
          const porCampo = campos.map((c) => ({ ...c, nombre: c.campo }));
          const mensajes = mostrarErroresValidacion(form, porCampo, r.cuerpo.detalles);
          mensaje.append(alerta("error", mensajes.join(" · ")));
        } else {
          mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo crear el ítem."));
        }
      } finally {
        guardar.disabled = false;
      }
    });
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();
    form.elements.nuevo_codigo.focus();
  }

  window.selectorInventario = {
    TIPOS_LINEA,
    TEXTO_TIPO_LINEA,
    numero,
    puedeRegistrarInventario,
    puedeCrearItem,
    campoBuscarItem,
    dialogoCrearItem,
  };
})();
