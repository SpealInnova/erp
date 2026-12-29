/* global alerta, api, contenidoEvidencias, pill */
/* ------------------------------------------------------------------
   "Para el operario" en la ventana de la actividad (Fase 8a).

   window.produccionActividad.seccion(proyectoId, actividad) arma un bloque
   plegable con:
   - las instrucciones (detalle técnico), el tiempo estimado y el equipo (serial)
     al que corresponde la tarea, que se guardan con el PUT de la actividad;
   - los archivos de referencia (planos o fotos de cómo debe quedar), tabla
     actividad_instrucciones de /archivos-adjuntos;
   - el tiempo trabajado frente al estimado, los periodos de trabajo y las
     novedades (GET /produccion/actividades/:id/resumen).

   Todo se carga al abrir el bloque. Las reglas son del servidor
   (src/servicios/proyectoActividades.js y tableroProduccion.js).
   ------------------------------------------------------------------ */
(function () {
  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  const textos = () => window.produccionTextos;

  function campo(etiqueta, control, ancho = false) {
    const div = crear("div", ancho ? "campo campo-ancho" : "campo");
    const label = crear("label", "", etiqueta);
    label.htmlFor = control.id;
    div.append(label, control);
    return div;
  }

  let secuencia = 0;

  async function cargarEquipos(select, proyectoId, actual) {
    const r = await api("GET", `/equipos?proyecto_id=${proyectoId}&tamanoPagina=100`);
    const equipos = r.status === 200 ? r.cuerpo.equipos : [];
    select.replaceChildren(new Option("— Ninguno —", ""));
    for (const e of equipos) {
      const texto = [e.numero_serie, e.modelo].filter(Boolean).join(" · ");
      select.append(new Option(texto, String(e.id)));
    }
    if (actual && !equipos.some((e) => e.id === actual)) {
      select.append(new Option(`Equipo ${actual}`, String(actual)));
    }
    select.value = actual ? String(actual) : "";
  }

  function formulario(proyectoId, actividad, { alGuardar } = {}) {
    const n = ++secuencia;
    const form = crear("form", "produccion-actividad-form");
    form.noValidate = true;
    form.dataset.sucioVigilado = "1";
    const mensaje = crear("div");

    const instrucciones = crear("textarea");
    instrucciones.id = `pa-instrucciones-${n}`;
    instrucciones.name = "instrucciones";
    instrucciones.rows = 4;
    instrucciones.maxLength = 5000;
    instrucciones.value = actividad.instrucciones || "";

    const tiempo = crear("input");
    tiempo.id = `pa-tiempo-${n}`;
    tiempo.name = "tiempo_estimado_min";
    tiempo.type = "number";
    tiempo.min = "1";
    tiempo.max = "60000";
    tiempo.step = "1";
    tiempo.value = actividad.tiempo_estimado_min ?? "";

    const equipo = crear("select");
    equipo.id = `pa-equipo-${n}`;
    equipo.name = "equipo_id";
    equipo.append(new Option("Cargando…", ""));
    cargarEquipos(equipo, proyectoId, actividad.equipo_id || null).catch(() => {});

    const rejilla = crear("div", "formulario-grid");
    rejilla.append(
      campo("Instrucciones para el operario", instrucciones, true),
      campo("Tiempo estimado (minutos)", tiempo),
      campo("Equipo (serial)", equipo)
    );
    const guardar = crear("button", "boton boton-pequeno", "Guardar datos para el operario");
    guardar.type = "submit";
    const acciones = crear("div", "dialogo-acciones");
    acciones.append(guardar);
    form.append(mensaje, rejilla, acciones);

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const datos = {};
      const texto = instrucciones.value.trim();
      if (texto !== (actividad.instrucciones || "")) datos.instrucciones = texto || null;
      const minutos = tiempo.value === "" ? null : Number(tiempo.value);
      if (minutos !== null && (!Number.isInteger(minutos) || minutos < 1 || minutos > 60000)) {
        mensaje.append(alerta("error", "El tiempo estimado va en minutos, entre 1 y 60000."));
        return;
      }
      if (minutos !== (actividad.tiempo_estimado_min ?? null)) datos.tiempo_estimado_min = minutos;
      const equipoId = equipo.value ? Number(equipo.value) : null;
      if (equipoId !== (actividad.equipo_id || null)) datos.equipo_id = equipoId;
      if (Object.keys(datos).length === 0) {
        mensaje.append(alerta("aviso", "No hay cambios por guardar."));
        return;
      }
      guardar.disabled = true;
      const r = await api("PUT", `/proyectos/${proyectoId}/actividades/${actividad.id}`, datos);
      guardar.disabled = false;
      if (r.status !== 200) {
        mensaje.append(alerta("error", r.cuerpo?.error || "No se pudieron guardar los datos."));
        return;
      }
      Object.assign(actividad, r.cuerpo.actividad || datos);
      mensaje.append(alerta("ok", "Datos para el operario guardados."));
      if (alGuardar) alGuardar(actividad);
    });
    return form;
  }

  function bloqueResumen(actividad) {
    const contenedor = crear("div", "produccion-actividad-resumen");
    contenedor.dataset.destino = "resumen_produccion";
    contenedor.append(crear("p", "subtitulo", "Cargando el tiempo trabajado…"));

    api("GET", `/produccion/actividades/${actividad.id}/resumen`)
      .then((r) => {
        contenedor.replaceChildren();
        if (r.status !== 200) {
          contenedor.append(alerta("error", "No se pudo cargar el tiempo trabajado."));
          return;
        }
        const { textoMinutos, textoFechaHora, TIPOS_NOVEDAD } = textos();
        const { tiempo_estimado_min: estimado, minutos_trabajados: trabajado } = r.cuerpo;
        const linea = crear(
          "p",
          "",
          `Tiempo trabajado: ${textoMinutos(trabajado)}${
            estimado ? ` de ${textoMinutos(estimado)} estimados` : ""
          }`
        );
        linea.dataset.destino = "tiempo_trabajado";
        contenedor.append(linea);

        if (r.cuerpo.periodos.length) {
          const lista = crear("ul", "produccion-actividad-lista");
          for (const p of r.cuerpo.periodos) {
            const li = crear(
              "li",
              "",
              `${p.usuario_nombre}: ${textoFechaHora(p.inicio)} – ${
                p.fin ? textoFechaHora(p.fin) : "trabajando"
              }`
            );
            if (p.sin_conexion) li.append(" ", pill("Registrado sin conexión", "mute"));
            lista.append(li);
          }
          contenedor.append(crear("h5", "", "Periodos de trabajo"), lista);
        }

        const titulo = crear("h5", "", "Novedades");
        if (!r.cuerpo.novedades.length) {
          contenedor.append(titulo, crear("p", "subtitulo", "Sin novedades reportadas."));
          return;
        }
        const lista = crear("ul", "produccion-actividad-lista");
        for (const nov of r.cuerpo.novedades) {
          const li = crear("li");
          li.dataset.novedad = String(nov.id);
          li.append(
            pill(nov.atendida_en ? "Atendida" : "Abierta", nov.atendida_en ? "good" : "warn"),
            " ",
            crear("strong", "", TIPOS_NOVEDAD[nov.tipo] || nov.tipo),
            nov.detiene ? crear("span", "subtitulo", " · detuvo la tarea") : "",
            crear(
              "span",
              "subtitulo",
              ` · ${nov.usuario_nombre}, ${textoFechaHora(nov.registrada_en)}`
            ),
            crear("div", "", nov.descripcion)
          );
          if (nov.respuesta) {
            li.append(
              crear(
                "div",
                "subtitulo",
                `Respuesta de ${nov.atendida_por_nombre || "Producción"}: ${nov.respuesta}`
              )
            );
          } else {
            const enlace = crear("a", "", "Responder en Producción › Novedades");
            enlace.href = "#/produccion/novedades";
            li.append(enlace);
          }
          lista.append(li);
        }
        contenedor.append(titulo, lista);
      })
      .catch(() => {
        contenedor.replaceChildren(alerta("error", "No se pudo cargar el tiempo trabajado."));
      });
    return contenedor;
  }

  function seccion(proyectoId, actividad, opciones = {}) {
    const detalles = crear("details", "dialogo-seccion produccion-actividad");
    detalles.dataset.destino = "para_el_operario";
    const resumen = crear("summary", "", "Para el operario");
    if (actividad.tiempo_estimado_min) {
      resumen.append(
        crear(
          "span",
          "subtitulo",
          ` · ${textos().textoMinutos(actividad.tiempo_estimado_min)} estimados`
        )
      );
    }
    detalles.append(resumen);

    detalles.addEventListener("toggle", () => {
      if (!detalles.open || detalles.dataset.cargado) return;
      detalles.dataset.cargado = "1";
      const archivos = contenidoEvidencias("actividad_instrucciones", actividad.id, () => {}, {
        archivos: true,
      });
      archivos.querySelectorAll("form").forEach((f) => (f.dataset.sucioVigilado = "1"));
      detalles.append(
        formulario(proyectoId, actividad, opciones),
        crear("h5", "", "Archivos de referencia (planos o fotos de cómo debe quedar)"),
        archivos,
        crear("h5", "", "Tiempo trabajado y novedades"),
        bloqueResumen(actividad)
      );
    });
    return detalles;
  }

  window.produccionActividad = { seccion };
})();
