/* global alerta, api, boton, construirCampo, contenidoEvidencias, identificacionDiseno,
   obtenerUsuarios, pill, textoEstadoExpediente, tipoPillExpediente */
/* ------------------------------------------------------------------
   "Equipos a fabricar" de la ficha del proyecto (Fase 3a, decisiones del
   2026-12-09).

   El expediente de diseño es del modelo y se reutiliza: el proyecto dice qué
   modelos lleva y cuántos equipos de cada uno. Cada equipo se registra con su
   serial (con el expediente liberado y hasta la cantidad) y tiene su prueba
   FAT; repetir la prueba es otra FAT y cuenta la última.

   Las reglas son del servidor (src/dominio/modelosProyecto.js); aquí solo se
   pintan y se piden. Usa funciones de la aplicación (se llaman al pintar,
   cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const { crear, deISO, fechaCorta, plural } = window.filasExpandibles;

  const fecha = (valor) => (valor ? fechaCorta(deISO(valor)) : "—");
  const activo = (proyecto) => !["cerrado", "cancelado"].includes(proyecto.estado);

  function pillFat(fat) {
    if (!fat) return pill("Sin FAT", "mute");
    return fat.resultado === "conforme"
      ? pill(`Conforme · ${fecha(fat.fecha)}`, "good")
      : pill(`No conforme · ${fecha(fat.fecha)}`, "crit");
  }

  // PUT o DELETE con su mensaje de error; devuelve true si salió bien.
  async function pedir(metodo, ruta, datos, mensaje, error) {
    try {
      const r = await api(metodo, ruta, datos);
      if (r.status === 200 || r.status === 204) return true;
      mensaje.replaceChildren(alerta("error", r.cuerpo?.error || error));
    } catch (e) {
      if (e.message !== "sesion-expirada") {
        mensaje.replaceChildren(alerta("error", "No hay conexión con el servidor."));
      }
    }
    return false;
  }

  // ------------------------------------------------------------ Diálogos

  // Agregar un modelo ya diseñado (buscar su expediente) con su cantidad.
  function dialogoAgregarModelo(proyecto, alCambiar) {
    const { crearDialogo, enviar } = window.comprasAlmacen;
    const { dialogo, form, mensaje, guardar, acciones } = crearDialogo({
      etiqueta: "Agregar modelo al proyecto",
      antetitulo: "Agregar modelo",
      titulo: proyecto.codigo_pry,
      textoGuardar: "Agregar modelo",
    });
    const buscar = construirCampo(
      { nombre: "mod_buscar", etiqueta: "Buscar el modelo o el producto" },
      ""
    );
    const lugarResultados = crear("div");
    let seleccion = construirCampo(
      {
        nombre: "mod_expediente",
        etiqueta: "Expediente del modelo",
        tipo: "select",
        requerido: true,
        opciones: [{ valor: "", texto: "— Busca el modelo —" }],
      },
      ""
    );
    lugarResultados.append(seleccion);

    async function cargarResultados() {
      const texto = form.elements.mod_buscar.value.trim();
      const r = await api(
        "GET",
        `/expedientes-diseno?tamanoPagina=50${texto ? `&q=${encodeURIComponent(texto)}` : ""}`
      );
      const usables =
        r.status === 200
          ? r.cuerpo.expedientes.filter((e) => e.estado_liberacion !== "rechazado" && e.modelo)
          : [];
      const opciones = usables.length
        ? usables.map((e) => ({
            valor: String(e.id),
            texto: `${e.modelo} · ${e.producto_nombre} · ${e.codigo_expediente} (${textoEstadoExpediente(e.estado_liberacion)})`,
          }))
        : [{ valor: "", texto: "— Ningún modelo coincide —" }];
      seleccion = construirCampo(
        {
          nombre: "mod_expediente",
          etiqueta: "Expediente del modelo",
          tipo: "select",
          requerido: true,
          opciones,
        },
        ""
      );
      lugarResultados.replaceChildren(seleccion);
    }

    const botonBuscar = boton("Buscar", cargarResultados, true);
    const grid = crear("div", "formulario-grid");
    grid.append(
      buscar,
      lugarResultados,
      construirCampo(
        {
          nombre: "mod_cantidad",
          etiqueta: "Equipos de este modelo",
          tipo: "number",
          requerido: true,
        },
        "1"
      )
    );
    const nuevo = crear("a", "", "Diseñar un modelo nuevo");
    nuevo.href = `#/expedientes-diseno/nuevo?proyecto=${proyecto.id}`;
    nuevo.addEventListener("click", () => dialogo.close());
    const ayuda = crear(
      "p",
      "subtitulo",
      "Un expediente por modelo: si el modelo ya se diseñó en otro proyecto, se agrega aquí sin rediseñarlo. "
    );
    ayuda.append(nuevo, " si aún no existe.");
    form.append(ayuda, grid, botonBuscar, acciones);
    form.elements.mod_buscar.addEventListener("keydown", (evento) => {
      if (evento.key === "Enter") {
        evento.preventDefault();
        cargarResultados();
      }
    });

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const expedienteId = form.elements.mod_expediente.value;
      if (!expedienteId) {
        mensaje.append(alerta("error", "Busca y elige el expediente del modelo."));
        return;
      }
      await enviar({
        ruta: `/proyectos/${proyecto.id}/modelos`,
        datos: {
          expediente_id: Number(expedienteId),
          cantidad: Number(form.elements.mod_cantidad.value) || 1,
        },
        mensaje,
        guardar,
        dialogo,
        alCambiar,
        error: "No se pudo agregar el modelo.",
      });
    });
    document.body.append(dialogo);
    dialogo.showModal();
    cargarResultados();
    form.elements.mod_buscar.focus();
  }

  // Cambiar cuántos equipos del modelo lleva el proyecto.
  function dialogoCantidad(proyecto, linea, alCambiar) {
    const { crearDialogo } = window.comprasAlmacen;
    const { dialogo, form, mensaje, guardar, acciones } = crearDialogo({
      etiqueta: `Cambiar la cantidad de ${linea.modelo}`,
      antetitulo: "Cambiar cantidad",
      titulo: `${linea.modelo} · ${linea.codigo_expediente}`,
      textoGuardar: "Guardar cantidad",
    });
    const grid = crear("div", "formulario-grid");
    grid.append(
      construirCampo(
        {
          nombre: "mod_cantidad",
          etiqueta: "Equipos de este modelo",
          tipo: "number",
          requerido: true,
        },
        String(linea.cantidad)
      )
    );
    form.append(
      crear(
        "p",
        "subtitulo",
        `Ya hay ${plural(linea.registrados, "equipo registrado", "equipos registrados")}: la cantidad no puede ser menor.`
      ),
      grid,
      acciones
    );
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      guardar.disabled = true;
      const ok = await pedir(
        "PUT",
        `/proyectos/${proyecto.id}/modelos/${linea.id}`,
        { cantidad: Number(form.elements.mod_cantidad.value) },
        mensaje,
        "No se pudo cambiar la cantidad."
      );
      guardar.disabled = false;
      if (ok) {
        dialogo.close();
        await alCambiar();
      }
    });
    document.body.append(dialogo);
    dialogo.showModal();
    form.elements.mod_cantidad.focus();
  }

  // Registrar un equipo fabricado del modelo, con su serial.
  function dialogoEquipo(proyecto, linea, alCambiar) {
    const { crearDialogo, enviar } = window.comprasAlmacen;
    const { dialogo, form, mensaje, guardar, acciones } = crearDialogo({
      etiqueta: `Registrar equipo de ${linea.modelo}`,
      antetitulo: "Registrar equipo",
      titulo: `${linea.modelo} · ${linea.codigo_expediente}`,
      textoGuardar: "Registrar equipo",
    });
    const grid = crear("div", "formulario-grid");
    grid.append(
      construirCampo({ nombre: "eq_serial", etiqueta: "Número de serie", requerido: true }, ""),
      construirCampo(
        { nombre: "eq_fabricacion", etiqueta: "Fecha de fabricación", tipo: "date" },
        ""
      )
    );
    form.append(
      crear(
        "p",
        "subtitulo",
        `Equipo ${linea.registrados + 1} de ${linea.cantidad}. Entra al registro de equipos con el cliente y el proyecto; admite reportes de servicio y se enlaza en el acta de entrega.`
      ),
      grid,
      acciones
    );
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const serial = form.elements.eq_serial.value.trim();
      if (!serial) {
        mensaje.append(alerta("error", "Escribe el número de serie."));
        return;
      }
      const datos = { numero_serie: serial };
      if (form.elements.eq_fabricacion.value) {
        datos.fecha_fabricacion = form.elements.eq_fabricacion.value;
      }
      await enviar({
        ruta: `/proyectos/${proyecto.id}/modelos/${linea.id}/equipos`,
        datos,
        mensaje,
        guardar,
        dialogo,
        alCambiar,
        error: "No se pudo registrar el equipo.",
      });
    });
    document.body.append(dialogo);
    dialogo.showModal();
    form.elements.eq_serial.focus();
  }

  // Fase 7b: textos de "¿cumple?" (src/dominio/fatCriterios.js).
  const TEXTO_CUMPLE = { si: "Cumple", no: "No cumple", no_aplica: "No aplica" };
  const ORIGEN_CRITERIO = { requisito: "Requisito de entrada", validacion: "Validación" };

  // Lo que el ERP calculará con las respuestas (la regla es del servidor; esto solo la anticipa).
  function resultadoPrevisto(respuestas) {
    const faltan = respuestas.filter((r) => !r.cumple).length;
    if (faltan)
      return { texto: `Falta responder ${plural(faltan, "criterio", "criterios")}`, tipo: "mute" };
    if (respuestas.some((r) => r.cumple === "no")) return { texto: "No conforme", tipo: "crit" };
    if (respuestas.some((r) => r.cumple === "si")) return { texto: "Conforme", tipo: "good" };
    return { texto: "Al menos un criterio debe cumplirse", tipo: "warn" };
  }

  // Tabla del protocolo: una fila por criterio con valor medido, ¿cumple? y observaciones
  // (inputs fc_medido_<i>, fc_cumple_<i> y fc_obs_<i>).
  function tablaProtocolo(criterios) {
    const envoltura = crear("div", "tabla-desplazable");
    const tabla = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    ["Criterio", "Valor medido", "¿Cumple?", "Observaciones"].forEach((texto) => {
      const th = crear("th", "", texto);
      th.scope = "col";
      cabecera.append(th);
    });
    const cuerpo = crear("tbody");
    criterios.forEach((c, i) => {
      const celdaCriterio = crear("td");
      celdaCriterio.append(crear("b", "", c.criterio));
      const detalle = [
        ORIGEN_CRITERIO[c.origen],
        c.valor_esperado ? `esperado: ${c.valor_esperado}` : "",
        c.criterio_aceptacion ? `acepta: ${c.criterio_aceptacion}` : "",
      ].filter(Boolean);
      celdaCriterio.append(crear("div", "muted", detalle.join(" · ")));
      const medido = crear("input");
      medido.name = `fc_medido_${i}`;
      medido.maxLength = 255;
      medido.setAttribute("aria-label", `Valor medido: ${c.criterio}`);
      const cumple = crear("select");
      cumple.name = `fc_cumple_${i}`;
      cumple.setAttribute("aria-label", `¿Cumple? ${c.criterio}`);
      [["", "Elige…"], ...Object.entries(TEXTO_CUMPLE)].forEach(([valor, texto]) => {
        const opcion = crear("option", "", texto);
        opcion.value = valor;
        cumple.append(opcion);
      });
      const observaciones = crear("input");
      observaciones.name = `fc_obs_${i}`;
      observaciones.maxLength = 500;
      observaciones.setAttribute("aria-label", `Observaciones: ${c.criterio}`);
      const fila = crear("tr");
      [celdaCriterio, medido, cumple, observaciones].forEach((el, j) => {
        if (j === 0) return fila.append(el);
        const td = crear("td");
        td.append(el);
        fila.append(td);
      });
      cuerpo.append(fila);
    });
    const thead = crear("thead");
    thead.append(cabecera);
    tabla.append(thead, cuerpo);
    envoltura.append(tabla);
    return envoltura;
  }

  function leerRespuestas(form, criterios) {
    return criterios.map((c, i) => ({
      origen: c.origen,
      origen_id: c.origen_id,
      valor_medido: form.elements[`fc_medido_${i}`].value.trim(),
      cumple: form.elements[`fc_cumple_${i}`].value,
      observaciones: form.elements[`fc_obs_${i}`].value.trim(),
    }));
  }

  // Registrar la prueba FAT de un equipo (o repetirla). Desde la 7b se registra criterio por
  // criterio con el protocolo del expediente del modelo (sus requisitos de entrada y
  // validaciones) y el resultado lo calcula el ERP: ya no se elige a mano.
  async function dialogoFat(equipo, alCambiar) {
    const { crearDialogo, hoyISO } = window.comprasAlmacen;
    const [usuarios, r] = await Promise.all([
      obtenerUsuarios(),
      api("GET", `/equipos/${equipo.id}/fat/protocolo`),
    ]);
    const { dialogo, form, mensaje, guardar, acciones } = crearDialogo({
      etiqueta: `Registrar FAT del equipo ${equipo.numero_serie}`,
      antetitulo: equipo.fat ? "Repetir prueba FAT" : "Registrar prueba FAT",
      titulo: `Equipo ${equipo.numero_serie}`,
      textoGuardar: "Registrar FAT",
    });
    const abrir = () => {
      document.body.append(dialogo);
      dialogo.showModal();
    };
    if (r.status !== 200) {
      guardar.hidden = true;
      mensaje.append(alerta("error", r.cuerpo?.error || "No se pudo leer el protocolo FAT."));
      form.append(acciones);
      return abrir();
    }
    const { expediente, criterios } = r.cuerpo;
    if (criterios.length === 0) {
      guardar.hidden = true;
      const aviso = alerta(
        "aviso",
        `El expediente ${expediente.codigo_expediente} no tiene requisitos de entrada ni validaciones: sin criterios no hay protocolo FAT. `
      );
      const enlace = crear("a", "", "Ir al expediente");
      enlace.href = `#/expedientes-diseno/${expediente.id}`;
      enlace.addEventListener("click", () => dialogo.close());
      aviso.append(enlace);
      mensaje.append(aviso);
      form.append(acciones);
      return abrir();
    }

    const grid = crear("div", "formulario-grid");
    grid.append(
      construirCampo(
        { nombre: "fat_fecha", etiqueta: "Fecha", tipo: "date", requerido: true },
        hoyISO()
      ),
      construirCampo(
        {
          nombre: "fat_responsable",
          etiqueta: "Responsable",
          tipo: "select",
          requerido: true,
          opciones: usuarios.map((u) => ({ valor: String(u.id), texto: u.nombre })),
        },
        ""
      ),
      construirCampo({ nombre: "fat_observaciones", etiqueta: "Observaciones y hallazgos" }, "")
    );
    const previsto = crear("p", "subtitulo");
    previsto.dataset.resultadoFat = "1";
    const pintarPrevisto = () => {
      const { texto, tipo } = resultadoPrevisto(leerRespuestas(form, criterios));
      previsto.replaceChildren("Resultado: ", pill(texto, tipo));
    };
    form.append(
      crear(
        "p",
        "subtitulo",
        `Protocolo del diseño ${expediente.identificacion} (${expediente.codigo_expediente}): sus requisitos de entrada y validaciones. "Cumple" y "No cumple" piden el valor medido; "No aplica", decir por qué en observaciones. El resultado lo calcula el ERP: no conforme si alguno no cumple. Cuenta la última prueba de cada equipo; las evidencias (fotos, checklist) se adjuntan al registrarla.`
      ),
      grid,
      tablaProtocolo(criterios),
      previsto,
      acciones
    );
    pintarPrevisto();
    form.addEventListener("change", pintarPrevisto);
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const respuestas = leerRespuestas(form, criterios);
      const sinRespuesta = criterios.filter((_, i) => !respuestas[i].cumple);
      if (sinRespuesta.length) {
        mensaje.append(
          alerta(
            "error",
            `Falta decir si cumple: ${sinRespuesta.map((c) => c.criterio).join("; ")}.`
          )
        );
        return;
      }
      const datos = {
        fecha: form.elements.fat_fecha.value,
        responsable_id: Number(form.elements.fat_responsable.value),
        criterios: respuestas.map((x) => ({
          ...x,
          valor_medido: x.valor_medido || null,
          observaciones: x.observaciones || null,
        })),
      };
      const observaciones = form.elements.fat_observaciones.value.trim();
      if (observaciones) datos.observaciones = observaciones;
      guardar.disabled = true;
      try {
        const respuesta = await api("POST", `/equipos/${equipo.id}/fat`, datos);
        if (respuesta.status === 201) {
          dialogo.close();
          await alCambiar(respuesta.cuerpo);
          return;
        }
        const problemas = respuesta.cuerpo?.problemas || [];
        const alertaError = alerta(
          "error",
          respuesta.cuerpo?.error || "No se pudo registrar la prueba FAT."
        );
        if (problemas.length) {
          const lista = crear("ul");
          problemas.forEach((p) => lista.append(crear("li", "", p)));
          alertaError.append(lista);
        }
        mensaje.append(alertaError);
      } catch (e) {
        if (e.message !== "sesion-expirada") {
          mensaje.append(alerta("error", "No hay conexión con el servidor."));
        }
      } finally {
        guardar.disabled = false;
      }
    });
    abrir();
    form.elements.fat_fecha.focus();
  }

  // Los criterios de la última FAT (las anteriores a la 7b no tienen).
  async function bloqueCriteriosFat(equipo) {
    const bloque = crear("div");
    const r = await api("GET", `/equipos/${equipo.id}/fat`);
    const ultima =
      r.status === 200 ? r.cuerpo.find((p) => p.id === equipo.fat.id) || r.cuerpo[0] : null;
    if (!ultima || !ultima.criterios?.length) {
      bloque.append(
        crear("p", "muted", "Esta prueba es anterior a la FAT por criterios: no tiene protocolo.")
      );
      return bloque;
    }
    const envoltura = crear("div", "tabla-desplazable");
    const tabla = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    ["Criterio", "Valor medido", "¿Cumple?", "Observaciones"].forEach((texto) => {
      const th = crear("th", "", texto);
      th.scope = "col";
      cabecera.append(th);
    });
    const cuerpo = crear("tbody");
    ultima.criterios.forEach((c) => {
      const fila = crear("tr");
      const celdaCumple = crear("td");
      celdaCumple.append(
        pill(TEXTO_CUMPLE[c.cumple] || c.cumple, { si: "good", no: "crit" }[c.cumple] || "mute")
      );
      fila.append(
        crear("td", "", c.criterio),
        crear("td", "", c.valor_medido || "—"),
        celdaCumple,
        crear("td", "", c.observaciones || "")
      );
      cuerpo.append(fila);
    });
    const thead = crear("thead");
    thead.append(cabecera);
    tabla.append(thead, cuerpo);
    envoltura.append(tabla);
    bloque.append(crear("p", "subtitulo", "Criterios de la prueba"), envoltura);
    return bloque;
  }

  // Evidencias de una prueba FAT.
  function dialogoEvidenciasFat(equipo) {
    const dialogo = crear("dialog", "dialogo");
    dialogo.setAttribute("aria-label", `Evidencias de la FAT del equipo ${equipo.numero_serie}`);
    const cabecera = crear("div", "dialogo-cabecera");
    const titulos = crear("div");
    titulos.append(
      crear("p", "subtitulo", "Evidencias de la prueba FAT"),
      crear("h3", "", `Equipo ${equipo.numero_serie} · ${fecha(equipo.fat.fecha)}`)
    );
    cabecera.append(
      titulos,
      boton("Cerrar", () => dialogo.close(), true)
    );
    const cuerpo = crear("div", "dialogo-cuerpo");
    const criterios = crear("div");
    bloqueCriteriosFat(equipo).then((b) => criterios.append(b));
    cuerpo.append(criterios, contenidoEvidencias("pruebas_fat", equipo.fat.id));
    dialogo.append(cabecera, cuerpo);
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();
  }

  // ------------------------------------------------------------ Sección

  function tablaEquipos(linea, { conAcciones, recargar }) {
    const envoltura = crear("div", "tabla-desplazable");
    const tabla = crear("table", "tabla-items tabla-lineas");
    const thead = crear("thead");
    const cabecera = crear("tr");
    ["Número de serie", "Fabricación", "Prueba FAT", ...(conAcciones ? [""] : [])].forEach((c) => {
      const th = crear("th", "", c);
      th.scope = "col";
      cabecera.append(th);
    });
    thead.append(cabecera);
    const tbody = crear("tbody");
    linea.equipos.forEach((equipo) => {
      const fila = crear("tr");
      const serial = crear("td");
      const enlace = crear("a", "code", equipo.numero_serie);
      enlace.href = `#/equipos/${equipo.id}`;
      serial.append(enlace);
      // Fase 3b: fabricado con una versión del diseño anterior a la vigente.
      if (equipo.version_diseno && equipo.version_diseno < equipo.version_vigente) {
        serial.append(" ", pill(`v${equipo.version_diseno} (anterior)`, "warn"));
      }
      const celdaFat = crear("td");
      celdaFat.append(pillFat(equipo.fat));
      if (equipo.pruebas_fat > 1) {
        celdaFat.append(crear("div", "muted", plural(equipo.pruebas_fat, "prueba", "pruebas")));
      }
      fila.append(serial, crear("td", "", fecha(equipo.fecha_fabricacion)), celdaFat);
      if (conAcciones) {
        const acciones = crear("td", "celda-acciones");
        const fat = boton(
          equipo.fat ? "Repetir prueba" : "Registrar FAT",
          () => dialogoFat(equipo, recargar),
          true
        );
        fat.setAttribute("aria-label", `Registrar FAT del equipo ${equipo.numero_serie}`);
        acciones.append(fat);
        if (equipo.fat) {
          const evidencias = boton("Evidencias", () => dialogoEvidenciasFat(equipo), true);
          evidencias.setAttribute(
            "aria-label",
            `Evidencias de la FAT del equipo ${equipo.numero_serie}`
          );
          acciones.append(evidencias);
        }
        fila.append(acciones);
      }
      tbody.append(fila);
    });
    tabla.append(thead, tbody);
    envoltura.append(tabla);
    return envoltura;
  }

  function bloqueModelo(proyecto, linea, { conAcciones, recargar, mensaje }) {
    const bloque = crear("div", "modelo-proyecto");
    bloque.dataset.lineaModelo = String(linea.id);
    const titulo = crear("div", "modelo-proyecto-titulo");
    const enlace = crear("a", "code", linea.codigo_expediente);
    enlace.href = `#/expedientes-diseno/${linea.expediente_id}`;
    // Fase 7b: el diseño se identifica con código · modelo · Rev. N.
    const nombre = crear("b", "", ` ${identificacionDiseno(linea)} `);
    titulo.append(
      enlace,
      nombre,
      crear("span", "muted", linea.producto_nombre),
      " ",
      pill(
        textoEstadoExpediente(linea.estado_liberacion),
        tipoPillExpediente(linea.estado_liberacion)
      )
    );
    if (Number(linea.proyecto_origen_id) !== Number(proyecto.id)) {
      titulo.append(crear("span", "muted", ` · diseñado en ${linea.proyecto_origen_codigo}`));
    }
    const avance = crear(
      "p",
      "subtitulo",
      `${linea.registrados} de ${plural(linea.cantidad, "equipo registrado", "equipos registrados")} · ${linea.fat_conformes} con FAT conforme`
    );
    if (!linea.liberado && linea.estado_liberacion !== "rechazado") {
      avance.append(" · los equipos se registran cuando el diseño esté liberado");
    }
    bloque.append(titulo, avance);
    // Fase 3b: lo que el diseño liberado con restricciones no permite, a la vista del proyecto.
    if (linea.restricciones_liberacion) {
      bloque.append(
        alerta("aviso", `Restricciones de la liberación: ${linea.restricciones_liberacion}`)
      );
    }

    if (conAcciones) {
      const acciones = crear("div", "acciones-modelo");
      if (linea.liberado && linea.faltan > 0) {
        acciones.append(
          boton("Registrar equipo", () => dialogoEquipo(proyecto, linea, recargar), true)
        );
      }
      acciones.append(
        boton("Cambiar cantidad", () => dialogoCantidad(proyecto, linea, recargar), true)
      );
      if (linea.registrados === 0) {
        acciones.append(
          boton(
            "Quitar",
            async () => {
              if (!window.confirm(`¿Quitar ${linea.modelo} del proyecto?`)) return;
              const ok = await pedir(
                "DELETE",
                `/proyectos/${proyecto.id}/modelos/${linea.id}`,
                undefined,
                mensaje,
                "No se pudo quitar el modelo."
              );
              if (ok) await recargar();
            },
            true
          )
        );
      }
      bloque.append(acciones);
    }
    if (linea.equipos.length) bloque.append(tablaEquipos(linea, { conAcciones, recargar }));
    return bloque;
  }

  /**
   * Monta la sección para la pestaña "Datos y versiones" de la ficha.
   * proyecto: { id, codigo_pry, estado }. Devuelve el elemento.
   */
  async function seccionEquiposAFabricar({ proyecto }) {
    const tarjeta = crear("div", "tarjeta-ancha seccion-modelos");
    tarjeta.style.marginTop = "24px";
    tarjeta.setAttribute("aria-label", "Equipos a fabricar");
    // "Ir a Equipos a fabricar" de una actividad (destinos.js) resalta esta sección.
    tarjeta.dataset.destino = "modelos";
    const mensaje = crear("div");
    const conAcciones = activo(proyecto);

    async function recargar() {
      const r = await api("GET", `/proyectos/${proyecto.id}/modelos`);
      if (r.status !== 200) {
        tarjeta.replaceChildren(alerta("error", "No se pudieron cargar los equipos a fabricar."));
        return;
      }
      pintar(r.cuerpo);
      document.dispatchEvent(
        new CustomEvent("actividades-cambiaron", { detail: { proyectoId: proyecto.id } })
      );
    }

    function pintar({ modelos }) {
      const cabecera = crear("div", "bom-cabecera");
      cabecera.append(crear("h3", "", "Equipos a fabricar"));
      const totalEquipos = modelos.reduce((suma, m) => suma + m.cantidad, 0);
      cabecera.append(
        crear(
          "span",
          "muted",
          modelos.length
            ? `${plural(modelos.length, "modelo", "modelos")} · ${plural(totalEquipos, "equipo", "equipos")}`
            : "Sin modelos aún"
        )
      );
      if (conAcciones) {
        cabecera.append(
          boton("Agregar modelo", () => dialogoAgregarModelo(proyecto, recargar), true)
        );
        const nuevo = crear("a", "boton boton-pequeno boton-secundario", "Diseñar un modelo nuevo");
        nuevo.href = `#/expedientes-diseno/nuevo?proyecto=${proyecto.id}`;
        cabecera.append(nuevo);
      }
      const ayuda = crear(
        "p",
        "subtitulo ayuda-seccion",
        "Los modelos que lleva el proyecto (un expediente de diseño por modelo, que se reutiliza), cuántos equipos de cada uno, el serial de cada equipo y su prueba FAT. Para pasar a Calidad/FAT se registran todos los equipos; para pasar a Logística, cada uno necesita su FAT conforme."
      );
      tarjeta.replaceChildren(cabecera, ayuda, mensaje);
      if (!modelos.length) {
        tarjeta.append(
          crear(
            "p",
            "muted",
            "Agrega el modelo que se va a fabricar (si ya se diseñó en otro proyecto) o diseña uno nuevo."
          )
        );
      }
      modelos.forEach((linea) =>
        tarjeta.append(bloqueModelo(proyecto, linea, { conAcciones, recargar, mensaje }))
      );
    }

    const r = await api("GET", `/proyectos/${proyecto.id}/modelos`);
    if (r.status === 200) pintar(r.cuerpo);
    else tarjeta.append(alerta("error", "No se pudieron cargar los equipos a fabricar."));
    return tarjeta;
  }

  window.seccionEquiposAFabricar = seccionEquiposAFabricar;
})();
