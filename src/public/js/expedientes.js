/* global
   alerta, api, boton, botonCancelar, confirmarCreacion, construirCampo, contenido, encabezado,
   formularioSucio:writable, marcaProyectoInactivo, marcarMenu, montarListado, mostrarCargando,
   mostrarErroresValidacion, normalizarOpciones, notaSinPermisoEstado, obtenerProyectos,
   obtenerUsuarios, opcionesSegunPermiso, pill, puede */
/* exported
   bloqueEstadoExpediente, formularioExpediente, identificacionDiseno, renderSeccionSubrecurso,
   subrecursosExpediente, textoEstadoExpediente, tipoPillExpediente, vistaExpedienteForm,
   vistaExpedientes */
// Expedientes de diseño: lista, formulario y sus secciones (requisitos, salidas, verificaciones…
// con renderSeccionSubrecurso).

const ESTADOS_EXPEDIENTE = [
  { valor: "pendiente", texto: "Pendiente" },
  { valor: "aprobado", texto: "Aprobado" },
  { valor: "aprobado_con_restricciones", texto: "Aprobado con restricciones" },
  { valor: "rechazado", texto: "Rechazado" },
];

function textoEstadoExpediente(valor) {
  const encontrado = ESTADOS_EXPEDIENTE.find((e) => e.valor === valor);
  return encontrado ? encontrado.texto : valor;
}

// Fase 7b (FO-ID-001, Identificación): "código · modelo · Rev. N", sin lo que falte. Misma
// regla que identificacionDiseno de src/dominio/trazabilidadDiseno.js. Sirve para el
// expediente, la línea de la BOM ({ codigo_diseno, modelo, version_diseno }) o la línea de
// requisición (con el prefijo "bom_").
function identificacionDiseno(x = {}, prefijo = "") {
  const version = x[`${prefijo}version_diseno`] ?? x.version_vigente;
  return [x[`${prefijo}codigo_diseno`], x[`${prefijo}modelo`], version ? `Rev. ${version}` : null]
    .filter((v) => v !== null && v !== undefined && String(v).trim() !== "")
    .map((v) => String(v).trim())
    .join(" · ");
}

function tipoPillExpediente(valor) {
  if (valor === "aprobado") return "good";
  if (valor === "rechazado") return "crit";
  if (valor === "aprobado_con_restricciones") return "warn";
  return "mute";
}

async function vistaExpedientes() {
  marcarMenu("expedientes-diseno");
  const nuevo = boton("Nuevo expediente", () => (window.location.hash = "#/expedientes-diseno/nuevo"));
  contenido.replaceChildren(encabezado("Expedientes de diseño", [nuevo]));
  await montarListado({
    clave: "expedientes-diseno",
    api: "/expedientes-diseno",
    campo: "expedientes",
    titulo: "expedientes de diseño",
    buscar: "Buscar por código, producto, modelo, proyecto o cliente",
    estados: ESTADOS_EXPEDIENTE,
    filtro: { parametro: "faltantes", texto: "Con datos por completar" },
    vacio: "Aún no hay expedientes de diseño registrados.",
    // filas que se expanden y se editan ahí mismo (expedientesLista.js)
    pintar: window.filasExpedientes,
    puedeRecargar: window.puedeDescartarExpediente,
  });
}

// Formulario del encabezado (nuevo, ficha y fila expandida de la lista).
// Devuelve [mensaje, form]; alGuardar() se llama cuando el servidor lo guardó.
function formularioExpediente({ expediente = null, proyectos = [], usuarios, catalogos = null, alGuardar }) {
  const id = expediente?.id;
  const editable = !id || expediente.estado_liberacion === "pendiente";
  // Lo último guardado: el panel de la lista no rehace el formulario al guardar.
  const guardado = { ...expediente };
  const opcionesProyectos = proyectos.map((p) => ({
    valor: String(p.id),
    texto: p.nombre_proyecto + marcaProyectoInactivo(p),
  }));
  const opcionesUsuarios = usuarios.map((u) => ({ valor: String(u.id), texto: u.nombre }));
  const mensaje = document.createElement("div");
  const form = document.createElement("form");
  form.noValidate = true;
  const grid = document.createElement("div");
  grid.className = "formulario-grid";

  // El expediente es del modelo (Fase 3a): el modelo es obligatorio y no se repite; los
  // seriales van en "Equipos a fabricar" de cada proyecto.
  // Capacidad nominal y tecnología (FO-ID-001, Fase 3b) son opcionales; la tecnología trae
  // sugerencias del listado maestro de seriales. El código del diseño (Fase 7b) no se repite,
  // no se vacía y hace falta para liberar.
  const camposBase = [
    { nombre: "producto_nombre", etiqueta: "Nombre del producto", requerido: true },
    { nombre: "modelo", etiqueta: "Modelo", requerido: !id },
    { nombre: "codigo_diseno", etiqueta: "Código del diseño" },
    { nombre: "capacidad_nominal", etiqueta: "Capacidad nominal", opcional: true },
    { nombre: "tecnologia", etiqueta: "Tecnología", opcional: true, sugerencias: "tecnologias" },
  ];
  // La versión sube con cada cambio aprobado; las restricciones se escriben al liberar.
  const camposVersion = id
    ? [
        { nombre: "version", etiqueta: "Versión del diseño", tipo: "estatico" },
        ...(expediente.restricciones_liberacion
          ? [{ nombre: "restricciones", etiqueta: "Restricciones de la liberación", tipo: "estatico" }]
          : []),
      ]
    : [];

  const camposCabecera = id
    ? [
        { nombre: "proyecto", etiqueta: "Diseñado en el proyecto", tipo: "estatico" },
        ...camposBase,
        editable
          ? { nombre: "responsable_diseno_id", etiqueta: "Responsable de diseño", tipo: "select", requerido: true, opciones: opcionesUsuarios }
          : { nombre: "responsable", etiqueta: "Responsable de diseño", tipo: "estatico" },
        ...camposVersion,
      ]
    : [
        { nombre: "proyecto_id", etiqueta: "Proyecto", tipo: "select", requerido: true, opciones: opcionesProyectos },
        ...camposBase,
        { nombre: "responsable_diseno_id", etiqueta: "Responsable de diseño", tipo: "select", requerido: true, opciones: opcionesUsuarios },
      ];

  camposCabecera.forEach((config) => {
    let valor = "";
    if (expediente) {
      if (config.nombre === "proyecto") {
        valor = expediente.proyecto_nombre || "—";
      } else if (config.nombre === "responsable") {
        valor = expediente.responsable_nombre || "—";
      } else if (config.nombre === "version") {
        valor = `v${expediente.version_diseno || 1}`;
      } else if (config.nombre === "restricciones") {
        valor = expediente.restricciones_liberacion;
      } else if (config.nombre === "responsable_diseno_id") {
        valor = String(expediente.responsable_diseno_id);
      } else if (config.tipo !== "estatico") {
        valor = expediente[config.nombre] || "";
      }
    }
    const campo = construirCampo(config, valor);
    const listas = catalogos || expediente?.catalogos;
    if (config.sugerencias && listas?.[config.sugerencias]) {
      campo.append(listaSugerencias(campo.querySelector("input"), listas[config.sugerencias]));
    }
    grid.append(campo);
  });

  // Fase 7b: un expediente liberado sin código del diseño (anterior a la 7b) lo recibe una vez.
  const ponerCodigo =
    id && !editable && !expediente.codigo_diseno && expediente.estado_liberacion !== "rechazado";
  if (!editable || !id) {
    const aviso = document.createElement("p");
    aviso.className = "subtitulo";
    aviso.textContent = id
      ? `Solo se puede editar un expediente en estado pendiente.${ponerCodigo ? " Le falta el código del diseño: se le puede poner una vez." : ""}`
      : "Un expediente por modelo: si el modelo ya tiene expediente, agrégalo al proyecto en Equipos a fabricar. Para aprobarlo hará falta el control de diseño completo, con su código.";
    grid.append(aviso);
  }
  if (ponerCodigo) {
    const guardarCodigo = boton("Guardar el código del diseño", async () => {
      mensaje.replaceChildren();
      const valor = form.elements.codigo_diseno.value.trim();
      if (!valor) {
        mensaje.append(alerta("error", "Escribe el código del diseño."));
        return;
      }
      guardarCodigo.disabled = true;
      try {
        const r = await api("PUT", `/expedientes-diseno/${id}`, { codigo_diseno: valor });
        if (r.status === 200) {
          await alGuardar();
          return;
        }
        mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar el código."));
      } catch (error) {
        if (error.message !== "sesion-expirada") {
          mensaje.append(alerta("error", "No hay conexión con el servidor."));
        }
      } finally {
        guardarCodigo.disabled = false;
      }
    });
    grid.append(guardarCodigo);
  }

  const guardar = document.createElement("button");
  guardar.type = "submit";
  guardar.className = "boton boton-pequeno";
  guardar.textContent = id ? "Guardar cambios" : "Crear expediente";

  form.append(grid);
  if (editable) form.append(guardar);
  if (!id) form.append(botonCancelar("#/expedientes-diseno"));

  if (editable) {
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const datos = {};
      camposCabecera
        .filter((c) => c.tipo !== "estatico")
        .forEach((config) => {
          const valor = form.elements[config.nombre].value.trim();
          // vaciar un dato que ya estaba se envía: el servidor decide si se puede
          if (valor !== "" || guardado[config.nombre]) datos[config.nombre] = valor;
        });
      const faltantes = camposCabecera.filter(
        (c) => c.tipo !== "estatico" && c.requerido && !datos[c.nombre]
      );
      if (faltantes.length > 0) {
        mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
        return;
      }
      // el servidor tampoco deja vaciar el modelo ya guardado (los opcionales sí se vacían)
      const vaciados = camposCabecera.filter((c) => !c.opcional && datos[c.nombre] === "");
      if (vaciados.length > 0) {
        const nombres = vaciados.map((c) => c.etiqueta).join(", ");
        mensaje.append(alerta("error", `No se puede dejar vacío un dato ya guardado: ${nombres}.`));
        return;
      }
      if (!id && !confirmarCreacion("este expediente")) return;

      guardar.disabled = true;
      try {
        const r = id
          ? await api("PUT", `/expedientes-diseno/${id}`, datos)
          : await api("POST", "/expedientes-diseno", datos);
        if (r.status === 200 || r.status === 201) {
          Object.assign(guardado, datos);
          await alGuardar();
          return;
        }
        if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
          const mensajes = mostrarErroresValidacion(form, camposCabecera, r.cuerpo.detalles);
          mensaje.append(alerta("error", mensajes.join(" · ")));
        } else if (r.status === 409 && r.cuerpo?.expediente) {
          // El modelo ya tiene expediente: se enlaza para agregarlo al proyecto.
          const aviso = alerta("error", r.cuerpo.error);
          const enlace = document.createElement("a");
          enlace.href = `#/expedientes-diseno/${r.cuerpo.expediente.id}`;
          enlace.textContent = ` Ver ${r.cuerpo.expediente.codigo_expediente}`;
          aviso.append(enlace);
          mensaje.append(aviso);
        } else {
          mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar el expediente."));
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

// Sugerencias para un campo de texto (datalist): [{ clave, texto }].
function listaSugerencias(input, opciones) {
  const lista = document.createElement("datalist");
  lista.id = `${input.id}__sugerencias`;
  opciones.forEach((o) => {
    const op = document.createElement("option");
    op.value = o.clave;
    op.label = o.texto;
    lista.append(op);
  });
  input.setAttribute("list", lista.id);
  return lista;
}

// Cambio de estado (paso de liberación); alCambiar() se llama cuando el
// servidor lo aceptó. Aprobar con restricciones exige escribirlas (Fase 3b).
function bloqueEstadoExpediente(expediente, { alCambiar }) {
  const bloque = document.createElement("div");
  const subtitulo = document.createElement("p");
  subtitulo.className = "subtitulo";
  subtitulo.textContent = `Estado actual: ${textoEstadoExpediente(expediente.estado_liberacion)}`;
  bloque.append(subtitulo);
  // Fase 7b (src/dominio/liberacionExpediente.js): con un incumplimiento crítico no se libera,
  // ni con restricciones; rechazar sí se puede.
  const criticos =
    expediente.estado_liberacion === "pendiente" ? expediente.incumplimientos_criticos || [] : [];
  if (criticos.length) {
    const aviso = alerta(
      "error",
      "Incumplimientos críticos: el expediente no se libera, ni con restricciones, hasta corregirlos (sí se puede rechazar)."
    );
    const lista = document.createElement("ul");
    criticos.forEach((i) => {
      const item = document.createElement("li");
      item.textContent = i.etiqueta;
      lista.append(item);
    });
    aviso.append(lista);
    bloque.append(aviso);
  }

  // Liberar o rechazar el expediente es una decisión de diseño.
  const opcionesEstado = opcionesSegunPermiso(ESTADOS_EXPEDIENTE, expediente.estado_liberacion, () =>
    puede("aprobar_diseno")
  );
  if (opcionesEstado.length > 1) {
    const mensaje = document.createElement("div");
    const fila = document.createElement("div");
    fila.className = "formulario-grid";
    fila.append(
      construirCampo(
        { nombre: "nuevo_estado", etiqueta: "Cambiar a", tipo: "select", opciones: opcionesEstado },
        expediente.estado_liberacion
      )
    );
    const campoRestricciones = document.createElement("div");
    campoRestricciones.className = "campo";
    const etiquetaRestricciones = document.createElement("label");
    etiquetaRestricciones.htmlFor = "restricciones_liberacion";
    etiquetaRestricciones.textContent = "Restricciones o condiciones de la liberación *";
    const restricciones = document.createElement("textarea");
    restricciones.id = "restricciones_liberacion";
    restricciones.name = "restricciones_liberacion";
    restricciones.rows = 3;
    restricciones.value = expediente.restricciones_liberacion || "";
    const notaRestricciones = document.createElement("p");
    notaRestricciones.className = "muted";
    notaRestricciones.textContent = "Se ven en los proyectos que usan este modelo.";
    campoRestricciones.append(etiquetaRestricciones, restricciones, notaRestricciones);
    fila.append(campoRestricciones);
    const selector = fila.querySelector("#nuevo_estado");
    const mostrarRestricciones = () => {
      campoRestricciones.hidden = selector.value !== "aprobado_con_restricciones";
    };
    selector.addEventListener("change", mostrarRestricciones);
    mostrarRestricciones();

    const actualizar = boton("Actualizar estado", async () => {
      mensaje.replaceChildren();
      const estado = selector.value;
      const datos = { estado };
      if (estado === "aprobado_con_restricciones") {
        if (!restricciones.value.trim()) {
          mensaje.append(alerta("error", "Escribe las restricciones o condiciones de la liberación."));
          restricciones.focus();
          return;
        }
        datos.restricciones_liberacion = restricciones.value.trim();
      }
      const r = await api("PATCH", `/expedientes-diseno/${expediente.id}/estado`, datos);
      if (r.status === 200) {
        alCambiar();
        return;
      }
      mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo cambiar el estado."));
    });
    bloque.append(fila, actualizar, mensaje);
  } else if (expediente.estado_liberacion === "pendiente") {
    bloque.append(
      notaSinPermisoEstado("Lo liberan el Jefe de I+D+i, el Director de Operaciones o el Gerente General.")
    );
  }
  return bloque;
}

// opciones.paso: paso del expediente que se abre primero (?paso= en el enlace).
async function vistaExpedienteForm(id, opciones = {}) {
  marcarMenu("expedientes-diseno");
  mostrarCargando();

  let expediente = null;
  if (id) {
    const r = await api("GET", `/expedientes-diseno/${id}`);
    if (r.status !== 200) {
      contenido.replaceChildren(encabezado("Expediente de diseño"), alerta("error", "No se encontró el expediente."));
      return;
    }
    expediente = r.cuerpo.expediente;
  }
  const [proyectos, usuarios, catalogos] = await Promise.all([
    id ? [] : obtenerProyectos(),
    obtenerUsuarios(),
    id ? null : api("GET", "/expedientes-diseno/catalogos").then((r) => (r.status === 200 ? r.cuerpo.catalogos : null)),
  ]);
  if (!id && proyectos.length === 0) {
    contenido.replaceChildren(encabezado("Nuevo expediente"), alerta("error", "No hay proyectos activos: primero crea un proyecto."));
    return;
  }

  const volver = boton("Volver a expedientes", () => (window.location.hash = "#/expedientes-diseno"), true);
  contenido.replaceChildren(
    encabezado(id ? `Expediente ${expediente.codigo_expediente}` : "Nuevo expediente", [volver])
  );

  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  const [mensaje, form] = formularioExpediente({
    expediente,
    proyectos,
    usuarios,
    catalogos,
    alGuardar: () => {
      if (id) return vistaExpedienteForm(id);
      window.location.hash = "#/expedientes-diseno";
      return undefined;
    },
  });
  tarjeta.append(mensaje, form);
  if (!id) {
    contenido.append(tarjeta);
    return;
  }
  // Lo que falta, los datos y las secciones por pasos, con la liberación al final.
  const { elementos } = await window.piezasDeExpediente({
    expediente,
    form,
    usuarios,
    datos: tarjeta,
    alCambiarEstado: () => vistaExpedienteForm(id),
    pasoInicial: opciones.paso,
  });
  contenido.append(...elementos);
}

const TONOS_SI_NO = { si: "good", no: "crit" };

const OPCIONES_ESTADO_CAMBIO_DISENO = [
  { valor: "pendiente", texto: "Pendiente" },
  { valor: "aprobado", texto: "Aprobado" },
  { valor: "rechazado", texto: "Rechazado" },
];

// Catálogos del expediente: listas desplegables donde antes había texto libre.
// Las columnas siguen siendo texto: un valor anterior que no esté en la lista
// se conserva y se muestra tal cual.
const SIN_DATO = { valor: "", texto: "— Sin dato —" };
const CATALOGO_EXPEDIENTE = {
  fuente: [
    SIN_DATO,
    { valor: "cliente", texto: "Cliente" },
    { valor: "norma", texto: "Norma técnica" },
    { valor: "legal", texto: "Requisito legal" },
    { valor: "interno", texto: "Requisito interno" },
    { valor: "otro", texto: "Otro" },
  ],
  estadoSalida: [
    { valor: "en_elaboracion", texto: "En elaboración" },
    { valor: "en_revision", texto: "En revisión" },
    { valor: "aprobada", texto: "Aprobada" },
  ],
  metodoVerificacion: [
    SIN_DATO,
    { valor: "ensayo", texto: "Ensayo" },
    { valor: "inspeccion", texto: "Inspección" },
    { valor: "analisis", texto: "Análisis o cálculo" },
    { valor: "demostracion", texto: "Demostración" },
  ],
  metodoValidacion: [
    SIN_DATO,
    { valor: "fat", texto: "Prueba en fábrica (FAT)" },
    { valor: "prueba_sitio", texto: "Prueba en sitio" },
    { valor: "simulacion", texto: "Simulación" },
    { valor: "revision_cliente", texto: "Revisión con el cliente" },
  ],
  resultado: [
    { valor: "pendiente", texto: "Pendiente" },
    { valor: "conforme", texto: "Conforme" },
    { valor: "no_conforme", texto: "No conforme" },
  ],
  severidad: [
    SIN_DATO,
    { valor: "1", texto: "1 · Leve" },
    { valor: "2", texto: "2 · Menor" },
    { valor: "3", texto: "3 · Moderada" },
    { valor: "4", texto: "4 · Grave" },
    { valor: "5", texto: "5 · Catastrófica" },
  ],
  probabilidad: [
    SIN_DATO,
    { valor: "1", texto: "1 · Rara" },
    { valor: "2", texto: "2 · Improbable" },
    { valor: "3", texto: "3 · Posible" },
    { valor: "4", texto: "4 · Probable" },
    { valor: "5", texto: "5 · Casi segura" },
  ],
};

// Listas del servidor ([{ clave, texto }], dominio/trazabilidadDiseno.js) como opciones.
const opcionesDe = (lista = []) => [SIN_DATO, ...lista.map((x) => ({ valor: x.clave, texto: x.texto }))];

// "Archivos (n)" de la fila (Fase 6b, archivosExpediente.js): planos, protocolos, fotos…
const columnaArchivos = (tabla, nombre) => ({
  etiqueta: "Archivos",
  elemento: (registro) => window.archivosExpediente.botonArchivos(tabla, registro, nombre(registro)),
});

// Un registro anterior a la 3b sin dato de la lista: se muestra su texto "por revisar".
const porRevisar = (texto) => ({ texto: `Por revisar: ${texto}`, tipo: "warn" });

// "Recibido por X el fecha" o el botón para confirmarlo (cualquiera con sesión).
function celdaRecibido(registro, { base, recargar, mensaje }) {
  if (registro.recibido_en) {
    return document.createTextNode(
      `Recibido por ${registro.recibido_por_nombre || "—"} el ${registro.recibido_en_texto || ""}`
    );
  }
  const confirmar = boton(
    "Confirmar recibido",
    async () => {
      confirmar.disabled = true;
      const r = await api("POST", `${base}/${registro.id}/recibido`);
      if (r.status !== 200) {
        mensaje.replaceChildren(alerta("error", r.cuerpo?.error || "No se pudo confirmar."));
      }
      recargar();
    },
    true
  );
  confirmar.setAttribute("aria-label", `Confirmar recibido: ${registro.elemento_transferido}`);
  return confirmar;
}

// Lo que quedó con la versión anterior a un cambio aprobado, con enlaces.
// Origen de un cambio que vino de una falla en campo (Fase 4): el reporte de servicio.
function celdaOrigenCambio(registro) {
  if (!registro.reporte_servicio_id) return null;
  const a = document.createElement("a");
  a.href = `#/reportes-servicio/${registro.reporte_servicio_id}`;
  a.textContent = `Falla en campo ${registro.reporte_numero || ""}`.trim();
  return a;
}

function celdaVersionAnterior(registro) {
  const anterior = registro.con_version_anterior;
  if (!anterior) return null;
  const caja = document.createElement("div");
  const enlaces = [
    ...anterior.requisiciones.map((r) => ({
      texto: `${r.numero_requisicion} (${r.codigo_pry || "almacén"}, v${r.version_diseno})`,
      ruta: `#/requisiciones/${r.id}`,
    })),
    ...anterior.equipos.map((q) => ({
      texto: `Equipo ${q.numero_serie} (${q.codigo_pry || "—"}, v${q.version_diseno})`,
      ruta: `#/equipos/${q.id}`,
    })),
  ];
  if (!enlaces.length) {
    caja.textContent = "Nada: no había compras ni equipos de la versión anterior.";
    return caja;
  }
  enlaces.forEach((e, i) => {
    const a = document.createElement("a");
    a.href = e.ruta;
    a.textContent = e.texto;
    if (i) caja.append(" · ");
    caja.append(a);
  });
  return caja;
}
// Sin valor al agregar: se elige cuando se sabe.
const OPCIONES_CUMPLE = [SIN_DATO, { valor: "si", texto: "Sí" }, { valor: "no", texto: "No" }];

// "Cargar los del FO-ID-001" (Fase 6d): en una sección vacía, crea las filas típicas del formato
// (src/dominio/plantillaFoId001.js); después se completan y se ajustan aquí.
function accionPlantillaFoId001(expedienteId, clave) {
  return (recargar) => {
    const caja = document.createElement("div");
    caja.className = "accion-vacia";
    const aviso = document.createElement("div");
    const texto = document.createElement("p");
    texto.className = "subtitulo";
    texto.textContent =
      "La sección está vacía: puedes empezar con las filas típicas del formato FO-ID-001 y completarlas aquí.";
    const cargar = boton(
      "Cargar los del FO-ID-001",
      async () => {
        cargar.disabled = true;
        aviso.replaceChildren();
        try {
          const r = await api("POST", `/expedientes-diseno/${expedienteId}/plantilla/${clave}`);
          if (r.status !== 201) throw new Error(r.cuerpo?.error || "No se pudieron cargar.");
        } catch (error) {
          if (error.message !== "sesion-expirada") aviso.append(alerta("error", error.message));
        } finally {
          cargar.disabled = false;
          recargar();
        }
      },
      true
    );
    caja.append(texto, cargar, aviso);
    return caja;
  };
}
// "Cargar los de la cotización" (Fase 7d, fila 3.1): los requisitos técnicos que el cliente pidió
// en las cotizaciones aceptadas del proyecto y que aún no están en el expediente
// (src/servicios/requisitosCotizacionExpediente.js). Solo se ve si hay alguno por cargar.
function accionRequisitosCotizacion(expedienteId) {
  return (recargar) => {
    const ruta = `/expedientes-diseno/${expedienteId}/requisitos-cotizacion`;
    const caja = document.createElement("div");
    caja.className = "accion-vacia";
    caja.dataset.destino = "requisitos_cotizacion";
    caja.hidden = true;
    const aviso = document.createElement("div");
    const texto = document.createElement("p");
    texto.className = "subtitulo";
    async function revisar() {
      try {
        const r = await api("GET", ruta);
        const n = r.status === 200 && r.cuerpo.editable ? r.cuerpo.por_cargar.length : 0;
        caja.hidden = n === 0;
        texto.textContent = `El cliente pidió ${
          n === 1 ? "1 requisito técnico" : `${n} requisitos técnicos`
        } en las cotizaciones aceptadas del proyecto que aún no están aquí.`;
      } catch {
        caja.hidden = true; // sin conexión o sesión vencida: no se ofrece
      }
    }
    const cargar = boton(
      "Cargar los de la cotización",
      async () => {
        cargar.disabled = true;
        aviso.replaceChildren();
        try {
          const r = await api("POST", ruta);
          if (r.status !== 201) throw new Error(r.cuerpo?.error || "No se pudieron cargar.");
          await recargar();
          await revisar();
        } catch (error) {
          if (error.message !== "sesion-expirada") aviso.append(alerta("error", error.message));
        } finally {
          cargar.disabled = false;
        }
      },
      true
    );
    caja.append(texto, cargar, aviso);
    revisar();
    return caja;
  };
}
const OPCIONES_CIERRE = [
  { valor: "no", texto: "No" },
  { valor: "si", texto: "Sí" },
];
const TONOS_RESULTADO = { conforme: "good", no_conforme: "crit", pendiente: "warn" };

// Severidad × probabilidad (1 a 5 cada una): bajo, medio o alto.
function nivelRiesgo(registro) {
  const s = parseInt(registro.severidad, 10);
  const p = parseInt(registro.probabilidad, 10);
  if (!s || !p) return null;
  const n = s * p;
  if (n <= 4) return { texto: `${n} · Bajo`, tipo: "good" };
  if (n <= 9) return { texto: `${n} · Medio`, tipo: "warn" };
  return { texto: `${n} · Alto`, tipo: "crit" };
}

// contexto.requisitos: requisitos de entrada ya registrados (la verificación
// los ofrece en una lista y trae su criterio de aceptación).
// contexto.catalogos: listas del FO-ID-001 (áreas, métodos y etapas; Fase 3b).
function subrecursosExpediente(opcionesUsuarios, contexto = {}) {
  const requisitos = contexto.requisitos || [];
  const salidas = contexto.salidas || [];
  const catalogos = contexto.catalogos || {};
  // Fase 6d: salida relacionada de la verificación (opcional) y responsables opcionales.
  const opcionesSalidas = [SIN_DATO, ...salidas.map((s) => ({ valor: String(s.id), texto: s.salida }))];
  const responsableOpcional = { tipo: "select", opciones: [SIN_DATO, ...opcionesUsuarios] };
  // "Cargar los del FO-ID-001" en las secciones que tienen plantilla (Fase 6d).
  const conPlantilla = (config) =>
    contexto.expedienteId && (catalogos.plantilla?.secciones || []).includes(config.clave)
      ? { ...config, accionVacia: accionPlantillaFoId001(contexto.expedienteId, config.clave) }
      : config;
  // La verificación se liga al requisito por su id (Fase 3b).
  const opcionesRequisitos = requisitos.length
    ? [
        { valor: "", texto: "— Elige el requisito —" },
        ...requisitos.map((r) => ({ valor: String(r.id), texto: r.requisito })),
      ]
    : [{ valor: "", texto: "— Registra primero los requisitos de entrada —" }];
  const opcionesAreas = opcionesDe(catalogos.areas);
  return [
    {
      ruta: "requisitos-entrada",
      clave: "requisitos",
      titulo: "Requisitos de entrada",
      nombreSingular: "requisito",
      ayuda:
        "Qué debe cumplir el diseño: lo pide el cliente, una norma o la ley. Cada requisito tendrá después su verificación.",
      // Fase 7d: los técnicos del cliente, desde las cotizaciones aceptadas del proyecto.
      ...(contexto.expedienteId
        ? { accionExtra: accionRequisitosCotizacion(contexto.expedienteId) }
        : {}),
      campos: [
        { nombre: "requisito", etiqueta: "Requisito", requerido: true },
        { nombre: "valor", etiqueta: "Valor" },
        { nombre: "fuente", etiqueta: "Fuente", tipo: "select", opciones: CATALOGO_EXPEDIENTE.fuente },
        { nombre: "criterio_aceptacion", etiqueta: "Criterio de aceptación" },
        { nombre: "evidencia", etiqueta: "Evidencia" },
        { nombre: "cumple", etiqueta: "Cumple", tipo: "select", opciones: OPCIONES_CUMPLE, tonos: TONOS_SI_NO },
      ],
    },
    {
      ruta: "salidas-diseno",
      clave: "salidas",
      titulo: "Salidas de diseño",
      nombreSingular: "salida",
      ayuda:
        "Lo que produce el diseño: planos, listas de materiales, especificaciones. Deben quedar aprobadas antes de liberar. Sube los planos y documentos en Archivos.",
      calculadas: [columnaArchivos("salidas_diseno", (r) => `Salida: ${r.salida}`)],
      campos: [
        { nombre: "salida", etiqueta: "Salida", requerido: true },
        { nombre: "codigo_version", etiqueta: "Código / versión" },
        {
          nombre: "responsable_id",
          etiqueta: "Responsable",
          tipo: "select",
          requerido: true,
          opciones: opcionesUsuarios,
        },
        { nombre: "fecha", etiqueta: "Fecha", tipo: "date" },
        // Fase 6d (FO-ID-001, Salidas): opcional.
        { nombre: "relacion_entrada", etiqueta: "Relación con la entrada" },
        {
          nombre: "estado",
          etiqueta: "Estado",
          tipo: "select",
          opciones: CATALOGO_EXPEDIENTE.estadoSalida,
          tonos: { aprobada: "good", en_revision: "info", en_elaboracion: "mute" },
        },
      ],
    },
    {
      ruta: "verificaciones",
      clave: "verificaciones",
      titulo: "Verificaciones",
      nombreSingular: "verificación",
      ayuda:
        "Comprueba que cada salida cumple su requisito de entrada. Elige el requisito de la lista: su criterio de aceptación se trae solo. El protocolo o registro de la prueba va en Archivos.",
      calculadas: [
        columnaArchivos(
          "verificaciones",
          (r) => `Verificación: ${r.requisito_verificado || r.criterio || `N.° ${r.id}`}`
        ),
      ],
      // el criterio viene del requisito elegido
      autocompletar: {
        desde: "requisito_id",
        hacia: "criterio",
        valores: Object.fromEntries(requisitos.map((r) => [String(r.id), r.criterio_aceptacion || ""])),
      },
      campos: [
        {
          nombre: "requisito_id",
          etiqueta: "Requisito verificado",
          requerido: true,
          tipo: "select",
          opciones: opcionesRequisitos,
          // las anteriores sin coincidencia quedan "por revisar" y se ligan aunque esté liberado
          ligar: true,
          mostrar: (registro) =>
            registro.requisito_id ? registro.requisito_verificado : porRevisar(registro.requisito_verificado || "sin requisito"),
        },
        // Fase 6d (FO-ID-001, Verificación): opcional, una salida de este expediente.
        { nombre: "salida_id", etiqueta: "Salida relacionada", tipo: "select", opciones: opcionesSalidas },
        { nombre: "metodo", etiqueta: "Método", tipo: "select", opciones: CATALOGO_EXPEDIENTE.metodoVerificacion },
        { nombre: "criterio", etiqueta: "Criterio" },
        {
          nombre: "resultado",
          etiqueta: "Resultado",
          tipo: "select",
          opciones: CATALOGO_EXPEDIENTE.resultado,
          tonos: TONOS_RESULTADO,
        },
        { nombre: "evidencia", etiqueta: "Evidencia" },
        { nombre: "responsable_id", etiqueta: "Responsable", ...responsableOpcional },
        { nombre: "fecha", etiqueta: "Fecha", tipo: "date" },
      ],
    },
    {
      ruta: "validaciones",
      clave: "validaciones",
      titulo: "Validaciones",
      nombreSingular: "validación",
      ayuda:
        "Comprueba que el equipo sirve para el uso que le dará el cliente: prueba en fábrica (FAT), en sitio o revisión con el cliente. El protocolo o registro de la prueba va en Archivos.",
      calculadas: [columnaArchivos("validaciones", (r) => `Validación: ${r.aspecto_validado}`)],
      campos: [
        { nombre: "aspecto_validado", etiqueta: "Aspecto validado", requerido: true },
        { nombre: "metodo", etiqueta: "Método", tipo: "select", opciones: CATALOGO_EXPEDIENTE.metodoValidacion },
        { nombre: "condicion_prueba", etiqueta: "Condición de prueba" },
        // Fase 6d (FO-ID-001, Validación)
        { nombre: "criterio_aceptacion", etiqueta: "Criterio de aceptación" },
        {
          nombre: "resultado",
          etiqueta: "Resultado",
          tipo: "select",
          opciones: CATALOGO_EXPEDIENTE.resultado,
          tonos: TONOS_RESULTADO,
        },
        { nombre: "evidencia", etiqueta: "Evidencia" },
        { nombre: "responsable_id", etiqueta: "Responsable", ...responsableOpcional },
        { nombre: "fecha", etiqueta: "Fecha", tipo: "date" },
      ],
    },
    {
      ruta: "revisiones-diseno",
      clave: "revisiones",
      titulo: "Revisiones de diseño",
      nombreSingular: "revisión",
      ayuda:
        "Reuniones de revisión del diseño: hallazgos, acciones y responsable. Ciérrala cuando las acciones estén hechas.",
      campos: [
        { nombre: "fecha", etiqueta: "Fecha", tipo: "date" },
        { nombre: "etapa_revisada", etiqueta: "Etapa revisada", tipo: "select", opciones: opcionesDe(catalogos.etapas) },
        { nombre: "hallazgos", etiqueta: "Hallazgos" },
        { nombre: "acciones", etiqueta: "Acciones" },
        {
          nombre: "responsable_id",
          etiqueta: "Responsable",
          tipo: "select",
          requerido: true,
          opciones: opcionesUsuarios,
        },
        { nombre: "fecha_compromiso", etiqueta: "Fecha compromiso", tipo: "date" },
        { nombre: "cierre", etiqueta: "Cierre", tipo: "select", opciones: OPCIONES_CIERRE, tonos: TONOS_SI_NO },
      ],
    },
    {
      ruta: "riesgos-diseno",
      clave: "riesgos",
      titulo: "Riesgos de diseño",
      nombreSingular: "riesgo",
      ayuda:
        "Peligros del equipo y cómo se controlan. Severidad × probabilidad (de 1 a 5) da el nivel de riesgo. Registra cómo se verificó el control y si el riesgo que queda es aceptable.",
      calculadas: [{ etiqueta: "Nivel", valor: nivelRiesgo }],
      campos: [
        { nombre: "peligro", etiqueta: "Peligro", requerido: true },
        { nombre: "situacion_peligrosa", etiqueta: "Situación peligrosa" },
        { nombre: "dano_potencial", etiqueta: "Daño potencial" },
        { nombre: "severidad", etiqueta: "Severidad", tipo: "select", opciones: CATALOGO_EXPEDIENTE.severidad },
        {
          nombre: "probabilidad",
          etiqueta: "Probabilidad",
          tipo: "select",
          opciones: CATALOGO_EXPEDIENTE.probabilidad,
        },
        { nombre: "control", etiqueta: "Control" },
        // Fase 6a (FO-ID-001, Riesgos; FO-ID-010)
        { nombre: "verificacion_control", etiqueta: "Verificación del control" },
        { nombre: "aceptable", etiqueta: "Aceptable", tipo: "select", opciones: OPCIONES_CUMPLE, tonos: TONOS_SI_NO },
        {
          nombre: "responsable_id",
          etiqueta: "Responsable",
          tipo: "select",
          requerido: true,
          opciones: opcionesUsuarios,
        },
      ],
    },
    {
      ruta: "cambios-diseno",
      clave: "cambios",
      titulo: "Cambios de diseño",
      nombreSingular: "cambio",
      ayuda:
        "Cambios al diseño ya aprobado. Antes de aprobarlo, evalúa su impacto (FO-ID-001): las preguntas, los documentos afectados y si requiere verificación y validación. Lo decide la Dirección de Operaciones o el Jefe de I+D+i; quien propone un cambio no lo aprueba. Al aprobarlo sube la versión del diseño.",
      calculadas: [
        // Fase 6c: aprobar exige la evaluación de impacto completa (impactoCambio.js).
        { etiqueta: "Impacto", elemento: (registro, contexto) => window.impactoCambio.celdaImpacto(registro, contexto) },
        {
          etiqueta: "Versión",
          valor: (registro) => (registro.version_nueva ? { texto: `v${registro.version_nueva}`, tipo: "good" } : null),
        },
        { etiqueta: "Quedaron con la versión anterior", elemento: celdaVersionAnterior },
        { etiqueta: "Origen", elemento: celdaOrigenCambio },
        columnaArchivos("cambios_diseno", (r) => `Cambio N.° ${r.numero}`),
      ],
      campos: [
        { nombre: "fecha", etiqueta: "Fecha", tipo: "date" },
        { nombre: "descripcion", etiqueta: "Descripción" },
        { nombre: "motivo", etiqueta: "Motivo" },
        // Aprobar o rechazar un cambio es una decisión de diseño (el servidor
        // además exige que no la tome quien creó el cambio).
        {
          nombre: "estado",
          etiqueta: "Estado",
          tipo: "select",
          opciones: OPCIONES_ESTADO_CAMBIO_DISENO.filter(
            (o) => o.valor === "pendiente" || puede("aprobar_diseno")
          ),
        },
      ],
    },
    {
      ruta: "transferencias",
      clave: "transferencias",
      titulo: "Transferencias",
      nombreSingular: "transferencia",
      ayuda:
        "Qué se entrega a otras áreas (producción, compras, calidad) para fabricar el equipo, y si se recibió conforme. Quien recibe lo confirma.",
      calculadas: [{ etiqueta: "Recibido", elemento: celdaRecibido }],
      campos: [
        { nombre: "elemento_transferido", etiqueta: "Elemento transferido", requerido: true },
        {
          nombre: "area",
          etiqueta: "Área receptora",
          tipo: "select",
          opciones: opcionesAreas,
          ligar: true,
          mostrar: (registro) =>
            !registro.area && registro.area_receptora ? porRevisar(registro.area_receptora) : null,
        },
        { nombre: "metodo", etiqueta: "Método", tipo: "select", opciones: opcionesDe(catalogos.metodos) },
        {
          nombre: "responsable_id",
          etiqueta: "Responsable",
          tipo: "select",
          requerido: true,
          opciones: opcionesUsuarios,
        },
        { nombre: "fecha", etiqueta: "Fecha", tipo: "date" },
        { nombre: "cumple", etiqueta: "Cumple", tipo: "select", opciones: OPCIONES_CUMPLE, tonos: TONOS_SI_NO },
      ],
    },
  ].map(conPlantilla);
}

function valorMostrableSubrecurso(config, valor) {
  if (valor === null || valor === undefined || valor === "") return "—";
  if (config.tipo === "select") {
    const encontrada = normalizarOpciones(config.opciones).find(
      (o) => String(o.valor) === String(valor)
    );
    return encontrada ? encontrada.texto : valor;
  }
  if (config.tipo === "date" && typeof valor === "string") return valor.substring(0, 10);
  return valor;
}

function tipoPillSubrecurso(config, valor) {
  if (config.tonos) return config.tonos[valor] || null;
  if (config.opciones === OPCIONES_ESTADO_CAMBIO_DISENO) {
    if (valor === "aprobado") return "good";
    if (valor === "rechazado") return "crit";
    if (valor === "pendiente") return "warn";
  }
  return null;
}

function construirInputCeldaSubrecurso(config, valor) {
  let input;
  if (config.tipo === "select") {
    input = document.createElement("select");
    normalizarOpciones(config.opciones).forEach((op) => {
      const o = document.createElement("option");
      o.value = op.valor;
      o.textContent = op.texto;
      input.append(o);
    });
    const enCatalogo = normalizarOpciones(config.opciones).some((op) => String(op.valor) === String(valor));
    if (valor !== null && valor !== undefined && valor !== "" && !enCatalogo) {
      const anterior = document.createElement("option");
      anterior.value = String(valor);
      anterior.textContent = `${valor} (valor anterior)`;
      input.append(anterior);
    }
    input.value = valor !== null && valor !== undefined ? String(valor) : normalizarOpciones(config.opciones)[0].valor;
  } else {
    input = document.createElement("input");
    input.type = config.tipo === "date" ? "date" : "text";
    input.value = config.tipo === "date" && valor ? String(valor).substring(0, 10) : valor || "";
  }
  input.name = config.nombre;
  input.setAttribute("aria-label", config.etiqueta);
  if (config.requerido) input.required = true;
  return input;
}

// alCargar(lista, { editar }, inicial): se llama cada vez que se carga la
// sección, antes de pintar las filas (el expediente guiado actualiza con eso lo
// que falta para liberar). editar(id, campo) abre ese registro en edición.
// config.rutaBase: recurso padre de la API (por defecto el expediente);
// config.accionVacia(recargar): elemento que se muestra solo cuando la lista
// está vacía (p. ej. cargar los parámetros del formato en un reporte);
// config.accionExtra(recargar): elemento que se muestra con la sección editable, vacía o no
// (Fase 7d: "Cargar los de la cotización"; él mismo decide si se ve);
// config.faltaEn(registro): campos que le faltan, para resaltarlos;
// config.efectos: [{ campo, texto }], qué cambia en el ERP al completarlos;
// config.sinEliminar: los registros no se eliminan;
// config.avisarCambios: una fila en edición cuenta como cambio sin guardar.
// En cada campo: mostrar(registro) da el texto (o { texto, tipo }) en lugar del valor, y
// ligar permite elegirlo de la lista aunque la sección no sea editable, solo si el registro
// aún no lo tiene ("por revisar", Fase 3b). En calculadas: valor(registro) da { texto, tipo }
// y elemento(registro, { base, recargar, mensaje }) da un elemento (p. ej. un botón).
async function renderSeccionSubrecurso(expedienteId, config, editable, alCargar) {
  const base = `${config.rutaBase || `/expedientes-diseno/${expedienteId}`}/${config.ruta}`;
  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  tarjeta.style.marginTop = "24px";

  const h3 = document.createElement("h3");
  h3.style.margin = "0 0 16px";
  h3.style.fontSize = "1.125rem";
  h3.textContent = config.titulo;

  const mensaje = document.createElement("div");
  const ayuda = document.createElement("p");
  ayuda.className = "subtitulo ayuda-seccion";
  ayuda.textContent = config.ayuda || "";
  const calculadas = config.calculadas || [];

  const tabla = document.createElement("table");
  tabla.className = "tabla-items tabla-subrecurso";
  const thead = document.createElement("thead");
  const filaCabecera = document.createElement("tr");
  [...config.campos, ...calculadas].forEach((c) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = c.etiqueta;
    filaCabecera.append(th);
  });
  if (editable) {
    const thAccion = document.createElement("th");
    thAccion.scope = "col";
    filaCabecera.append(thAccion);
  }
  thead.append(filaCabecera);
  const tbody = document.createElement("tbody");
  tabla.append(thead, tbody);

  const formAgregar = document.createElement("form");
  formAgregar.noValidate = true;
  formAgregar.style.marginTop = "16px";
  const gridAgregar = document.createElement("div");
  gridAgregar.className = "formulario-grid";
  config.campos.forEach((c) => {
    gridAgregar.append(construirCampo({ ...c, nombre: `${config.ruta}__${c.nombre}` }, ""));
  });
  const agregarBtn = document.createElement("button");
  agregarBtn.type = "submit";
  agregarBtn.className = "boton boton-pequeno";
  agregarBtn.textContent = `Agregar ${config.nombreSingular}`;
  const mensajeAgregar = document.createElement("div");
  formAgregar.append(gridAgregar, agregarBtn, mensajeAgregar);
  if (config.efectos) {
    window.datosFaltantes.notasAlCompletar(formAgregar, config.efectos, `${config.ruta}__`);
  }
  const marcarCambios = (hay) => {
    if (config.avisarCambios && formularioSucio !== hay) formularioSucio = hay;
  };
  tabla.addEventListener("input", () => marcarCambios(true));
  const filas = new Map(); // id del registro → abrirlo en edición
  const editar = (id, campo) => filas.get(id)?.(campo);
  if (config.autocompletar) {
    const { desde, hacia, valores } = config.autocompletar;
    const origen = gridAgregar.querySelector(`#${config.ruta}__${desde}`);
    const destino = gridAgregar.querySelector(`#${config.ruta}__${hacia}`);
    let automatico = "";
    const completar = () => {
      // solo si el usuario no escribió otro criterio
      if (destino.value && destino.value !== automatico) return;
      automatico = valores[origen.value] || "";
      destino.value = automatico;
    };
    origen.addEventListener("change", completar);
    // al limpiar el formulario después de agregar, se vuelve a traer
    formAgregar.addEventListener("reset", () =>
      setTimeout(() => {
        automatico = "";
        completar();
      }, 0)
    );
    completar();
  }

  // se crea antes de la primera carga, que decide si se muestra
  const accionVacia = editable && config.accionVacia ? config.accionVacia(() => cargar()) : null;
  const accionExtra = editable && config.accionExtra ? config.accionExtra(() => cargar()) : null;

  async function cargar(inicial = false) {
    mensaje.replaceChildren();
    const r = await api("GET", base);
    if (r.status === 200 && alCargar) await alCargar(r.cuerpo[config.clave] || [], { editar }, inicial);
    tbody.replaceChildren();
    filas.clear();
    if (r.status !== 200) {
      mensaje.append(alerta("error", `No se pudo cargar: ${config.titulo.toLowerCase()}.`));
      return;
    }
    const lista = r.cuerpo[config.clave] || [];
    if (accionVacia) accionVacia.hidden = lista.length > 0;
    if (lista.length === 0) {
      const fila = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = config.campos.length + calculadas.length + (editable ? 1 : 0);
      td.className = "subtitulo";
      td.textContent = "Sin registros.";
      fila.append(td);
      tbody.append(fila);
      return;
    }
    lista.forEach((registro) => renderFila(registro));
  }

  function renderFila(registro) {
    const fila = document.createElement("tr");

    function renderVista() {
      fila.replaceChildren();
      config.campos.forEach((c) => {
        const td = document.createElement("td");
        const falta = config.faltaEn?.(registro).includes(c.nombre);
        if (falta) td.classList.add("celda-falta");
        const propio = c.mostrar?.(registro);
        const texto = typeof propio === "string" ? propio : propio?.texto || valorMostrableSubrecurso(c, registro[c.nombre]);
        const tipo = propio?.tipo || tipoPillSubrecurso(c, registro[c.nombre]);
        if (tipo) td.append(pill(texto, tipo));
        else td.textContent = falta && texto === "—" ? "Falta" : texto;
        if (!editable && c.ligar && !registro[c.nombre]) td.append(selectorLigar(c, registro));
        fila.append(td);
      });
      calculadas.forEach((c) => {
        const td = document.createElement("td");
        const elemento = c.elemento?.(registro, { base, recargar: () => cargar(), mensaje });
        const valor = c.valor?.(registro);
        if (elemento) td.append(elemento);
        else if (valor) td.append(pill(valor.texto, valor.tipo));
        else td.textContent = "—";
        fila.append(td);
      });
      if (!editable) return;
      const tdAccion = document.createElement("td");
      tdAccion.className = "celda-acciones";
      const editarBtn = boton("Editar", () => renderEdicion(), true);
      const eliminarBtn = boton(
        "Eliminar",
        async () => {
          if (!window.confirm(`¿Eliminar este/a ${config.nombreSingular}?`)) return;
          const r = await api(
            "DELETE",
            `${base}/${registro.id}`
          );
          if (r.status === 204) {
            cargar();
            return;
          }
          mensaje.replaceChildren(alerta("error", r.cuerpo?.error || "No se pudo eliminar."));
        },
        true
      );
      tdAccion.append(editarBtn);
      if (!config.sinEliminar) tdAccion.append(eliminarBtn);
      fila.append(tdAccion);
    }

    // Elegir de la lista el dato de un registro "por revisar" (solo ese dato).
    function selectorLigar(c, registro) {
      const caja = document.createElement("div");
      caja.className = "ligar-por-revisar";
      const select = construirInputCeldaSubrecurso(c, "");
      const ligar = boton(
        "Ligar",
        async () => {
          if (!select.value) {
            mensaje.replaceChildren(alerta("error", `Elige: ${c.etiqueta.toLowerCase()}.`));
            return;
          }
          const r = await api("PUT", `${base}/${registro.id}`, { [c.nombre]: select.value });
          if (r.status === 200) {
            cargar();
            return;
          }
          mensaje.replaceChildren(alerta("error", r.cuerpo?.error || "No se pudo guardar."));
        },
        true
      );
      ligar.setAttribute("aria-label", `Ligar ${c.etiqueta.toLowerCase()}`);
      caja.append(select, ligar);
      return caja;
    }

    function renderEdicion(campo) {
      fila.replaceChildren();
      const inputs = {};
      config.campos.forEach((c) => {
        const td = document.createElement("td");
        const input = construirInputCeldaSubrecurso(c, registro[c.nombre]);
        inputs[c.nombre] = input;
        if (config.faltaEn?.(registro).includes(c.nombre)) td.classList.add("celda-falta");
        td.append(input);
        fila.append(td);
      });
      // las calculadas no se editan: su celda queda vacía para no correr las columnas
      calculadas.forEach(() => fila.append(document.createElement("td")));
      const tdAccion = document.createElement("td");
      tdAccion.className = "celda-acciones";
      const guardarBtn = boton("Guardar", async () => {
        const datos = {};
        config.campos.forEach((c) => {
          const valor = inputs[c.nombre].value.trim();
          if (valor !== "") datos[c.nombre] = valor;
        });
        const faltantes = config.campos.filter((c) => c.requerido && !datos[c.nombre]);
        if (faltantes.length > 0) {
          mensaje.replaceChildren(alerta("error", "Completa los campos obligatorios."));
          return;
        }
        const r = await api(
          "PUT",
          `${base}/${registro.id}`,
          datos
        );
        if (r.status === 200) {
          marcarCambios(false);
          cargar();
          return;
        }
        if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
          const mensajes = mostrarErroresValidacion(formAgregar, config.campos, r.cuerpo.detalles);
          mensaje.replaceChildren(alerta("error", mensajes.join(" · ")));
        } else {
          mensaje.replaceChildren(alerta("error", r.cuerpo?.error || "No se pudo guardar."));
        }
      });
      const cancelarBtn = boton("Cancelar", () => {
        marcarCambios(false);
        renderVista();
      }, true);
      tdAccion.append(guardarBtn, cancelarBtn);
      fila.append(tdAccion);
      if (campo) window.datosFaltantes.enfocar(inputs[campo]);
    }
    if (editable) filas.set(registro.id, renderEdicion);

    renderVista();
    tbody.append(fila);
  }

  if (editable) {
    formAgregar.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensajeAgregar.replaceChildren();
      const datos = {};
      config.campos.forEach((c) => {
        const valor = formAgregar.elements[`${config.ruta}__${c.nombre}`].value.trim();
        if (valor !== "") datos[c.nombre] = valor;
      });
      const faltantes = config.campos.filter((c) => c.requerido && !datos[c.nombre]);
      if (faltantes.length > 0) {
        mensajeAgregar.append(alerta("error", "Completa los campos obligatorios marcados con *."));
        return;
      }
      agregarBtn.disabled = true;
      try {
        const r = await api("POST", base, datos);
        if (r.status === 201) {
          formAgregar.reset();
          cargar();
          return;
        }
        if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
          const mensajes = mostrarErroresValidacion(formAgregar, config.campos, r.cuerpo.detalles);
          mensajeAgregar.append(alerta("error", mensajes.join(" · ")));
        } else {
          mensajeAgregar.append(alerta("error", r.cuerpo?.error || "No se pudo agregar."));
        }
      } catch (error) {
        if (error.message !== "sesion-expirada") {
          mensajeAgregar.append(alerta("error", "No hay conexión con el servidor."));
        }
      } finally {
        agregarBtn.disabled = false;
      }
    });
  }

  tarjeta.append(h3);
  if (config.ayuda) tarjeta.append(ayuda);
  tarjeta.append(mensaje, tabla);
  if (accionVacia) tarjeta.append(accionVacia);
  if (accionExtra) tarjeta.append(accionExtra);
  if (editable) tarjeta.append(formAgregar);
  await cargar(true);
  return tarjeta;
}
