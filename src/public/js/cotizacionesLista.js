/* global alerta, api, bloqueEstadoCotizacion, boton, formularioCotizacion, obtenerClientes,
          obtenerUsuarios, pill, puede, renderPanelVersiones, textoEstadoCotizacion */
/* ------------------------------------------------------------------
   Cotizaciones: una fila compacta por cotización, que se expande
   (filasExpandibles.js).

   La fila dice si faltan datos obligatorios, en qué paso del flujo va, su
   valor y su validez. El panel muestra qué falta, cómo afecta y a quién, los
   datos e ítems (editables en borrador), el cambio de estado, el proyecto y
   las versiones. El servidor no deja pasar a Enviada mientras falte algo.

   Usa funciones de la aplicación (se llaman al pintar, cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const {
    ajustarPieza,
    celda,
    crear,
    crearLista,
    deISO,
    diasEntre,
    fechaCorta,
    hoyLocal,
    pesosCompletos,
    pesosCortos,
    plural,
    seccion,
  } = window.filasExpandibles;
  const { bloqueFaltantes, enfocar, resaltarFaltantes } = window.datosFaltantes;
  const DIAS_POR_VENCER = 7;
  const SIN_ENVIAR = ["borrador", "revision", "aprobacion"];
  const CERRADAS = ["aceptada", "rechazada"];
  // El último paso es la respuesta del cliente: aceptada o rechazada.
  const PASOS = ["borrador", "revision", "aprobacion", "enviada", "aceptada"];
  const listaCotizaciones = crearLista({ nombre: "esta cotización" });

  // Días hasta que vence (negativo si ya venció); null si no aplica.
  function diasDeValidez(c, hoy) {
    const fecha = deISO(c.fecha_validez);
    return fecha && !CERRADAS.includes(c.estado) ? diasEntre(hoy, fecha) : null;
  }

  function situacion(c, dias) {
    const n = c.faltantes.length;
    if (c.estado === "rechazada") return { clave: "cerrado", texto: "Rechazada", tipo: "mute" };
    if (n) {
      return {
        clave: dias !== null && dias < 0 ? "atrasado" : "en_riesgo",
        texto: n === 1 ? "Falta 1 dato" : `Faltan ${n} datos`,
        tipo: "warn",
      };
    }
    if (dias !== null && dias < 0) return { clave: "atrasado", texto: "Vencida", tipo: "crit" };
    if (c.estado === "aceptada") return { clave: "a_tiempo", texto: "Aceptada", tipo: "good" };
    return { clave: "a_tiempo", texto: "Completa", tipo: "good" };
  }

  function celdaEstado(c, s) {
    const estado = celda("pcard-estado", pill(s.texto, s.tipo));
    if (c.faltantes.length) {
      const nombres = c.faltantes.map((f) => f.etiqueta).join(", ");
      estado.title = `Falta: ${nombres}`;
      estado.append(crear("div", "pcard-nota pcard-recorta", nombres));
    }
    return estado;
  }

  function celdaDatos(c) {
    const datos = celda(
      "pcard-datos",
      crear("div", "pcard-cod", `${c.numero_cotizacion}${c.version > 1 ? ` · v${c.version}` : ""}`),
      crear("h3", "pcard-nom", c.cliente_nombre || "—"),
      crear("div", "pcard-cli", c.asesor_nombre || "Sin asesor")
    );
    datos.title = [c.cliente_nombre, c.asesor_nombre].filter(Boolean).join("\n");
    return datos;
  }

  function celdaFlujo(c) {
    const actual = CERRADAS.includes(c.estado) ? PASOS.length - 1 : PASOS.indexOf(c.estado);
    const barra = crear("div", "crono-fases");
    barra.setAttribute("aria-hidden", "true");
    PASOS.forEach((paso, i) => {
      const hecho = i < actual || c.estado === "aceptada";
      barra.append(crear("i", hecho ? "ok" : i === actual ? "act" : ""));
    });
    const textos = crear("div", "pcard-dato", textoEstadoCotizacion(c.estado));
    textos.append(crear("span", "pcard-nota", ` ${actual + 1}/${PASOS.length}`));
    return celda("pcard-flujo", textos, barra);
  }

  function celdaValor(c) {
    const enCero = Number(c.items_en_cero) || 0;
    const valor = celda(
      "pcard-valor",
      crear("div", "pcard-dato", pesosCortos(c.valor)),
      crear("div", "pcard-nota", plural(Number(c.items_total) || 0, "ítem", "ítems"))
    );
    if (enCero) valor.lastChild.append(crear("span", "pcard-falta", ` · ${enCero} en $0`));
    valor.title = `Total con IVA: ${pesosCompletos(c.valor)}`;
    return valor;
  }

  function celdaValidez(c, dias) {
    const fecha = deISO(c.fecha_validez);
    if (!fecha) {
      const exige = c.faltantes.some((f) => f.campo === "fecha_validez");
      return celda(
        "pcard-validez",
        crear("div", exige ? "pcard-nota pcard-falta" : "pcard-nota", "Sin validez")
      );
    }
    let nota = "";
    if (dias !== null) {
      if (dias > 0) nota = dias === 1 ? "falta 1 día" : `faltan ${dias} días`;
      else nota = dias === 0 ? "vence hoy" : `venció hace ${plural(-dias, "día", "días")}`;
    }
    return celda(
      "pcard-validez",
      crear("div", "pcard-dato", `Vale ${fechaCorta(fecha)}`),
      crear(
        "div",
        dias !== null && dias <= DIAS_POR_VENCER ? "pcard-nota pcard-falta" : "pcard-nota",
        nota
      )
    );
  }

  function crearItem(cotizacion, hoy) {
    let actual = cotizacion;
    const { id } = cotizacion;
    const fila = listaCotizaciones.crearFila({
      id,
      alAbrir: () => (window.location.hash = `#/cotizaciones/${id}`),
      pintarPanel: (contenido) => detalleCotizacion(contenido, { id, alCambiar: actualizar }),
    });

    function pintarResumen() {
      const dias = diasDeValidez(actual, hoy);
      const s = situacion(actual, dias);
      fila.pintar({
        semaforo: s.clave,
        textoAbrir: `Ver cotización ${actual.numero_cotizacion}`,
        textoDetalle: `Ver detalle de ${actual.numero_cotizacion}`,
        celdas: [
          celdaEstado(actual, s),
          celdaDatos(actual),
          celdaFlujo(actual),
          celdaValor(actual),
          celdaValidez(actual, dias),
        ],
      });
    }

    async function actualizar() {
      const filtro = new URLSearchParams({ q: actual.numero_cotizacion, tamanoPagina: "100" });
      const r = await api("GET", `/cotizaciones?${filtro}`);
      const nueva = r.status === 200 ? r.cuerpo.cotizaciones.find((x) => x.id === id) : undefined;
      if (!nueva) return;
      actual = nueva;
      pintarResumen();
    }

    pintarResumen();
    return fila.art;
  }

  function filasCotizaciones(cotizaciones) {
    const hoy = hoyLocal();
    listaCotizaciones.vaciar();
    const lista = crear("div", "pcards pcards--cotizaciones");
    lista.append(...cotizaciones.map((c) => crearItem(c, hoy)));
    listaCotizaciones.reabrir();
    return lista;
  }

  // ---------- Panel ----------
  function ayudaCotizacion(cotizacion, editable) {
    if (editable) return "";
    if (SIN_ENVIAR.includes(cotizacion.estado)) {
      // Fase 7d: la decide el cargo de su nivel de aprobación.
      const quien =
        cotizacion.estado === "aprobacion" && !cotizacion.aprobacion?.puede_aprobar
          ? ` (lo hace ${cotizacion.aprobacion?.nivel?.cargo || "el Gerente General"})`
          : "";
      return `Para corregir la validez o los ítems, devuélvela a Borrador${quien} o crea una nueva versión.`;
    }
    return "Para corregirla ahora, crea una nueva versión.";
  }

  // Lo que falta en una cotización (panel y ficha): cada dato con su botón si se
  // puede editar ahí mismo; los del cliente, en su ficha.
  function faltantesDeCotizacion(cotizacion, form, { modoVersion = false } = {}) {
    const { faltantes } = cotizacion;
    const editable = modoVersion || cotizacion.estado === "borrador";
    const propios = faltantes.filter((f) => f.de === "cotizacion");
    const delCliente = faltantes.filter((f) => f.de === "cliente");
    const irACliente = boton(
      "Completar cliente",
      () => (window.location.hash = `#/clientes/${cotizacion.cliente_id}`),
      true
    );
    const nuevaVersion = boton(
      "Nueva versión",
      () => (window.location.hash = `#/cotizaciones/${cotizacion.id}/nueva-version`),
      true
    );
    const controlDe = (f) => {
      if (f.campo === "items") return form.querySelector(".item-en-cero input");
      // Fase 7d: el primer ítem sin costo
      if (f.campo === "costo_unitario") return form.querySelector(".item-sin-costo input");
      return form.elements[f.campo];
    };
    const proyectosLigados = (cotizacion.proyectos || []).map((p) => p.codigo_pry);
    if (editable) {
      resaltarFaltantes(
        form,
        propios.map((f) => f.campo)
      );
    }
    return bloqueFaltantes({
      aviso: SIN_ENVIAR.includes(cotizacion.estado)
        ? "No se puede enviar al cliente hasta completarlo."
        : "",
      personas: {
        "Asesor comercial": [cotizacion.asesor_nombre].filter(Boolean),
        Cliente: [cotizacion.cliente_nombre].filter(Boolean),
        Proyectos: proyectosLigados,
      },
      grupos: [
        {
          titulo: delCliente.length ? "De la cotización" : "",
          faltantes: propios,
          ayuda: ayudaCotizacion(cotizacion, editable),
          acciones: !editable && puede("versionar_cotizacion") ? [nuevaVersion] : [],
          accion: (f) => {
            if (!editable) return null;
            const completar = boton("Completar", () => enfocar(controlDe(f)), true);
            completar.setAttribute("aria-label", `Completar ${f.etiqueta}`);
            return completar;
          },
        },
        {
          titulo: `Del cliente ${cotizacion.cliente_nombre || ""}`.trim(),
          faltantes: delCliente,
          acciones: [irACliente],
        },
      ],
    });
  }

  // alCambiar(): después de guardar, para actualizar la fila.
  async function detalleCotizacion(contenedor, { id, alCambiar }) {
    contenedor.replaceChildren(crear("p", "subtitulo", "Cargando…"));
    let carga;
    try {
      carga = await Promise.all([
        api("GET", `/cotizaciones/${id}`),
        obtenerClientes(),
        obtenerUsuarios(),
        renderPanelVersiones("cotizaciones", id),
      ]);
    } catch (error) {
      if (error.message === "sesion-expirada") return;
      carga = [{ status: 0 }];
    }
    if (!contenedor.isConnected) return; // se cerró mientras cargaba
    const [r, clientes, usuarios, versiones] = carga;
    if (r.status !== 200) {
      contenedor.replaceChildren(alerta("error", "No se pudo cargar la cotización."));
      return;
    }
    const { cotizacion } = r.cuerpo;

    const faltan = crear("div", "pdet-faltan");
    const datos = seccion("Datos e ítems", "pdet-datos");
    const [mensaje, form] = formularioCotizacion({
      cotizacion,
      clientes,
      usuarios,
      alGuardar: async () => {
        mensaje.replaceChildren(alerta("ok", "Cambios guardados."));
        const nueva = await api("GET", `/cotizaciones/${id}`);
        if (nueva.status !== 200 || !contenedor.isConnected) return;
        faltan.replaceChildren(faltantesDeCotizacion(nueva.cuerpo.cotizacion, form));
        await alCambiar();
      },
    });
    datos.append(mensaje, form);
    faltan.append(faltantesDeCotizacion(cotizacion, form));

    // Al cambiar de estado cambia lo que se puede editar: el panel se pinta de nuevo.
    const estado = ajustarPieza(
      bloqueEstadoCotizacion(cotizacion, {
        alCambiar: async () => {
          await alCambiar();
          if (!contenedor.isConnected) return;
          await detalleCotizacion(contenedor, { id, alCambiar });
          const bloque = contenedor.querySelector(".pdet-estado");
          bloque?.append(alerta("ok", "Estado actualizado."));
          document.getElementById("nuevo_estado")?.focus({ preventScroll: true });
        },
      })
    );
    estado.classList.add("pdet-estado");
    estado.prepend(crear("h4", "", "Estado"));

    const derecha = crear("div", "pdet-mitades");
    // Proyecto (Fase 4): una aceptada sin proyecto ofrece crearlo o ligarla.
    const proyecto = ajustarPieza(
      window.bloqueProyectoCotizacion(cotizacion, {
        alCambiar: async () => {
          await alCambiar();
          if (contenedor.isConnected) await detalleCotizacion(contenedor, { id, alCambiar });
        },
      })
    );
    derecha.append(estado, proyecto);
    contenedor.replaceChildren(faltan, datos, derecha, ajustarPieza(versiones));
  }

  window.filasCotizaciones = filasCotizaciones;
  window.puedeDescartarCotizacion = listaCotizaciones.puedeDescartar;
  window.faltantesDeCotizacion = faltantesDeCotizacion;
})();
