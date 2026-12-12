/* global alerta, api, boton, pill, puede */
/* ------------------------------------------------------------------
   Planificación y módulo lógico del expediente de diseño (Fase 6d,
   decisiones del 2026-12-10; FO-ID-001, hojas Planificación y
   Configuración módulo). Son pasos del expediente guiado que no son
   secciones de registros:

   - Planificación (primer paso): responsable, fecha de inicio de la
     documentación y los 4 textos. Un expediente nuevo trae los textos del
     formato; "Usar los del FO-ID-001" llena los que estén vacíos.
   - Módulo lógico (después de Validaciones): si el equipo lo lleva, sus
     datos, el respaldo, el control de acceso, la prueba de secuencia y el
     resultado de la prueba funcional. Desde la 6e, las 6 pruebas de
     funciones del formato y la aprobación del Director de Operaciones y
     Producción (cambiar algo la borra).

   Qué falta lo decide el servidor (src/dominio/liberacionExpediente.js y
   src/dominio/moduloLogico.js): aquí solo se pinta y se pide.
   ------------------------------------------------------------------ */
(function () {
  const { crear } = window.filasExpandibles;

  const SIN_DATO = { valor: "", texto: "— Sin dato —" };
  const SI_NO = [
    { valor: "", texto: "— Sin responder —" },
    { valor: "si", texto: "Sí" },
    { valor: "no", texto: "No" },
  ];
  const RESULTADOS = [
    { valor: "", texto: "— Sin resultado —" },
    { valor: "conforme", texto: "Conforme" },
    { valor: "no_conforme", texto: "No conforme" },
  ];

  const CAMPOS_PLANIFICACION = [
    {
      nombre: "responsable_planificacion_id",
      etiqueta: "Responsable de planificación",
      tipo: "usuario",
    },
    {
      nombre: "fecha_inicio_documentacion",
      etiqueta: "Fecha de inicio de la documentación",
      tipo: "date",
    },
    { nombre: "motivo_documentacion", etiqueta: "Motivo de documentación", tipo: "area" },
    { nombre: "etapas_aplicables", etiqueta: "Etapas aplicables", tipo: "area" },
    { nombre: "recursos_requeridos", etiqueta: "Recursos requeridos", tipo: "area" },
    {
      nombre: "criterios_aceptacion_generales",
      etiqueta: "Criterios de aceptación generales",
      tipo: "area",
    },
  ];

  // En el orden del FO-ID-001. "detalle": el dato que acompaña a una respuesta Sí.
  const CAMPOS_MODULO = [
    {
      nombre: "marca_modelo",
      etiqueta: "Marca / modelo del módulo lógico",
      tipo: "text",
      ejemplo: "Siemens LOGO 8 (referencia)",
    },
    { nombre: "version_hardware", etiqueta: "Versión de hardware", tipo: "text" },
    { nombre: "version_software", etiqueta: "Versión del software de programación", tipo: "text" },
    { nombre: "archivo_programa", etiqueta: "Archivo de programa / configuración", tipo: "text" },
    { nombre: "version_programa", etiqueta: "Código o versión interna del programa", tipo: "text" },
    {
      nombre: "responsable_id",
      etiqueta: "Responsable de programación / configuración",
      tipo: "usuario",
    },
    { nombre: "fecha_carga", etiqueta: "Fecha de carga al equipo", tipo: "date" },
    { nombre: "respaldo", etiqueta: "Respaldo del programa disponible", tipo: "si_no" },
    {
      nombre: "respaldo_ubicacion",
      etiqueta: "Ubicación del respaldo",
      tipo: "text",
      de: "respaldo",
    },
    { nombre: "control_acceso", etiqueta: "Control de acceso a cambios", tipo: "si_no" },
    {
      nombre: "control_acceso_metodo",
      etiqueta: "Método de control de acceso",
      tipo: "text",
      de: "control_acceso",
    },
    { nombre: "prueba_secuencia", etiqueta: "Prueba de secuencia lógica realizada", tipo: "si_no" },
    {
      nombre: "prueba_registro",
      etiqueta: "Registro de la prueba de secuencia",
      tipo: "text",
      de: "prueba_secuencia",
    },
    { nombre: "resultado", etiqueta: "Resultado de la prueba funcional", tipo: "resultado" },
  ];

  // "2026-11-01T00:00:00.000Z" o "2026-11-01" → "2026-11-01"
  const comoFecha = (valor) => (valor ? String(valor).substring(0, 10) : "");

  function opciones(select, lista, valor) {
    lista.forEach((o) => {
      const op = crear("option", "", o.texto);
      op.value = o.valor;
      select.append(op);
    });
    select.value = valor === null || valor === undefined ? "" : String(valor);
  }

  // Un campo con su etiqueta; prefijo evita ids repetidos con otros formularios de la ficha.
  function campo(config, valor, { prefijo, editable, opcionesUsuarios }) {
    const div = crear("div", "campo");
    div.dataset.campo = config.nombre;
    const id = `${prefijo}-${config.nombre}`;
    const label = crear("label", "", config.etiqueta);
    label.htmlFor = id;
    let input;
    if (config.tipo === "area") {
      input = crear("textarea");
      input.rows = 2;
      input.value = valor || "";
    } else if (["usuario", "si_no", "resultado"].includes(config.tipo)) {
      input = crear("select");
      const lista = {
        usuario: [SIN_DATO, ...opcionesUsuarios],
        si_no: SI_NO,
        resultado: RESULTADOS,
      }[config.tipo];
      opciones(input, lista, valor);
    } else {
      input = crear("input");
      input.type = config.tipo;
      input.value = config.tipo === "date" ? comoFecha(valor) : valor || "";
      if (config.ejemplo) input.placeholder = config.ejemplo;
    }
    input.id = id;
    input.name = config.nombre;
    input.disabled = !editable;
    div.append(label, input);
    return div;
  }

  function leer(form, campos) {
    const datos = {};
    campos.forEach(({ nombre }) => {
      const control = form.elements[nombre];
      if (control) datos[nombre] = control.value.trim();
    });
    return datos;
  }

  async function enviar(metodo, ruta, datos, mensaje) {
    mensaje.replaceChildren();
    try {
      const r = await api(metodo, ruta, datos);
      if (r.status === 200) return r.cuerpo;
      const detalles = Array.isArray(r.cuerpo?.detalles)
        ? r.cuerpo.detalles.map((d) => d.mensaje || d.message).filter(Boolean)
        : [];
      mensaje.append(
        alerta("error", [r.cuerpo?.error || "No se pudo guardar.", ...detalles].join(" · "))
      );
    } catch (e) {
      if (e.message !== "sesion-expirada") {
        mensaje.append(alerta("error", "No hay conexión con el servidor."));
      }
    }
    return null;
  }

  function enfocarEn(tarjeta, campo) {
    const control = tarjeta.querySelector(
      `[data-campo="${campo}"] :is(input, select, textarea, button)`
    );
    if (control) window.datosFaltantes.enfocar(control);
  }

  /**
   * Paso "Planificación". expediente: el del expediente guiado (con sus datos y catalogos).
   * Devuelve el elemento, con enfocar(campo) para "Falta por completar".
   */
  function seccionPlanificacion({
    expediente,
    editable,
    opcionesUsuarios = [],
    alCambiar = () => {},
  }) {
    const tarjeta = crear("div", "tarjeta-ancha seccion-control-diseno");
    tarjeta.setAttribute("aria-label", "Planificación");
    const textosFormato = expediente.catalogos?.plantilla?.planificacion || {};
    let datos = expediente;
    let mensaje = crear("div");

    function pintar(aviso) {
      mensaje = crear("div");
      const cabecera = tarjeta.querySelector(":scope > .exp-centro-cab");
      const form = crear("form", "cd-form");
      form.noValidate = true;
      CAMPOS_PLANIFICACION.forEach((c) =>
        form.append(campo(c, datos[c.nombre], { prefijo: "plan", editable, opcionesUsuarios }))
      );
      if (editable) {
        const acciones = crear("div", "acciones");
        const guardar = crear("button", "boton boton-pequeno", "Guardar planificación");
        guardar.type = "submit";
        acciones.append(guardar);
        const vacios = Object.keys(textosFormato).filter((c) => !form.elements[c].value.trim());
        if (vacios.length) {
          acciones.append(
            boton(
              "Usar los del FO-ID-001",
              () => {
                vacios.forEach((c) => {
                  if (!form.elements[c].value.trim()) form.elements[c].value = textosFormato[c];
                });
                form.dispatchEvent(new Event("input", { bubbles: true })); // cambio sin guardar
                mensaje.replaceChildren(
                  alerta(
                    "info",
                    "Se llenaron los textos vacíos con los del formato. Revísalos y guarda."
                  )
                );
              },
              true
            )
          );
        }
        form.append(acciones);
        form.addEventListener("submit", async (evento) => {
          evento.preventDefault();
          guardar.disabled = true;
          const cuerpo = await enviar(
            "PUT",
            `/expedientes-diseno/${expediente.id}`,
            leer(form, CAMPOS_PLANIFICACION),
            mensaje
          );
          guardar.disabled = false;
          if (!cuerpo) return;
          datos = cuerpo.expediente;
          pintar("Planificación guardada.");
          alCambiar();
        });
      }
      tarjeta.replaceChildren(
        ...(cabecera ? [cabecera] : []),
        crear("h3", "exp-centro-tit", "Planificación del diseño"),
        crear(
          "p",
          "subtitulo ayuda-seccion",
          "Quién planifica, desde cuándo se documenta el diseño, para qué y con qué recursos y criterios (FO-ID-001, hoja Planificación). Se pide para liberar como Aprobado."
        ),
        mensaje,
        form
      );
      if (aviso) mensaje.append(alerta("ok", aviso));
      if (!editable) {
        mensaje.append(
          alerta("aviso", "El expediente ya se decidió: la planificación es de solo lectura.")
        );
      }
    }

    tarjeta.enfocar = (campoFalta) => enfocarEn(tarjeta, campoFalta);
    pintar();
    return tarjeta;
  }

  /**
   * Paso "Módulo lógico". Devuelve el elemento, con enfocar(campo) para "Falta por completar".
   */
  async function seccionModuloLogico({
    expedienteId,
    editable,
    opcionesUsuarios = [],
    alCambiar = () => {},
  }) {
    const ruta = `/expedientes-diseno/${expedienteId}/modulo-logico`;
    const tarjeta = crear("div", "tarjeta-ancha seccion-control-diseno");
    tarjeta.setAttribute("aria-label", "Módulo lógico");
    let mensaje = crear("div");

    function estado(modulo) {
      const caja = crear("div", "cd-estado");
      if (modulo.ok) {
        caja.append(pill(modulo.aplica === "no" ? "No lleva módulo lógico" : "Completo", "good"));
        return caja;
      }
      caja.append(pill(`Falta: ${modulo.faltan.length}`, "warn"));
      const ul = crear("ul", "cd-falta");
      modulo.faltan.forEach((f) => ul.append(crear("li", "", f.etiqueta)));
      caja.append(ul);
      return caja;
    }

    // Pruebas de funciones del FO-ID-001 (6e): el método y el resultado esperado son del formato.
    function tablaPruebas(pruebas) {
      const caja = crear("div", "cd-pruebas");
      caja.append(crear("h4", "", "Pruebas de funciones lógicas"));
      const tabla = crear("table", "tabla-subrecurso");
      const thead = crear("thead");
      const cab = crear("tr");
      ["Función lógica", "Método de prueba", "Resultado esperado", "Resultado obtenido", "Cumple"]
        .map((t) => crear("th", "", t))
        .forEach((th) => cab.append(th));
      thead.append(cab);
      const tbody = crear("tbody");
      pruebas.forEach((p) => {
        const tr = crear("tr");
        tr.dataset.campo = `prueba_${p.clave}`;
        const obtenido = crear("input");
        obtenido.type = "text";
        obtenido.maxLength = 255;
        obtenido.name = `prueba_${p.clave}_obtenido`;
        obtenido.id = `mod-prueba-${p.clave}-obtenido`;
        obtenido.value = p.resultado_obtenido || "";
        obtenido.disabled = !editable;
        obtenido.setAttribute("aria-label", `Resultado obtenido: ${p.funcion}`);
        const cumple = crear("select");
        cumple.name = `prueba_${p.clave}_cumple`;
        cumple.id = `mod-prueba-${p.clave}-cumple`;
        opciones(cumple, SI_NO, p.cumple);
        cumple.disabled = !editable;
        cumple.setAttribute("aria-label", `Cumple: ${p.funcion}`);
        const tdObtenido = crear("td");
        tdObtenido.append(obtenido);
        const tdCumple = crear("td");
        tdCumple.append(cumple);
        tr.append(
          crear("td", "", p.funcion),
          crear("td", "", p.metodo),
          crear("td", "", p.esperado),
          tdObtenido,
          tdCumple
        );
        tbody.append(tr);
      });
      tabla.append(thead, tbody);
      const envoltura = crear("div", "tabla-desplazable");
      envoltura.append(tabla);
      caja.append(envoltura);
      return caja;
    }

    function leerPruebas(form, pruebas) {
      return pruebas.map((p) => ({
        funcion: p.clave,
        resultado_obtenido: form.elements[`prueba_${p.clave}_obtenido`].value.trim(),
        cumple: form.elements[`prueba_${p.clave}_cumple`].value,
      }));
    }

    // Aprobación del Director de Operaciones y Producción (6e).
    function bloqueAprobacion(modulo) {
      const caja = crear("div", "cd-aprobacion");
      caja.dataset.campo = "aprobacion";
      caja.append(crear("h4", "", "Aprobación (Director de Operaciones y Producción)"));
      if (modulo.aprobacion) {
        const fecha = comoFecha(modulo.aprobacion.en);
        caja.append(
          pill(`Aprobado por ${modulo.aprobacion.por || "—"}${fecha ? ` el ${fecha}` : ""}`, "good")
        );
        return caja;
      }
      caja.append(pill("Sin aprobar", "warn"));
      caja.append(
        crear(
          "p",
          "subtitulo",
          "Lo aprueba el Director de Operaciones y Producción, distinto de quien registró la configuración, con todo lo demás completo. Cambiar la configuración o una prueba borra la aprobación."
        )
      );
      if (editable && puede("aprobar_modulo_logico") && !modulo.falta_para_aprobar.length) {
        const acciones = crear("div", "acciones");
        const aprobar = boton(
          "Aprobar módulo lógico",
          async () => {
            aprobar.disabled = true;
            const cuerpo = await enviar("POST", `${ruta}/aprobacion`, null, mensaje);
            aprobar.disabled = false;
            if (!cuerpo) return;
            pintar(cuerpo.modulo, "Módulo lógico aprobado.");
            alCambiar();
          },
          true
        );
        acciones.append(aprobar);
        caja.append(acciones);
      }
      return caja;
    }

    function pintar(modulo, aviso) {
      mensaje = crear("div");
      const cabecera = tarjeta.querySelector(":scope > .exp-centro-cab");
      const config = modulo.configuracion || {};
      const opcionesCampo = { prefijo: "mod", editable, opcionesUsuarios };
      const form = crear("form", "cd-form");
      form.noValidate = true;
      form.append(
        campo(
          { nombre: "aplica", etiqueta: "¿El equipo lleva módulo lógico?", tipo: "si_no" },
          config.aplica,
          opcionesCampo
        )
      );
      const datosModulo = crear("fieldset", "cd-modulo");
      datosModulo.append(crear("legend", "", "Configuración del módulo (FO-ID-001)"));
      CAMPOS_MODULO.forEach((c) => datosModulo.append(campo(c, config[c.nombre], opcionesCampo)));
      datosModulo.append(tablaPruebas(modulo.pruebas), bloqueAprobacion(modulo));
      form.append(datosModulo);
      // Lo que se muestra depende de las respuestas: sin módulo, no se piden sus datos; el
      // detalle de una respuesta, solo si es Sí.
      const ajustar = () => {
        datosModulo.hidden = form.elements.aplica.value !== "si";
        CAMPOS_MODULO.filter((c) => c.de).forEach((c) => {
          form.querySelector(`[data-campo="${c.nombre}"]`).hidden =
            form.elements[c.de].value !== "si";
        });
      };
      form.addEventListener("change", ajustar);
      ajustar();
      if (editable) {
        const acciones = crear("div", "acciones");
        const guardar = crear("button", "boton boton-pequeno", "Guardar módulo lógico");
        guardar.type = "submit";
        acciones.append(guardar);
        form.append(acciones);
        form.addEventListener("submit", async (evento) => {
          evento.preventDefault();
          guardar.disabled = true;
          const campos = [{ nombre: "aplica" }, ...CAMPOS_MODULO];
          const datos = leer(form, campos);
          // Las pruebas solo cuentan si el equipo lleva módulo lógico.
          if (datos.aplica === "si") datos.pruebas = leerPruebas(form, modulo.pruebas);
          const cuerpo = await enviar("PUT", ruta, datos, mensaje);
          guardar.disabled = false;
          if (!cuerpo) return;
          pintar(cuerpo.modulo, "Módulo lógico guardado.");
          alCambiar();
        });
      }
      tarjeta.replaceChildren(
        ...(cabecera ? [cabecera] : []),
        crear("h3", "exp-centro-tit", "Módulo lógico"),
        crear(
          "p",
          "subtitulo ayuda-seccion",
          "Configuración del módulo lógico del equipo (FO-ID-001, hoja Configuración módulo). Si el equipo lo lleva, se pide el programa respaldado, la prueba de secuencia hecha, las 6 pruebas de funciones con «Cumple: Sí», la prueba funcional conforme y la aprobación del Director de Operaciones y Producción. El archivo del programa y su respaldo se suben en Archivos del expediente (paso Liberación)."
        ),
        estado(modulo),
        mensaje,
        form
      );
      if (aviso) mensaje.append(alerta("ok", aviso));
      if (!editable) {
        mensaje.append(
          alerta("aviso", "El expediente ya se decidió: el módulo lógico es de solo lectura.")
        );
      }
    }

    tarjeta.enfocar = (campoFalta) => enfocarEn(tarjeta, campoFalta);
    const r = await api("GET", ruta);
    if (r.status !== 200) {
      tarjeta.append(alerta("error", "No se pudo cargar el módulo lógico."));
      return tarjeta;
    }
    pintar(r.cuerpo.modulo);
    return tarjeta;
  }

  window.controlDiseno = { seccionPlanificacion, seccionModuloLogico };
})();
