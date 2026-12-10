/* global alerta, api, boton, pill, puede */
/* ------------------------------------------------------------------
   Gestión de riesgos del expediente de diseño (Fase 6a, decisiones del
   2026-12-10): paso del expediente guiado, después de Riesgos.

   - Plan de gestión de riesgos (FO-ID-009): se llena por partes; lo aprueba
     Dirección de Operaciones o Jefe de I+D+i, distinto de quien lo creó.
     Editarlo borra la aprobación.
   - Lista pre-liberación (FO-ID-010): 13 criterios. 8 los calcula el ERP con
     el plan y los riesgos; 5 se marcan a mano con "cumple" y evidencia.
   - Resultado de la lista: "aprobada" exige los 13 y todos los riesgos
     aceptables, y es requisito para liberar como Aprobado.

   Las reglas son del servidor (src/dominio/gestionRiesgos.js); aquí solo se
   pintan y se piden. Usa funciones de la aplicación (se llaman al pintar).
   ------------------------------------------------------------------ */
(function () {
  const { crear, deISO, fechaCorta, plural } = window.filasExpandibles;

  const fecha = (valor) => (valor ? fechaCorta(deISO(valor)) : "");
  const OPCIONES_CUMPLE = [
    { valor: "", texto: "— Sin marcar —" },
    { valor: "si", texto: "Sí" },
    { valor: "no", texto: "No" },
  ];
  const TONO_RESULTADO = {
    aprobada: "good",
    aprobada_con_restricciones: "warn",
    no_aprobada: "crit",
    requiere_acciones: "warn",
  };

  // Campos del plan, en el orden del FO-ID-009.
  const CAMPOS_PLAN = [
    { nombre: "uso_previsto", etiqueta: "Uso previsto", tipo: "area" },
    { nombre: "mal_uso_previsible", etiqueta: "Mal uso razonablemente previsible", tipo: "area" },
    { nombre: "responsable_id", etiqueta: "Responsable del plan", tipo: "usuario" },
    { nombre: "fecha_elaboracion", etiqueta: "Fecha de elaboración", tipo: "date" },
    {
      nombre: "equipo_participante",
      etiqueta: "Equipo participante (comité de riesgos)",
      tipo: "text",
    },
    { nombre: "etapas_cubiertas", etiqueta: "Etapas cubiertas", tipo: "etapas" },
    { nombre: "metodo_analisis", etiqueta: "Método de análisis", tipo: "metodo" },
    { nombre: "metodo_otro", etiqueta: "Cuál otro método", tipo: "text" },
    { nombre: "criterios_aceptabilidad", etiqueta: "Criterios de aceptabilidad", tipo: "area" },
    {
      nombre: "criterio_residual_global",
      etiqueta: "Criterio para riesgo residual global",
      tipo: "area",
    },
    {
      nombre: "fuentes_posproduccion",
      etiqueta: "Fuentes de información posproducción",
      tipo: "area",
    },
    { nombre: "registros_requeridos", etiqueta: "Registros requeridos", tipo: "area" },
  ];

  function opcion(select, valor, texto) {
    const o = crear("option", "", texto);
    o.value = valor;
    select.append(o);
  }

  /**
   * Monta la sección. editable: el expediente está pendiente. alCambiar():
   * cambió algo (el expediente guiado recarga lo que falta para liberar).
   * Devuelve el elemento, con enfocar(campo) para "Falta por completar".
   */
  async function seccionGestionRiesgos({
    expedienteId,
    editable,
    opcionesUsuarios = [],
    alCambiar = () => {},
  }) {
    const base = `/expedientes-diseno/${expedienteId}/gestion-riesgos`;
    const tarjeta = crear("div", "tarjeta-ancha seccion-gestion-riesgos");
    tarjeta.setAttribute("aria-label", "Gestión de riesgos");
    const decide = puede("aprobar_diseno");
    let gestion = null;
    let mensaje = crear("div", "gr-mensaje");

    async function pedir(metodo, ruta, datos, ok) {
      mensaje.replaceChildren();
      try {
        const r = await api(metodo, ruta, datos);
        if (r.status !== 200) {
          const faltan = r.cuerpo?.detalle?.faltan;
          mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo guardar."));
          if (faltan && faltan.length && !r.cuerpo?.error?.includes(faltan[0])) {
            const ul = crear("ul");
            faltan.forEach((f) => ul.append(crear("li", "", f)));
            mensaje.append(ul);
          }
          return;
        }
        gestion = r.cuerpo.gestion;
        pintar();
        if (ok) mensaje.append(alerta("ok", ok));
        alCambiar();
      } catch (e) {
        if (e.message !== "sesion-expirada") {
          mensaje.append(alerta("error", "No hay conexión con el servidor."));
        }
      }
    }

    function campoPlan(config, plan) {
      const div = crear("div", "campo");
      const id = `gr-${config.nombre}`;
      const label = crear("label", "", config.etiqueta);
      label.htmlFor = id;
      const valor = plan ? plan[config.nombre] : null;
      let input;
      if (config.tipo === "area") {
        input = crear("textarea");
        input.rows = 2;
        input.value = valor || "";
      } else if (config.tipo === "usuario" || config.tipo === "metodo") {
        input = crear("select");
        opcion(input, "", "— Sin dato —");
        const opciones =
          config.tipo === "usuario"
            ? opcionesUsuarios.filter((o) => o.valor !== "")
            : gestion.catalogos.metodos.map((m) => ({ valor: m.clave, texto: m.texto }));
        opciones.forEach((o) => opcion(input, String(o.valor), o.texto));
        input.value = valor ? String(valor) : "";
      } else if (config.tipo === "etapas") {
        // Casillas: una por etapa del FO-ID-009.
        const grupo = crear("fieldset", "gr-etapas");
        grupo.append(crear("legend", "", config.etiqueta));
        gestion.catalogos.etapas.forEach((etapa) => {
          const l = crear("label", "campo-casilla");
          const c = crear("input");
          c.type = "checkbox";
          c.name = "etapas_cubiertas";
          c.value = etapa.clave;
          c.checked = (valor || []).includes(etapa.clave);
          c.disabled = !editable;
          l.append(c, document.createTextNode(` ${etapa.texto}`));
          grupo.append(l);
        });
        div.append(grupo);
        return div;
      } else {
        input = crear("input");
        input.type = config.tipo;
        input.value = valor || "";
      }
      input.id = id;
      input.name = config.nombre;
      input.disabled = !editable;
      div.append(label, input);
      return div;
    }

    function bloquePlan() {
      const { plan, plan_faltantes: faltan } = gestion;
      const bloque = crear("section", "gr-bloque");
      bloque.dataset.bloque = "plan";
      const cab = crear("div", "gr-cab");
      cab.append(crear("h4", "", "Plan de gestión de riesgos (FO-ID-009)"));
      if (!plan) cab.append(pill("Sin plan", "mute"));
      else if (plan.aprobado_en) {
        cab.append(
          pill(`Aprobado por ${plan.aprobado_por_nombre} · ${fecha(plan.aprobado_en)}`, "good")
        );
      } else cab.append(pill("Sin aprobar", "warn"));
      bloque.append(cab);

      const form = crear("form", "gr-plan");
      CAMPOS_PLAN.forEach((c) => form.append(campoPlan(c, plan)));
      const otro = form.querySelector("#gr-metodo_otro")?.closest(".campo");
      const metodo = form.querySelector("#gr-metodo_analisis");
      const mostrarOtro = () => {
        if (otro) otro.hidden = metodo.value !== "otro";
      };
      metodo.addEventListener("change", mostrarOtro);
      mostrarOtro();

      if (editable) {
        const acciones = crear("div", "acciones");
        const guardar = crear("button", "boton boton-pequeno", "Guardar plan");
        guardar.type = "submit";
        acciones.append(guardar);
        if (plan && !plan.aprobado_en && decide) {
          acciones.append(
            boton(
              "Aprobar plan",
              () => pedir("POST", `${base}/plan/aprobacion`, null, "Plan aprobado."),
              true
            )
          );
        }
        form.append(acciones);
        form.addEventListener("submit", (evento) => {
          evento.preventDefault();
          const datos = {};
          CAMPOS_PLAN.forEach(({ nombre }) => {
            if (nombre === "etapas_cubiertas") {
              datos[nombre] = [
                ...form.querySelectorAll("input[name=etapas_cubiertas]:checked"),
              ].map((c) => c.value);
            } else {
              datos[nombre] = form.elements[nombre].value.trim();
            }
          });
          datos.responsable_id = datos.responsable_id ? Number(datos.responsable_id) : null;
          pedir(
            "PUT",
            `${base}/plan`,
            datos,
            plan && plan.aprobado_en
              ? "Plan guardado: hay que volver a aprobarlo."
              : "Plan guardado."
          );
        });
      }
      bloque.append(form);
      if (faltan.length && editable) {
        bloque.append(alerta("aviso", `Para aprobar el plan falta: ${faltan.join(", ")}.`));
      }
      return bloque;
    }

    function filaCriterio(c, i) {
      const tr = crear("tr");
      tr.dataset.criterio = c.clave;
      tr.append(crear("td", "", `${i + 1}. ${c.texto}`));
      if (c.calculado) {
        const tdCumple = crear("td");
        tdCumple.append(pill(c.ok ? "Cumple" : "No cumple", c.ok ? "good" : "crit"));
        const td = crear("td", "", c.porque);
        td.append(crear("div", "muted", "Lo calcula el ERP"));
        tr.append(tdCumple, td, crear("td"));
        return tr;
      }
      const tdCumple = crear("td");
      const tdEvidencia = crear("td");
      const tdAccion = crear("td");
      if (!editable) {
        tdCumple.append(
          pill(
            c.ok ? (c.cumple === "no_aplica" ? "No aplica" : "Cumple") : c.porque,
            c.ok ? "good" : "crit"
          )
        );
        tdEvidencia.textContent = c.evidencia || "—";
        tr.append(tdCumple, tdEvidencia, tdAccion);
        return tr;
      }
      const select = crear("select");
      select.setAttribute("aria-label", `Cumple: ${c.texto}`);
      const opciones = c.admite_no_aplica
        ? [...OPCIONES_CUMPLE, { valor: "no_aplica", texto: "No aplica" }]
        : OPCIONES_CUMPLE;
      opciones.forEach((o) => opcion(select, o.valor, o.texto));
      select.value = c.cumple || "";
      const evidencia = crear("input");
      evidencia.type = "text";
      evidencia.maxLength = 255;
      evidencia.value = c.evidencia || "";
      evidencia.setAttribute("aria-label", `Evidencia: ${c.texto}`);
      tdCumple.append(select);
      if (!c.ok && c.cumple) tdCumple.append(crear("div", "muted", c.porque));
      tdEvidencia.append(evidencia);
      tdAccion.append(
        boton(
          "Guardar",
          () =>
            pedir(
              "PUT",
              `${base}/criterios/${c.clave}`,
              { cumple: select.value || null, evidencia: evidencia.value.trim() || null },
              "Criterio guardado."
            ),
          true
        )
      );
      tr.append(tdCumple, tdEvidencia, tdAccion);
      return tr;
    }

    function bloqueCriterios() {
      const bloque = crear("section", "gr-bloque");
      bloque.dataset.bloque = "criterios";
      const cab = crear("div", "gr-cab");
      cab.append(crear("h4", "", "Lista de revisión pre-liberación (FO-ID-010)"));
      cab.append(
        pill(
          `${gestion.cumplidos} de ${gestion.total} criterios`,
          gestion.cumplidos === gestion.total ? "good" : "warn"
        )
      );
      bloque.append(cab);
      const tabla = crear("table", "tabla-items tabla-criterios");
      const thead = crear("thead");
      const tr = crear("tr");
      ["Criterio", "Cumple", "Evidencia", ""].forEach((t) => tr.append(crear("th", "", t)));
      thead.append(tr);
      const tbody = crear("tbody");
      gestion.criterios.forEach((c, i) => tbody.append(filaCriterio(c, i)));
      tabla.append(thead, tbody);
      bloque.append(tabla);
      return bloque;
    }

    function bloqueResultado() {
      const { resultado, falta_para_aprobar: falta } = gestion;
      const bloque = crear("section", "gr-bloque");
      bloque.dataset.bloque = "resultado_preliberacion";
      const cab = crear("div", "gr-cab");
      cab.append(crear("h4", "", "Resultado de la lista"));
      const texto = (clave) => gestion.catalogos.resultados.find((r) => r.clave === clave)?.texto;
      if (resultado.valor) {
        cab.append(
          pill(
            `${texto(resultado.valor)}${resultado.por ? ` · ${resultado.por}` : ""}${
              resultado.en ? ` · ${fecha(resultado.en)}` : ""
            }`,
            TONO_RESULTADO[resultado.valor]
          )
        );
      } else cab.append(pill("Sin resultado", "mute"));
      bloque.append(cab);
      bloque.append(
        crear(
          "p",
          "subtitulo ayuda-seccion",
          'Lo decide Dirección de Operaciones o Jefe de I+D+i. "Gestión de riesgos aprobada" exige los 13 criterios y todos los riesgos aceptables, y se pide para liberar el expediente como Aprobado. Cambiar el plan, un criterio o un riesgo borra el resultado.'
        )
      );
      if (falta.length && editable) {
        bloque.append(
          alerta(
            "aviso",
            `Para marcarla como aprobada falta: ${plural(falta.length, "punto", "puntos")}.`
          )
        );
        const ul = crear("ul", "gr-falta");
        falta.forEach((f) => ul.append(crear("li", "", f)));
        bloque.append(ul);
      }
      if (editable && decide) {
        const fila = crear("div", "acciones");
        const select = crear("select");
        select.setAttribute("aria-label", "Resultado de la lista pre-liberación");
        opcion(select, "", "— Sin resultado —");
        gestion.catalogos.resultados.forEach((r) => opcion(select, r.clave, r.texto));
        select.value = resultado.valor || "";
        fila.append(
          select,
          boton("Guardar resultado", () =>
            pedir(
              "PUT",
              `${base}/resultado`,
              { resultado: select.value || null },
              "Resultado guardado."
            )
          )
        );
        bloque.append(fila);
      }
      return bloque;
    }

    function pintar() {
      mensaje = crear("div", "gr-mensaje");
      // La cabecera "Paso X de Y" la pone el expediente guiado: se conserva.
      const cabecera = tarjeta.querySelector(":scope > .exp-centro-cab");
      tarjeta.replaceChildren(
        ...(cabecera ? [cabecera] : []),
        crear("h3", "exp-centro-tit", "Gestión de riesgos"),
        crear(
          "p",
          "subtitulo ayuda-seccion",
          "El plan dice cómo se evalúan y aceptan los riesgos (FO-ID-009); la lista pre-liberación revisa que estén controlados (FO-ID-010). Los dos se piden para liberar como Aprobado."
        ),
        mensaje,
        bloquePlan(),
        bloqueCriterios(),
        bloqueResultado()
      );
      if (!editable) {
        mensaje.append(
          alerta("aviso", "El expediente ya se decidió: la gestión de riesgos es de solo lectura.")
        );
      }
    }

    // Lleva a un bloque (plan, criterios o resultado) desde "Falta por completar".
    tarjeta.enfocar = (campo) => {
      const bloque = tarjeta.querySelector(`[data-bloque="${campo}"]`);
      if (!bloque) return;
      bloque.scrollIntoView({ behavior: "smooth", block: "start" });
      bloque.querySelector("textarea, input:not([type=hidden]), select, button")?.focus();
    };

    const r = await api("GET", base);
    if (r.status !== 200) {
      tarjeta.append(alerta("error", "No se pudo cargar la gestión de riesgos."));
      return tarjeta;
    }
    gestion = r.cuerpo.gestion;
    pintar();
    return tarjeta;
  }

  window.seccionGestionRiesgos = seccionGestionRiesgos;
})();
