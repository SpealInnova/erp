/* global alerta, api, boton, renderSeccionSubrecurso, subrecursosExpediente, textoEstadoProyecto */
/* ------------------------------------------------------------------
   Expediente de diseño guiado.

   Las 8 secciones del expediente se recorren como pasos, en el orden del
   control de diseño, y la liberación es el último. Desde la Fase 6a, después
   de Riesgos va "Gestión de riesgos" (plan FO-ID-009 y lista FO-ID-010,
   gestionRiesgos.js), que no es una sección de registros. Desde la 6d, la
   "Planificación" es el primero y "Módulo lógico" va después de Validaciones
   (controlDiseno.js); las secciones vacías ofrecen "Cargar los del FO-ID-001".
   En la ficha: los pasos, la
   relación con otros módulos y qué implica liberar a la izquierda; al centro,
   el paso elegido; arriba, el siguiente paso. En el panel de la lista
   (compacto) van los pasos arriba y el elegido debajo.

   Qué falta lo decide el servidor (src/dominio/liberacionExpediente.js, llega
   en "pasos" y "faltantes"): aquí solo se pinta.

   Usa funciones de la aplicación (se llaman al montar, cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const { crear, plural } = window.filasExpandibles;
  const LIBERADOS = ["aprobado", "aprobado_con_restricciones"];
  const ORDEN = [
    "planificacion",
    "requisitos",
    "salidas",
    "revisiones",
    "riesgos",
    "gestion_riesgos",
    "verificaciones",
    "validaciones",
    "modulo_logico",
    "cambios",
    "transferencias",
  ];
  const CORTO = {
    planificacion: "Responsable, fecha y alcance",
    requisitos: "Qué debe cumplir el diseño",
    salidas: "Planos, listas de materiales",
    revisiones: "Hallazgos y acciones",
    riesgos: "Severidad × probabilidad",
    gestion_riesgos: "Plan FO-ID-009 y lista FO-ID-010",
    verificaciones: "¿La salida cumple el requisito?",
    validaciones: "Prueba para el uso del cliente",
    modulo_logico: "Programa, respaldo y prueba",
    cambios: "Requieren aprobación",
    transferencias: "Entrega a otras áreas",
    liberacion: "Decisión final",
  };
  const ESTADO_PASO = { ok: "Completo", en_curso: "En curso", pendiente: "Pendiente" };
  // Pasos que no son secciones de registros (subrecursosExpediente).
  const ESPECIALES = {
    planificacion: {
      titulo: "Planificación",
      ayuda:
        "Quién planifica, desde cuándo se documenta y con qué recursos y criterios (FO-ID-001).",
    },
    modulo_logico: {
      titulo: "Módulo lógico",
      ayuda: "Si el equipo lo lleva: su configuración, el respaldo y las pruebas (FO-ID-001).",
    },
    gestion_riesgos: {
      titulo: "Gestión de riesgos",
      ayuda:
        "El plan de gestión de riesgos aprobado (FO-ID-009) y la lista pre-liberación (FO-ID-010) con su resultado.",
    },
  };

  /**
   *  - irAlEquipo(campo): lleva a los datos del modelo (Fase 3a: el expediente es del modelo).
   *  - alCambiar(expediente): cambió algo en un paso.
   *  - pasoInicial: clave del paso que se abre primero (p. ej. "salidas", desde
   *    "Ir a…" de una actividad del proyecto); si no, el primero que falta.
   * Devuelve { raiz, actualizar(expediente), completar(faltante) }.
   */
  async function montarExpedienteGuiado({
    expediente,
    opcionesUsuarios,
    bloqueEstado,
    irAlEquipo,
    alCambiar,
    compacto = false,
    pasoInicial,
  }) {
    const { id } = expediente;
    const pendiente = expediente.estado_liberacion === "pendiente";
    const liberado = LIBERADOS.includes(expediente.estado_liberacion);
    let actual = expediente; // con lo que falta al día
    let pasoVisible = 0;

    // Requisiciones del proyecto: se consultan una vez al abrir la ficha.
    let requisicionesProyecto = null;
    if (!compacto && expediente.proyecto_codigo) {
      const r = await api("GET", `/proyectos/${expediente.proyecto_id}/documentos`);
      if (r.status === 200) requisicionesProyecto = r.cuerpo.documentos.requisiciones.length;
    }

    const raiz = crear("div", "exp-guiado-raiz");
    const siguiente = crear("section", "siguiente-paso");
    siguiente.setAttribute("aria-label", "Siguiente paso del expediente");
    const cuerpo = crear("div", compacto ? "exp-guiado exp-guiado--compacto" : "exp-guiado");
    const nav = crear("nav", compacto ? "exp-pasos" : "exp-pasos tarjeta-ancha");
    nav.setAttribute("aria-label", "Pasos del expediente");
    const listaPasos = crear("ol");
    nav.append(listaPasos);
    const centro = crear("div", "exp-centro");
    const lateral = crear("div", "exp-lateral");
    cuerpo.append(nav, centro);
    if (compacto) {
      raiz.className = "exp-guiado-raiz pdet-bloque";
      raiz.append(crear("h4", "", "Control de diseño"), cuerpo);
    } else {
      cuerpo.append(lateral);
      raiz.append(siguiente, cuerpo);
    }

    const configs = subrecursosExpediente(opcionesUsuarios);
    const infoPaso = (clave) => ESPECIALES[clave] || configs.find((c) => c.clave === clave);
    const pasos = [
      ...ORDEN.map((clave) => ({ clave, titulo: infoPaso(clave).titulo })),
      { clave: "liberacion", titulo: "Liberación" },
    ];
    const evaluado = (clave) => actual.pasos.find((p) => p.clave === clave);

    function estadoPaso(clave) {
      if (clave === "liberacion") return pendiente ? "pendiente" : "ok";
      const paso = evaluado(clave);
      if (paso.ok) return "ok";
      return paso.total ? "en_curso" : "pendiente";
    }

    function pintarPasos() {
      listaPasos.replaceChildren();
      pasos.forEach((p, i) => {
        const estado = estadoPaso(p.clave);
        const li = crear("li", `exp-paso exp-paso--${estado}`);
        const b = crear("button");
        b.type = "button";
        if (i === pasoVisible) b.setAttribute("aria-current", "step");
        const bola = crear("span", "exp-bola", estado === "ok" ? "✓" : String(i + 1));
        bola.setAttribute("aria-hidden", "true");
        const textos = crear("span", "exp-paso-textos");
        textos.append(crear("span", "exp-paso-nom", p.titulo));
        if (!compacto) textos.append(crear("span", "exp-paso-ayuda", CORTO[p.clave]));
        const cantidad = p.clave === "liberacion" ? "" : String(evaluado(p.clave).total);
        b.append(bola, textos, crear("span", "exp-paso-n", cantidad));
        b.setAttribute("aria-label", `Paso ${i + 1}: ${p.titulo}. ${ESTADO_PASO[estado]}`);
        b.addEventListener("click", () => mostrarPaso(i));
        li.append(b);
        listaPasos.append(li);
      });
    }

    function irA(clave) {
      return mostrarPaso(pasos.findIndex((p) => p.clave === clave));
    }

    // Qué sigue: { titulo, detalle, acción }.
    function siguientePaso() {
      const n = actual.cambios_pendientes;
      if (liberado && n) {
        return {
          titulo: `Siguiente paso: decidir ${plural(n, "cambio de diseño", "cambios de diseño")}`,
          detalle: "Lo decide Dirección de Operaciones o Jefe de I+D+i.",
          accion: boton("Ir a Cambios de diseño", () => irA("cambios")),
        };
      }
      if (!pendiente) {
        return {
          titulo: `Expediente ${liberado ? "liberado" : "rechazado"}: quedó de solo lectura`,
          detalle: liberado
            ? "Los ajustes al diseño se registran como Cambio de diseño, que debe aprobarse."
            : "",
        };
      }
      const faltante = ORDEN.find((clave) => !evaluado(clave).ok);
      if (faltante) {
        const { titulo, ayuda } = infoPaso(faltante);
        const dato = actual.faltantes.find((f) => f.paso === faltante);
        return {
          titulo: `Siguiente paso: ${dato ? dato.etiqueta : titulo}`,
          detalle: ayuda || "",
          accion: boton(`Ir a ${titulo}`, () => irA(faltante)),
        };
      }
      const equipo = actual.faltantes.find((f) => f.paso === "equipo");
      if (equipo) {
        return {
          titulo: `Siguiente paso: ${evaluado("equipo").texto.toLowerCase()}`,
          detalle: equipo.alCompletar,
          accion: boton("Ir a los datos del modelo", () => irAlEquipo(equipo.campo)),
        };
      }
      return {
        titulo: "Siguiente paso: liberar el diseño",
        detalle:
          "Lo deciden Dirección de Operaciones o Jefe de I+D+i. Todo lo del control de diseño está completo.",
        accion: boton("Ir a Liberación", () => irA("liberacion")),
      };
    }

    function pintarSiguiente() {
      const { titulo, detalle, accion } = siguientePaso();
      const ico = crear("div", "sp-ico", "→");
      ico.setAttribute("aria-hidden", "true");
      const textos = crear("div", "sp-textos");
      textos.append(crear("h3", "", titulo));
      if (detalle) textos.append(crear("p", "", detalle));
      const acciones = crear("div", "sp-acciones");
      if (accion) acciones.append(accion);
      siguiente.replaceChildren(ico, textos, acciones);
    }

    function pintarLateral() {
      const rel = crear("div", "tarjeta-ancha");
      rel.append(crear("h3", "", "Relación con otros módulos"));
      const fila = (sigla, tono, titulo, detalle, enlace) => {
        const d = crear("div", "rel-fila");
        d.append(crear("span", `rel-sigla rel-sigla--${tono}`, sigla));
        const textos = crear("div");
        const t = crear(enlace ? "a" : "b", "", titulo);
        if (enlace) t.href = enlace;
        textos.append(t, crear("div", "muted", detalle));
        d.append(textos);
        rel.append(d);
      };
      const rutaProyecto = `#/proyectos/${actual.proyecto_id}`;
      if (actual.proyecto_codigo) {
        fila(
          "PRY",
          "pry",
          `Diseñado en ${actual.proyecto_codigo}`,
          `${actual.proyecto_nombre} · fase ${textoEstadoProyecto(actual.proyecto_estado)}`,
          rutaProyecto
        );
      }
      // El modelo en los proyectos (Fase 3a): dónde se usa y los equipos fabricados.
      const usos = actual.proyectos || [];
      fila(
        "USO",
        "pry",
        usos.length
          ? `Usado en ${plural(usos.length, "proyecto", "proyectos")}`
          : `Usado en ${plural(Number(actual.proyectos_que_lo_usan || 0), "proyecto", "proyectos")}`,
        usos.length
          ? usos
              .map(
                (u) =>
                  `${u.codigo_pry}: ${u.registrados} de ${plural(u.cantidad, "equipo", "equipos")}`
              )
              .join(" · ")
          : "Los proyectos agregan este modelo en Equipos a fabricar, sin rediseñarlo.",
        null
      );
      const fabricados = actual.equipos || [];
      fila(
        "EQ",
        "eq",
        `Equipos fabricados: ${fabricados.length || Number(actual.equipos_fabricados || 0)}`,
        fabricados.length
          ? fabricados.map((q) => `${q.numero_serie} (${q.proyecto_codigo})`).join(" · ")
          : "Cada proyecto registra sus equipos, con su serial, cuando el diseño está liberado.",
        fabricados.length === 1 ? `#/equipos/${fabricados[0].id}` : null
      );
      fila(
        "CD",
        "cd",
        actual.cambios_pendientes
          ? plural(actual.cambios_pendientes, "cambio por decidir", "cambios por decidir")
          : "Cambios de diseño al día",
        "Los decide Dirección de Operaciones o Jefe de I+D+i."
      );
      if (actual.bom) {
        fila(
          "BOM",
          "bom",
          actual.bom.lineas
            ? `Lista de materiales: ${plural(actual.bom.lineas, "línea", "líneas")}, ${
                actual.bom.por_pedir
              } por pedir`
            : "Sin lista de materiales",
          liberado
            ? "La requisición del proyecto se llena desde la BOM."
            : "Se pide en requisiciones cuando el diseño esté liberado.",
          null
        );
      }
      if (requisicionesProyecto !== null) {
        fila(
          "REQ",
          "req",
          requisicionesProyecto
            ? `${plural(requisicionesProyecto, "requisición", "requisiciones")} del proyecto`
            : "Sin requisiciones aún",
          "Las requisiciones de materiales salen de la BOM liberada.",
          rutaProyecto
        );
      }

      const consecuencias = crear("div", "consecuencias");
      consecuencias.append(crear("b", "", "Al liberar el diseño:"));
      const ul = crear("ul");
      [
        "El expediente queda de solo lectura: los ajustes van como Cambio de diseño.",
        "Los proyectos que usan el modelo registran sus equipos, con su serial, en Equipos a fabricar.",
        "El proyecto no cambia de fase: pasarlo a Compras se hace en el proyecto.",
        "Lo libera Dirección de Operaciones o Jefe de I+D+i.",
      ].forEach((texto) => ul.append(crear("li", "", texto)));
      consecuencias.append(ul);
      lateral.replaceChildren(rel, consecuencias);
    }

    function refrescar() {
      pintarPasos();
      if (compacto) return;
      pintarSiguiente();
      pintarLateral();
    }

    async function recargar() {
      const r = await api("GET", `/expedientes-diseno/${id}`);
      if (r.status !== 200) return;
      actual = r.cuerpo.expediente;
      refrescar();
      alCambiar(actual);
    }

    function pintarLiberacion(cab) {
      const tarjeta = crear("div", "tarjeta-ancha");
      tarjeta.append(cab, crear("h3", "exp-centro-tit", "Liberación del diseño"));
      const n = actual.faltantes.length;
      if (n) {
        tarjeta.append(
          alerta(
            "aviso",
            `${n === 1 ? "Falta 1 dato" : `Faltan ${n} datos`} del control de diseño (ver "Falta por completar"): no se puede aprobar. Sí puede quedar aprobado con restricciones o rechazarse.`
          )
        );
      }
      tarjeta.append(bloqueEstado);
      // Plan firmado, FO-ID-010, respaldo del programa… (Fase 6b)
      tarjeta.append(window.archivosExpediente.bloqueArchivos(id));
      centro.replaceChildren(tarjeta);
    }

    // La verificación ofrece los requisitos y las salidas (Fase 6d) registrados hasta ese
    // momento.
    async function listasDe(clave) {
      if (clave !== "verificaciones") return { requisitos: [], salidas: [] };
      const [requisitos, salidas] = await Promise.all([
        api("GET", `/expedientes-diseno/${id}/requisitos-entrada`),
        api("GET", `/expedientes-diseno/${id}/salidas-diseno`),
      ]);
      return {
        requisitos: requisitos.status === 200 ? requisitos.cuerpo.requisitos : [],
        salidas: salidas.status === 200 ? salidas.cuerpo.salidas : [],
      };
    }

    // Pasos que no son secciones de registros: devuelven el elemento, con enfocar(campo).
    const MONTAR_ESPECIAL = {
      planificacion: () =>
        window.controlDiseno.seccionPlanificacion({
          expediente: actual,
          editable: pendiente,
          opcionesUsuarios,
          alCambiar: recargar,
        }),
      modulo_logico: () =>
        window.controlDiseno.seccionModuloLogico({
          expedienteId: id,
          editable: pendiente,
          opcionesUsuarios,
          alCambiar: recargar,
        }),
      gestion_riesgos: () =>
        window.seccionGestionRiesgos({
          expedienteId: id,
          editable: pendiente,
          opcionesUsuarios,
          alCambiar: recargar,
        }),
    };

    // faltante (opcional): lo que se va a completar en ese paso.
    async function mostrarPaso(i, faltante) {
      pasoVisible = i;
      const { clave } = pasos[i];
      refrescar();
      const cab = crear("div", "exp-centro-cab");
      cab.append(crear("span", "muted", `Paso ${i + 1} de ${pasos.length}`));
      if (clave === "liberacion") {
        pintarLiberacion(cab);
        return;
      }
      if (MONTAR_ESPECIAL[clave]) {
        const seccion = await MONTAR_ESPECIAL[clave]();
        if (pasoVisible !== i) return; // ya se eligió otro
        seccion.prepend(cab);
        centro.replaceChildren(seccion);
        if (faltante) seccion.enfocar(faltante.campo);
        return;
      }
      const { requisitos, salidas } = await listasDe(clave);
      const config = subrecursosExpediente(opcionesUsuarios, {
        requisitos,
        salidas,
        catalogos: actual.catalogos,
        expedienteId: id,
      }).find((c) => c.clave === clave);
      let acciones = null;
      const editable = pendiente || (liberado && clave === "cambios");
      const seccion = await renderSeccionSubrecurso(
        id,
        {
          ...config,
          sinEliminar: !pendiente,
          avisarCambios: true,
          efectos: actual.efectos.filter((x) => x.paso === clave),
          faltaEn: (registro) =>
            actual.faltantes
              .filter((f) => f.paso === clave && f.registros.includes(registro.id))
              .map((f) => f.campo),
        },
        editable,
        async (lista, accionesSeccion, inicial) => {
          acciones = accionesSeccion;
          if (!inicial) await recargar();
        }
      );
      if (pasoVisible !== i) return; // ya se eligió otro
      seccion.style.marginTop = "0";
      seccion.prepend(cab);
      // En Salidas va también la lista de materiales con ítems (Fase 2c).
      const bom =
        clave === "salidas"
          ? await window.seccionBomExpediente({ expedienteId: id, alCambiar: recargar })
          : null;
      if (pasoVisible !== i) return;
      centro.replaceChildren(seccion, ...(bom ? [bom] : []));
      if (!faltante) return;
      if (faltante.registros.length) acciones.editar(faltante.registros[0], faltante.campo);
      else window.datosFaltantes.enfocar(seccion.querySelector("form .campo :is(input, select)"));
    }

    const primero = ORDEN.findIndex((clave) => !evaluado(clave).ok);
    let inicial = pasos.length - 1;
    if (pendiente) inicial = Math.max(primero, 0);
    else if (liberado && expediente.cambios_pendientes) inicial = ORDEN.indexOf("cambios");
    const pedido = pasos.findIndex((p) => p.clave === pasoInicial);
    if (pedido >= 0) inicial = pedido;
    await mostrarPaso(inicial);

    return {
      raiz,
      actualizar(nuevo) {
        actual = nuevo;
        refrescar();
      },
      completar: (f) =>
        mostrarPaso(
          pasos.findIndex((p) => p.clave === f.paso),
          f
        ),
    };
  }

  window.montarExpedienteGuiado = montarExpedienteGuiado;
})();
