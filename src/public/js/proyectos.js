/* global
   ESTADOS_PROYECTO, alerta, api, bloqueModoVersion, bloqueoEliminacionProyecto, boton,
   botonCancelar, botonEvidenciasProyecto, confirmarCreacion, construirCampo,
   construirStageTrack, contenido, encabezado, enfocarActividad, fechaCortaTexto,
   formatearMoneda, guardarDocumento, marcarMenu, montarListado, mostrarCargando, mostrarErroresValidacion,
   obtenerClientes, obtenerCotizaciones, obtenerUsuarios, pestanasVista,
   puede, renderPanelVersiones, renderSeccionActividadesProyecto,
   renderSeccionDocumentosProyecto, renderSeccionPresupuestoProyecto, textoEstadoProyecto */
/* exported bloqueFaseProyecto, controlEliminarProyecto,
   formularioDatosProyecto, vistaProyectoForm, vistaProyectos */
// Proyectos: lista y ficha (cabecera, cinco pestañas y formulario).

async function vistaProyectos() {
  marcarMenu("proyectos");
  const nuevo = boton("Nuevo proyecto", () => (window.location.hash = "#/proyectos/nuevo"));
  contenido.replaceChildren(encabezado("Proyectos", [nuevo]));
  await montarListado({
    clave: "proyectos",
    api: "/proyectos",
    campo: "proyectos",
    titulo: "proyectos",
    buscar: "Buscar por código, nombre o cliente",
    estados: ESTADOS_PROYECTO,
    vacio: "Aún no hay proyectos registrados.",
    // filas que se expanden y se editan ahí mismo (proyectosTarjetas.js)
    pintar: window.tarjetasProyectos,
    puedeRecargar: window.puedeDescartarProyecto,
  });
}

// Eliminar un proyecto: botón y panel con lo que lo bloquea (documentos
// enlazados) o con la confirmación (contraseña y justificación). Lo usa la
// fila expandida de la lista.
function controlEliminarProyecto(p, recargar) {
  const panel = document.createElement("div");
  panel.className = "panel-eliminar-proyecto";
  panel.hidden = true;

  function mostrar(visible) {
    panel.hidden = !visible;
    if (!visible) panel.replaceChildren();
  }

  // El formulario (con su campo de contraseña) se crea solo al pulsar
  // "Eliminar" y va en su propio <form>: si existiera desde el inicio, el
  // navegador lo toma por un inicio de sesión y llena el correo guardado
  // en el buscador de la lista, que entonces no muestra ningún proyecto.
  function crearFormEliminar() {
    const formEliminar = document.createElement("form");
    formEliminar.noValidate = true;
    formEliminar.dataset.sucioVigilado = "1"; // confirmación, no edición
    formEliminar.style.display = "flex";
    formEliminar.style.flexDirection = "column";
    formEliminar.style.gap = "8px";
    formEliminar.style.padding = "12px 0";
    formEliminar.style.maxWidth = "420px";

    const nota = document.createElement("p");
    nota.className = "subtitulo";
    nota.textContent =
      "Si quieres adjuntar una evidencia, súbela primero en Evidencias dentro del proyecto. " +
      "Aquí solo confirmas tu contraseña y el motivo de la eliminación.";
    formEliminar.append(nota);

    const inputPassword = document.createElement("input");
    inputPassword.type = "password";
    inputPassword.autocomplete = "current-password";
    inputPassword.placeholder = "Tu contraseña";
    inputPassword.setAttribute("aria-label", `Confirmar contraseña para eliminar ${p.codigo_pry}`);

    const textareaJustificacion = document.createElement("textarea");
    textareaJustificacion.rows = 2;
    textareaJustificacion.placeholder = "Justificación de la eliminación";
    textareaJustificacion.setAttribute("aria-label", `Justificación para eliminar ${p.codigo_pry}`);

    const mensajeEliminar = document.createElement("div");

    const confirmarEliminar = boton(
      "Confirmar eliminación",
      async () => {
        const password = inputPassword.value;
        const justificacion = textareaJustificacion.value.trim();
        mensajeEliminar.replaceChildren();
        if (!password || !justificacion) {
          mensajeEliminar.append(
            alerta("error", "La contraseña y la justificación son obligatorias.")
          );
          return;
        }
        const r = await api("DELETE", `/proyectos/${p.id}`, { password, justificacion });
        if (r.status === 204) {
          // recarga la misma página de la lista, con la búsqueda vigente
          recargar();
          return;
        }
        mensajeEliminar.replaceChildren(
          alerta("error", r.cuerpo?.error || "No se pudo eliminar el proyecto.")
        );
      },
      true
    );

    const cancelarEliminar = boton("Cancelar", () => mostrar(false), true);

    formEliminar.addEventListener("submit", (evento) => {
      evento.preventDefault();
      confirmarEliminar.click();
    });
    formEliminar.append(
      inputPassword,
      textareaJustificacion,
      mensajeEliminar,
      confirmarEliminar,
      cancelarEliminar
    );
    return formEliminar;
  }

  const eliminar = boton(
    "Eliminar",
    async () => {
      if (!panel.hidden) {
        mostrar(false);
        return;
      }
      mostrar(true);
      // con documentos enlazados no se elimina: se muestra qué lo bloquea
      const bloqueo = await bloqueoEliminacionProyecto(p, () => mostrar(false));
      panel.replaceChildren(bloqueo || crearFormEliminar());
    },
    true
  );
  eliminar.setAttribute("aria-label", `Eliminar proyecto ${p.codigo_pry}`);
  return { boton: eliminar, panel };
}

// Cabecera de la ficha: código y versión, nombre, y una línea con cliente,
// responsable, fase y fechas. Las fechas salen de las actividades, que carga
// la pestaña Actividades (ponerFechas).
function cabeceraFichaProyecto(proyecto, clientes, usuarios, acciones) {
  const elemento = document.createElement("div");
  elemento.className = "ficha-cab";
  const textos = document.createElement("div");
  const codigo = document.createElement("div");
  codigo.className = "ficha-cod";
  codigo.textContent = `${proyecto.codigo_pry} · v${proyecto.version || 1}`;
  const nombre = document.createElement("h2");
  nombre.textContent = proyecto.nombre_proyecto;
  const sub = document.createElement("p");
  sub.className = "ficha-sub";
  const responsable = usuarios.find((u) => u.id === proyecto.responsable_id);
  sub.textContent = [
    nombreClienteDe(clientes, proyecto.cliente_id),
    `Responsable: ${responsable ? responsable.nombre : "—"}`,
    `Fase: ${textoEstadoProyecto(proyecto.estado)}`,
  ].join(" · ");
  const fechas = document.createElement("span");
  sub.append(fechas);
  textos.append(codigo, nombre, sub);
  elemento.append(textos, acciones);

  function ponerFechas(actividades) {
    const dias = (campo) =>
      actividades
        .map((a) => a[campo])
        .filter(Boolean)
        .map((f) => String(f).slice(0, 10))
        .sort();
    const inicios = dias("fecha_inicio");
    const fines = dias("fecha_fin");
    const partes = [];
    if (inicios.length) partes.push(`Inicio ${fechaCortaTexto(inicios[0])}`);
    if (fines.length) partes.push(`Fin previsto ${fechaCortaTexto(fines[fines.length - 1])}`);
    fechas.textContent = partes.length ? ` · ${partes.join(" · ")}` : "";
  }
  return { elemento, ponerFechas };
}

// Presupuesto (Fase 4): con cotizaciones aceptadas es su suma antes de IVA y no se edita
// (presupuesto_automatico de GET /proyectos/:id). Devuelve [config, valor].
function campoPresupuestoProyecto(proyecto) {
  if (proyecto?.presupuesto_automatico) {
    return [
      {
        nombre: "presupuesto_estimado",
        etiqueta: "Presupuesto (de las cotizaciones)",
        tipo: "estatico",
      },
      `$${formatearMoneda(Number(proyecto.presupuesto_estimado) || 0)} antes de IVA`,
    ];
  }
  return [
    { nombre: "presupuesto_estimado", etiqueta: "Presupuesto estimado", tipo: "number" },
    proyecto?.presupuesto_estimado ?? "",
  ];
}

// Valor antes de IVA de las líneas de una cotización (igual que el servidor,
// src/dominio/comercialEntrega.js).
function subtotalCotizacion(items) {
  const total = items.reduce(
    (suma, i) =>
      suma +
      Number(i.cantidad) * Number(i.valor_unitario) * (1 - Number(i.descuento_porcentaje) / 100),
    0
  );
  return Math.round(total * 100) / 100;
}

// Formulario de datos de un proyecto: nuevo, edición (ficha y fila expandida
// de la lista) o nueva versión. Devuelve [mensaje, formulario]; al guardar
// llama alGuardar(respuesta, mensaje).
function formularioDatosProyecto(opciones) {
  const { proyecto, modoVersion = false, clientes, usuarios, cotizaciones, alGuardar } = opciones;
  const id = proyecto?.id;
  const opcionesClientes = clientes.map((c) => ({
    valor: String(c.id),
    texto: c.nombre_razon_social,
  }));
  const opcionesUsuarios = usuarios.map((u) => ({ valor: String(u.id), texto: u.nombre }));
  // Cada cotización es de un solo proyecto (Fase 4): no se ofrecen las de otro.
  const cotizacionesAceptadas = cotizaciones.filter(
    (c) => c.estado === "aceptada" && (!c.proyecto_id || Number(c.proyecto_id) === Number(id))
  );
  const opcionesCotizacion = [
    { valor: "", texto: "Ninguna" },
    ...(id
      ? cotizacionesAceptadas.filter((c) => c.cliente_id === proyecto.cliente_id)
      : cotizacionesAceptadas
    ).map((c) => ({
      valor: String(c.id),
      texto: id
        ? c.numero_cotizacion
        : `${c.numero_cotizacion} — ${nombreClienteDe(clientes, c.cliente_id)}`,
    })),
  ];

  const mensaje = document.createElement("div");
  const form = document.createElement("form");
  form.noValidate = true;
  const grid = document.createElement("div");
  grid.className = "formulario-grid";

  const camposProyecto = id
    ? [
        { nombre: "cliente", etiqueta: "Cliente", tipo: "estatico" },
        { nombre: "codigo_pry", etiqueta: "Código del proyecto", requerido: true },
        {
          nombre: "responsable_id",
          etiqueta: "Responsable",
          tipo: "select",
          requerido: true,
          opciones: opcionesUsuarios,
        },
        { nombre: "nombre_proyecto", etiqueta: "Nombre del proyecto", requerido: true },
        { nombre: "linea_negocio", etiqueta: "Línea de negocio" },
        campoPresupuestoProyecto(proyecto)[0],
        {
          nombre: "cotizacion_id",
          etiqueta: "Cotización de origen",
          tipo: "select",
          opciones: opcionesCotizacion,
        },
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
          nombre: "responsable_id",
          etiqueta: "Responsable",
          tipo: "select",
          requerido: true,
          opciones: opcionesUsuarios,
        },
        { nombre: "nombre_proyecto", etiqueta: "Nombre del proyecto", requerido: true },
        { nombre: "linea_negocio", etiqueta: "Línea de negocio" },
        { nombre: "presupuesto_estimado", etiqueta: "Presupuesto estimado", tipo: "number" },
        {
          nombre: "cotizacion_id",
          etiqueta: "Cotización de origen",
          tipo: "select",
          opciones: opcionesCotizacion,
        },
      ];

  camposProyecto.forEach((config) => {
    let valor = "";
    if (proyecto) {
      if (config.nombre === "cliente") valor = nombreClienteDe(clientes, proyecto.cliente_id);
      else if (config.nombre === "responsable_id") valor = String(proyecto.responsable_id);
      else if (config.nombre === "cotizacion_id")
        valor = proyecto.cotizacion_id ? String(proyecto.cotizacion_id) : "";
      else if (config.nombre === "presupuesto_estimado")
        valor = campoPresupuestoProyecto(proyecto)[1];
      else valor = proyecto[config.nombre];
    }
    grid.append(construirCampo(config, valor));
  });

  // Proyecto nuevo desde una cotización aceptada (también ?cotizacion=ID): el cliente
  // es el de la cotización y el presupuesto sale de ella.
  if (!id) {
    const selectCotizacion = grid.querySelector("#cotizacion_id");
    selectCotizacion.addEventListener("change", async () => {
      const presupuesto = grid.querySelector("#presupuesto_estimado");
      const cliente = grid.querySelector("#cliente_id");
      const elegida = cotizacionesAceptadas.find((c) => String(c.id) === selectCotizacion.value);
      presupuesto.disabled = Boolean(elegida);
      cliente.disabled = Boolean(elegida);
      if (!elegida) {
        presupuesto.value = "";
        return;
      }
      cliente.value = String(elegida.cliente_id);
      const r = await api("GET", `/cotizaciones/${elegida.id}`);
      if (r.status !== 200 || selectCotizacion.value !== String(elegida.id)) return;
      const { items } = r.cuerpo.cotizacion;
      presupuesto.value = String(subtotalCotizacion(items));
      const nombre = grid.querySelector("#nombre_proyecto");
      if (!nombre.value.trim() && items[0]) nombre.value = items[0].descripcion;
    });
  }

  const guardar = document.createElement("button");
  guardar.type = "submit";
  guardar.className = "boton boton-pequeno";
  guardar.textContent = modoVersion
    ? `Guardar como versión ${(proyecto.version || 1) + 1}`
    : id
      ? "Guardar cambios"
      : "Crear proyecto";

  if (modoVersion) form.append(bloqueModoVersion(proyecto.version || 1));
  form.append(grid, guardar);
  if (!id) form.append(botonCancelar("#/proyectos"));

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    mensaje.replaceChildren();
    const datos = {};
    camposProyecto
      .filter((c) => c.tipo !== "estatico")
      .forEach((config) => {
        const control = form.elements[config.nombre];
        // el presupuesto que sale de la cotización lo calcula el servidor (Fase 4)
        if (!control || (config.nombre === "presupuesto_estimado" && control.disabled)) return;
        const valor = control.value.trim();
        if (valor !== "") datos[config.nombre] = valor;
      });
    const faltantes = camposProyecto.filter(
      (c) => c.tipo !== "estatico" && c.requerido && !datos[c.nombre]
    );
    if (faltantes.length > 0) {
      mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
      return;
    }
    if (!id && !confirmarCreacion("este proyecto")) return;

    guardar.disabled = true;
    try {
      const r = await guardarDocumento("proyectos", { id, modoVersion, datos, form, mensaje });
      if (!r) return;
      if (r.status === 200 || r.status === 201) {
        alGuardar(r, mensaje);
        return;
      }
      if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
        const mensajes = mostrarErroresValidacion(form, camposProyecto, r.cuerpo.detalles);
        mensaje.append(alerta("error", mensajes.join(" · ")));
      } else {
        mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar el proyecto."));
      }
    } catch (error) {
      if (error.message !== "sesion-expirada") {
        mensaje.append(alerta("error", "No hay conexión con el servidor."));
      }
    } finally {
      guardar.disabled = false;
    }
  });
  return [mensaje, form];
}

// Cambio de fase con observación (ficha y fila expandida de la lista). Lo decide
// el servidor (GET /proyectos/:id/fase, src/dominio/requisitosDeFase.js):
//  - pasar a la siguiente exige su documento; lo que falta se muestra antes;
//  - devolver a una anterior exige motivo y solo lo hacen el responsable y el
//    Gerente General;
//  - cerrar desde Seguimiento; cancelar con su permiso.
function bloqueFaseProyecto(proyecto, { alCambiar }) {
  const bloque = document.createElement("div");
  bloque.className = "tarjeta-ancha ficha-fase";
  const titulo = document.createElement("h3");
  titulo.textContent = "Fase del proyecto";
  const mensaje = document.createElement("div");
  const faltan = document.createElement("div");
  const fila = document.createElement("div");
  fila.className = "formulario-grid";
  fila.append(
    construirCampo(
      {
        nombre: "nueva_fase",
        etiqueta: "Cambiar a la fase",
        tipo: "select",
        opciones: [{ valor: proyecto.estado, texto: textoEstadoProyecto(proyecto.estado) }],
      },
      proyecto.estado
    ),
    construirCampo(
      { nombre: "observacion_fase", etiqueta: "Observación (obligatoria al devolver)" },
      ""
    )
  );
  const selectorFase = fila.querySelector("#nueva_fase");
  let anteriores = [];

  function pintarFaltantes(faltantes, destino) {
    if (!faltantes || faltantes.length === 0) {
      faltan.replaceChildren();
      return;
    }
    // Cerrado pide el cierre verificado (Fase 7a): técnico, documental, administrativo y
    // contractual; las demás fases, el documento de la fase.
    const aviso =
      destino === "cerrado"
        ? "Para cerrar el proyecto falta lo siguiente (cierre verificado)."
        : `Para pasar a ${textoEstadoProyecto(destino)} el proyecto necesita este documento.`;
    faltan.replaceChildren(
      window.datosFaltantes.bloqueFaltantes({
        aviso,
        grupos: [
          {
            titulo: "",
            faltantes,
            accion: (f) => {
              if (!f.accion) return null;
              const enlace = document.createElement("a");
              enlace.className = "btn-mini";
              enlace.href = f.accion.enlace;
              enlace.textContent = f.accion.texto;
              return enlace;
            },
          },
        ],
      })
    );
  }

  api("GET", `/proyectos/${proyecto.id}/fase`).then((r) => {
    if (r.status !== 200) return;
    const f = r.cuerpo.fase;
    anteriores = f.anteriores;
    const opciones = [{ valor: f.actual, texto: textoEstadoProyecto(f.actual) }];
    if (f.siguiente) {
      const falta = f.faltantes.length ? " (falta su documento)" : "";
      opciones.push({ valor: f.siguiente, texto: `${textoEstadoProyecto(f.siguiente)}${falta}` });
    }
    if (f.actual === "seguimiento") {
      const falta = f.faltantes.length ? " (falta verificar el cierre)" : "";
      opciones.push({ valor: "cerrado", texto: `Cerrado${falta}` });
    }
    if (!["cerrado", "cancelado"].includes(f.actual) && puede("cancelar_proyecto")) {
      opciones.push({ valor: "cancelado", texto: "Cancelado" });
    }
    [...f.anteriores]
      .reverse()
      .forEach((a) =>
        opciones.push({ valor: a, texto: `Devolver a ${textoEstadoProyecto(a)} (con motivo)` })
      );
    selectorFase.replaceChildren(...opciones.map((o) => new Option(o.texto, o.valor)));
    selectorFase.value = f.actual;
    pintarFaltantes(f.faltantes, f.actual === "seguimiento" ? "cerrado" : f.siguiente);
  });

  const actualizar = boton("Actualizar fase", async () => {
    mensaje.replaceChildren();
    const nuevaFase = selectorFase.value;
    const observacion = fila.querySelector("#observacion_fase").value.trim();
    if (anteriores.includes(nuevaFase) && !observacion) {
      mensaje.append(
        alerta("error", "Para devolver el proyecto a una fase anterior escribe el motivo.")
      );
      return;
    }
    const r = await api("PATCH", `/proyectos/${proyecto.id}/estado`, {
      estado: nuevaFase,
      observacion: observacion || undefined,
    });
    if (r.status === 200) {
      alCambiar();
      return;
    }
    if (r.status === 409 && r.cuerpo?.faltantes) pintarFaltantes(r.cuerpo.faltantes, nuevaFase);
    mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo cambiar la fase."));
  });
  bloque.append(titulo, fila, actualizar, mensaje, faltan);
  return bloque;
}

// opciones.modoVersion: corrige el proyecto como una nueva versión (con motivo).
async function vistaProyectoForm(id, opciones = {}) {
  const modoVersion = Boolean(id && opciones.modoVersion);
  marcarMenu("proyectos");
  mostrarCargando();

  const [clientes, usuarios, cotizaciones] = await Promise.all([
    obtenerClientes(),
    obtenerUsuarios(),
    obtenerCotizaciones(),
  ]);
  let proyecto = null;
  if (id) {
    const r = await api("GET", `/proyectos/${id}`);
    if (r.status !== 200) {
      contenido.replaceChildren(
        encabezado("Proyecto"),
        alerta("error", "No se encontró el proyecto.")
      );
      return;
    }
    proyecto = r.cuerpo.proyecto;
  } else if (clientes.length === 0) {
    contenido.replaceChildren(
      encabezado("Nuevo proyecto"),
      alerta("error", "Primero crea al menos un cliente.")
    );
    return;
  }

  const opcionesUsuarios = usuarios.map((u) => ({ valor: String(u.id), texto: u.nombre }));

  contenido.replaceChildren();
  const volver = modoVersion
    ? boton("Cancelar nueva versión", () => (window.location.hash = `#/proyectos/${id}`), true)
    : boton("Volver a proyectos", () => (window.location.hash = "#/proyectos"), true);
  const tituloProyecto = id
    ? `${modoVersion ? "Nueva versión del proyecto" : "Proyecto"} ${proyecto.codigo_pry}${proyecto.version > 1 ? ` · v${proyecto.version}` : ""}`
    : "Nuevo proyecto";
  // La ficha de un proyecto existente (maqueta PropuestaRediseno.html):
  // cabecera con código, nombre y fechas; "Siguiente paso"; y cinco
  // pestañas: Actividades (abre primero), Resumen por etapa, Línea de
  // tiempo, Documentos y Datos y versiones.
  const conFicha = Boolean(id) && !modoVersion;
  const acciones = document.createElement("div");
  acciones.className = "encabezado-acciones";
  if (conFicha) acciones.append(botonEvidenciasProyecto(id));
  acciones.append(volver);
  const cabecera = conFicha ? cabeceraFichaProyecto(proyecto, clientes, usuarios, acciones) : null;
  contenido.append(cabecera ? cabecera.elemento : encabezado(tituloProyecto, [acciones]));
  // Se recargan cada vez que se abre la pestaña: siempre al día.
  const pestanaQueCarga = (vista) => async (panel) => {
    const cargando = document.createElement("p");
    cargando.className = "subtitulo";
    cargando.textContent = "Cargando…";
    panel.replaceChildren(cargando);
    panel.replaceChildren(await vista(id));
  };
  const definicionesPestanas = [
    { clave: "actividades", texto: "Actividades" },
    {
      clave: "etapas",
      texto: "Resumen por etapa",
      alActivar: pestanaQueCarga(window.vistaResumenEtapas),
    },
    {
      clave: "linea",
      texto: "Línea de tiempo",
      alActivar: pestanaQueCarga(window.vistaLineaTiempo),
    },
    {
      clave: "documentos",
      texto: "Documentos",
      alActivar: pestanaQueCarga((pid) => renderSeccionDocumentosProyecto(pid, { conCrear: true })),
    },
    { clave: "datos", texto: "Datos y versiones" },
  ];
  const pestanas = conFicha ? pestanasVista(definicionesPestanas) : null;
  // "Siguiente paso" va arriba de las pestañas: qué sigue, quién y qué implica.
  const lugarSiguientePaso = document.createElement("div");
  if (pestanas)
    contenido.append(lugarSiguientePaso, pestanas.lista, ...Object.values(pestanas.paneles));

  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  // "Ir a los datos del proyecto" de una actividad (destinos.js) resalta esta tarjeta.
  tarjeta.dataset.destino = "datos-proyecto";
  tarjeta.append(
    ...formularioDatosProyecto({
      proyecto,
      modoVersion,
      clientes,
      usuarios,
      cotizaciones,
      alGuardar: () => {
        if (modoVersion) {
          window.location.hash = `#/proyectos/${id}`;
          return;
        }
        window.location.hash = id ? `#/proyectos/${id}` : "#/proyectos";
        // se vuelve a la pestaña de los datos que se acaban de guardar
        if (id) vistaProyectoForm(id, { pestana: "datos" });
      },
    })
  );
  (pestanas ? pestanas.paneles.datos : contenido).append(tarjeta);

  if (modoVersion) return;
  if (id) {
    // Datos y versiones: formulario, cotizaciones (Fase 4), equipos a fabricar (modelos,
    // equipos y FAT, Fase 3a), presupuesto y panel de versiones
    let presupuestoProyecto = renderSeccionPresupuestoProyecto(proyecto);
    // Ligar, quitar o recalcular cambia el presupuesto: se pinta de nuevo (campo y sección).
    const alCambiarCotizaciones = async () => {
      const r = await api("GET", `/proyectos/${id}`);
      if (r.status !== 200 || !tarjeta.isConnected) return;
      const [config, valor] = campoPresupuestoProyecto(r.cuerpo.proyecto);
      tarjeta
        .querySelector("#presupuesto_estimado")
        ?.closest(".campo")
        ?.replaceWith(construirCampo(config, valor));
      const nuevo = renderSeccionPresupuestoProyecto(r.cuerpo.proyecto);
      presupuestoProyecto.replaceWith(nuevo);
      presupuestoProyecto = nuevo;
    };
    tarjeta.append(
      await window.seccionCotizacionesProyecto({ proyecto, alCambiar: alCambiarCotizaciones })
    );
    tarjeta.append(await window.seccionEquiposAFabricar({ proyecto }));
    tarjeta.append(presupuestoProyecto);
    tarjeta.append(await renderPanelVersiones("proyectos", id));

    // Actividades: la fase del proyecto y el Gantt de cada fase
    const bloqueFase = bloqueFaseProyecto(proyecto, { alCambiar: () => vistaProyectoForm(id) });
    bloqueFase.querySelector("h3").after(construirStageTrack(proyecto.estado));
    pestanas.paneles.actividades.append(
      bloqueFase,
      await renderSeccionActividadesProyecto(id, opcionesUsuarios, {
        actividadId: opciones.actividadId,
        proyecto: { id: proyecto.id, codigo_pry: proyecto.codigo_pry },
        alCargar: cabecera.ponerFechas,
      })
    );
    if (opciones.pestana) {
      const indice = definicionesPestanas.findIndex((p) => p.clave === opciones.pestana);
      if (indice >= 0) pestanas.activar(indice);
    }
    lugarSiguientePaso.replaceChildren(await window.panelSiguientePaso(proyecto, opcionesUsuarios));
    const refrescarPaso = async (evento) => {
      if (!lugarSiguientePaso.isConnected) {
        document.removeEventListener("actividades-cambiaron", refrescarPaso);
        return;
      }
      if (String(evento.detail.proyectoId) !== String(id)) return;
      lugarSiguientePaso.replaceChildren(
        await window.panelSiguientePaso(proyecto, opcionesUsuarios)
      );
    };
    document.addEventListener("actividades-cambiaron", refrescarPaso);
    if (opciones.actividadId) {
      enfocarActividad(opciones.actividadId, { conEvidencias: opciones.conEvidencias });
    }
  }
}

function nombreClienteDe(clientes, id) {
  return clientes.find((c) => c.id === id)?.nombre_razon_social || "—";
}
