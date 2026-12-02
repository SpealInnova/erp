/* global alerta, api, bloqueFaseProyecto, boton, botonEvidenciasProyecto, columnasDocumentosProyecto,
          controlEliminarProyecto, formularioDatosProyecto, obtenerClientes, obtenerCotizaciones,
          obtenerUsuarios, puede, renderSeccionPresupuestoProyecto, textoEstadoProyecto */
/* ------------------------------------------------------------------
   Panel expandido de un proyecto en la lista (proyectosTarjetas.js).

   Reúne lo que más se consulta y se edita sin entrar a la ficha: siguiente
   paso, evolución, datos, fase, presupuesto, actividades pendientes y
   documentos. Los datos y la fase se guardan con su botón (las mismas piezas
   de la ficha, proyectos.js); cada campo de una actividad se guarda al
   cambiarlo. Solo hay un panel abierto a la vez: los campos usan los mismos
   id que la ficha y no se pueden repetir en la página.

   Usa funciones de la aplicación (se llaman al pintar, cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const ACTIVIDADES_VISIBLES = 8;
  // Mientras se escribe el año, el navegador avisa con 0002, 0020, 0202…
  const PRIMER_ANIO_VALIDO = "2000";
  const ESTADOS_ACTIVIDAD = [
    ["pendiente", "Pendiente"],
    ["en_curso", "En curso"],
    ["completada", "Finalizado"],
  ];
  const PRIORIDADES = [
    ["normal", "Normal"],
    ["alta", "Alta"],
    ["urgente", "Urgente"],
  ];

  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  function dia(valor) {
    return valor ? String(valor).slice(0, 10) : "";
  }

  function seccion(titulo, clase = "") {
    const s = crear("section", `pdet-bloque ${clase}`.trim());
    s.append(crear("h4", "", titulo));
    return s;
  }

  // Resumen por etapa, actividades y documentos: lo que cambia al editar.
  async function pedirAvance(id) {
    const [rResumen, rActividades, rDocs] = await Promise.all([
      api("GET", `/proyectos/${id}/resumen-etapas`),
      api("GET", `/proyectos/${id}/actividades`),
      api("GET", `/proyectos/${id}/documentos`),
    ]);
    if ([rResumen, rActividades, rDocs].some((r) => r.status !== 200)) return null;
    return {
      resumen: rResumen.cuerpo,
      actividades: rActividades.cuerpo.actividades,
      documentos: rDocs.cuerpo.documentos,
    };
  }

  function listaEtapas(etapas) {
    const lista = crear("div", "mini-etapas");
    etapas
      .filter((x) => x.actividades_total > 0 || x.estado === "en_curso")
      .forEach((x) => {
        const fila = crear("div", `mini-etapa ${x.estado}`);
        const pct = x.actividades_total
          ? Math.round((x.actividades_finalizadas * 100) / x.actividades_total)
          : 0;
        const barra = crear("div", "barra");
        const relleno = crear("i");
        relleno.style.width = `${pct}%`;
        barra.append(relleno);
        const dias =
          x.dias_en_fase !== null
            ? `${x.dias_en_fase} d${x.plan_dias ? ` / ${x.plan_dias}` : ""}`
            : x.plan_dias
              ? `plan ${x.plan_dias} d`
              : "";
        fila.append(
          crear("span", "", textoEstadoProyecto(x.fase)),
          barra,
          crear("span", "muted", `${pct}%`),
          crear("span", "muted", dias)
        );
        if (x.urgentes) {
          fila.title = `${x.urgentes} ${x.urgentes === 1 ? "actividad urgente" : "actividades urgentes"}`;
        }
        lista.append(fila);
      });
    return lista.childElementCount ? lista : crear("p", "subtitulo", "Aún sin actividades.");
  }

  function listaDocumentos(documentos) {
    const chips = crear("div", "chips-docs");
    columnasDocumentosProyecto(documentos).forEach((col) => {
      col.items.forEach((item) => {
        const a = crear("a", "chip-doc", col.codigo(item));
        a.href = col.enlace(item);
        a.title = col.titulo;
        chips.append(a);
      });
    });
    return chips.childElementCount ? chips : crear("p", "subtitulo", "Sin documentos enlazados.");
  }

  // En curso primero; después por fecha de fin (las que no tienen, al final).
  function ordenarPendientes(actividades) {
    return actividades
      .filter((a) => a.estado !== "completada")
      .sort((a, b) => {
        if ((a.estado === "en_curso") !== (b.estado === "en_curso"))
          return a.estado === "en_curso" ? -1 : 1;
        const fa = dia(a.fecha_fin);
        const fb = dia(b.fecha_fin);
        if (fa && fb) return fa < fb ? -1 : fa > fb ? 1 : 0;
        return fa ? -1 : fb ? 1 : 0;
      });
  }

  function campoDe(texto, control, actividad) {
    const etiqueta = crear("label", "pdet-act-campo");
    etiqueta.append(crear("span", "", texto), control);
    control.setAttribute("aria-label", `${texto} de ${actividad.descripcion}`);
    return etiqueta;
  }

  function selector(opciones, valor) {
    const select = crear("select");
    select.append(...opciones.map(([v, texto]) => new Option(texto, v)));
    select.value = valor;
    return select;
  }

  function fecha(valor) {
    const input = crear("input");
    input.type = "date";
    input.value = dia(valor);
    return input;
  }

  // Una actividad pendiente con sus campos. La que se finaliza se queda a la
  // vista (por si fue un error) hasta que el panel se vuelva a abrir.
  function filaActividad(id, actividad, usuarios, alGuardar) {
    const fila = crear("li", "pdet-act");
    const cabecera = crear("div", "pdet-act-cab");
    const enlace = crear("a", "", actividad.descripcion);
    enlace.href = `#/proyectos/${id}/actividades/${actividad.id}`;
    const mensaje = crear("span", "pdet-act-msj");
    mensaje.setAttribute("role", "status");
    cabecera.append(enlace, crear("span", "muted", textoEstadoProyecto(actividad.fase)), mensaje);

    function avisar(texto, esError = false) {
      mensaje.textContent = texto;
      mensaje.classList.toggle("error", esError);
    }

    async function guardar(cambios, revertir) {
      avisar("Guardando…");
      let r;
      try {
        r = await api("PUT", `/proyectos/${id}/actividades/${actividad.id}`, cambios);
      } catch (error) {
        if (error.message === "sesion-expirada") return;
        r = { status: 0 };
      }
      if (r.status !== 200) {
        revertir();
        avisar(r.cuerpo?.error || "No se pudo guardar. Inténtalo de nuevo.", true);
        return;
      }
      Object.assign(actividad, cambios);
      fila.classList.toggle("finalizada", actividad.estado === "completada");
      avisar("Guardado");
      alGuardar();
    }

    function alElegir(select, campo, aValor = (v) => v) {
      select.addEventListener("change", () => {
        const anterior = actividad[campo];
        guardar({ [campo]: aValor(select.value) }, () => {
          select.value = anterior ? String(anterior) : "";
        });
      });
    }

    const estado = selector(ESTADOS_ACTIVIDAD, actividad.estado);
    const prioridad = selector(PRIORIDADES, actividad.prioridad || "normal");
    const responsable = selector(
      [["", "— Sin asignar —"], ...usuarios.map((u) => [u.valor, u.texto])],
      actividad.responsable_id ? String(actividad.responsable_id) : ""
    );
    alElegir(estado, "estado");
    alElegir(prioridad, "prioridad");
    alElegir(responsable, "responsable_id", (v) => (v ? Number(v) : null));

    const inicio = fecha(actividad.fecha_inicio);
    const fin = fecha(actividad.fecha_fin);
    function reponerFechas() {
      inicio.value = dia(actividad.fecha_inicio);
      fin.value = dia(actividad.fecha_fin);
    }
    function cambiarFechas() {
      const fi = inicio.value;
      const ff = fin.value;
      if (!fi || !ff) {
        if (actividad.fecha_inicio && actividad.fecha_fin) {
          reponerFechas();
          avisar("La actividad ya tiene fechas: no se pueden dejar vacías.", true);
        } else {
          avisar(fi || ff ? "Indica la fecha de inicio y la de fin." : "");
        }
        return;
      }
      if (fi < PRIMER_ANIO_VALIDO || ff < PRIMER_ANIO_VALIDO) return;
      if (fi === dia(actividad.fecha_inicio) && ff === dia(actividad.fecha_fin)) {
        avisar("");
        return;
      }
      if (ff < fi) {
        avisar("La fecha de fin no puede ser anterior a la de inicio.", true);
        return;
      }
      guardar({ fecha_inicio: fi, fecha_fin: ff }, reponerFechas);
    }
    inicio.addEventListener("change", cambiarFechas);
    fin.addEventListener("change", cambiarFechas);

    const campos = crear("div", "pdet-act-campos");
    campos.append(
      campoDe("Estado", estado, actividad),
      campoDe("Prioridad", prioridad, actividad),
      campoDe("Responsable", responsable, actividad),
      campoDe("Inicio", inicio, actividad),
      campoDe("Fin", fin, actividad)
    );
    fila.append(cabecera, campos);
    return fila;
  }

  function seccionActividades(id, actividades, usuarios, alGuardar) {
    const pendientes = ordenarPendientes(actividades);
    const bloque = seccion(
      pendientes.length ? `Actividades pendientes (${pendientes.length})` : "Actividades pendientes"
    );
    if (pendientes.length === 0) {
      bloque.append(
        crear(
          "p",
          "subtitulo",
          actividades.length ? "Todas las actividades finalizadas." : "Aún sin actividades."
        )
      );
    } else {
      const lista = crear("ul", "pdet-acts");
      lista.append(
        ...pendientes
          .slice(0, ACTIVIDADES_VISIBLES)
          .map((a) => filaActividad(id, a, usuarios, alGuardar))
      );
      bloque.append(lista);
    }
    const todas = crear("a", "pdet-ver-todas", "Ver todas en el cronograma (Gantt)");
    todas.href = `#/proyectos/${id}`;
    bloque.append(todas);
    return bloque;
  }

  /**
   * opciones:
   *  - id: proyecto.
   *  - cronograma(): nodo con la línea de tiempo, con los datos al día de la fila.
   *  - alCambiar(codigo): actualiza la fila (cifras y estado) después de guardar.
   *  - recargar(): vuelve a pedir la lista (después de eliminar).
   */
  async function detalleProyecto(contenedor, { id, cronograma, alCambiar, recargar }) {
    contenedor.replaceChildren(crear("p", "subtitulo", "Cargando…"));
    let carga;
    try {
      carga = await Promise.all([
        api("GET", `/proyectos/${id}`),
        obtenerClientes(),
        obtenerUsuarios(),
        obtenerCotizaciones(),
        pedirAvance(id),
      ]);
    } catch (error) {
      if (error.message === "sesion-expirada") return;
      carga = [{ status: 0 }];
    }
    if (!contenedor.isConnected) return; // se cerró mientras cargaba
    const [rProyecto, clientes, usuarios, cotizaciones, avance] = carga;
    if (rProyecto.status !== 200 || !avance) {
      contenedor.replaceChildren(alerta("error", "No se pudo cargar el proyecto."));
      return;
    }
    let proyecto = rProyecto.cuerpo.proyecto;
    const opcionesUsuarios = usuarios.map((u) => ({ valor: String(u.id), texto: u.nombre }));

    const paso = crear("div", "pdet-paso");
    const evolucion = seccion("Evolución", "pdet-evolucion");
    const tiempo = crear("div");
    const etapas = crear("div");
    evolucion.append(tiempo, etapas);
    const datos = seccion("Datos del proyecto", "pdet-datos");
    const fase = crear("div");
    const presupuesto = crear("div");
    const actividades = crear("div");
    const documentos = seccion("Documentos");
    documentos.append(listaDocumentos(avance.documentos));

    // Las piezas de la ficha traen su propia tarjeta y márgenes.
    function ajustarPieza(pieza) {
      pieza.className = "pdet-bloque";
      pieza.removeAttribute("style");
      const titulo = pieza.querySelector("h3");
      if (titulo) titulo.replaceWith(crear("h4", "", titulo.textContent));
      return pieza;
    }

    async function pintarAvance(d) {
      tiempo.replaceChildren(cronograma());
      etapas.replaceChildren(listaEtapas(d.resumen.etapas));
      paso.replaceChildren(await window.panelSiguientePaso(proyecto, opcionesUsuarios, d));
    }
    function pintarPresupuesto() {
      presupuesto.replaceChildren(ajustarPieza(renderSeccionPresupuestoProyecto(proyecto)));
    }
    function pintarActividades(d) {
      actividades.replaceChildren(
        seccionActividades(id, d.actividades, opcionesUsuarios, () => refrescar())
      );
    }
    // La lista no se vuelve a pintar al guardar un campo: solo su contador.
    function contarPendientes(d) {
      const n = d.actividades.filter((a) => a.estado !== "completada").length;
      actividades.querySelector("h4").textContent = `Actividades pendientes${n ? ` (${n})` : ""}`;
    }
    function pintarFase() {
      fase.replaceChildren(
        ajustarPieza(
          bloqueFaseProyecto(proyecto, {
            alCambiar: async () => {
              await refrescar({ conActividades: true });
              pintarFase();
              fase.querySelector(".pdet-bloque").append(alerta("ok", "Fase actualizada."));
              document.getElementById("nueva_fase")?.focus({ preventScroll: true });
            },
          })
        )
      );
    }

    // Después de guardar: proyecto, fila, evolución y siguiente paso al día.
    // El formulario de datos no se toca (puede tener cambios sin guardar).
    let ultimo = 0;
    async function refrescar({ conActividades = false } = {}) {
      const turno = ++ultimo;
      let respuesta;
      try {
        respuesta = await Promise.all([api("GET", `/proyectos/${id}`), pedirAvance(id)]);
      } catch {
        return; // sin conexión: lo guardado se verá al reabrir
      }
      const [r, d] = respuesta;
      if (turno !== ultimo || !contenedor.isConnected || r.status !== 200 || !d) return;
      proyecto = r.cuerpo.proyecto;
      await alCambiar(proyecto.codigo_pry);
      await pintarAvance(d);
      pintarPresupuesto();
      if (conActividades) pintarActividades(d);
      else contarPendientes(d);
      if (window.actualizarMisActividades) window.actualizarMisActividades();
    }

    datos.append(
      ...formularioDatosProyecto({
        proyecto,
        clientes,
        usuarios,
        cotizaciones,
        alGuardar: async (r, mensaje) => {
          mensaje.replaceChildren(alerta("ok", "Cambios guardados."));
          await refrescar();
        },
      })
    );
    pintarFase();
    pintarPresupuesto();
    pintarActividades(avance);
    await pintarAvance(avance);

    const pie = crear("div", "pcard-det-pie");
    pie.append(botonEvidenciasProyecto(id));
    if (puede("versionar_proyecto")) {
      pie.append(
        boton(
          "Nueva versión",
          () => (window.location.hash = `#/proyectos/${id}/nueva-version`),
          true
        )
      );
    }
    const piezasPie = [pie];
    if (puede("cancelar_proyecto")) {
      const control = controlEliminarProyecto(proyecto, recargar);
      pie.append(control.boton);
      piezasPie.push(control.panel);
    }

    const derecha = crear("div", "pdet-col");
    derecha.append(fase, presupuesto, documentos);
    const columnas = crear("div", "pdet-columnas");
    columnas.append(datos, derecha);
    contenedor.replaceChildren(paso, evolucion, columnas, actividades, ...piezasPie);
  }

  window.detalleProyecto = detalleProyecto;
})();
