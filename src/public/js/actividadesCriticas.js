/* global api, boton, construirCampo, pill, puede, puedeAprobarDocumento */
/* ------------------------------------------------------------------
   Actividades críticas y causas de retraso (Fase 7a, decisiones del
   2026-12-15). Las reglas viven en el servidor
   (src/dominio/actividadesCriticas.js); aquí solo se piden los datos.

   - guardar: el PUT de una actividad. Si el servidor responde que se
     finaliza después de su fecha de fin (409 con `requiere`), pide la
     causa del retraso y vuelve a intentar. Lo usan el Gantt, "Ir a…"
     y Mis tareas.
   - botonesDecision: "Aprobar" y "Devolver" de una crítica por aprobar,
     para quien tiene el permiso y no la finalizó.
   - pillCritica / pillPorAprobar: las marcas de la actividad.
   ------------------------------------------------------------------ */
(function () {
  const PERMISO = "aprobar_actividad_critica";
  const POR_APROBAR = "por_aprobar";

  // Mismas claves que CAUSAS_RETRASO del servidor.
  const CAUSAS = [
    { valor: "cliente", texto: "Cliente" },
    { valor: "proveedor", texto: "Proveedor" },
    { valor: "diseno", texto: "Diseño" },
    { valor: "produccion", texto: "Producción" },
    { valor: "logistica", texto: "Logística" },
    { valor: "interna", texto: "Interna" },
    { valor: "otra", texto: "Otra" },
  ];
  const TEXTO_CAUSA = Object.fromEntries(CAUSAS.map((c) => [c.valor, c.texto]));

  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  // Abre un diálogo con un formulario y resuelve con sus valores, o null si se cancela.
  // validar(valores): texto del error o null.
  function pedir({ etiqueta, antetitulo, titulo, ayuda, campos, textoGuardar, validar }) {
    return new Promise((resolver) => {
      const { crearDialogo } = window.comprasAlmacen;
      const { dialogo, form, mensaje, acciones } = crearDialogo({
        etiqueta,
        antetitulo,
        titulo,
        textoGuardar,
      });
      const grid = crear("div", "formulario-grid");
      campos.forEach(([config, valor]) => grid.append(construirCampo(config, valor || "")));
      form.append(crear("p", "subtitulo", ayuda), grid, acciones);
      let valores = null;
      form.addEventListener("submit", (evento) => {
        evento.preventDefault();
        mensaje.replaceChildren();
        const leidos = Object.fromEntries(
          campos.map(([c]) => [c.nombre, String(form.elements[c.nombre].value || "").trim()])
        );
        const error = validar ? validar(leidos) : null;
        if (error) {
          const aviso = crear("div", "alerta error", error);
          aviso.setAttribute("role", "alert");
          mensaje.append(aviso);
          return;
        }
        valores = leidos;
        dialogo.close();
      });
      dialogo.addEventListener("close", () => resolver(valores));
      document.body.append(dialogo);
      dialogo.showModal();
      form.elements[campos[0][0].nombre].focus();
    });
  }

  function pedirCausa(aviso, anterior) {
    return pedir({
      etiqueta: "Causa del retraso",
      antetitulo: "Finalizar con retraso",
      titulo: "¿Por qué se finaliza tarde?",
      ayuda: aviso,
      textoGuardar: "Guardar y finalizar",
      campos: [
        [
          {
            nombre: "causa_retraso",
            etiqueta: "Causa del retraso",
            tipo: "select",
            requerido: true,
            opciones: [{ valor: "", texto: "— Elige la causa —" }, ...CAUSAS],
          },
          anterior.causa_retraso,
        ],
        [
          { nombre: "causa_retraso_detalle", etiqueta: "Detalle (obligatorio si es Otra)" },
          anterior.causa_retraso_detalle,
        ],
      ],
      validar: (v) => {
        if (!v.causa_retraso) return "Elige la causa del retraso.";
        if (v.causa_retraso === "otra" && !v.causa_retraso_detalle)
          return "Con la causa Otra, escribe el detalle.";
        if (v.causa_retraso_detalle.length > 500) return "El detalle admite hasta 500 caracteres.";
        return null;
      },
    });
  }

  const CANCELADO = { status: 0, cancelado: true, cuerpo: {} };

  // PUT de la actividad (ruta /proyectos/<id>/actividades/<id>). Si el servidor pide la causa
  // del retraso, la pide y reintenta. Devuelve la respuesta del api, o { cancelado: true } si la
  // persona cierra el diálogo.
  async function guardarEnRuta(ruta, datos) {
    let cuerpo = { ...datos };
    for (;;) {
      const r = await api("PUT", ruta, cuerpo);
      if (!(r.status === 409 && r.cuerpo?.requiere)) return r;
      const causa = await pedirCausa(r.cuerpo.error, cuerpo);
      if (!causa) return CANCELADO;
      cuerpo = { ...cuerpo, ...causa };
      if (!cuerpo.causa_retraso_detalle) delete cuerpo.causa_retraso_detalle;
    }
  }

  const guardar = (proyectoId, actividadId, datos) =>
    guardarEnRuta(`/proyectos/${proyectoId}/actividades/${actividadId}`, datos);

  function pedirMotivo(actividad) {
    return pedir({
      etiqueta: "Devolver la actividad",
      antetitulo: "Devolver",
      titulo: actividad.descripcion,
      ayuda: "La actividad vuelve a En curso y se avisa a quien la finalizó.",
      textoGuardar: "Devolver",
      campos: [[{ nombre: "motivo", etiqueta: "Motivo", requerido: true }, ""]],
      validar: (v) => {
        if (!v.motivo) return "Escribe el motivo.";
        if (v.motivo.length > 1000) return "El motivo admite hasta 1000 caracteres.";
        return null;
      },
    });
  }

  async function decidir(proyectoId, actividad, aprobar) {
    let motivo;
    if (!aprobar) {
      const valores = await pedirMotivo(actividad);
      if (!valores) return CANCELADO;
      motivo = valores.motivo;
    }
    return api("POST", `/proyectos/${proyectoId}/actividades/${actividad.id}/aprobacion`, {
      aprobar,
      ...(motivo ? { motivo } : {}),
    });
  }

  const puedeDecidir = (actividad) =>
    actividad.estado === POR_APROBAR && puedeAprobarDocumento(PERMISO, actividad.completada_por);

  // "Aprobar" y "Devolver" (vacío si no está por aprobar o no le toca a esta persona).
  function botonesDecision(proyectoId, actividad, { alCambiar, mostrarError }) {
    if (!puedeDecidir(actividad)) return [];
    const crearBoton = (texto, aprobar) => {
      const b = boton(
        texto,
        async () => {
          b.disabled = true;
          const r = await decidir(proyectoId, actividad, aprobar);
          b.disabled = false;
          if (r.cancelado) return;
          if (r.status !== 200) {
            mostrarError(r.cuerpo?.error || "No se pudo decidir la actividad.");
            return;
          }
          await alCambiar(r.cuerpo.actividad);
        },
        !aprobar
      );
      b.classList.add("boton-pequeno");
      return b;
    };
    return [crearBoton("✓ Aprobar", true), crearBoton("↩ Devolver", false)];
  }

  const pillCritica = () => pill("Crítica", "alta");
  const pillPorAprobar = () => pill("Por aprobar", "warn");

  window.actividadesCriticas = {
    PERMISO,
    POR_APROBAR,
    CAUSAS,
    TEXTO_CAUSA,
    guardar,
    guardarEnRuta,
    decidir,
    puedeDecidir,
    botonesDecision,
    pillCritica,
    pillPorAprobar,
    puedeMarcar: () => puede(PERMISO),
  };
})();
