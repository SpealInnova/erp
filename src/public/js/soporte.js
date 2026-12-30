/* global
   alerta, api, bloqueModoVersion, boton, botonCancelar, celda, confirmarCreacion,
   construirCampo, contenido, encabezado, enlazarClienteConProyectos, estadoPill,
   fechaCortaTexto, guardarDocumento, identificacionDiseno, marcarMenu, montarListado, mostrarCargando,
   mostrarErroresValidacion, obtenerClientes, obtenerProyectos, obtenerUsuarios,
   opcionesProyectosDeCliente, PERFIL, puede, recargarSelect, renderPanelVersiones, renderSeccionEvidencias,
   renderSeccionSubrecurso */
/* exported vistaEquipoForm, vistaEquipos, vistaReporteServicioForm, vistaReportesServicio */
// Soporte técnico: reportes de servicio (con parámetros medidos) y equipos instalados.

// Parámetros de funcionamiento impresos en el formato FO-ST-005 (reporte de
// servicio técnico): se ofrecen para cargarlos de una vez en un reporte nuevo.
const PARAMETROS_FORMATO_FO_ST_005 = [
  { parametro: "Presión manométrica", unidad: "PSI" },
  { parametro: "Flujo de oxígeno", unidad: "LPM" },
  { parametro: "Concentración de oxígeno", unidad: "%" },
  { parametro: "Voltaje", unidad: "V" },
  { parametro: "Consumo de corriente", unidad: "A" },
  { parametro: "Horómetro", unidad: "Hrs" },
  { parametro: "Concentración de oxígeno disuelto", unidad: "%" },
];

// Sección "Parámetros de funcionamiento" del reporte: lo que se midió frente
// a lo esperado. Usa la misma tabla editable que las secciones del expediente.
function renderSeccionParametrosReporte(reporteId) {
  const rutaBase = `/reportes-servicio-tecnico/${reporteId}`;
  return renderSeccionSubrecurso(
    reporteId,
    {
      titulo: "Parámetros de funcionamiento",
      ayuda: "Lo que se midió en el servicio frente al valor esperado (formato FO-ST-005).",
      ruta: "parametros-medidos",
      rutaBase,
      clave: "parametros",
      nombreSingular: "parámetro",
      campos: [
        { nombre: "parametro", etiqueta: "Parámetro", requerido: true },
        { nombre: "unidad", etiqueta: "Unidad" },
        { nombre: "valor_medido", etiqueta: "Valor medido" },
        { nombre: "valor_esperado", etiqueta: "Valor esperado" },
      ],
      accionVacia: (recargar) => {
        const caja = document.createElement("div");
        caja.className = "accion-vacia";
        const aviso = document.createElement("div");
        const cargarFormato = boton(
          "Cargar parámetros del formato (FO-ST-005)",
          async () => {
            cargarFormato.disabled = true;
            aviso.replaceChildren();
            try {
              for (const p of PARAMETROS_FORMATO_FO_ST_005) {
                const r = await api("POST", `${rutaBase}/parametros-medidos`, p);
                if (r.status !== 201) throw new Error(r.cuerpo?.error || "No se pudieron cargar.");
              }
            } catch (error) {
              if (error.message !== "sesion-expirada") aviso.append(alerta("error", error.message));
            } finally {
              cargarFormato.disabled = false;
              recargar();
            }
          },
          true
        );
        caja.append(cargarFormato, aviso);
        return caja;
      },
    },
    true
  );
}

const TIPOS_SERVICIO = [
  { valor: "instalacion", texto: "Instalación" },
  { valor: "inspeccion", texto: "Inspección" },
  { valor: "asistencia", texto: "Asistencia" },
  { valor: "mantenimiento_preventivo", texto: "Mantenimiento preventivo" },
  { valor: "mantenimiento_correctivo", texto: "Mantenimiento correctivo" },
  { valor: "garantia", texto: "Garantía" },
  { valor: "validacion", texto: "Validación" },
];

function textoTipoServicio(valor) {
  const encontrado = TIPOS_SERVICIO.find((t) => t.valor === valor);
  return encontrado ? encontrado.texto : valor;
}

function tipoPillTipoServicio(valor) {
  if (valor === "mantenimiento_correctivo" || valor === "garantia") return "warn";
  if (valor === "instalacion" || valor === "mantenimiento_preventivo") return "good";
  return "info";
}

// El equipo va primero: al escribir su serial se completan solos el cliente y
// el proyecto (el del equipo, que puede cambiarse por otro del mismo cliente,
// p. ej. un contrato de mantenimiento). Todo reporte queda en un proyecto.
// usuarios: activos, para elegir el técnico (por defecto, quien crea el reporte).
const CAMPOS_REPORTE = (clientes, proyectos, usuarios) => [
  { nombre: "equipo_numero_serie", etiqueta: "Número de serie del equipo", requerido: true },
  {
    nombre: "cliente_id",
    etiqueta: "Cliente",
    tipo: "select",
    requerido: true,
    opciones: clientes.map((c) => ({ valor: String(c.id), texto: c.nombre_razon_social })),
  },
  {
    nombre: "proyecto_id",
    etiqueta: "Proyecto",
    tipo: "select",
    requerido: true,
    opciones: opcionesProyectosDeCliente(proyectos, null),
  },
  {
    nombre: "tipo_servicio",
    etiqueta: "Tipo de servicio",
    tipo: "select",
    requerido: true,
    opciones: TIPOS_SERVICIO,
  },
  {
    nombre: "en_garantia",
    etiqueta: "¿En garantía?",
    tipo: "select",
    opciones: [
      { valor: "no", texto: "No" },
      { valor: "si", texto: "Sí" },
    ],
  },
  {
    nombre: "tecnico_responsable_id",
    etiqueta: "Técnico responsable",
    tipo: "select",
    requerido: true,
    opciones: usuarios.map((u) => ({ valor: String(u.id), texto: u.nombre })),
  },
  { nombre: "fecha_servicio", etiqueta: "Fecha de servicio", tipo: "date" },
  { nombre: "hora_inicio", etiqueta: "Hora de inicio", tipo: "time" },
  { nombre: "hora_fin", etiqueta: "Hora de fin", tipo: "time" },
  { nombre: "motivo", etiqueta: "Motivo" },
  { nombre: "hallazgos", etiqueta: "Hallazgos" },
  { nombre: "recomendaciones", etiqueta: "Recomendaciones" },
];

async function vistaReportesServicio() {
  marcarMenu("reportes-servicio");
  const nuevo = boton("Nuevo reporte", () => (window.location.hash = "#/reportes-servicio/nuevo"));
  contenido.replaceChildren(encabezado("Reportes de servicio técnico", [nuevo]));
  await montarListado({
    clave: "reportes-servicio",
    api: "/reportes-servicio-tecnico",
    campo: "reportes",
    titulo: "reportes de servicio",
    buscar: "Buscar por número, serial, cliente o proyecto",
    vacio: "Aún no hay reportes de servicio registrados.",
    pintar: tablaReportesServicio,
  });
}

function tablaReportesServicio(reportes) {
  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  const tabla = document.createElement("table");
  const thead = document.createElement("thead");
  const filaCabecera = document.createElement("tr");
  ["Número", "Equipo (N° serie)", "Cliente", "Proyecto", "Tipo de servicio", "Fecha", ""].forEach(
    (texto) => {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = texto;
      filaCabecera.append(th);
    }
  );
  thead.append(filaCabecera);

  const tbody = document.createElement("tbody");
  reportes.forEach((r) => {
    const fila = document.createElement("tr");
    fila.append(celda(r.numero_reporte));
    fila.append(celda(r.equipo_numero_serie));
    fila.append(celda(r.cliente_nombre || "—"));
    fila.append(celda(r.proyecto_codigo || "—"));
    fila.append(
      celda(estadoPill(textoTipoServicio(r.tipo_servicio), tipoPillTipoServicio(r.tipo_servicio)))
    );
    fila.append(celda(r.fecha_servicio ? r.fecha_servicio.substring(0, 10) : "—"));
    const accion = document.createElement("td");
    const editar = boton(
      "Editar",
      () => (window.location.hash = `#/reportes-servicio/${r.id}`),
      true
    );
    editar.setAttribute("aria-label", `Editar reporte de ${r.equipo_numero_serie}`);
    accion.append(editar);
    fila.append(accion);
    tbody.append(fila);
  });

  tabla.append(thead, tbody);
  tarjeta.append(tabla);
  return tarjeta;
}

// opciones.modoVersion: corrige el reporte como nueva versión (no se elimina).
async function vistaReporteServicioForm(id, opciones = {}) {
  const modoVersion = Boolean(id && opciones.modoVersion);
  marcarMenu("reportes-servicio");
  mostrarCargando();

  let reporte = null;
  let causasFalla = [];
  if (id) {
    const r = await api("GET", `/reportes-servicio-tecnico/${id}`);
    if (r.status !== 200) {
      contenido.replaceChildren(
        encabezado("Reporte de servicio"),
        alerta("error", "No se encontró el reporte.")
      );
      return;
    }
    reporte = r.cuerpo.reporte;
    causasFalla = r.cuerpo.catalogos?.causas_falla || [];
  }
  // proyectos activos y, al editar, el del reporte aunque ya esté cerrado
  const [clientes, proyectos, usuarios] = await Promise.all([
    obtenerClientes(),
    obtenerProyectos(reporte?.proyecto_id),
    obtenerUsuarios(),
  ]);
  if (!reporte && clientes.length === 0) {
    contenido.replaceChildren(
      encabezado("Nuevo reporte"),
      alerta("error", "Primero crea al menos un cliente.")
    );
    return;
  }

  // un reporte antiguo puede tener un técnico que ya no está activo
  const tecnicos = [...usuarios];
  if (reporte && !tecnicos.some((u) => u.id === reporte.tecnico_responsable_id)) {
    tecnicos.push({ id: reporte.tecnico_responsable_id, nombre: "Usuario inactivo" });
  }
  const campos = CAMPOS_REPORTE(clientes, proyectos, tecnicos);

  contenido.replaceChildren();
  const volver = modoVersion
    ? boton(
        "Cancelar nueva versión",
        () => (window.location.hash = `#/reportes-servicio/${id}`),
        true
      )
    : boton("Volver a reportes", () => (window.location.hash = "#/reportes-servicio"), true);
  const tituloReporte = !id
    ? "Nuevo reporte de servicio"
    : `${modoVersion ? "Nueva versión del reporte" : "Reporte de servicio"} ${reporte.numero_reporte}${reporte.version > 1 ? ` · v${reporte.version}` : ""}`;
  contenido.append(encabezado(tituloReporte, [volver]));

  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  const mensaje = document.createElement("div");
  const form = document.createElement("form");
  form.noValidate = true;
  const grid = document.createElement("div");
  grid.className = "formulario-grid";

  campos.forEach((config) => {
    let valor = "";
    if (config.nombre === "tecnico_responsable_id") {
      valor = String(reporte ? reporte.tecnico_responsable_id : PERFIL.id || "");
    } else if (reporte) {
      if (config.nombre === "en_garantia") valor = reporte.en_garantia ? "si" : "no";
      else if (config.nombre === "proyecto_id")
        valor = reporte.proyecto_id ? String(reporte.proyecto_id) : "";
      else if (config.nombre === "fecha_servicio")
        valor = reporte.fecha_servicio ? reporte.fecha_servicio.substring(0, 10) : "";
      else valor = reporte[config.nombre] || "";
    }
    grid.append(construirCampo(config, valor));
  });

  const guardar = document.createElement("button");
  guardar.type = "submit";
  guardar.className = "boton boton-pequeno";
  guardar.textContent = modoVersion
    ? `Guardar como versión ${(reporte.version || 1) + 1}`
    : id
      ? "Guardar cambios"
      : "Crear reporte";

  const infoEquipo = document.createElement("p");
  infoEquipo.className = "subtitulo info-equipo";

  // Falla en campo (Fase 4; desde la 7b, evaluada): con el reporte guardado, el Jefe de Soporte
  // o el de I+D+i evalúan la causa. Solo la causa "Diseño" crea un cambio propuesto en el
  // expediente del modelo, ligado al reporte.
  const { bloque: bloqueFalla, mostrarFalla } =
    id && !modoVersion
      ? bloqueEvaluacionFalla(reporte, causasFalla, () => vistaReporteServicioForm(id))
      : { bloque: null, mostrarFalla: () => {} };

  if (modoVersion) form.append(bloqueModoVersion(reporte.version || 1));
  form.append(grid, infoEquipo, guardar);
  if (!id) form.append(botonCancelar("#/reportes-servicio"));
  tarjeta.append(mensaje, form);
  contenido.append(tarjeta);

  enlazarClienteConProyectos(form, proyectos);
  const inputSerie = form.elements.equipo_numero_serie;
  // Busca el equipo por su serial y completa cliente y proyecto.
  async function completarDesdeEquipo({ conservarProyecto = false } = {}) {
    const serie = inputSerie.value.trim();
    infoEquipo.replaceChildren();
    mostrarFalla(null);
    if (!serie) return;
    const r = await api("GET", `/equipos?numero_serie=${encodeURIComponent(serie)}`);
    const equipo = r.status === 200 ? r.cuerpo.equipos[0] : null;
    mostrarFalla(equipo);
    if (!equipo) {
      infoEquipo.append(
        "No hay un equipo registrado con ese número de serie. Si es anterior al ERP, ",
        Object.assign(document.createElement("a"), {
          href: "#/equipos/nuevo",
          textContent: "regístralo en Equipos",
          className: "enlace-documento",
        }),
        "."
      );
      return;
    }
    const selectCliente = form.elements.cliente_id;
    const selectProyecto = form.elements.proyecto_id;
    const proyectoActual = selectProyecto.value;
    selectCliente.value = String(equipo.cliente_id);
    const opciones = opcionesProyectosDeCliente(proyectos, equipo.cliente_id);
    // El proyecto del equipo solo se propone si sigue activo; si no vino en la
    // lista (más de 100), se agrega.
    if (equipo.proyecto_activo && !opciones.some((o) => o.valor === String(equipo.proyecto_id))) {
      opciones.push({
        valor: String(equipo.proyecto_id),
        texto: `${equipo.proyecto_codigo} · ${equipo.proyecto_nombre}`,
      });
    }
    const mismoCliente = opciones.some((o) => o.valor && o.valor === proyectoActual);
    const sugerido = equipo.proyecto_activo ? String(equipo.proyecto_id) : "";
    recargarSelect(
      selectProyecto,
      opciones,
      conservarProyecto && mismoCliente ? proyectoActual : sugerido
    );
    const origen = equipo.origen === "historico" ? " (equipo histórico)" : "";
    infoEquipo.textContent = equipo.proyecto_activo
      ? `${equipo.descripcion} · ${equipo.cliente} · equipo del proyecto ${equipo.proyecto_codigo}${origen}` +
        ". Puedes elegir otro proyecto del mismo cliente, p. ej. un contrato de mantenimiento."
      : `${equipo.descripcion} · ${equipo.cliente}${origen}. El proyecto del equipo (${equipo.proyecto_codigo}) ` +
        "está cerrado o cancelado: elige un proyecto activo del cliente, p. ej. un contrato de mantenimiento.";
  }
  inputSerie.addEventListener("change", () => completarDesdeEquipo());
  const seriePrevia = sessionStorage.getItem("reporte_equipo_serie");
  if (!id && seriePrevia) {
    sessionStorage.removeItem("reporte_equipo_serie");
    inputSerie.value = seriePrevia;
    completarDesdeEquipo();
  } else if (id) {
    completarDesdeEquipo({ conservarProyecto: true });
  }

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    mensaje.replaceChildren();
    const datos = {};
    campos.forEach((config) => {
      const valor = form.elements[config.nombre].value.trim();
      if (valor === "") return;
      if (config.nombre === "en_garantia") datos.en_garantia = valor === "si";
      else datos[config.nombre] = valor;
    });
    const faltantes = campos.filter((c) => c.requerido && !datos[c.nombre]);
    if (faltantes.length > 0) {
      mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
      return;
    }
    if (!id && !confirmarCreacion("este reporte de servicio")) return;

    guardar.disabled = true;
    try {
      const r = await guardarDocumento("reportes-servicio", {
        id,
        modoVersion,
        datos,
        form,
        mensaje,
      });
      if (!r) return;
      if (r.status === 200 || r.status === 201) {
        window.location.hash = modoVersion ? `#/reportes-servicio/${id}` : "#/reportes-servicio";
        return;
      }
      if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
        const mensajes = mostrarErroresValidacion(form, campos, r.cuerpo.detalles);
        mensaje.append(alerta("error", mensajes.join(" · ")));
      } else {
        mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar el reporte."));
      }
    } catch (error) {
      if (error.message !== "sesion-expirada") {
        mensaje.append(alerta("error", "No hay conexión con el servidor."));
      }
    } finally {
      guardar.disabled = false;
    }
  });

  if (id && !modoVersion) {
    tarjeta.append(bloqueFalla);
    tarjeta.append(await renderSeccionParametrosReporte(id));
    tarjeta.append(
      renderSeccionEvidencias("reportes_servicio_tecnico", id, "Evidencias del servicio")
    );
    tarjeta.append(await renderPanelVersiones("reportes-servicio", id));
  }
}

// "Evaluación de la falla" del reporte (Fase 7b): la causa y el análisis técnico, quién la hizo
// y, si la causa es el diseño, el cambio que creó en el expediente. Se corrige mientras no
// exista el cambio; con el cambio, se decide en el expediente. mostrarFalla(equipo) dice en
// qué expediente quedaría el cambio.
function bloqueEvaluacionFalla(reporte, causas, alEvaluar) {
  const bloque = document.createElement("div");
  bloque.className = "tarjeta-ancha";
  bloque.style.marginTop = "24px";
  bloque.dataset.destino = "evaluacion_falla";
  const h3 = document.createElement("h3");
  h3.style.margin = "0 0 8px";
  h3.style.fontSize = "1.125rem";
  h3.textContent = "Evaluación de la falla";
  bloque.append(h3);
  const { evaluacion, cambio_diseno: cambio } = reporte;
  const estado = document.createElement("p");
  estado.className = "subtitulo";
  if (evaluacion) {
    const cuando = evaluacion.evaluado_en
      ? fechaCortaTexto(String(evaluacion.evaluado_en).substring(0, 10))
      : "";
    estado.append(
      "Causa: ",
      Object.assign(document.createElement("b"), { textContent: evaluacion.texto }),
      `. Evaluada por ${evaluacion.evaluado_por_nombre || "—"}${cuando ? ` el ${cuando}` : ""}.`
    );
    const analisis = document.createElement("p");
    analisis.textContent = `Análisis técnico: ${evaluacion.analisis || "—"}`;
    bloque.append(estado, analisis);
  } else {
    estado.textContent = reporte.afecta_diseno
      ? "Llevada al diseño antes de la evaluación técnica: falta registrar la causa y el análisis."
      : "Sin evaluar. Con los hallazgos escritos, el Jefe de Soporte técnico o el de I+D+i registran la causa y el análisis.";
    bloque.append(estado);
  }
  if (cambio) {
    const aviso = document.createElement("p");
    aviso.className = "subtitulo";
    aviso.append(
      Object.assign(document.createElement("a"), {
        href: `#/expedientes-diseno/${cambio.expediente_id}?paso=cambios`,
        textContent: `Cambio de diseño N° ${cambio.numero} en ${cambio.codigo_expediente}`,
        className: "enlace-documento",
      }),
      ` · ${cambio.estado}. I+D lo decide en el expediente; la causa ya no deja de ser el diseño.`
    );
    bloque.append(aviso);
  }
  const pista = document.createElement("p");
  pista.className = "muted";
  const mostrarFalla = (equipo) => {
    pista.textContent = equipo?.codigo_expediente
      ? `Con la causa "Diseño" se crea un cambio propuesto en ${equipo.codigo_expediente}, una sola vez.`
      : 'La causa "Diseño" pide un equipo con expediente de diseño.';
  };
  if (!puede("evaluar_falla") || cambio) return { bloque, mostrarFalla };

  const mensaje = document.createElement("div");
  const form = document.createElement("form");
  form.noValidate = true;
  const grid = document.createElement("div");
  grid.className = "formulario-grid";
  const campos = [
    {
      nombre: "causa_falla",
      etiqueta: "Causa de la falla",
      tipo: "select",
      requerido: true,
      opciones: causas.map((c) => ({ valor: c.clave, texto: c.texto })),
    },
    { nombre: "analisis_falla", etiqueta: "Análisis técnico", requerido: true },
  ];
  grid.append(
    construirCampo(campos[0], evaluacion?.causa || ""),
    construirCampo(campos[1], evaluacion?.analisis || "")
  );
  const evaluar = document.createElement("button");
  evaluar.type = "submit";
  evaluar.className = "boton boton-pequeno";
  evaluar.textContent = evaluacion ? "Corregir evaluación" : "Evaluar falla";
  form.append(grid, pista, evaluar);
  bloque.append(mensaje, form);
  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    mensaje.replaceChildren();
    const datos = {
      causa_falla: form.elements.causa_falla.value,
      analisis_falla: form.elements.analisis_falla.value.trim(),
    };
    if (!datos.causa_falla || !datos.analisis_falla) {
      mensaje.append(alerta("error", "Elige la causa y escribe el análisis técnico."));
      return;
    }
    if (
      datos.causa_falla === "diseno" &&
      !window.confirm(
        "La causa es el diseño: se crea un cambio propuesto en el expediente del modelo. ¿Continuar?"
      )
    ) {
      return;
    }
    evaluar.disabled = true;
    try {
      const r = await api("POST", `/reportes-servicio-tecnico/${reporte.id}/evaluacion`, datos);
      if (r.status === 200) {
        await alEvaluar();
        return;
      }
      if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
        mensaje.append(
          alerta("error", mostrarErroresValidacion(form, campos, r.cuerpo.detalles).join(" · "))
        );
      } else {
        mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar la evaluación."));
      }
    } catch (error) {
      if (error.message !== "sesion-expirada") {
        mensaje.append(alerta("error", "No hay conexión con el servidor."));
      }
    } finally {
      evaluar.disabled = false;
    }
  });
  return { bloque, mostrarFalla };
}

/* ------------------------------------------------------------------
   Equipos instalados (Soporte técnico): trazabilidad de cada equipo,
   tenga o no expediente de diseño.
   ------------------------------------------------------------------ */
function pillOrigenEquipo(equipo) {
  return equipo.origen === "historico"
    ? estadoPill("Histórico", "mute")
    : estadoPill(`Expediente ${equipo.codigo_expediente || ""}`.trim(), "info");
}

async function vistaEquipos() {
  marcarMenu("equipos");
  const nuevo = boton(
    "Registrar equipo histórico",
    () => (window.location.hash = "#/equipos/nuevo")
  );
  const nota = document.createElement("p");
  nota.className = "subtitulo";
  nota.textContent =
    "Los equipos fabricados se registran en Equipos a fabricar de su proyecto, con su serial. Aquí se agregan los equipos anteriores al ERP, para poder hacerles reportes de servicio y seguir su historia.";
  contenido.replaceChildren(encabezado("Equipos instalados", [nuevo]), nota);
  await montarListado({
    clave: "equipos",
    api: "/equipos",
    campo: "equipos",
    titulo: "equipos",
    buscar: "Buscar por serial, equipo, marca, cliente o proyecto",
    vacio: "Aún no hay equipos registrados.",
    pintar: tablaEquipos,
  });
}

function tablaEquipos(equipos) {
  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  const tabla = document.createElement("table");
  const thead = document.createElement("thead");
  const filaCabecera = document.createElement("tr");
  [
    "Número de serie",
    "Equipo",
    "Cliente",
    "Proyecto",
    "Origen",
    "Reportes",
    "Último servicio",
    "",
  ].forEach((texto) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = texto;
    filaCabecera.append(th);
  });
  thead.append(filaCabecera);
  const tbody = document.createElement("tbody");
  equipos.forEach((q) => {
    const fila = document.createElement("tr");
    [
      q.numero_serie,
      q.descripcion,
      q.cliente,
      q.proyecto_codigo,
      pillOrigenEquipo(q),
      String(q.reportes),
      q.ultimo_servicio ? fechaCortaTexto(q.ultimo_servicio) : "—",
    ].forEach((valor) => fila.append(celda(valor)));
    const accion = document.createElement("td");
    const ver = boton("Ver", () => (window.location.hash = `#/equipos/${q.id}`), true);
    ver.setAttribute("aria-label", `Ver equipo ${q.numero_serie}`);
    accion.append(ver);
    fila.append(accion);
    tbody.append(fila);
  });
  tabla.append(thead, tbody);
  tarjeta.append(tabla);
  return tarjeta;
}

// Pruebas FAT del equipo fabricado (Fase 3a), de la más reciente a la más antigua: cuenta
// la primera. Se registran en Equipos a fabricar del proyecto.
function renderHistorialFatEquipo(equipo) {
  const bloque = document.createElement("div");
  bloque.className = "docs-proyecto";
  const cabecera = document.createElement("div");
  cabecera.className = "docs-cabecera";
  const titulo = document.createElement("h3");
  titulo.textContent = "Pruebas FAT";
  const ir = boton(
    "Ir a Equipos a fabricar",
    () =>
      (window.location.hash = `#/proyectos/${equipo.proyecto_id}?pestana=datos&resaltar=modelos`),
    true
  );
  cabecera.append(titulo, ir);
  bloque.append(cabecera);
  const fats = equipo.historial_fat || [];
  if (fats.length === 0) {
    const p = document.createElement("p");
    p.className = "subtitulo";
    p.textContent = "Este equipo aún no tiene prueba FAT.";
    bloque.append(p);
    return bloque;
  }
  const tabla = document.createElement("table");
  const thead = document.createElement("thead");
  const filaCabecera = document.createElement("tr");
  ["Fecha", "Resultado", "Responsable", "Observaciones"].forEach((texto) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = texto;
    filaCabecera.append(th);
  });
  thead.append(filaCabecera);
  const tbody = document.createElement("tbody");
  fats.forEach((f, i) => {
    const fila = document.createElement("tr");
    const resultado =
      f.resultado === "conforme"
        ? estadoPill("Conforme", "good")
        : estadoPill("No conforme", "crit");
    fila.append(
      celda(`${fechaCortaTexto(f.fecha)}${i === 0 ? " (la que cuenta)" : ""}`),
      celda(resultado),
      celda(f.responsable || "—"),
      celda(f.observaciones || "—")
    );
    tbody.append(fila);
  });
  tabla.append(thead, tbody);
  bloque.append(tabla);
  return bloque;
}

// Fabricación del equipo (Fase 8a-2, ISO 13485 7.5.1): las tareas ligadas a este serial, con
// quién trabajó, cuánto tiempo, sus fechas y sus evidencias (las fotos del operario).
const ESTADOS_TAREA_FABRICACION = {
  pendiente: ["Pendiente", "mute"],
  en_curso: ["En curso", "info"],
  por_aprobar: ["Por aprobar", "warn"],
  completada: ["Completada", "good"],
};

function textoHorasFabricacion(minutos) {
  const total = Math.max(0, Math.round(Number(minutos) || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}

function renderFabricacionEquipo(equipo) {
  const bloque = document.createElement("div");
  bloque.className = "docs-proyecto";
  bloque.dataset.destino = "fabricacion";
  const titulo = document.createElement("h3");
  titulo.textContent = "Fabricación";
  bloque.append(titulo);
  const tareas = equipo.fabricacion || [];
  if (tareas.length === 0) {
    const p = document.createElement("p");
    p.className = "subtitulo";
    p.textContent =
      'Ninguna tarea de producción está ligada a este equipo. Se liga en la actividad del proyecto ("Para el operario" › Equipo).';
    bloque.append(p);
    return bloque;
  }
  const tabla = document.createElement("table");
  const thead = document.createElement("thead");
  const filaCabecera = document.createElement("tr");
  ["Tarea", "Estado", "Quién trabajó", "Tiempo", "Fechas", "Evidencias"].forEach((texto) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = texto;
    filaCabecera.append(th);
  });
  thead.append(filaCabecera);
  const tbody = document.createElement("tbody");
  tareas.forEach((t) => {
    const fila = document.createElement("tr");
    const enlace = document.createElement("a");
    enlace.href = `#/proyectos/${t.proyecto_id}/actividades/${t.id}`;
    enlace.textContent = `${t.codigo_pry} · ${t.descripcion}`;
    const [texto, tipo] = ESTADOS_TAREA_FABRICACION[t.estado] || [t.estado, "mute"];
    const quienes = t.trabajaron.length ? t.trabajaron.join(", ") : t.responsable_nombre || "—";
    const tiempo = `${textoHorasFabricacion(t.minutos_trabajados)}${
      t.tiempo_estimado_min ? ` de ${textoHorasFabricacion(t.tiempo_estimado_min)}` : ""
    }`;
    const fechas =
      t.fecha_inicio || t.fecha_fin
        ? `${t.fecha_inicio ? fechaCortaTexto(t.fecha_inicio) : "—"} → ${t.fecha_fin ? fechaCortaTexto(t.fecha_fin) : "—"}`
        : "—";
    let evidencias = "0";
    if (t.evidencias) {
      evidencias = document.createElement("a");
      evidencias.href = `#/proyectos/${t.proyecto_id}/actividades/${t.id}?evidencias=1`;
      evidencias.textContent = `Ver ${t.evidencias}`;
    }
    // celda() solo pinta texto o una marca: los enlaces van en su propia celda.
    const celdaEnlace = (nodo) => {
      const td = document.createElement("td");
      td.append(nodo);
      return td;
    };
    fila.append(
      celdaEnlace(enlace),
      celda(estadoPill(texto, tipo)),
      celda(quienes),
      celda(tiempo),
      celda(fechas),
      celdaEnlace(evidencias)
    );
    tbody.append(fila);
  });
  tabla.append(thead, tbody);
  bloque.append(tabla);
  return bloque;
}

function renderHistorialServicioEquipo(equipo) {
  const bloque = document.createElement("div");
  bloque.className = "docs-proyecto";
  const cabecera = document.createElement("div");
  cabecera.className = "docs-cabecera";
  const titulo = document.createElement("h3");
  titulo.textContent = "Historial de servicio";
  const nuevo = boton("Nuevo reporte para este equipo", () => {
    sessionStorage.setItem("reporte_equipo_serie", equipo.numero_serie);
    window.location.hash = "#/reportes-servicio/nuevo";
  });
  cabecera.append(titulo, nuevo);
  bloque.append(cabecera);

  if (equipo.historial_reportes.length === 0) {
    const p = document.createElement("p");
    p.className = "subtitulo";
    p.textContent = "Este equipo aún no tiene reportes de servicio.";
    bloque.append(p);
    return bloque;
  }
  const tabla = document.createElement("table");
  const thead = document.createElement("thead");
  const filaCabecera = document.createElement("tr");
  ["Reporte", "Tipo", "Fecha", "Proyecto", "Técnico", "Garantía"].forEach((texto) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = texto;
    filaCabecera.append(th);
  });
  thead.append(filaCabecera);
  const tbody = document.createElement("tbody");
  equipo.historial_reportes.forEach((r) => {
    const fila = document.createElement("tr");
    const tdReporte = document.createElement("td");
    tdReporte.append(
      Object.assign(document.createElement("a"), {
        href: `#/reportes-servicio/${r.id}`,
        textContent: r.numero_reporte,
        className: "enlace-documento",
      })
    );
    fila.append(
      tdReporte,
      celda(estadoPill(textoTipoServicio(r.tipo_servicio), tipoPillTipoServicio(r.tipo_servicio))),
      celda(fechaCortaTexto(r.fecha_servicio || r.creado)),
      celda(r.proyecto_codigo),
      celda(r.tecnico || "—"),
      celda(r.en_garantia ? "Sí" : "No")
    );
    tbody.append(fila);
  });
  tabla.append(thead, tbody);
  bloque.append(tabla);
  return bloque;
}

async function vistaEquipoForm(id) {
  marcarMenu("equipos");
  mostrarCargando();
  let equipo = null;
  if (id) {
    const r = await api("GET", `/equipos/${id}`);
    if (r.status !== 200) {
      contenido.replaceChildren(encabezado("Equipo"), alerta("error", "No se encontró el equipo."));
      return;
    }
    equipo = r.cuerpo.equipo;
  }
  // proyectos activos y, al editar, el del equipo aunque ya esté cerrado
  const [clientes, proyectos] = await Promise.all([
    obtenerClientes(),
    obtenerProyectos(equipo?.proyecto_id),
  ]);

  contenido.replaceChildren();
  const volver = boton("Volver a equipos", () => (window.location.hash = "#/equipos"), true);
  contenido.append(
    encabezado(equipo ? `Equipo ${equipo.numero_serie}` : "Registrar equipo histórico", [volver])
  );
  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  contenido.append(tarjeta);

  // Un equipo fabricado (de un modelo del proyecto, Fase 3a): cliente, proyecto, equipo y
  // modelo salen del proyecto y del expediente; aquí se corrigen el serial, la marca y las
  // fechas, y se ve su prueba FAT.
  const fabricado = Boolean(equipo && equipo.origen === "expediente");
  if (fabricado) {
    const ficha = document.createElement("div");
    ficha.className = "formulario-grid";
    [
      { nombre: "e_desc", etiqueta: "Equipo", valor: equipo.descripcion },
      // Fase 7b: código · modelo · Rev. N del diseño con el que se fabricó.
      { nombre: "e_modelo", etiqueta: "Diseño", valor: identificacionDiseno(equipo) },
      { nombre: "e_cliente", etiqueta: "Cliente", valor: equipo.cliente },
      {
        nombre: "e_proyecto",
        etiqueta: "Proyecto",
        valor: `${equipo.proyecto_codigo} · ${equipo.proyecto_nombre}`,
      },
      // Fase 3b: versión del diseño con la que se fabricó (y la vigente, si ya subió).
      {
        nombre: "e_version",
        etiqueta: "Versión del diseño",
        valor: !equipo.version_diseno
          ? "—"
          : equipo.version_diseno < equipo.version_vigente
            ? `v${equipo.version_diseno} (anterior; vigente v${equipo.version_vigente})`
            : `v${equipo.version_diseno}`,
      },
    ].forEach((c) => ficha.append(construirCampo({ ...c, tipo: "estatico" }, c.valor)));
    const nota = document.createElement("p");
    nota.className = "subtitulo";
    nota.append(
      "Equipo fabricado del modelo del expediente ",
      Object.assign(document.createElement("a"), {
        href: `#/expedientes-diseno/${equipo.expediente_id}`,
        textContent: equipo.codigo_expediente,
        className: "enlace-documento",
      }),
      "."
    );
    tarjeta.append(ficha, nota);
  }

  const campos = fabricado
    ? [
        { nombre: "numero_serie", etiqueta: "Número de serie", requerido: true },
        { nombre: "marca", etiqueta: "Marca" },
        { nombre: "fecha_fabricacion", etiqueta: "Fecha de fabricación", tipo: "date" },
        { nombre: "fecha_instalacion", etiqueta: "Fecha de instalación", tipo: "date" },
      ]
    : [
        { nombre: "numero_serie", etiqueta: "Número de serie", requerido: true },
        { nombre: "descripcion", etiqueta: "Equipo (descripción)", requerido: true },
        {
          nombre: "cliente_id",
          etiqueta: "Cliente",
          tipo: "select",
          requerido: true,
          opciones: [
            { valor: "", texto: "— Elige el cliente —" },
            ...clientes.map((c) => ({ valor: String(c.id), texto: c.nombre_razon_social })),
          ],
        },
        {
          nombre: "proyecto_id",
          etiqueta: "Proyecto",
          tipo: "select",
          requerido: true,
          opciones: opcionesProyectosDeCliente(proyectos, null),
        },
        { nombre: "marca", etiqueta: "Marca" },
        { nombre: "modelo", etiqueta: "Modelo" },
        { nombre: "fecha_instalacion", etiqueta: "Fecha de instalación", tipo: "date" },
      ];

  const mensaje = document.createElement("div");
  const form = document.createElement("form");
  form.noValidate = true;
  const grid = document.createElement("div");
  grid.className = "formulario-grid";
  campos.forEach((config) => {
    let valor = "";
    if (equipo) {
      valor =
        equipo[config.nombre] === null || equipo[config.nombre] === undefined
          ? ""
          : String(equipo[config.nombre]);
    }
    grid.append(construirCampo(config, valor));
  });
  const ayuda = document.createElement("p");
  ayuda.className = "subtitulo";
  ayuda.textContent = fabricado
    ? "El serial no cambia si el equipo ya tiene reportes de servicio."
    : "El proyecto es aquel en el que se vendió o instaló el equipo. Si es anterior al ERP, usa el proyecto con el que se le da soporte a ese cliente.";
  const guardar = document.createElement("button");
  guardar.type = "submit";
  guardar.className = "boton boton-pequeno";
  guardar.textContent = equipo ? "Guardar cambios" : "Registrar equipo";
  form.append(grid, ayuda, guardar);
  if (!equipo) form.append(botonCancelar("#/equipos"));
  tarjeta.append(mensaje, form);
  enlazarClienteConProyectos(form, proyectos);
  if (equipo) tarjeta.append(renderFabricacionEquipo(equipo));
  if (fabricado) tarjeta.append(renderHistorialFatEquipo(equipo));
  if (equipo) tarjeta.append(renderHistorialServicioEquipo(equipo));

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    mensaje.replaceChildren();
    const datos = {};
    campos.forEach((config) => {
      const valor = form.elements[config.nombre].value.trim();
      if (valor !== "") datos[config.nombre] = valor;
    });
    if (campos.some((c) => c.requerido && !datos[c.nombre])) {
      mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
      return;
    }
    if (!equipo && !confirmarCreacion("este equipo")) return;
    guardar.disabled = true;
    try {
      const r = equipo
        ? await api("PUT", `/equipos/${equipo.id}`, datos)
        : await api("POST", "/equipos", datos);
      if (r.status === 200 || r.status === 201) {
        window.location.hash = `#/equipos/${r.cuerpo.equipo.id}`;
        if (equipo) vistaEquipoForm(equipo.id);
        return;
      }
      if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
        mensaje.append(
          alerta("error", mostrarErroresValidacion(form, campos, r.cuerpo.detalles).join(" · "))
        );
      } else {
        mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar el equipo."));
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
