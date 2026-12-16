/* global alerta, api, bloqueEstadoExpediente, boton, formularioExpediente, identificacionDiseno,
          obtenerUsuarios, pill, puede */
/* ------------------------------------------------------------------
   Expedientes de diseño: una fila compacta por expediente, que se expande
   (filasExpandibles.js).

   La fila dice qué falta para liberarlo, cuántos de los 9 puntos lleva y si su
   equipo ya tiene serial. El panel muestra qué falta, cómo afecta, qué cambia
   al completarlo y a quién, los datos y los pasos del control de diseño, todos
   editables. Con faltantes, el servidor no lo deja Aprobado.

   La ficha usa las mismas piezas (piezasDeExpediente).

   Usa funciones de la aplicación (se llaman al pintar, cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const { celda, crear, crearLista, deISO, diasEntre, hoyLocal, plural, seccion } =
    window.filasExpandibles;
  const { bloqueFaltantes, enfocar, notasAlCompletar, reemplazarFaltantes, resaltarFaltantes } =
    window.datosFaltantes;
  const listaExpedientes = crearLista({ nombre: "este expediente" });

  function situacion(e) {
    const n = e.faltantes.length;
    if (e.estado_liberacion === "rechazado") {
      return { clave: "cerrado", texto: "Rechazado", tipo: "mute" };
    }
    if (e.estado_liberacion === "aprobado_con_restricciones") {
      return { clave: "a_tiempo", texto: "Con restricciones", tipo: "warn" };
    }
    if (e.estado_liberacion === "aprobado") {
      return { clave: "a_tiempo", texto: "Liberado", tipo: "good" };
    }
    // Fase 7b: con un incumplimiento crítico no se libera, ni con restricciones.
    if ((e.incumplimientos_criticos || []).length) {
      return { clave: "en_riesgo", texto: "Incumplimiento crítico", tipo: "crit" };
    }
    if (n) {
      return {
        clave: "en_riesgo",
        texto: n === 1 ? "Falta 1 dato" : `Faltan ${n} datos`,
        tipo: "warn",
      };
    }
    return { clave: "a_tiempo", texto: "Listo para liberar", tipo: "good" };
  }

  function celdaEstado(e, s) {
    const estado = celda("pcard-estado", pill(s.texto, s.tipo));
    if (e.faltantes.length) {
      const nombres = e.faltan.join(", ");
      estado.title = `Falta: ${nombres}`;
      estado.append(crear("div", "pcard-nota pcard-recorta", nombres));
    }
    return estado;
  }

  function celdaDatos(e) {
    const proyecto = [e.proyecto_codigo, e.cliente_nombre].filter(Boolean).join(" · ");
    const datos = celda(
      "pcard-datos",
      crear("div", "pcard-cod", e.codigo_expediente),
      // Fase 7b: código · modelo · Rev. N
      crear(
        "h3",
        "pcard-nom",
        [e.producto_nombre, identificacionDiseno(e)].filter(Boolean).join(" · ")
      ),
      crear("div", "pcard-cli", proyecto)
    );
    datos.title = [e.producto_nombre, e.proyecto_nombre, e.cliente_nombre]
      .filter(Boolean)
      .join("\n");
    return datos;
  }

  function celdaAvance(e) {
    const barra = crear("div", "crono-fases");
    barra.setAttribute("aria-hidden", "true");
    barra.append(...e.pasos.map((p) => crear("i", p.ok ? "ok" : "")));
    const textos = crear("div", "pcard-dato", `${e.pasos_listos} de ${e.pasos_total}`);
    textos.append(crear("span", "pcard-nota", " puntos listos"));
    return celda("pcard-flujo", textos, barra);
  }

  function celdaResponsable(e, hoy) {
    const creado = deISO(e.creado);
    const dias = creado ? diasEntre(creado, hoy) : null;
    const abierto = dias > 0 ? `abierto hace ${plural(dias, "día", "días")}` : "abierto hoy";
    const responsable = celda(
      "pcard-responsable",
      crear("div", "pcard-dato pcard-recorta", e.responsable_nombre || "Sin responsable"),
      crear("div", "pcard-nota", e.estado_liberacion === "pendiente" ? abierto : "")
    );
    responsable.title = `Responsable de diseño: ${e.responsable_nombre || "—"}`;
    return responsable;
  }

  // El expediente es del modelo (Fase 3a): equipos fabricados y proyectos que lo usan.
  function celdaEquipo(e) {
    const fabricados = Number(e.equipos_fabricados || 0);
    const usos = Number(e.proyectos_que_lo_usan || 0);
    const equipo = celda(
      "pcard-equipo",
      crear("div", "pcard-dato pcard-recorta", plural(fabricados, "equipo", "equipos")),
      crear("div", "pcard-nota", `en ${plural(usos, "proyecto", "proyectos")}`)
    );
    const notas = [
      e.riesgos_altos && plural(e.riesgos_altos, "riesgo alto", "riesgos altos"),
      e.cambios_pendientes &&
        plural(e.cambios_pendientes, "cambio por decidir", "cambios por decidir"),
    ].filter(Boolean);
    if (notas.length) equipo.append(crear("div", "pcard-nota pcard-falta", notas.join(" · ")));
    equipo.title = `Equipos fabricados de este modelo: ${fabricados}. Proyectos que lo usan: ${usos}.`;
    return equipo;
  }

  function crearItem(expediente, hoy) {
    let actual = expediente;
    const { id } = expediente;
    const fila = listaExpedientes.crearFila({
      id,
      alAbrir: () => (window.location.hash = `#/expedientes-diseno/${id}`),
      pintarPanel: (contenido) => detalleExpediente(contenido, { id, alCambiar: pintarResumen }),
    });

    function pintarResumen(nuevo = actual) {
      actual = nuevo;
      const s = situacion(actual);
      fila.pintar({
        semaforo: s.clave,
        textoAbrir: `Ver expediente ${actual.codigo_expediente}`,
        textoDetalle: `Ver detalle de ${actual.codigo_expediente}`,
        celdas: [
          celdaEstado(actual, s),
          celdaDatos(actual),
          celdaAvance(actual),
          celdaResponsable(actual, hoy),
          celdaEquipo(actual),
        ],
      });
    }

    pintarResumen();
    return fila.art;
  }

  function filasExpedientes(expedientes) {
    const hoy = hoyLocal();
    listaExpedientes.vaciar();
    const lista = crear("div", "pcards pcards--expedientes");
    lista.append(...expedientes.map((e) => crearItem(e, hoy)));
    listaExpedientes.reabrir();
    return lista;
  }

  // ---------- Panel y ficha ----------
  // Un grupo por paso; completar(faltante) lleva al campo o al registro.
  function faltantesDeExpediente(expediente, completar) {
    const porPaso = new Map();
    expediente.faltantes.forEach((f) =>
      porPaso.set(f.titulo, [...(porPaso.get(f.titulo) || []), f])
    );
    return bloqueFaltantes({
      aviso:
        "No se puede aprobar hasta completarlo. Sí puede quedar aprobado con restricciones o rechazarse.",
      personas: {
        "Responsable de diseño": [expediente.responsable_nombre].filter(Boolean),
        Cliente: [expediente.cliente_nombre].filter(Boolean),
        Proyectos: [expediente.proyecto_responsable_nombre].filter(Boolean),
      },
      plegable: true,
      grupos: [...porPaso].map(([titulo, faltantes]) => ({
        titulo,
        faltantes,
        accion: (f) => {
          // decidir un cambio es de quien tiene el cargo
          if (f.paso === "cambios" && !puede("aprobar_diseno")) return null;
          const control = boton("Completar", () => completar(f), true);
          control.setAttribute("aria-label", `Completar ${f.etiqueta}`);
          return control;
        },
      })),
    });
  }

  // El expediente es del modelo (Fase 3a): dónde se diseñó, qué proyectos lo usan y sus
  // equipos fabricados.
  function seccionRelacionados(expediente) {
    const bloque = seccion("Proyectos y equipos del modelo");
    const chips = crear("div", "chips-docs");
    const chip = (lugar, texto, ruta) => {
      const enlace = crear("a", "chip-doc", texto);
      enlace.href = ruta;
      lugar.append(enlace);
    };
    if (expediente.proyecto_codigo) {
      chip(
        chips,
        `Diseñado en ${expediente.proyecto_codigo}`,
        `#/proyectos/${expediente.proyecto_id}`
      );
    }
    if (expediente.cliente_id) {
      chip(chips, expediente.cliente_nombre, `#/clientes/${expediente.cliente_id}`);
    }
    bloque.append(chips);

    const usos = expediente.proyectos || [];
    bloque.append(
      crear("p", "subtitulo", `Usado en ${plural(usos.length, "proyecto", "proyectos")}`)
    );
    if (usos.length) {
      const chipsUsos = crear("div", "chips-docs");
      usos.forEach((u) =>
        chip(
          chipsUsos,
          `${u.codigo_pry}: ${u.registrados} de ${plural(u.cantidad, "equipo", "equipos")}`,
          `#/proyectos/${u.proyecto_id}?pestana=datos&resaltar=modelos`
        )
      );
      bloque.append(chipsUsos);
    }

    const fabricados = expediente.equipos || [];
    bloque.append(crear("p", "subtitulo", `Equipos fabricados: ${fabricados.length}`));
    if (fabricados.length) {
      const chipsEquipos = crear("div", "chips-docs");
      fabricados.forEach((q) =>
        chip(chipsEquipos, `Equipo ${q.numero_serie}`, `#/equipos/${q.id}`)
      );
      bloque.append(chipsEquipos);
    } else {
      bloque.append(
        crear(
          "p",
          "muted",
          "Los proyectos que usan este modelo registran sus equipos, con su serial, en Equipos a fabricar."
        )
      );
    }
    return bloque;
  }

  /**
   * Lo que falta, los datos y los pasos de un expediente, enlazados entre sí.
   *  - form: el formulario del encabezado; datos: el elemento que lo contiene.
   *  - alCambiar(expediente): cambió algo de un paso (opcional).
   *  - alCambiarEstado(): se liberó o se rechazó.
   *  - compacto: versión para el panel de la lista.
   *  - pasoInicial: paso que se abre primero (ver montarExpedienteGuiado).
   * Devuelve { elementos, actualizar(expediente) }: actualizar repinta lo que
   * depende de los datos ya guardados.
   */
  async function piezasDeExpediente({
    expediente,
    form,
    usuarios,
    datos,
    alCambiar,
    alCambiarEstado,
    compacto = false,
    pasoInicial,
  }) {
    const faltan = crear("div", "pdet-faltan");
    const guiado = await window.montarExpedienteGuiado({
      expediente,
      opcionesUsuarios: usuarios.map((u) => ({ valor: String(u.id), texto: u.nombre })),
      bloqueEstado: bloqueEstadoExpediente(expediente, { alCambiar: alCambiarEstado }),
      irAlEquipo: (campo) => enfocar(form.elements[campo]),
      alCambiar: (nuevo) => {
        pintarFaltantes(nuevo);
        // Un cambio aprobado sube la versión del diseño (Fase 3b): se ve en el encabezado.
        const version = form.querySelector("#version");
        if (version) version.textContent = `v${nuevo.version_diseno || 1}`;
        alCambiar?.(nuevo);
      },
      compacto,
      pasoInicial,
    });

    function completar(f) {
      if (f.paso === "equipo") enfocar(form.elements[f.campo]);
      else guiado.completar(f);
    }

    function pintarFaltantes(e) {
      reemplazarFaltantes(faltan, faltantesDeExpediente(e, completar));
      resaltarFaltantes(
        form,
        e.faltantes.filter((f) => f.paso === "equipo").map((f) => f.campo)
      );
    }

    if (expediente.estado_liberacion === "pendiente") {
      notasAlCompletar(
        form,
        expediente.efectos.filter((x) => x.paso === "equipo")
      );
    }
    pintarFaltantes(expediente);
    return {
      elementos: [faltan, datos, guiado.raiz],
      actualizar(nuevo) {
        guiado.actualizar(nuevo);
        pintarFaltantes(nuevo);
      },
    };
  }

  // alCambiar(expediente): después de guardar, para actualizar la fila.
  async function detalleExpediente(contenedor, { id, alCambiar, aviso = "" }) {
    contenedor.replaceChildren(crear("p", "subtitulo", "Cargando…"));
    let carga;
    try {
      carga = await Promise.all([api("GET", `/expedientes-diseno/${id}`), obtenerUsuarios()]);
    } catch (error) {
      if (error.message === "sesion-expirada") return;
      carga = [{ status: 0 }];
    }
    if (!contenedor.isConnected) return; // se cerró mientras cargaba
    const [r, usuarios] = carga;
    if (r.status !== 200) {
      contenedor.replaceChildren(alerta("error", "No se pudo cargar el expediente."));
      return;
    }
    const { expediente } = r.cuerpo;

    const datos = seccion("Datos del expediente", "pdet-datos");
    const [mensaje, form] = formularioExpediente({
      expediente,
      usuarios,
      alGuardar: async () => {
        mensaje.replaceChildren(alerta("ok", "Cambios guardados."));
        const nuevo = await api("GET", `/expedientes-diseno/${id}`);
        if (nuevo.status !== 200 || !contenedor.isConnected) return;
        piezas.actualizar(nuevo.cuerpo.expediente);
        relacionados.replaceChildren(seccionRelacionados(nuevo.cuerpo.expediente));
        alCambiar(nuevo.cuerpo.expediente);
      },
    });
    datos.append(mensaje, form);
    const relacionados = crear("div");
    relacionados.append(seccionRelacionados(expediente));

    const piezas = await piezasDeExpediente({
      expediente,
      form,
      usuarios,
      datos,
      alCambiar,
      // Al decidirlo cambia lo que se puede editar: el panel se pinta de nuevo.
      alCambiarEstado: async () => {
        const nuevo = await api("GET", `/expedientes-diseno/${id}`);
        if (nuevo.status === 200) alCambiar(nuevo.cuerpo.expediente);
        if (!contenedor.isConnected) return;
        await detalleExpediente(contenedor, { id, alCambiar, aviso: "Estado actualizado." });
      },
      compacto: true,
    });
    if (!contenedor.isConnected) return;
    contenedor.replaceChildren(...piezas.elementos, relacionados);
    if (aviso) contenedor.prepend(alerta("ok", aviso));
  }

  window.filasExpedientes = filasExpedientes;
  window.puedeDescartarExpediente = listaExpedientes.puedeDescartar;
  window.piezasDeExpediente = piezasDeExpediente;
})();
