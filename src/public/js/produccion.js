/* global alerta, api, boton, construirCampo, contenido, contenidoEvidencias, encabezado,
   marcarMenu, mostrarCargando, pill, puede, token */
/* ------------------------------------------------------------------
   Módulo Producción (Fase 8a):

   - #/produccion/operarios: los usuarios operarios (Operario de Planta y Técnico
     Mantenimiento y Ensamble). Los crean, editan y desactivan la líder de Calidad
     y el Director de Operaciones (gestionar_operarios). No se escribe contraseña:
     al crearlo le llega un correo para crearla (vence en 72 horas) y se puede
     reenviar. Entra con el correo o el documento de identidad.

   - #/produccion (Tablero, panel de cumplimiento de la 8a-2): alertas (en riesgo,
     vencidas y tiempo abierto fuera de la jornada); por operario, su disponibilidad
     ahora, la tarea y el proyecto en que trabaja, hasta cuándo está ocupado, la carga de
     7 días, las horas de hoy y de la semana, el último registro y sus indicadores de la
     semana o del mes (solo con alcance "completo"); sus tareas con avance, miniaturas y
     los diálogos Reasignar y Aplazar; filtros por proyecto, etapa y operario
     (?operario=ID&tarea=ID desde un aviso); y "Por asignar" con el diálogo "Asignar".
   - #/produccion/novedades: las novedades que reportan los operarios; Producción las
     responde y quedan atendidas.
   - Fase 8a-3: alertas por decidir (atrasos, correcciones de tiempo y, con
     gestionar_ausencias, ausencias) con el diálogo "Decidir"; Suspender y Reanudar en cada
     tarea; y #/produccion/ausencias (gestionar_ausencias: supervisores, Talento Humano y
     SST): lista, Registrar, Decidir, Anular, soporte (solo el operario, Talento Humano y
     SST) y las horas fuera de la jornada del mes, para la nómina.

   Las reglas son del servidor (src/servicios/operarios.js, tableroProduccion.js y
   novedades.js; quién asigna, en src/dominio/asignacionOperarios.js).
   ------------------------------------------------------------------ */
(function () {
  const { crear } = window.filasExpandibles;
  const CARGOS_OPERARIOS = ["Operario de Planta", "Técnico Mantenimiento y Ensamble"];

  // El documento no se muestra completo en el listado: solo sus últimas 4 cifras.
  const documentoOculto = (cedula) => (cedula ? `•••${String(cedula).slice(-4)}` : "—");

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
        const td = crear("td");
        td.append(c ?? "");
        fila.append(td);
      });
      cuerpo.append(fila);
    });
    t.append(thead, cuerpo);
    tarjeta.append(t);
    return tarjeta;
  }

  function camposOperario(edicion) {
    return [
      { nombre: "nombre", etiqueta: "Nombre completo", requerido: true },
      { nombre: "correo", etiqueta: "Correo", tipo: "email", requerido: true },
      { nombre: "cedula", etiqueta: "Documento de identidad", requerido: true },
      {
        nombre: "cargo",
        etiqueta: "Cargo",
        tipo: "select",
        requerido: true,
        opciones: CARGOS_OPERARIOS.map((c) => ({ valor: c, texto: c })),
      },
      ...(edicion
        ? [
            {
              nombre: "activo",
              etiqueta: "Estado",
              tipo: "select",
              opciones: [
                { valor: "1", texto: "Activo" },
                { valor: "0", texto: "Desactivado (no puede entrar)" },
              ],
            },
          ]
        : []),
    ];
  }

  function formularioOperario(operario, alListo) {
    const edicion = Boolean(operario);
    const tarjeta = crear("div", "tarjeta-ancha");
    tarjeta.append(crear("h3", "", edicion ? `Editar a ${operario.nombre}` : "Nuevo operario"));
    if (!edicion) {
      tarjeta.append(
        crear(
          "p",
          "subtitulo",
          "No escribas contraseña: al crearlo le llega un correo para crear la suya (vence en 72 horas). Entra con su correo o su documento."
        )
      );
    }
    const mensaje = crear("div");
    const form = crear("form");
    form.noValidate = true;
    const grid = crear("div", "formulario-grid");
    const campos = camposOperario(edicion);
    const valores = edicion
      ? { ...operario, activo: operario.activo ? "1" : "0" }
      : { cargo: CARGOS_OPERARIOS[0] };
    campos.forEach((c) => grid.append(construirCampo(c, valores[c.nombre] ?? "")));
    const guardar = crear(
      "button",
      "boton boton-pequeno",
      edicion ? "Guardar cambios" : "Crear operario"
    );
    guardar.type = "submit";
    form.append(grid, guardar);
    tarjeta.append(mensaje, form);

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const datos = {};
      campos.forEach((c) => {
        datos[c.nombre] = form.elements[c.nombre].value.trim();
      });
      if (campos.some((c) => c.requerido && datos[c.nombre] === "")) {
        mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
        return;
      }
      if (edicion) datos.activo = datos.activo === "1";
      guardar.disabled = true;
      try {
        const r = edicion
          ? await api("PUT", `/produccion/operarios/${operario.id}`, datos)
          : await api("POST", "/produccion/operarios", datos);
        if (r.status === 200 || r.status === 201) {
          let aviso = edicion
            ? "Cambios guardados."
            : "Operario creado. Le llegó el correo para crear su contraseña.";
          let tipo = "ok";
          if (!edicion && r.cuerpo.enlace_enviado === false) {
            aviso = "Operario creado, pero el correo no salió. Usa «Reenviar enlace» en la lista.";
            tipo = "aviso";
          }
          await alListo({ tipo, aviso });
          return;
        }
        mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar."));
      } finally {
        guardar.disabled = false;
      }
    });
    return tarjeta;
  }

  async function vistaOperarios({ editarId = null, resultado = null } = {}) {
    marcarMenu("produccion-operarios");
    mostrarCargando();
    contenido.replaceChildren(encabezado("Operarios"));
    contenido.append(
      crear(
        "p",
        "subtitulo",
        "Los operarios reciben sus tareas de producción, registran su tiempo, suben fotos y reportan novedades. Solo ven su módulo."
      )
    );
    if (!puede("gestionar_operarios")) {
      contenido.append(
        alerta(
          "aviso",
          "Los operarios los administran la líder de Calidad y el Director de Operaciones."
        )
      );
      return;
    }
    const r = await api("GET", "/produccion/operarios");
    if (r.status !== 200) {
      contenido.append(alerta("error", r.cuerpo?.error || "No se pudieron cargar los operarios."));
      return;
    }
    if (resultado) contenido.append(alerta(resultado.tipo, resultado.aviso));
    const recargar = (res) => vistaOperarios({ resultado: res });
    const operarios = r.cuerpo.operarios;

    const acciones = (o) => {
      const caja = crear("div", "acciones-fila");
      const editar = boton("Editar", () => vistaOperarios({ editarId: o.id }), true);
      editar.setAttribute("aria-label", `Editar a ${o.nombre}`);
      caja.append(editar);
      if (o.activo) {
        const reenviar = boton(
          "Reenviar enlace",
          async () => {
            reenviar.disabled = true;
            const e = await api("POST", `/produccion/operarios/${o.id}/enlace`);
            const enviado = e.status === 200 && e.cuerpo.enlace_enviado;
            recargar({
              tipo: enviado ? "ok" : "error",
              aviso: enviado
                ? `Se envió a ${o.nombre} un enlace nuevo para crear su contraseña.`
                : e.cuerpo?.error || "El correo no salió. Inténtalo de nuevo más tarde.",
            });
          },
          true
        );
        reenviar.setAttribute("aria-label", `Reenviar el enlace a ${o.nombre}`);
        caja.append(reenviar);
      }
      return caja;
    };

    contenido.append(
      operarios.length
        ? tabla(
            ["Nombre", "Correo", "Documento", "Cargo", "Estado", ""],
            operarios.map((o) => [
              o.nombre,
              o.correo,
              documentoOculto(o.cedula),
              o.cargo,
              o.activo ? pill("Activo", "good") : pill("Desactivado", "mute"),
              acciones(o),
            ])
          )
        : alerta("aviso", "Todavía no hay operarios. Créalos con el formulario de abajo.")
    );
    const enEdicion = operarios.find((o) => o.id === editarId);
    contenido.append(formularioOperario(enEdicion || null, recargar));
  }

  // --- Tablero ---
  const FASES = {
    planeacion: "Planeación",
    diseno: "Diseño",
    compras: "Compras",
    produccion: "Producción",
    calidad_fat: "Calidad / FAT",
    logistica: "Logística",
    instalacion: "Instalación",
    sat: "SAT",
    seguimiento: "Seguimiento",
  };
  const TIPOS_NOVEDAD = {
    falta_material: "Falta material",
    material_no_conforme: "Material dañado o no conforme",
    herramienta: "Herramienta o equipo",
    plano_instruccion: "Plano o instrucción",
    seguridad: "Seguridad",
    otra: "Otra",
  };

  function textoMinutos(minutos) {
    const total = Math.max(0, Math.round(Number(minutos) || 0));
    const horas = Math.floor(total / 60);
    const resto = total % 60;
    if (!horas) return `${resto} min`;
    return `${horas} h ${String(resto).padStart(2, "0")} min`;
  }

  function textoFecha(iso) {
    if (!iso) return "—";
    const [a, m, d] = String(iso).slice(0, 10).split("-");
    return `${d}/${m}/${a}`;
  }

  function textoFechaHora(valor) {
    if (!valor) return "";
    return new Date(valor).toLocaleString("es-CO", {
      timeZone: "America/Bogota",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function enlaceActividad(a) {
    const enlace = crear("a", "", a.descripcion);
    enlace.href = `#/proyectos/${a.proyecto_id}/actividades/${a.id}`;
    return enlace;
  }

  const ESTADO_OPERARIO = {
    pendiente: ["Pendiente", "mute"],
    en_curso: ["En curso", "info"],
    en_pausa: ["En pausa", "warn"],
    por_aprobar: ["Por aprobar", "warn"],
    suspendida: ["Suspendida", "mute"],
  };

  // Color de la disponibilidad (src/dominio/cumplimientoOperarios.js, DISPONIBILIDAD).
  const TIPO_DISPONIBILIDAD = {
    ausente: "mute",
    trabajando: "info",
    almuerzo: "mute",
    fuera_de_jornada: "mute",
    detenido: "crit",
    en_pausa: "warn",
    disponible: "good",
    sin_tareas: "mute",
  };

  const ALERTAS = {
    atraso: ["Atraso reportado", "warn"],
    ausencia: ["Ausencia por decidir", "warn"],
    correccion: ["Corrección de tiempo", "warn"],
    periodo_abierto: ["Tiempo abierto fuera de la jornada", "crit"],
    afectada_ausencia: ["Afectada por una ausencia", "warn"],
    vencida: ["Vencida", "crit"],
    en_riesgo: ["En riesgo", "warn"],
  };

  // Fase 8a-3 (los mismos textos que el servidor).
  const CAUSAS_ATRASO = {
    cliente: "Cliente",
    proveedor: "Proveedor",
    diseno: "Diseño",
    produccion: "Producción",
    logistica: "Logística",
    interna: "Interna",
    otra: "Otra",
  };
  const TIPOS_AUSENCIA = {
    vacaciones: "Vacaciones",
    incapacidad: "Incapacidad",
    cita_medica: "Cita médica",
    calamidad: "Calamidad doméstica",
    permiso: "Permiso",
    capacitacion: "Capacitación",
    otra: "Otra",
  };
  const ESTADOS_AUSENCIA = {
    solicitada: ["Por decidir", "warn"],
    aprobada: ["Aprobada", "good"],
    rechazada: ["Rechazada", "crit"],
    anulada: ["Anulada", "mute"],
  };
  const ACCIONES_DECISION = {
    aplazar: "Aplazar",
    reasignar: "Reasignar",
    suspender: "Suspender hasta una fecha",
    rechazar: "Rechazar el atraso",
  };
  const AVISOS_CAMBIO = {
    asignar: "Tarea asignada. Le llegó el aviso al operario.",
    reasignar: "Tarea reasignada. Le llegó el aviso al operario.",
    aplazar: "Tarea aplazada. Le llegó el aviso al operario.",
    suspender: "Tarea suspendida. Le llegó el aviso al operario.",
    reanudar: "Tarea reanudada. Le llegó el aviso al operario.",
    rechazar: "Atraso rechazado. Le llegó la respuesta al operario.",
    aprobada: "Solicitud aprobada. Le llegó el aviso al operario.",
    rechazada: "Solicitud rechazada. Le llegó la respuesta al operario.",
  };

  // Mensaje del servidor con la lista de problemas (400 de las reglas de la 8a-3).
  function textoError(r, porDefecto) {
    const c = (r && r.cuerpo) || {};
    return c.problemas && c.problemas.length ? c.problemas.join(" ") : c.error || porDefecto;
  }

  function sumarDiasClave(dia, dias) {
    const d = new Date(`${dia}T12:00:00Z`);
    return new Date(d.getTime() + dias * 86400000).toISOString().slice(0, 10);
  }

  // 'AAAA-MM-DDTHH:MM' de Colombia a ISO con su zona (Colombia no cambia de hora).
  const isoColombia = (local) => (local ? `${local}:00-05:00` : null);

  // "Hoy" en Colombia como AAAA-MM-DD (mínimo de las fechas de fin).
  function hoyColombia() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());
  }

  function textoHora(valor) {
    if (!valor) return "";
    return new Date(valor).toLocaleTimeString("es-CO", {
      timeZone: "America/Bogota",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  const textoPorcentaje = (p) => (p === null || p === undefined ? "—" : `${p} %`);

  // --- Miniaturas de las fotos (se cargan al abrir la lista de tareas) ---
  async function cargarMiniatura(img) {
    try {
      const r = await fetch(
        `/produccion/actividades/${img.dataset.actividad}/fotos/${img.dataset.foto}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!r.ok) throw new Error(String(r.status));
      img.src = URL.createObjectURL(await r.blob());
    } catch {
      img.closest("button").replaceWith(crear("span", "subtitulo", "Foto no disponible"));
    }
  }

  function cargarMiniaturas(raiz) {
    raiz.querySelectorAll("img[data-foto]:not([src])").forEach(cargarMiniatura);
  }

  function miniaturas(tarea) {
    const caja = crear("div", "miniaturas-tarea");
    tarea.fotos.forEach((foto) => {
      const img = crear("img");
      img.alt = `Foto de "${tarea.descripcion}"`;
      img.width = 72;
      img.height = 72;
      img.dataset.actividad = tarea.id;
      img.dataset.foto = foto.id;
      const ver = crear("button", "miniatura");
      ver.type = "button";
      ver.title = `${foto.nombre_archivo} · ${textoFechaHora(foto.created_at)}`;
      ver.setAttribute("aria-label", `Ver la foto ${foto.nombre_archivo}`);
      ver.append(img);
      ver.addEventListener("click", () => {
        if (img.src) window.open(img.src, "_blank", "noopener");
      });
      caja.append(ver);
    });
    return caja;
  }

  // Campo de texto largo (construirCampo solo arma input y select).
  function campoTexto(nombre, etiqueta, valor) {
    const div = crear("div", "campo campo-ancho");
    const label = crear("label", "", etiqueta);
    label.htmlFor = nombre;
    const area = crear("textarea");
    area.id = nombre;
    area.name = nombre;
    area.rows = 4;
    area.maxLength = 5000;
    area.value = valor || "";
    div.append(label, area);
    return div;
  }

  // --- Diálogo Asignar, Reasignar o Aplazar (PUT de la actividad; el servidor no deja una
  // fecha de fin anterior a hoy) ---
  function textoOperario(o) {
    const partes = [o.nombre];
    if (o.disponibilidad) partes.push(o.disponibilidad.texto);
    if (o.ocupado_hasta && o.ocupado_hasta.hasta) {
      partes.push(`ocupado hasta ${textoFechaHora(o.ocupado_hasta.hasta)}`);
    }
    return partes.join(" · ");
  }

  const TITULOS_DIALOGO = {
    asignar: ["Asignar", "Asignar"],
    reasignar: ["Reasignar", "Reasignar"],
    aplazar: ["Aplazar", "Aplazar"],
  };

  async function abrirDialogoTarea(actividad, modo, alListo) {
    const hoy = hoyColombia();
    const conOperario = modo !== "aplazar";
    let operarios = [];
    if (conOperario) {
      const r = await api("GET", "/produccion/asignables");
      operarios = (r.status === 200 ? r.cuerpo.operarios : []).filter(
        (o) => modo === "asignar" || o.id !== actividad.responsable_id
      );
    }
    const [titulo, textoBoton] = TITULOS_DIALOGO[modo];
    const dialogo = crear("dialog", "dialogo-actividad");
    dialogo.setAttribute("aria-label", `${titulo}: ${actividad.descripcion}`);
    const mensaje = crear("div");
    const form = crear("form", "dialogo-seccion");
    form.noValidate = true;
    form.dataset.sucioVigilado = "1";
    const grid = crear("div", "formulario-grid");
    const campos = [];
    if (conOperario) {
      campos.push({
        nombre: "responsable_id",
        etiqueta: "Operario",
        tipo: "select",
        requerido: true,
        opciones: [
          { valor: "", texto: "— Elige —" },
          ...operarios.map((o) => ({ valor: String(o.id), texto: textoOperario(o) })),
        ],
      });
    }
    if (modo === "asignar") {
      campos.push({
        nombre: "tiempo_estimado_min",
        etiqueta: "Tiempo estimado (minutos)",
        tipo: "number",
      });
    }
    campos.push(
      { nombre: "fecha_inicio", etiqueta: "Fecha de inicio", tipo: "date" },
      { nombre: "fecha_fin", etiqueta: "Fecha de fin", tipo: "date", requerido: modo !== "asignar" }
    );
    // Una fecha de fin ya pasada no se ofrece: hay que poner una desde hoy.
    const valores = {
      ...actividad,
      responsable_id: "",
      fecha_fin: actividad.fecha_fin && actividad.fecha_fin >= hoy ? actividad.fecha_fin : "",
    };
    campos.forEach((c) => grid.append(construirCampo(c, valores[c.nombre] ?? "")));
    grid.querySelector("[name=fecha_fin]").min = hoy;
    if (modo === "asignar") {
      grid.append(
        campoTexto("instrucciones", "Instrucciones para el operario", actividad.instrucciones)
      );
    }
    const guardar = crear("button", "boton boton-pequeno", textoBoton);
    guardar.type = "submit";
    const acciones = crear("div", "dialogo-acciones");
    acciones.append(
      guardar,
      boton("Cancelar", () => dialogo.close(), true)
    );
    form.append(grid, acciones);
    const nota = crear(
      "p",
      "subtitulo",
      modo === "aplazar"
        ? "La nueva fecha de fin no puede ser anterior a hoy. El cambio queda en la auditoría y le llega el aviso al operario."
        : "La fecha de fin no puede ser anterior a hoy. Le llega el aviso al operario."
    );
    dialogo.append(
      crear("h3", "", `${titulo}: ${actividad.descripcion}`),
      crear(
        "p",
        "subtitulo",
        `${actividad.codigo_pry} · ${FASES[actividad.fase] || actividad.fase}`
      ),
      nota,
      mensaje,
      form
    );
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const valor = (n) => (form.elements[n] ? form.elements[n].value.trim() : "");
      if (conOperario && !valor("responsable_id")) {
        mensaje.append(alerta("error", "Elige el operario."));
        return;
      }
      if (modo !== "asignar" && !valor("fecha_fin")) {
        mensaje.append(alerta("error", "Indica la fecha de fin."));
        return;
      }
      if (Boolean(valor("fecha_inicio")) !== Boolean(valor("fecha_fin"))) {
        mensaje.append(alerta("error", "Indica la fecha de inicio y la de fin, o ninguna."));
        return;
      }
      if (valor("fecha_fin") && valor("fecha_fin") < hoy) {
        mensaje.append(alerta("error", "La fecha de fin no puede ser anterior a hoy."));
        return;
      }
      if (valor("fecha_inicio") && valor("fecha_fin") < valor("fecha_inicio")) {
        mensaje.append(alerta("error", "La fecha de fin no puede ser anterior a la de inicio."));
        return;
      }
      const datos = {};
      if (conOperario) datos.responsable_id = Number(valor("responsable_id"));
      if (valor("tiempo_estimado_min"))
        datos.tiempo_estimado_min = Number(valor("tiempo_estimado_min"));
      if (valor("instrucciones")) datos.instrucciones = valor("instrucciones");
      if (valor("fecha_fin")) {
        datos.fecha_inicio = valor("fecha_inicio");
        datos.fecha_fin = valor("fecha_fin");
      }
      guardar.disabled = true;
      const g = await api(
        "PUT",
        `/proyectos/${actividad.proyecto_id}/actividades/${actividad.id}`,
        datos
      );
      guardar.disabled = false;
      if (g.status !== 200) {
        mensaje.append(alerta("error", g.cuerpo?.error || "No se pudo guardar."));
        return;
      }
      dialogo.close();
      await alListo(modo);
    });
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();
  }

  const abrirDialogoAsignar = (actividad, alListo) =>
    abrirDialogoTarea(actividad, "asignar", alListo);

  // --- Tarjeta de cada operario ---
  function itemTarea(t, alCambiar) {
    const li = crear("li", "tarea-panel");
    li.dataset.tarea = t.id;
    const [texto, tipo] = ESTADO_OPERARIO[t.estado_operario] || ESTADO_OPERARIO.pendiente;
    const linea = crear("div");
    linea.append(
      pill(texto, tipo),
      " ",
      enlaceActividad(t),
      crear("span", "subtitulo", ` · ${t.codigo_pry} · ${FASES[t.fase] || t.fase}`)
    );
    if (t.periodo_olvidado) linea.append(" ", pill("Tiempo abierto", "crit"));
    if (t.vencida) linea.append(" ", pill("Vencida", "crit"));
    else if (t.en_riesgo) linea.append(" ", pill("En riesgo", "warn"));
    if (t.novedades_detienen) linea.append(" ", pill("Detenida por novedad", "crit"));
    if (t.atraso_pendiente) linea.append(" ", pill("Atraso por decidir", "warn"));
    if (t.ausencia_que_afecta) linea.append(" ", pill("Afectada por una ausencia", "warn"));
    const tiempo = t.avance
      ? `${textoMinutos(t.minutos_trabajados)} de ${textoMinutos(t.tiempo_estimado_min)} (${t.avance.porcentaje} %)`
      : `${textoMinutos(t.minutos_trabajados)} · sin tiempo estimado`;
    const detalle = crear(
      "p",
      "subtitulo",
      `${tiempo} · Fin: ${textoFecha(t.fecha_fin)} · ${t.evidencias} evidencia(s)`
    );
    if (t.avance && t.avance.excedido) detalle.append(" ", pill("Pasó el estimado", "warn"));
    li.append(linea, detalle);
    if (t.estado_operario === "suspendida") {
      const nota = crear(
        "p",
        "subtitulo",
        `Suspendida hasta el ${textoFecha(t.suspendida_hasta)}${
          t.suspension_motivo ? `: ${t.suspension_motivo}` : ""
        }`
      );
      nota.dataset.destino = "suspension";
      li.append(nota);
    }
    if (t.fotos && t.fotos.length) li.append(miniaturas(t));
    if (t.estado_operario !== "por_aprobar") {
      const acciones = crear("div", "acciones-fila");
      const reasignar = boton(
        "Reasignar",
        () => abrirDialogoTarea(t, "reasignar", alCambiar),
        true
      );
      reasignar.setAttribute("aria-label", `Reasignar ${t.descripcion}`);
      const aplazar = boton("Aplazar", () => abrirDialogoTarea(t, "aplazar", alCambiar), true);
      aplazar.setAttribute("aria-label", `Aplazar ${t.descripcion}`);
      acciones.append(reasignar, aplazar);
      if (t.estado_operario === "suspendida") {
        const reanudar = boton("Reanudar", () => reanudarTarea(t, alCambiar), true);
        reanudar.setAttribute("aria-label", `Reanudar ${t.descripcion}`);
        acciones.append(reanudar);
      } else {
        const suspender = boton(
          "Suspender",
          () =>
            abrirDialogoDecision({ actividad: t, accionInicial: "suspender", alListo: alCambiar }),
          true
        );
        suspender.setAttribute("aria-label", `Suspender ${t.descripcion}`);
        acciones.append(suspender);
      }
      li.append(acciones);
    }
    return li;
  }

  // --- Fase 8a-3: decidir un atraso, suspender o reanudar una tarea ---
  // atraso: la alerta del atraso (con su propuesta); sin atraso, solo la acción inicial.
  async function abrirDialogoDecision({ actividad, atraso = null, accionInicial, alListo }) {
    const hoy = hoyColombia();
    const manana = sumarDiasClave(hoy, 1);
    const acciones = atraso ? Object.keys(ACCIONES_DECISION) : [accionInicial];
    let operarios = [];
    if (acciones.includes("reasignar")) {
      const r = await api("GET", "/produccion/asignables");
      operarios = (r.status === 200 ? r.cuerpo.operarios : []).filter(
        (o) => o.id !== actividad.responsable_id
      );
    }
    const dialogo = crear("dialog", "dialogo-actividad");
    const titulo = atraso
      ? `Decidir el atraso: ${actividad.descripcion}`
      : `${ACCIONES_DECISION[accionInicial]}: ${actividad.descripcion}`;
    dialogo.setAttribute("aria-label", titulo);
    const mensaje = crear("div");
    const form = crear("form", "dialogo-seccion");
    form.noValidate = true;
    const grid = crear("div", "formulario-grid");
    const finActual = actividad.fecha_fin && actividad.fecha_fin >= hoy ? actividad.fecha_fin : "";
    const campos = {
      accion: construirCampo(
        {
          nombre: "accion",
          etiqueta: "Qué hacer",
          tipo: "select",
          opciones: acciones.map((a) => ({ valor: a, texto: ACCIONES_DECISION[a] })),
        },
        accionInicial || acciones[0]
      ),
      responsable_id: construirCampo(
        {
          nombre: "responsable_id",
          etiqueta: "Reasignar a",
          tipo: "select",
          opciones: [
            { valor: "", texto: "— Elige —" },
            ...operarios.map((o) => ({ valor: String(o.id), texto: textoOperario(o) })),
          ],
        },
        ""
      ),
      suspendida_hasta: construirCampo(
        { nombre: "suspendida_hasta", etiqueta: "Se retoma el", tipo: "date" },
        manana
      ),
      fecha_fin: construirCampo(
        { nombre: "fecha_fin", etiqueta: "Nueva fecha de fin", tipo: "date" },
        (atraso && atraso.fecha_fin_propuesta) || finActual
      ),
    };
    campos.suspendida_hasta.querySelector("input").min = manana;
    campos.fecha_fin.querySelector("input").min = hoy;
    if (!atraso) campos.accion.hidden = true;
    Object.values(campos).forEach((c) => grid.append(c));
    const respuesta = campoTexto("respuesta", "Respuesta o motivo", "");
    grid.append(respuesta);
    const ayuda = crear("p", "subtitulo");
    const valor = (n) => (form.elements[n] ? form.elements[n].value.trim() : "");
    const pintarCampos = () => {
      const accion = valor("accion");
      campos.responsable_id.hidden = accion !== "reasignar";
      campos.suspendida_hasta.hidden = accion !== "suspender";
      campos.fecha_fin.hidden = accion === "rechazar";
      ayuda.textContent = {
        aplazar: "La nueva fecha de fin debe ser posterior a la actual y desde hoy.",
        reasignar: "El periodo abierto del operario actual se cierra. Las fechas, desde hoy.",
        suspender:
          "La tarea no se trabaja hasta la fecha en que se retoma; ese día le llega el aviso al operario. Escribe el motivo. La fecha de fin, igual o posterior al regreso.",
        rechazar: "Escribe la respuesta al operario. La tarea sigue igual.",
      }[accion];
    };
    form.addEventListener("change", (e) => {
      if (e.target.name === "accion") pintarCampos();
      if (e.target.name === "suspendida_hasta" && valor("fecha_fin") < valor("suspendida_hasta")) {
        form.elements.fecha_fin.value = valor("suspendida_hasta");
      }
    });
    const guardar = crear("button", "boton boton-pequeno", "Guardar decisión");
    guardar.type = "submit";
    const botones = crear("div", "dialogo-acciones");
    botones.append(
      guardar,
      boton("Cancelar", () => dialogo.close(), true)
    );
    form.append(grid, ayuda, botones);
    const partes = [
      crear("h3", "", titulo),
      crear(
        "p",
        "subtitulo",
        `${actividad.codigo_pry} · ${FASES[actividad.fase] || actividad.fase} · fin actual ${textoFecha(actividad.fecha_fin)}`
      ),
    ];
    if (atraso) {
      partes.push(
        crear(
          "p",
          "",
          `${atraso.operario} · ${CAUSAS_ATRASO[atraso.causa] || atraso.causa} · pide hasta el ${textoFecha(atraso.fecha_fin_propuesta)}`
        ),
        crear("blockquote", "justificacion", atraso.justificacion)
      );
    }
    dialogo.append(...partes, mensaje, form);
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const accion = valor("accion");
      const datos = { accion };
      if (accion === "reasignar") {
        if (!valor("responsable_id")) {
          mensaje.append(alerta("error", "Elige a quién se reasigna."));
          return;
        }
        datos.responsable_id = Number(valor("responsable_id"));
      }
      if (accion === "suspender") datos.suspendida_hasta = valor("suspendida_hasta");
      if (accion !== "rechazar" && valor("fecha_fin")) datos.fecha_fin = valor("fecha_fin");
      if (valor("respuesta")) datos.respuesta = valor("respuesta");
      if ((accion === "suspender" || accion === "rechazar") && !datos.respuesta) {
        mensaje.append(alerta("error", "Escribe el motivo o la respuesta."));
        return;
      }
      guardar.disabled = true;
      const ruta = atraso
        ? `/produccion/atrasos/${atraso.atraso_id}/decision`
        : `/produccion/actividades/${actividad.id}/decision`;
      const g = await api("POST", ruta, datos);
      guardar.disabled = false;
      if (g.status !== 200) {
        mensaje.append(alerta("error", textoError(g, "No se pudo guardar la decisión.")));
        return;
      }
      dialogo.close();
      await alListo(accion);
    });
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    pintarCampos();
    dialogo.showModal();
  }

  async function reanudarTarea(t, alListo) {
    if (
      !window.confirm(`¿Reanudar ahora "${t.descripcion}"? El operario puede iniciarla de una vez.`)
    ) {
      return;
    }
    const r = await api("POST", `/produccion/actividades/${t.id}/decision`, {
      accion: "reanudar",
    });
    if (r.status !== 200) {
      window.alert(textoError(r, "No se pudo reanudar."));
      return;
    }
    await alListo("reanudar");
  }

  // Aprobar o rechazar una corrección de tiempo o una ausencia (rechazar pide la respuesta).
  function abrirDialogoAprobar({ titulo, detalle, ruta, alListo }) {
    const dialogo = crear("dialog", "dialogo-actividad");
    dialogo.setAttribute("aria-label", titulo);
    const mensaje = crear("div");
    const respuesta = campoTexto("respuesta_solicitud", "Respuesta (obligatoria al rechazar)", "");
    const area = respuesta.querySelector("textarea");
    const enviar = async (aprobar) => {
      mensaje.replaceChildren();
      const texto = area.value.trim();
      if (!aprobar && !texto) {
        mensaje.append(alerta("error", "Escribe la respuesta para rechazar."));
        return;
      }
      const datos = { aprobar };
      if (texto) datos.respuesta = texto;
      const r = await api("POST", ruta, datos);
      if (r.status !== 200) {
        mensaje.append(alerta("error", textoError(r, "No se pudo guardar.")));
        return;
      }
      dialogo.close();
      await alListo(aprobar ? "aprobada" : "rechazada");
    };
    const botones = crear("div", "dialogo-acciones");
    botones.append(
      boton("Aprobar", () => enviar(true)),
      boton("Rechazar", () => enviar(false), true),
      boton("Cancelar", () => dialogo.close(), true)
    );
    dialogo.append(
      crear("h3", "", titulo),
      ...detalle.map((d) => (typeof d === "string" ? crear("p", "", d) : d)),
      mensaje,
      respuesta,
      botones
    );
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();
  }

  function decidirAlerta(a, alCambiar) {
    const actividad = {
      id: a.actividad_id,
      proyecto_id: a.proyecto_id,
      fase: a.fase,
      codigo_pry: a.codigo_pry,
      descripcion: a.descripcion,
      fecha_fin: a.fecha_fin,
      responsable_id: a.operario_id,
    };
    if (a.tipo === "atraso") {
      return abrirDialogoDecision({
        actividad,
        atraso: a,
        accionInicial: "aplazar",
        alListo: alCambiar,
      });
    }
    if (a.tipo === "correccion") {
      return abrirDialogoAprobar({
        titulo: `Corrección de tiempo: ${a.descripcion}`,
        detalle: [
          `${a.operario} · ${a.codigo_pry}`,
          `Registrado: ${textoFechaHora(a.inicio_actual)} → ${a.fin_actual ? textoFechaHora(a.fin_actual) : "sigue abierto"}`,
          `Propone: ${textoFechaHora(a.inicio_propuesto)} → ${textoFechaHora(a.fin_propuesto)}`,
          crear("blockquote", "justificacion", a.justificacion),
        ],
        ruta: `/produccion/correcciones/${a.correccion_id}/decision`,
        alListo: alCambiar,
      });
    }
    return abrirDialogoAprobar({
      titulo: `Ausencia de ${a.operario}`,
      detalle: [
        `${TIPOS_AUSENCIA[a.tipo_ausencia] || a.tipo_ausencia}: ${textoFechaHora(a.desde)} → ${textoFechaHora(a.hasta)}`,
        crear("blockquote", "justificacion", a.justificacion),
        "Si la apruebas, su capacidad se descuenta en el panel y las tareas que se cruzan salen en las alertas.",
      ],
      ruta: `/produccion/ausencias/${a.ausencia_id}/decision`,
      alListo: alCambiar,
    });
  }

  function bloqueIndicadores(ind, periodo) {
    const caja = crear("div", "indicadores-operario");
    caja.dataset.destino = "indicadores";
    caja.append(
      crear(
        "p",
        "subtitulo",
        periodo === "mes" ? "Indicadores del mes" : "Indicadores de la semana"
      )
    );
    const lista = crear("dl");
    [
      [
        "Plazo",
        textoPorcentaje(ind.plazo.porcentaje),
        `${ind.plazo.a_tiempo} de ${ind.plazo.total} a tiempo`,
      ],
      [
        "Plan",
        textoPorcentaje(ind.plan.porcentaje),
        `${ind.plan.cumplidas} de ${ind.plan.total} que vencían`,
      ],
      [
        "Eficiencia",
        textoPorcentaje(ind.eficiencia.porcentaje),
        "estimado ÷ real de lo finalizado",
      ],
      [
        "Utilización",
        textoPorcentaje(ind.utilizacion.porcentaje),
        `${textoMinutos(ind.utilizacion.minutos)} de ${textoMinutos(ind.utilizacion.laborables)}`,
      ],
      ["Fuera de jornada", textoMinutos(ind.minutos_fuera_jornada), "posibles horas extra"],
      ["Detenido", textoMinutos(ind.detenido.total), "por novedades, en la jornada"],
      ["Reprocesos", String(ind.reprocesos), "críticas devueltas"],
    ].forEach(([nombre, valor, nota]) => {
      const fila = crear("div");
      const dd = crear("dd", "", valor);
      dd.append(crear("span", "subtitulo", nota));
      fila.append(crear("dt", "", nombre), dd);
      lista.append(fila);
    });
    caja.append(lista);
    return caja;
  }

  function tarjetaOperario(o, { periodo, completo, alCambiar, abrir }) {
    const tarjeta = crear("article", "tarjeta-operario");
    tarjeta.dataset.operario = o.id;
    tarjeta.append(crear("h3", "", o.nombre), crear("p", "subtitulo", o.cargo));

    const ahora = crear("div", "cifras-operario");
    ahora.dataset.destino = "disponibilidad";
    ahora.append(pill(o.disponibilidad.texto, TIPO_DISPONIBILIDAD[o.disponibilidad.clave]));
    if (o.disponibilidad.fuera_de_jornada) ahora.append(pill("Fuera de la jornada", "warn"));
    if (o.disponibilidad.ausencia) {
      const au = o.disponibilidad.ausencia;
      ahora.append(
        crear(
          "span",
          "subtitulo",
          ` ${TIPOS_AUSENCIA[au.tipo] || au.tipo} hasta ${textoFechaHora(au.hasta)}`
        )
      );
    }
    tarjeta.append(ahora);
    const actual = o.disponibilidad.tarea_actual;
    if (actual) {
      const p = crear("p", "tarea-actual");
      const enlace = enlaceActividad(actual);
      p.append(
        "En ",
        enlace,
        crear(
          "span",
          "subtitulo",
          ` · ${actual.codigo_pry} ${actual.nombre_proyecto} · desde las ${textoHora(actual.desde)}`
        )
      );
      tarjeta.append(p);
    }

    const ocupado = o.ocupado_hasta;
    const carga = o.carga_7_dias;
    const plan = crear("p", "subtitulo");
    plan.dataset.destino = "ocupado_hasta";
    plan.textContent = ocupado.hasta
      ? `Ocupado hasta ${textoFechaHora(ocupado.hasta)} (${textoMinutos(ocupado.minutos_restantes)} por hacer)`
      : "Sin trabajo estimado pendiente";
    if (ocupado.sin_estimado) plan.textContent += ` · ${ocupado.sin_estimado} sin tiempo estimado`;
    plan.textContent += ` · Carga 7 días: ${textoPorcentaje(carga.porcentaje)}`;
    tarjeta.append(plan);

    if (completo) {
      tarjeta.append(
        crear(
          "p",
          "subtitulo",
          `Hoy: ${textoMinutos(o.minutos_hoy)} de ${textoMinutos(o.meta_hoy)} · Semana: ${textoMinutos(o.minutos_semana)} de ${textoMinutos(o.meta_semana)}`
        ),
        crear(
          "p",
          "subtitulo",
          o.ultimo_registro
            ? `Último registro desde el celular: ${textoFechaHora(o.ultimo_registro)}`
            : "Sin registros desde el celular"
        )
      );
    }

    const cifras = crear("div", "cifras-operario");
    [
      ["En curso", o.en_curso, "info"],
      ["En pausa", o.en_pausa, "warn"],
      ["Pendientes", o.pendientes, "mute"],
      ["Vencidas", o.vencidas, "crit"],
      ["Por aprobar", o.por_aprobar, "warn"],
      ["Suspendidas", o.suspendidas, "mute"],
      ["Novedades abiertas", o.novedades_abiertas, "crit"],
    ].forEach(([texto, n, tipo]) => {
      if (n) cifras.append(pill(`${texto}: ${n}`, tipo));
    });
    if (!cifras.hasChildNodes()) cifras.append(pill("Sin tareas abiertas", "good"));
    tarjeta.append(cifras);
    if (completo && o.indicadores) tarjeta.append(bloqueIndicadores(o.indicadores, periodo));

    if (o.tareas.length) {
      const detalle = crear("details");
      detalle.append(crear("summary", "", `Ver sus ${o.tareas.length} tarea(s)`));
      const lista = crear("ul", "lista-tareas-panel");
      o.tareas.forEach((t) => lista.append(itemTarea(t, alCambiar)));
      detalle.append(lista);
      detalle.addEventListener("toggle", () => {
        if (detalle.open) cargarMiniaturas(detalle);
      });
      if (abrir) detalle.open = true;
      tarjeta.append(detalle);
    }
    return tarjeta;
  }

  // Detalle de cada alerta, después de la tarea.
  function detalleAlerta(a) {
    if (a.tipo === "periodo_abierto") return ` · desde ${textoFechaHora(a.desde)}`;
    if (a.tipo === "atraso") {
      return ` · ${CAUSAS_ATRASO[a.causa] || a.causa} · pide hasta el ${textoFecha(a.fecha_fin_propuesta)}`;
    }
    if (a.tipo === "correccion") {
      return ` · propone ${textoFechaHora(a.inicio_propuesto)} → ${textoFechaHora(a.fin_propuesto)}`;
    }
    if (a.tipo === "afectada_ausencia") {
      const au = a.ausencia;
      return ` · ${TIPOS_AUSENCIA[au.tipo] || au.tipo} ${textoFechaHora(au.desde)} → ${textoFechaHora(au.hasta)} · fin ${textoFecha(a.fecha_fin)}`;
    }
    return ` · fin ${textoFecha(a.fecha_fin)}`;
  }

  function listaAlertas(alertas, alCambiar) {
    const lista = crear("ul", "alertas-produccion");
    lista.dataset.destino = "alertas";
    alertas.forEach((a) => {
      const [texto, tipo] = ALERTAS[a.tipo] || [a.tipo, "warn"];
      const li = crear("li");
      li.dataset.alerta = a.tipo;
      li.append(pill(texto, tipo), " ");
      if (a.tipo === "ausencia") {
        li.append(
          crear("b", "", a.operario),
          crear(
            "span",
            "subtitulo",
            ` · ${TIPOS_AUSENCIA[a.tipo_ausencia] || a.tipo_ausencia} · ${textoFechaHora(a.desde)} → ${textoFechaHora(a.hasta)}`
          )
        );
      } else {
        li.append(
          enlaceActividad({
            id: a.actividad_id,
            proyecto_id: a.proyecto_id,
            descripcion: a.descripcion,
          }),
          crear("span", "subtitulo", ` · ${a.codigo_pry} · ${a.operario}${detalleAlerta(a)}`)
        );
      }
      if (["atraso", "correccion", "ausencia"].includes(a.tipo)) {
        li.append(crear("blockquote", "justificacion", a.justificacion));
        const decidir = boton("Decidir", () => decidirAlerta(a, alCambiar), true);
        decidir.setAttribute("aria-label", `Decidir: ${texto} de ${a.operario}`);
        li.append(decidir, " ");
      }
      if (a.actividad_id) {
        const ver = crear("a", "", "Ver operario");
        ver.href = `#/produccion?operario=${a.operario_id}&tarea=${a.actividad_id}`;
        li.append(" ", ver);
      }
      lista.append(li);
    });
    return lista;
  }

  // Filtros del panel: periodo (lo calcula el servidor), proyecto, etapa y operario (aquí).
  function filtrosPanel(datos, filtros, alCambiar) {
    const proyectos = new Map();
    const fases = new Set();
    datos.operarios.forEach((o) =>
      o.tareas.forEach((t) => {
        proyectos.set(String(t.proyecto_id), t.codigo_pry);
        fases.add(t.fase);
      })
    );
    datos.por_asignar.forEach((a) => {
      proyectos.set(String(a.proyecto_id), a.codigo_pry);
      fases.add(a.fase);
    });
    const caja = crear("div", "formulario-grid filtros-produccion");
    const campos = [
      datos.alcance === "completo" && {
        nombre: "filtro_periodo",
        etiqueta: "Indicadores de",
        tipo: "select",
        opciones: [
          { valor: "semana", texto: "Esta semana" },
          { valor: "mes", texto: "Este mes" },
        ],
        valor: datos.periodo,
      },
      {
        nombre: "filtro_proyecto",
        etiqueta: "Proyecto",
        tipo: "select",
        opciones: [
          { valor: "", texto: "Todos" },
          ...[...proyectos].map(([valor, texto]) => ({ valor, texto })),
        ],
        valor: filtros.proyecto,
      },
      {
        nombre: "filtro_etapa",
        etiqueta: "Etapa",
        tipo: "select",
        opciones: [
          { valor: "", texto: "Todas" },
          ...Object.entries(FASES)
            .filter(([valor]) => fases.has(valor))
            .map(([valor, texto]) => ({ valor, texto })),
        ],
        valor: filtros.etapa,
      },
      {
        nombre: "filtro_operario",
        etiqueta: "Operario",
        tipo: "select",
        opciones: [
          { valor: "", texto: "Todos" },
          ...datos.operarios.map((o) => ({ valor: String(o.id), texto: o.nombre })),
        ],
        valor: filtros.operario,
      },
    ].filter(Boolean);
    campos.forEach((c) => caja.append(construirCampo(c, c.valor || "")));
    caja.addEventListener("change", () => {
      const valor = (n) => (caja.querySelector(`[name=${n}]`) || {}).value || "";
      alCambiar({
        periodo: valor("filtro_periodo") || datos.periodo,
        proyecto: valor("filtro_proyecto"),
        etapa: valor("filtro_etapa"),
        operario: valor("filtro_operario"),
      });
    });
    return caja;
  }

  // filtros: { periodo, proyecto, etapa, operario, tarea } (operario y tarea llegan de un aviso:
  // #/produccion?operario=ID&tarea=ID).
  async function vistaTableroProduccion({ resultado = null, ...opciones } = {}) {
    const filtros = {
      periodo: opciones.periodo || "semana",
      proyecto: opciones.proyecto ? String(opciones.proyecto) : "",
      etapa: opciones.etapa || "",
      operario: opciones.operario ? String(opciones.operario) : "",
      tarea: opciones.tarea ? String(opciones.tarea) : "",
    };
    marcarMenu("produccion-tablero");
    mostrarCargando();
    const r = await api("GET", `/produccion/tablero?periodo=${filtros.periodo}`);
    contenido.replaceChildren(encabezado("Producción"));
    if (r.status !== 200) {
      contenido.append(alerta("error", r.cuerpo?.error || "No se pudo cargar el tablero."));
      return;
    }
    if (resultado) contenido.append(alerta(resultado.tipo, resultado.aviso));
    const datos = r.cuerpo;
    const completo = datos.alcance === "completo";
    if (!completo) {
      contenido.append(
        alerta(
          "aviso",
          "Ves los operarios y las tareas de las etapas de las que eres responsable. Los indicadores por persona los ven los supervisores de producción y Calidad."
        )
      );
    }
    const recargar = (aviso) => vistaTableroProduccion({ ...filtros, resultado: aviso });
    const alCambiar = (modo) =>
      recargar({ tipo: "ok", aviso: AVISOS_CAMBIO[modo] || AVISOS_CAMBIO.asignar });
    contenido.append(
      filtrosPanel(datos, filtros, (nuevos) => vistaTableroProduccion({ ...nuevos }))
    );

    // Las alertas de ausencia no son de una tarea: solo las filtra el operario.
    const cumple = (t) =>
      t.tipo === "ausencia" ||
      ((!filtros.proyecto || String(t.proyecto_id) === filtros.proyecto) &&
        (!filtros.etapa || t.fase === filtros.etapa));
    const operarios = datos.operarios
      .filter((o) => !filtros.operario || String(o.id) === filtros.operario)
      .map((o) => ({ ...o, tareas: o.tareas.filter(cumple) }))
      .filter((o) => !(filtros.proyecto || filtros.etapa) || o.tareas.length);
    const alertas = datos.alertas.filter(
      (a) => (!filtros.operario || String(a.operario_id) === filtros.operario) && cumple(a)
    );

    contenido.append(crear("h3", "", `Alertas (${alertas.length})`));
    contenido.append(
      alertas.length
        ? listaAlertas(alertas, alCambiar)
        : alerta("ok", "Nada por decidir y sin tareas en riesgo ni vencidas.")
    );

    contenido.append(
      crear("h3", "", "Operarios"),
      crear(
        "p",
        "subtitulo",
        "Jornada: lunes a viernes de 7:30 a 12:00 y de 14:00 a 17:30 (8 h al día), sin festivos. «Ocupado hasta» reparte en la jornada lo que falta del tiempo estimado de sus tareas."
      )
    );
    contenido.append(
      operarios.length
        ? (() => {
            const rejilla = crear("div", "tablero-operarios");
            operarios.forEach((o) =>
              rejilla.append(
                tarjetaOperario(o, {
                  periodo: datos.periodo,
                  completo,
                  alCambiar,
                  abrir: filtros.operario === String(o.id),
                })
              )
            );
            return rejilla;
          })()
        : alerta(
            "aviso",
            datos.operarios.length
              ? "Ningún operario coincide con los filtros."
              : completo
                ? "Todavía no hay operarios activos. Créalos en la pestaña Operarios."
                : "No hay operarios con tareas en tus etapas."
          )
    );
    // Desde un aviso: lleva a la tarjeta y resalta la tarea.
    if (filtros.operario) {
      const tarjeta = contenido.querySelector(`[data-operario="${filtros.operario}"]`);
      const tarea = filtros.tarea && contenido.querySelector(`[data-tarea="${filtros.tarea}"]`);
      if (tarjeta) {
        cargarMiniaturas(tarjeta);
        (tarea || tarjeta).classList.add("destino-resaltado");
        (tarea || tarjeta).scrollIntoView({ block: "center" });
      }
    }

    const porAsignar = datos.por_asignar.filter(cumple);
    contenido.append(
      crear("h3", "", `Por asignar (${porAsignar.length})`),
      crear(
        "p",
        "subtitulo",
        "Actividades de la etapa actual de los proyectos activos que no tienen responsable. Asignar a un operario lo hacen los supervisores de producción y el responsable de la etapa."
      )
    );
    contenido.append(
      porAsignar.length
        ? tabla(
            ["Proyecto", "Etapa", "Actividad", "Fechas", ""],
            porAsignar.map((a) => {
              const asignar = boton("Asignar", () => abrirDialogoAsignar(a, alCambiar), true);
              asignar.setAttribute("aria-label", `Asignar ${a.descripcion}`);
              return [
                a.codigo_pry,
                FASES[a.fase] || a.fase,
                enlaceActividad(a),
                a.fecha_inicio || a.fecha_fin
                  ? `${textoFecha(a.fecha_inicio)} → ${textoFecha(a.fecha_fin)}`
                  : "—",
                asignar,
              ];
            })
          )
        : alerta("ok", "No hay actividades por asignar.")
    );
  }

  // --- Novedades ---
  function tarjetaNovedad(n, recargar) {
    const tarjeta = crear("article", "tarjeta-ancha");
    tarjeta.dataset.novedad = n.id;
    const marcas = crear("div", "cifras-operario");
    marcas.append(
      pill(
        TIPOS_NOVEDAD[n.tipo] || n.tipo,
        ["material_no_conforme", "seguridad"].includes(n.tipo) ? "crit" : "warn"
      )
    );
    if (n.detiene) marcas.append(pill("Detuvo la tarea", "crit"));
    marcas.append(n.atendida_en ? pill("Atendida", "good") : pill("Abierta", "warn"));
    const actividad = enlaceActividad({
      id: n.actividad_id,
      proyecto_id: n.proyecto_id,
      descripcion: n.actividad_descripcion,
    });
    const linea = crear("p");
    linea.append(
      actividad,
      crear(
        "span",
        "subtitulo",
        ` · ${n.codigo_pry} · ${n.usuario_nombre} · ${textoFechaHora(n.registrada_en)}`
      )
    );
    tarjeta.append(marcas, linea, crear("p", "", n.descripcion));
    if (Number(n.fotos) > 0) {
      const verFotos = boton(
        `Fotos (${n.fotos})`,
        () => {
          verFotos.remove();
          const seccion = contenidoEvidencias("actividad_novedades", n.id, () => {});
          seccion.querySelectorAll("form").forEach((f) => (f.dataset.sucioVigilado = "1"));
          tarjeta.append(seccion);
        },
        true
      );
      tarjeta.append(verFotos);
    }
    if (n.atendida_en) {
      tarjeta.append(
        crear(
          "p",
          "subtitulo",
          `Respuesta de ${n.atendida_por_nombre} (${textoFechaHora(n.atendida_en)}): ${n.respuesta}`
        )
      );
      return tarjeta;
    }
    const mensaje = crear("div");
    const form = crear("form");
    form.noValidate = true;
    form.dataset.sucioVigilado = "1";
    const respuesta = crear("textarea");
    respuesta.name = "respuesta";
    respuesta.rows = 2;
    respuesta.maxLength = 1000;
    respuesta.setAttribute("aria-label", "Respuesta al operario");
    respuesta.placeholder = "Respuesta al operario (qué se hace y cuándo)";
    const enviar = crear("button", "boton boton-pequeno", "Responder y marcar atendida");
    enviar.type = "submit";
    form.append(respuesta, enviar);
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      if (!respuesta.value.trim()) {
        mensaje.append(alerta("error", "Escribe la respuesta."));
        return;
      }
      enviar.disabled = true;
      const r = await api("POST", `/produccion/novedades/${n.id}/respuesta`, {
        respuesta: respuesta.value.trim(),
      });
      enviar.disabled = false;
      if (r.status !== 200) {
        mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo responder."));
        return;
      }
      await recargar({ tipo: "ok", aviso: "Novedad atendida. Le llegó la respuesta al operario." });
    });
    tarjeta.append(mensaje, form);
    return tarjeta;
  }

  async function vistaNovedadesProduccion({
    estado = "abiertas",
    tipo = "",
    resultado = null,
  } = {}) {
    marcarMenu("produccion-novedades");
    mostrarCargando();
    const consulta = new URLSearchParams({ estado });
    if (tipo) consulta.set("tipo", tipo);
    const r = await api("GET", `/produccion/novedades?${consulta}`);
    contenido.replaceChildren(encabezado("Novedades de producción"));
    if (r.status !== 200) {
      contenido.append(alerta("error", r.cuerpo?.error || "No se pudieron cargar las novedades."));
      return;
    }
    if (resultado) contenido.append(alerta(resultado.tipo, resultado.aviso));
    const filtros = crear("div", "formulario-grid");
    const filtroEstado = construirCampo(
      {
        nombre: "filtro_estado",
        etiqueta: "Qué mostrar",
        tipo: "select",
        opciones: [
          { valor: "abiertas", texto: "Abiertas" },
          { valor: "atendidas", texto: "Atendidas" },
          { valor: "todas", texto: "Todas" },
        ],
      },
      estado
    );
    const filtroTipo = construirCampo(
      {
        nombre: "filtro_tipo",
        etiqueta: "Tipo",
        tipo: "select",
        opciones: [
          { valor: "", texto: "Todos" },
          ...Object.entries(TIPOS_NOVEDAD).map(([valor, texto]) => ({ valor, texto })),
        ],
      },
      tipo
    );
    filtros.append(filtroEstado, filtroTipo);
    filtros.addEventListener("change", () =>
      vistaNovedadesProduccion({
        estado: filtros.querySelector("[name=filtro_estado]").value,
        tipo: filtros.querySelector("[name=filtro_tipo]").value,
      })
    );
    contenido.append(filtros);
    const recargar = (res) => vistaNovedadesProduccion({ estado, tipo, resultado: res });
    const lista = r.cuerpo.novedades;
    if (!lista.length) {
      contenido.append(
        alerta("ok", estado === "abiertas" ? "No hay novedades abiertas." : "No hay novedades.")
      );
      return;
    }
    lista.forEach((n) => contenido.append(tarjetaNovedad(n, recargar)));
  }

  // Textos que comparte la ventana de la actividad (produccionActividad.js).
  // --- Ausencias (Fase 8a-3, gestionar_ausencias) ---
  async function abrirSoportes(a) {
    const r = await api("GET", `/produccion/ausencias/${a.id}/soportes`);
    if (r.status !== 200) {
      window.alert(textoError(r, "No se pudo abrir el soporte."));
      return;
    }
    for (const archivo of r.cuerpo.archivos) {
      const respuesta = await fetch(`/produccion/ausencias/${a.id}/soporte/${archivo.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (respuesta.ok) window.open(URL.createObjectURL(await respuesta.blob()), "_blank");
    }
  }

  function subirSoporte(a, alListo) {
    const entrada = crear("input");
    entrada.type = "file";
    entrada.accept = "image/*,application/pdf";
    entrada.addEventListener("change", async () => {
      const archivo = entrada.files[0];
      if (!archivo) return;
      const formulario = new FormData();
      formulario.append("archivo", archivo, archivo.name);
      const respuesta = await fetch(`/produccion/ausencias/${a.id}/soporte`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formulario,
      });
      if (!respuesta.ok) {
        const cuerpo = await respuesta.json().catch(() => null);
        window.alert((cuerpo && cuerpo.error) || "No se pudo subir el soporte.");
        return;
      }
      await alListo({ tipo: "ok", aviso: "Soporte subido." });
    });
    entrada.click();
  }

  async function anularAusencia(a, alListo) {
    const motivo = window.prompt("¿Por qué se anula esta ausencia? (opcional)", "");
    if (motivo === null) return;
    const datos = motivo.trim() ? { respuesta: motivo.trim() } : {};
    const r = await api("POST", `/produccion/ausencias/${a.id}/anulacion`, datos);
    if (r.status !== 200) {
      window.alert(textoError(r, "No se pudo anular."));
      return;
    }
    await alListo({ tipo: "ok", aviso: "Ausencia anulada. Le llegó el aviso al operario." });
  }

  // Registrar: queda aprobada; las horas por defecto son las de la jornada.
  function formularioAusencia(operarios, alListo) {
    const detalle = crear("details", "tarjeta-ancha");
    detalle.dataset.destino = "registrar-ausencia";
    detalle.append(crear("summary", "", "Registrar una ausencia"));
    const form = crear("form", "formulario-grid");
    form.noValidate = true;
    const manana = sumarDiasClave(hoyColombia(), 1);
    [
      {
        nombre: "usuario_id",
        etiqueta: "Operario",
        tipo: "select",
        requerido: true,
        opciones: [
          { valor: "", texto: "— Elige —" },
          ...operarios.map((o) => ({ valor: String(o.id), texto: o.nombre })),
        ],
      },
      {
        nombre: "tipo",
        etiqueta: "Tipo",
        tipo: "select",
        requerido: true,
        opciones: [
          { valor: "", texto: "— Elige —" },
          ...Object.entries(TIPOS_AUSENCIA).map(([valor, texto]) => ({ valor, texto })),
        ],
      },
      { nombre: "desde", etiqueta: "Desde", tipo: "datetime-local", requerido: true },
      { nombre: "hasta", etiqueta: "Hasta", tipo: "datetime-local", requerido: true },
    ].forEach((c) =>
      form.append(
        construirCampo(c, { desde: `${manana}T07:30`, hasta: `${manana}T17:30` }[c.nombre] || "")
      )
    );
    form.append(campoTexto("justificacion", "Justificación (sin diagnósticos)", ""));
    const mensaje = crear("div");
    const guardar = crear("button", "boton boton-pequeno", "Registrar");
    guardar.type = "submit";
    form.append(mensaje, guardar);
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const valor = (n) => form.elements[n].value.trim();
      if (!valor("usuario_id") || !valor("tipo") || !valor("desde") || !valor("hasta")) {
        mensaje.append(alerta("error", "Elige el operario, el tipo y las fechas."));
        return;
      }
      guardar.disabled = true;
      const r = await api("POST", "/produccion/ausencias", {
        usuario_id: Number(valor("usuario_id")),
        tipo: valor("tipo"),
        desde: isoColombia(valor("desde")),
        hasta: isoColombia(valor("hasta")),
        justificacion: valor("justificacion"),
      });
      guardar.disabled = false;
      if (r.status !== 201) {
        mensaje.append(alerta("error", textoError(r, "No se pudo registrar.")));
        return;
      }
      await alListo({
        tipo: "ok",
        aviso: "Ausencia registrada y aprobada. Le llegó el aviso al operario.",
      });
    });
    detalle.append(
      crear(
        "p",
        "subtitulo",
        "Queda aprobada y descuenta la capacidad del operario. El soporte se sube después en la lista."
      ),
      form
    );
    return detalle;
  }

  function celdaSoporte(a, recargar) {
    const caja = crear("div", "acciones-fila");
    if (!a.puede_ver_soporte) {
      caja.append(a.soportes ? crear("span", "subtitulo", `Reservado (${a.soportes})`) : "—");
    } else if (a.soportes) {
      caja.append(boton(`Ver soporte (${a.soportes})`, () => abrirSoportes(a), true));
    }
    if (a.estado !== "anulada" && a.estado !== "rechazada") {
      caja.append(boton("Subir soporte", () => subirSoporte(a, recargar), true));
    }
    return caja;
  }

  async function horasFueraDeJornada(mes) {
    const caja = crear("section", "tarjeta-ancha");
    caja.dataset.destino = "fuera-de-jornada";
    const r = await api("GET", `/produccion/fuera-de-jornada${mes ? `?mes=${mes}` : ""}`);
    if (r.status !== 200) {
      caja.append(alerta("error", textoError(r, "No se pudieron calcular las horas.")));
      return caja;
    }
    const selector = construirCampo(
      { nombre: "mes_nomina", etiqueta: "Mes", tipo: "month" },
      r.cuerpo.mes
    );
    selector.querySelector("input").addEventListener("change", async (e) => {
      caja.replaceWith(await horasFueraDeJornada(e.target.value));
    });
    caja.append(
      crear("h3", "", "Horas fuera de la jornada (para la nómina)"),
      crear(
        "p",
        "subtitulo",
        "Tiempo registrado en el almuerzo, antes de las 7:30, después de las 17:30, los fines de semana y los festivos."
      ),
      selector,
      tabla(
        ["Operario", "Dentro de la jornada", "Fuera de la jornada"],
        r.cuerpo.operarios.map((o) => [
          o.nombre,
          textoMinutos(o.minutos_dentro),
          textoMinutos(o.minutos_fuera),
        ])
      )
    );
    return caja;
  }

  async function vistaAusenciasProduccion({
    resultado = null,
    estado = "todas",
    operario = "",
  } = {}) {
    marcarMenu("produccion-ausencias");
    mostrarCargando();
    const q = new URLSearchParams({ estado });
    if (operario) q.set("usuario_id", operario);
    const r = await api("GET", `/produccion/ausencias?${q}`);
    contenido.replaceChildren(encabezado("Producción"));
    if (r.status !== 200) {
      contenido.append(alerta("error", r.cuerpo?.error || "No se pudieron cargar las ausencias."));
      return;
    }
    if (resultado) contenido.append(alerta(resultado.tipo, resultado.aviso));
    const { ausencias, operarios } = r.cuerpo;
    const recargar = (aviso) => vistaAusenciasProduccion({ estado, operario, resultado: aviso });
    contenido.append(
      crear("h3", "", "Ausencias de los operarios"),
      crear(
        "p",
        "subtitulo",
        "Las aprobadas descuentan la capacidad del operario en el panel. El soporte lo ven solo el operario, Talento Humano y SST."
      ),
      formularioAusencia(operarios, recargar)
    );
    const filtros = crear("div", "formulario-grid filtros-produccion");
    [
      {
        nombre: "filtro_estado",
        etiqueta: "Estado",
        tipo: "select",
        opciones: [
          { valor: "todas", texto: "Todas" },
          ...Object.entries(ESTADOS_AUSENCIA).map(([valor, [texto]]) => ({ valor, texto })),
        ],
        valor: estado,
      },
      {
        nombre: "filtro_operario",
        etiqueta: "Operario",
        tipo: "select",
        opciones: [
          { valor: "", texto: "Todos" },
          ...operarios.map((o) => ({ valor: String(o.id), texto: o.nombre })),
        ],
        valor: operario,
      },
    ].forEach((c) => filtros.append(construirCampo(c, c.valor)));
    filtros.addEventListener("change", () =>
      vistaAusenciasProduccion({
        estado: filtros.querySelector("[name=filtro_estado]").value,
        operario: filtros.querySelector("[name=filtro_operario]").value,
      })
    );
    contenido.append(filtros);
    contenido.append(
      ausencias.length
        ? tabla(
            ["Operario", "Tipo", "Desde → hasta", "Estado", "Justificación", "Soporte", ""],
            ausencias.map((a) => {
              const [texto, tipo] = ESTADOS_AUSENCIA[a.estado] || [a.estado, "mute"];
              const estadoCelda = crear("div");
              estadoCelda.append(pill(texto, tipo));
              if (a.origen === "registro")
                estadoCelda.append(crear("p", "subtitulo", "Registrada"));
              if (a.respuesta) estadoCelda.append(crear("p", "subtitulo", a.respuesta));
              const acciones = crear("div", "acciones-fila");
              if (a.estado === "solicitada") {
                acciones.append(
                  boton(
                    "Decidir",
                    () =>
                      decidirAlerta(
                        {
                          tipo: "ausencia",
                          ausencia_id: a.id,
                          operario: a.usuario_nombre,
                          tipo_ausencia: a.tipo,
                          desde: a.desde,
                          hasta: a.hasta,
                          justificacion: a.justificacion,
                        },
                        (modo) => recargar({ tipo: "ok", aviso: AVISOS_CAMBIO[modo] })
                      ),
                    true
                  )
                );
              }
              if (a.estado === "solicitada" || a.estado === "aprobada") {
                acciones.append(boton("Anular", () => anularAusencia(a, recargar), true));
              }
              const fila = [
                a.usuario_nombre,
                TIPOS_AUSENCIA[a.tipo] || a.tipo,
                `${textoFechaHora(a.desde)} → ${textoFechaHora(a.hasta)}`,
                estadoCelda,
                a.justificacion,
                celdaSoporte(a, recargar),
                acciones,
              ];
              return fila;
            })
          )
        : alerta("ok", "No hay ausencias con estos filtros.")
    );
    contenido.append(await horasFueraDeJornada(""));
  }

  window.produccionTextos = { TIPOS_NOVEDAD, textoMinutos, textoFechaHora };
  window.vistaAusenciasProduccion = (opciones) => vistaAusenciasProduccion(opciones);
  window.vistaOperarios = (opciones) => vistaOperarios(opciones);
  window.vistaTableroProduccion = (opciones) => vistaTableroProduccion(opciones);
  window.vistaNovedadesProduccion = (opciones) => vistaNovedadesProduccion(opciones);
})();
