/* global alerta, api, boton, construirCampo, contenidoEvidencias, obtenerUsuarios, pill,
   textoEstadoExpediente, tipoPillExpediente */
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

  // Registrar la prueba FAT de un equipo (o repetirla).
  async function dialogoFat(equipo, alCambiar) {
    const { crearDialogo, enviar, hoyISO } = window.comprasAlmacen;
    const usuarios = await obtenerUsuarios();
    const { dialogo, form, mensaje, guardar, acciones } = crearDialogo({
      etiqueta: `Registrar FAT del equipo ${equipo.numero_serie}`,
      antetitulo: equipo.fat ? "Repetir prueba FAT" : "Registrar prueba FAT",
      titulo: `Equipo ${equipo.numero_serie}`,
      textoGuardar: "Registrar FAT",
    });
    const grid = crear("div", "formulario-grid");
    grid.append(
      construirCampo(
        { nombre: "fat_fecha", etiqueta: "Fecha", tipo: "date", requerido: true },
        hoyISO()
      ),
      construirCampo(
        {
          nombre: "fat_resultado",
          etiqueta: "Resultado",
          tipo: "select",
          requerido: true,
          opciones: [
            { valor: "conforme", texto: "Conforme" },
            { valor: "no_conforme", texto: "No conforme" },
          ],
        },
        "conforme"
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
    form.append(
      crear(
        "p",
        "subtitulo",
        "Cuenta la última prueba de cada equipo. Las evidencias (fotos, checklist) se adjuntan al registrarla."
      ),
      grid,
      acciones
    );
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensaje.replaceChildren();
      const datos = {
        fecha: form.elements.fat_fecha.value,
        resultado: form.elements.fat_resultado.value,
        responsable_id: Number(form.elements.fat_responsable.value),
      };
      const observaciones = form.elements.fat_observaciones.value.trim();
      if (observaciones) datos.observaciones = observaciones;
      await enviar({
        ruta: `/equipos/${equipo.id}/fat`,
        datos,
        mensaje,
        guardar,
        dialogo,
        alCambiar,
        error: "No se pudo registrar la prueba FAT.",
      });
    });
    document.body.append(dialogo);
    dialogo.showModal();
    form.elements.fat_fecha.focus();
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
    cuerpo.append(contenidoEvidencias("pruebas_fat", equipo.fat.id));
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
    const nombre = crear("b", "", ` ${linea.modelo} `);
    titulo.append(
      enlace,
      nombre,
      crear("span", "muted", `${linea.producto_nombre} · v${linea.version_diseno || 1}`),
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
