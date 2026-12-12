/* global alerta, api, boton, pill */
/* ------------------------------------------------------------------
   Evaluación de impacto de los cambios de diseño (Fase 6c, decisiones del
   2026-12-10): la columna "Impacto" de la sección Cambios y su diálogo.

   - Las preguntas del FO-ID-001 (hoja Cambios) con Sí / No y observaciones;
     los documentos afectados, el riesgo afectado (opcional) y si requiere
     verificación y validación.
   - Aprobar un cambio la exige completa: el servidor responde 409 con lo que
     falta. Se edita mientras el cambio está pendiente.

   Las reglas son del servidor (src/dominio/impactoCambio.js); aquí solo se
   pintan y se piden.
   ------------------------------------------------------------------ */
(function () {
  const { crear } = window.filasExpandibles;

  const SI_NO = [
    { valor: "", texto: "— Sin responder —" },
    { valor: "si", texto: "Sí" },
    { valor: "no", texto: "No" },
  ];
  const TEXTO_SI_NO = { si: "Sí", no: "No" };

  function llenar(select, opciones, valor) {
    opciones.forEach((o) => {
      const op = crear("option", "", o.texto);
      op.value = o.valor;
      select.append(op);
    });
    select.value = valor ?? "";
  }

  function campo(etiqueta, control, id) {
    const div = crear("div", "campo");
    const label = crear("label", "", etiqueta);
    label.htmlFor = id;
    control.id = id;
    div.append(label, control);
    return div;
  }

  // Estado de la evaluación en una píldora: completa, lo que falta o, decidido sin ella, sin evaluación.
  function pildora(impacto, estadoCambio) {
    if (impacto.completo) return pill("Completo", "good");
    const p = pill(
      estadoCambio === "pendiente" ? "Falta" : "Sin evaluación",
      estadoCambio === "pendiente" ? "warn" : "mute"
    );
    p.title = `Falta: ${impacto.faltan.join(", ")}`;
    return p;
  }

  function tablaPreguntas(impacto, editable) {
    const tabla = crear("table", "tabla-kardex tabla-impacto");
    const thead = crear("thead");
    const cab = crear("tr");
    ["Pregunta de evaluación", "Sí / No", "Observaciones"].forEach((t) => {
      const th = crear("th", "", t);
      th.scope = "col";
      cab.append(th);
    });
    thead.append(cab);
    const tbody = crear("tbody");
    impacto.preguntas.forEach((p) => {
      const tr = crear("tr");
      tr.dataset.pregunta = p.clave;
      const tdRespuesta = crear("td");
      const tdObservaciones = crear("td");
      if (editable) {
        const select = crear("select");
        select.name = `respuesta_${p.clave}`;
        select.setAttribute("aria-label", p.texto);
        llenar(select, SI_NO, p.respuesta);
        const obs = crear("input");
        obs.type = "text";
        obs.name = `observaciones_${p.clave}`;
        obs.maxLength = 500;
        obs.value = p.observaciones || "";
        obs.setAttribute("aria-label", `Observaciones: ${p.texto}`);
        tdRespuesta.append(select);
        tdObservaciones.append(obs);
      } else {
        tdRespuesta.textContent = TEXTO_SI_NO[p.respuesta] || "—";
        tdObservaciones.textContent = p.observaciones || "—";
      }
      tr.append(crear("td", "", p.texto), tdRespuesta, tdObservaciones);
      tbody.append(tr);
    });
    tabla.append(thead, tbody);
    const envoltura = crear("div", "tabla-desplazable");
    envoltura.append(tabla);
    return envoltura;
  }

  // Documentos afectados, riesgo afectado, si requiere verificación y validación, y (desde la
  // 6e) la justificación técnica y el registro de observaciones.
  function datosDelCambio(impacto, editable) {
    const caja = crear("div", "impacto-datos");
    if (!editable) {
      const riesgo = impacto.riesgos.find((r) => r.id === impacto.riesgo_id);
      [
        ["Documentos afectados", impacto.documentos_afectados || "—"],
        ["Riesgo afectado", riesgo ? riesgo.peligro : "—"],
        ["Requiere verificación", TEXTO_SI_NO[impacto.requiere_verificacion] || "—"],
        ["Requiere validación", TEXTO_SI_NO[impacto.requiere_validacion] || "—"],
        ["Justificación técnica", impacto.justificacion_tecnica || "—"],
        ["Registro / observaciones", impacto.observaciones || "—"],
      ].forEach(([etiqueta, valor]) => {
        const div = crear("div", "campo");
        div.append(crear("span", "etiqueta-dato", etiqueta), crear("p", "", valor));
        caja.append(div);
      });
      return caja;
    }
    const documentos = crear("textarea");
    documentos.name = "documentos_afectados";
    documentos.rows = 2;
    documentos.maxLength = 5000;
    documentos.placeholder = "Planos, manuales, listas… o «Ninguno»";
    documentos.value = impacto.documentos_afectados || "";
    const riesgo = crear("select");
    riesgo.name = "riesgo_id";
    llenar(
      riesgo,
      [
        { valor: "", texto: "— Ninguno —" },
        ...impacto.riesgos.map((r) => ({ valor: String(r.id), texto: r.peligro })),
      ],
      impacto.riesgo_id ? String(impacto.riesgo_id) : ""
    );
    const verificacion = crear("select");
    verificacion.name = "requiere_verificacion";
    llenar(verificacion, SI_NO, impacto.requiere_verificacion);
    const validacion = crear("select");
    validacion.name = "requiere_validacion";
    llenar(validacion, SI_NO, impacto.requiere_validacion);
    const justificacion = crear("textarea");
    justificacion.name = "justificacion_tecnica";
    justificacion.rows = 3;
    justificacion.maxLength = 5000;
    justificacion.placeholder = "Por qué el cambio es técnicamente correcto";
    justificacion.value = impacto.justificacion_tecnica || "";
    const observaciones = crear("textarea");
    observaciones.name = "observaciones";
    observaciones.rows = 2;
    observaciones.maxLength = 5000;
    observaciones.value = impacto.observaciones || "";
    caja.append(
      campo("Documentos afectados", documentos, "impacto-documentos"),
      campo("Riesgo afectado (opcional)", riesgo, "impacto-riesgo"),
      campo("Requiere verificación", verificacion, "impacto-verificacion"),
      campo("Requiere validación (¿requiere nueva validación?)", validacion, "impacto-validacion"),
      campo("Justificación técnica", justificacion, "impacto-justificacion"),
      campo("Registro / observaciones (opcional)", observaciones, "impacto-observaciones")
    );
    return caja;
  }

  function leer(form, impacto) {
    const valor = (nombre) => form.elements[nombre].value;
    return {
      respuestas: impacto.preguntas.map((p) => ({
        pregunta: p.clave,
        respuesta: valor(`respuesta_${p.clave}`),
        observaciones: valor(`observaciones_${p.clave}`).trim(),
      })),
      documentos_afectados: valor("documentos_afectados").trim(),
      riesgo_id: valor("riesgo_id"),
      requiere_verificacion: valor("requiere_verificacion"),
      requiere_validacion: valor("requiere_validacion"),
      justificacion_tecnica: valor("justificacion_tecnica").trim(),
      observaciones: valor("observaciones").trim(),
    };
  }

  function abrir(registro, { base, recargar }) {
    const nombre = `Cambio N.° ${registro.numero}`;
    const dialogo = crear("dialog", "dialogo dialogo-impacto");
    dialogo.setAttribute("aria-label", `Evaluación de impacto: ${nombre}`);
    const cabecera = crear("div", "dialogo-cabecera");
    const titulos = crear("div");
    titulos.append(
      crear("p", "subtitulo", "Evaluación de impacto (FO-ID-001)"),
      crear("h3", "", nombre)
    );
    cabecera.append(
      titulos,
      boton("Cerrar", () => dialogo.close(), true)
    );
    const cuerpo = crear("div", "dialogo-cuerpo");
    const mensaje = crear("div");
    const contenido = crear("div");
    contenido.append(crear("p", "muted", "Cargando…"));
    cuerpo.append(mensaje, contenido);
    dialogo.append(cabecera, cuerpo);
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();

    const ruta = `${base}/${registro.id}/impacto`;

    function pintar(impacto) {
      const estado = crear("div", "impacto-estado");
      estado.append(pildora(impacto, impacto.estado));
      if (!impacto.completo)
        estado.append(crear("span", "muted", ` Falta: ${impacto.faltan.join(", ")}.`));
      const ayuda = crear(
        "p",
        "subtitulo ayuda-seccion",
        "Aprobar el cambio exige responder todas las preguntas, los documentos afectados (puede ser «Ninguno») y si requiere verificación y validación. El riesgo afectado es opcional."
      );
      if (!impacto.editable) {
        contenido.replaceChildren(
          estado,
          alerta("info", impacto.solo_lectura),
          tablaPreguntas(impacto, false),
          datosDelCambio(impacto, false)
        );
        return;
      }
      const form = crear("form");
      form.noValidate = true;
      form.dataset.sucioVigilado = "1"; // tiene sus propios Guardar y Cancelar
      const guardar = crear("button", "boton boton-pequeno", "Guardar evaluación");
      guardar.type = "submit";
      const acciones = crear("div", "dialogo-acciones");
      acciones.append(
        guardar,
        boton("Cancelar", () => dialogo.close(), true)
      );
      form.append(tablaPreguntas(impacto, true), datosDelCambio(impacto, true), acciones);
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        mensaje.replaceChildren();
        guardar.disabled = true;
        try {
          const r = await api("PUT", ruta, leer(form, impacto));
          if (r.status === 200) {
            dialogo.close();
            recargar();
            return;
          }
          mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar la evaluación."));
        } catch (err) {
          if (err.message !== "sesion-expirada") {
            mensaje.append(alerta("error", "No hay conexión con el servidor."));
          }
        } finally {
          guardar.disabled = false;
        }
      });
      contenido.replaceChildren(estado, ayuda, form);
    }

    api("GET", ruta)
      .then((r) => {
        if (r.status !== 200) {
          contenido.replaceChildren(
            alerta("error", r.cuerpo?.error || "No se pudo cargar la evaluación.")
          );
          return;
        }
        pintar(r.cuerpo.impacto);
      })
      .catch((err) => {
        if (err.message !== "sesion-expirada") {
          contenido.replaceChildren(alerta("error", "No hay conexión con el servidor."));
        }
      });
  }

  /**
   * Celda "Impacto" de la sección Cambios: cómo va la evaluación (registro.impacto lo da la
   * lista) y el botón que abre el diálogo.
   */
  function celdaImpacto(registro, contexto) {
    if (!registro.impacto) return null;
    const caja = crear("div", "celda-impacto");
    const texto = registro.impacto.editable ? "Evaluar impacto" : "Ver impacto";
    const b = boton(texto, () => abrir(registro, contexto), true);
    b.setAttribute("aria-label", `${texto}: Cambio N.° ${registro.numero}`);
    caja.append(pildora(registro.impacto, registro.estado), b);
    return caja;
  }

  window.impactoCambio = { celdaImpacto };
})();
