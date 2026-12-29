/* global alerta, api, boton, construirCampo, contenido, contenidoEvidencias, encabezado,
   marcarMenu, mostrarCargando, pill, puede */
/* ------------------------------------------------------------------
   Módulo Producción (Fase 8a):

   - #/produccion/operarios: los usuarios operarios (Operario de Planta y Técnico
     Mantenimiento y Ensamble). Los crean, editan y desactivan la líder de Calidad
     y el Director de Operaciones (gestionar_operarios). No se escribe contraseña:
     al crearlo le llega un correo para crearla (vence en 72 horas) y se puede
     reenviar. Entra con el correo o el documento de identidad.

   - #/produccion (Tablero): por operario, sus tareas en curso, en pausa, pendientes,
     vencidas y por aprobar, y las horas de hoy y de la semana; y "Por asignar" (las
     actividades de la etapa actual sin responsable), con el diálogo "Asignar".
   - #/produccion/novedades: las novedades que reportan los operarios; Producción las
     responde y quedan atendidas.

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
  };

  function tarjetaOperario(o) {
    const tarjeta = crear("article", "tarjeta-operario");
    tarjeta.dataset.operario = o.id;
    tarjeta.append(crear("h3", "", o.nombre), crear("p", "subtitulo", o.cargo));
    const cifras = crear("div", "cifras-operario");
    [
      ["En curso", o.en_curso, "info"],
      ["En pausa", o.en_pausa, "warn"],
      ["Pendientes", o.pendientes, "mute"],
      ["Vencidas", o.vencidas, "crit"],
      ["Por aprobar", o.por_aprobar, "warn"],
      ["Novedades abiertas", o.novedades_abiertas, "crit"],
    ].forEach(([texto, n, tipo]) => {
      if (n) cifras.append(pill(`${texto}: ${n}`, tipo));
    });
    if (!cifras.hasChildNodes()) cifras.append(pill("Sin tareas abiertas", "good"));
    tarjeta.append(
      cifras,
      crear(
        "p",
        "subtitulo",
        `Trabajado hoy: ${textoMinutos(o.minutos_hoy)} · Semana: ${textoMinutos(o.minutos_semana)}`
      )
    );
    if (o.tareas.length) {
      const detalle = crear("details");
      detalle.append(crear("summary", "", `Ver sus ${o.tareas.length} tarea(s)`));
      const lista = crear("ul");
      o.tareas.forEach((t) => {
        const [texto, tipo] = ESTADO_OPERARIO[t.estado_operario] || ESTADO_OPERARIO.pendiente;
        const li = crear("li");
        li.append(
          pill(texto, tipo),
          " ",
          enlaceActividad(t),
          crear("span", "subtitulo", ` · ${t.codigo_pry} · ${textoMinutos(t.minutos_trabajados)}`)
        );
        if (t.vencida) li.append(" ", pill("Vencida", "crit"));
        lista.append(li);
      });
      detalle.append(lista);
      tarjeta.append(detalle);
    }
    return tarjeta;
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

  async function abrirDialogoAsignar(actividad, alAsignar) {
    const r = await api("GET", "/produccion/asignables");
    const operarios = r.status === 200 ? r.cuerpo.operarios : [];
    const dialogo = crear("dialog", "dialogo-actividad");
    dialogo.setAttribute("aria-label", "Asignar a un operario");
    const mensaje = crear("div");
    const form = crear("form", "dialogo-seccion");
    form.noValidate = true;
    form.dataset.sucioVigilado = "1";
    const grid = crear("div", "formulario-grid");
    const campos = [
      {
        nombre: "responsable_id",
        etiqueta: "Operario",
        tipo: "select",
        requerido: true,
        opciones: [
          { valor: "", texto: "— Elige —" },
          ...operarios.map((o) => ({ valor: String(o.id), texto: `${o.nombre} (${o.cargo})` })),
        ],
      },
      { nombre: "tiempo_estimado_min", etiqueta: "Tiempo estimado (minutos)", tipo: "number" },
      { nombre: "fecha_inicio", etiqueta: "Fecha de inicio", tipo: "date" },
      { nombre: "fecha_fin", etiqueta: "Fecha de fin", tipo: "date" },
    ];
    campos.forEach((c) => grid.append(construirCampo(c, actividad[c.nombre] ?? "")));
    grid.append(
      campoTexto("instrucciones", "Instrucciones para el operario", actividad.instrucciones)
    );
    const guardar = crear("button", "boton boton-pequeno", "Asignar");
    guardar.type = "submit";
    const acciones = crear("div", "dialogo-acciones");
    acciones.append(
      guardar,
      boton("Cancelar", () => dialogo.close(), true)
    );
    form.append(grid, acciones);
    dialogo.append(
      crear("h3", "", `Asignar: ${actividad.descripcion}`),
      crear(
        "p",
        "subtitulo",
        `${actividad.codigo_pry} · ${FASES[actividad.fase] || actividad.fase}`
      ),
      mensaje,
      form
    );
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const valor = (n) => form.elements[n].value.trim();
      if (!valor("responsable_id")) {
        mensaje.append(alerta("error", "Elige el operario."));
        return;
      }
      if (Boolean(valor("fecha_inicio")) !== Boolean(valor("fecha_fin"))) {
        mensaje.append(alerta("error", "Indica la fecha de inicio y la de fin, o ninguna."));
        return;
      }
      const datos = { responsable_id: Number(valor("responsable_id")) };
      if (valor("tiempo_estimado_min"))
        datos.tiempo_estimado_min = Number(valor("tiempo_estimado_min"));
      if (valor("instrucciones")) datos.instrucciones = valor("instrucciones");
      if (valor("fecha_inicio")) {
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
        mensaje.append(alerta("error", g.cuerpo?.error || "No se pudo asignar."));
        return;
      }
      dialogo.close();
      await alAsignar();
    });
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();
  }

  async function vistaTableroProduccion({ resultado = null } = {}) {
    marcarMenu("produccion-tablero");
    mostrarCargando();
    const r = await api("GET", "/produccion/tablero");
    contenido.replaceChildren(encabezado("Producción"));
    if (r.status !== 200) {
      contenido.append(alerta("error", r.cuerpo?.error || "No se pudo cargar el tablero."));
      return;
    }
    if (resultado) contenido.append(alerta(resultado.tipo, resultado.aviso));
    const { operarios, por_asignar: porAsignar } = r.cuerpo;
    contenido.append(crear("h3", "", "Operarios"));
    contenido.append(
      operarios.length
        ? (() => {
            const rejilla = crear("div", "tablero-operarios");
            operarios.forEach((o) => rejilla.append(tarjetaOperario(o)));
            return rejilla;
          })()
        : alerta("aviso", "Todavía no hay operarios activos. Créalos en la pestaña Operarios.")
    );
    contenido.append(
      crear("h3", "", `Por asignar (${porAsignar.length})`),
      crear(
        "p",
        "subtitulo",
        "Actividades de la etapa actual de los proyectos activos que no tienen responsable. Asignar a un operario lo hacen el Director de Operaciones y el responsable de la etapa."
      )
    );
    const recargar = () =>
      vistaTableroProduccion({
        resultado: { tipo: "ok", aviso: "Actividad asignada. Le llegó el aviso al operario." },
      });
    contenido.append(
      porAsignar.length
        ? tabla(
            ["Proyecto", "Etapa", "Actividad", "Fechas", ""],
            porAsignar.map((a) => {
              const asignar = boton("Asignar", () => abrirDialogoAsignar(a, recargar), true);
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
  window.produccionTextos = { TIPOS_NOVEDAD, textoMinutos, textoFechaHora };
  window.vistaOperarios = (opciones) => vistaOperarios(opciones);
  window.vistaTableroProduccion = (opciones) => vistaTableroProduccion(opciones);
  window.vistaNovedadesProduccion = (opciones) => vistaNovedadesProduccion(opciones);
})();
