/* global api, pill, boton, textoEstadoProyecto, ETAPAS_PROYECTO_LINEAL, formularioSucio:writable */
/* ------------------------------------------------------------------
   Lista de proyectos: una fila compacta por proyecto, que se expande.

   La fila muestra estado, fase, avance (con la marca del avance esperado a
   hoy), plazo y presupuesto. Al expandirla se abre el panel para ver y
   editar el proyecto (proyectosDetalle.js, se pide al abrir). Solo hay uno
   abierto a la vez y se conserva al volver a la lista.

   El semáforo (a tiempo / en riesgo / atrasado) se calcula aquí con los
   datos de la lista: atrasado si tiene actividades vencidas o pasó el fin
   del plan; en riesgo si tiene urgentes o su avance va más de 25 puntos
   por detrás del tiempo transcurrido.

   Usa funciones de inicio.js (se llaman al pintar, cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const UN_DIA_MS = 24 * 60 * 60 * 1000;
  const MESES = [
    "ene",
    "feb",
    "mar",
    "abr",
    "may",
    "jun",
    "jul",
    "ago",
    "sep",
    "oct",
    "nov",
    "dic",
  ];
  const CERRADOS = ["cerrado", "cancelado"];
  const SEMAFOROS = [
    { clave: "todos", texto: "Todos" },
    { clave: "a_tiempo", texto: "A tiempo" },
    { clave: "en_riesgo", texto: "En riesgo" },
    { clave: "atrasado", texto: "Atrasados" },
  ];
  let filtroSemaforo = "todos"; // se conserva al paginar o buscar
  let abierto = null; // id del proyecto expandido; se conserva igual

  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  function hoyLocal() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }

  // Fecha de la BD tal cual (AAAA-MM-DD), sin correrla por zona horaria.
  function deISO(valor) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor ? String(valor) : "");
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  }

  function fechaCorta(d) {
    if (!d) return "—";
    const anio = d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`;
    return `${d.getDate()} ${MESES[d.getMonth()]}${anio}`;
  }

  function plural(n, uno, varios) {
    return `${n} ${n === 1 ? uno : varios}`;
  }

  // Avance, fechas y semáforo de un proyecto con los datos de la lista.
  function estadoDe(p, hoy) {
    const total = Number(p.actividades_total) || 0;
    const finalizadas = Number(p.actividades_finalizadas) || 0;
    const avance = total ? Math.round((finalizadas * 100) / total) : 0;
    const inicio = deISO(p.plan_inicio) || deISO(p.created_at);
    const fin = deISO(p.plan_fin);
    const vencidas = Number(p.vencidas) || 0;
    const urgentes = Number(p.urgentes) || 0;
    // Avance que debería llevar hoy según su plan (null si no se puede saber).
    const esperado =
      inicio && fin && fin > inicio && !CERRADOS.includes(p.estado)
        ? Math.round(Math.min(100, Math.max(0, ((hoy - inicio) / (fin - inicio)) * 100)))
        : null;
    let semaforo = { clave: "a_tiempo", texto: "A tiempo", tipo: "good" };
    if (CERRADOS.includes(p.estado)) {
      semaforo = { clave: "cerrado", texto: textoEstadoProyecto(p.estado), tipo: "mute" };
    } else if (fin && fin < hoy && avance < 100) {
      const dias = Math.round((hoy - fin) / UN_DIA_MS);
      semaforo = { clave: "atrasado", texto: `Atrasado ${dias} d`, tipo: "crit" };
    } else if (vencidas > 0) {
      semaforo = {
        clave: "atrasado",
        texto: plural(vencidas, "vencida", "vencidas"),
        tipo: "crit",
      };
    } else if (urgentes > 0) {
      semaforo = { clave: "en_riesgo", texto: "En riesgo", tipo: "warn" };
    } else if (esperado !== null && esperado - avance > 25) {
      semaforo = { clave: "en_riesgo", texto: "En riesgo", tipo: "warn" };
    }
    return { total, finalizadas, avance, esperado, inicio, fin, vencidas, urgentes, semaforo };
  }

  // Escala de la línea de tiempo: del inicio al fin del plan (y hoy), con un
  // poco de aire a los lados y nunca un rango de cero días.
  function escala(e, hoy) {
    const fechas = [hoy, e.inicio, e.fin].filter(Boolean);
    const desde = new Date(Math.min(...fechas) - 3 * UN_DIA_MS);
    const hasta = new Date(
      Math.max(Math.max(...fechas) + 3 * UN_DIA_MS, desde.getTime() + 30 * UN_DIA_MS)
    );
    return (d) => ((d - desde) / (hasta - desde)) * 100;
  }

  function cronograma(p, e, hoy) {
    const pos = escala(e, hoy);
    const caja = crear("div", "crono");
    const fechas = crear("div", "crono-fechas");
    fechas.append(
      crear("span", "", e.inicio ? `Inicio ${fechaCorta(e.inicio)}` : "Sin fechas"),
      crear(
        "span",
        "",
        e.fin
          ? `Fin ${fechaCorta(e.fin)}${e.semaforo.clave === "atrasado" && e.fin < hoy ? " · vencido" : ""}`
          : ""
      )
    );
    const pista = crear("div", "crono-pista");
    pista.setAttribute("aria-hidden", "true");
    if (e.inicio && e.fin) {
      const izq = pos(e.inicio);
      const plan = crear("div", "crono-plan");
      plan.style.left = `${izq}%`;
      plan.style.width = `${Math.max(pos(e.fin) - izq, 0.8)}%`;
      const real = crear("div", `crono-real${e.semaforo.clave === "atrasado" ? " atraso" : ""}`);
      real.style.left = `${izq}%`;
      const hastaReal = e.semaforo.clave === "atrasado" ? hoy : new Date(Math.min(hoy, e.fin));
      real.style.width = `${Math.max(pos(hastaReal) - izq, 0)}%`;
      pista.append(plan, real);
    }
    const marcaHoy = crear("div", "crono-hoy");
    marcaHoy.style.left = `${pos(hoy)}%`;
    pista.append(marcaHoy);

    const actual = crear("div", "crono-actual");
    if (p.actividad_actual) {
      actual.append(
        document.createTextNode(
          p.actividad_actual_estado === "en_curso" ? "En curso: " : "Próxima: "
        ),
        crear("b", "", p.actividad_actual)
      );
      const fin = deISO(p.actividad_actual_fin);
      if (fin) actual.append(document.createTextNode(` · vence ${fechaCorta(fin)}`));
    } else {
      actual.textContent = e.total
        ? "Todas las actividades finalizadas"
        : "Sin actividades todavía";
    }
    caja.append(fechas, pista, actual);
    return caja;
  }

  // Pesos en corto para la fila ($12,5 M); el valor completo va en el título.
  function pesosCortos(valor) {
    if (Math.abs(valor) < 1e6) return `$${Math.round(valor).toLocaleString("es-CO")}`;
    return `$${(valor / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 1 })} M`;
  }

  function celda(clase, ...hijos) {
    const c = crear("div", `pcard-celda ${clase}`);
    c.append(...hijos);
    return c;
  }

  function celdaEstado(p, e) {
    const alertas = [];
    if (!CERRADOS.includes(p.estado)) {
      // si el semáforo ya dice cuántas vencidas hay, no se repite
      if (e.vencidas && e.fin < hoyLocal()) alertas.push(plural(e.vencidas, "vencida", "vencidas"));
      if (e.urgentes) alertas.push(plural(e.urgentes, "urgente", "urgentes"));
    }
    const c = celda("pcard-estado", pill(e.semaforo.texto, e.semaforo.tipo));
    if (alertas.length) c.append(crear("div", "pcard-nota", alertas.join(" · ")));
    return c;
  }

  // Cerrada, la fila recorta los textos largos: completos en el título.
  function celdaProyecto(p) {
    const cliente = [p.cliente_nombre, p.responsable_nombre].filter(Boolean).join(" · ");
    const c = celda(
      "pcard-datos",
      crear("div", "pcard-cod", p.codigo_pry),
      crear("h3", "pcard-nom", p.nombre_proyecto),
      crear("div", "pcard-cli", cliente)
    );
    c.title = `${p.nombre_proyecto}
${cliente}`;
    return c;
  }

  function celdaFase(p) {
    const fases = crear("div", "crono-fases");
    fases.setAttribute("aria-hidden", "true");
    const indice = ETAPAS_PROYECTO_LINEAL.findIndex((x) => x.valor === p.estado);
    ETAPAS_PROYECTO_LINEAL.forEach((etapa, i) => {
      const seg = crear("i", i < indice ? "ok" : i === indice ? "act" : "");
      seg.title = etapa.texto;
      fases.append(seg);
    });
    const textos = crear("div", "pcard-dato", textoEstadoProyecto(p.estado));
    if (indice >= 0) {
      textos.append(crear("span", "pcard-nota", ` ${indice + 1}/${ETAPAS_PROYECTO_LINEAL.length}`));
    }
    return celda("pcard-fase", textos, fases);
  }

  function celdaAvance(e) {
    const textos = crear("div", "pcard-dato", `${e.avance}%`);
    textos.append(
      crear(
        "span",
        "pcard-nota",
        e.total ? ` ${e.finalizadas}/${e.total} actividades` : " sin actividades"
      )
    );
    const barra = crear("div", "barra pcard-barra");
    barra.setAttribute("role", "img");
    const relleno = crear("i");
    relleno.style.width = `${e.avance}%`;
    barra.append(relleno);
    let detalle = `Avance ${e.avance}%`;
    if (e.esperado !== null && e.total) {
      const marca = crear("b", "pcard-esperado");
      marca.style.left = `${e.esperado}%`;
      barra.append(marca);
      detalle += `, esperado a hoy ${e.esperado}%`;
    }
    barra.setAttribute("aria-label", detalle);
    barra.title = detalle;
    return celda("pcard-avance", textos, barra);
  }

  function celdaPlazo(p, e, hoy) {
    if (!e.fin) return celda("pcard-plazo", crear("div", "pcard-nota", "Sin fecha de fin"));
    const dias = Math.round((e.fin - hoy) / UN_DIA_MS);
    let nota = "";
    if (!CERRADOS.includes(p.estado)) {
      if (e.total && e.finalizadas === e.total) nota = "actividades completas";
      else if (dias > 0) nota = dias === 1 ? "falta 1 día" : `faltan ${dias} días`;
      else if (dias === 0) nota = "vence hoy";
      else nota = `venció hace ${plural(-dias, "día", "días")}`;
    }
    return celda(
      "pcard-plazo",
      crear("div", "pcard-dato", `Fin ${fechaCorta(e.fin)}`),
      crear("div", "pcard-nota", nota)
    );
  }

  function celdaPresupuesto(p) {
    const gastado = Number(p.gasto_real) || 0;
    const sinDefinir = p.presupuesto_estimado === null || p.presupuesto_estimado === undefined;
    const estimado = Number(p.presupuesto_estimado) || 0;
    const completo = (v) => `$${Math.round(v).toLocaleString("es-CO")}`;
    const c = celda("pcard-presupuesto");
    if (sinDefinir) {
      c.append(
        crear("div", "pcard-dato", gastado ? pesosCortos(gastado) : "—"),
        crear("div", "pcard-nota", "Sin presupuesto")
      );
      c.title = `Gastado vía OC: ${completo(gastado)}. Presupuesto sin definir.`;
      return c;
    }
    c.title = `Gastado vía OC: ${completo(gastado)} de ${completo(estimado)}`;
    c.append(crear("div", "pcard-dato", pesosCortos(gastado)));
    if (gastado > estimado) {
      c.append(pill(`Excedido ${pesosCortos(gastado - estimado)}`, "crit"));
    } else {
      const pct = estimado ? Math.round((gastado * 100) / estimado) : 0;
      c.append(crear("div", "pcard-nota", `${pct}% de ${pesosCortos(estimado)}`));
    }
    return c;
  }

  // Hay datos sin guardar en el panel abierto: se pregunta antes de perderlos.
  function puedeDescartarProyecto() {
    if (!formularioSucio) return true;
    const continuar = window.confirm(
      "Tienes cambios sin guardar en este proyecto. Si continúas, se perderán. ¿Deseas continuar?"
    );
    if (continuar) formularioSucio = false;
    return continuar;
  }

  // Una fila con su panel. alAbrir(item) cierra la que esté abierta y
  // devuelve false si el usuario prefiere conservar sus cambios.
  function crearItem(p, hoy, { recargar, alAbrir, alActualizar }) {
    const item = { p, e: estadoDe(p, hoy) };
    const art = crear("article", "pcard");
    const cab = crear("div", "pcard-cab");
    const acciones = crear("div", "pcard-acciones");
    const abrir = boton("Abrir", () => (window.location.hash = `#/proyectos/${p.id}`), true);
    const det = crear("div", "pcard-det");
    det.id = `pcard-det-${p.id}`;
    det.hidden = true;
    const chevron = crear("button", "boton-icono pcard-chev", "›");
    chevron.type = "button";
    chevron.setAttribute("aria-controls", det.id);
    acciones.append(abrir, chevron);
    cab.append(acciones);
    art.append(cab, det);

    // Solo se reemplazan las celdas: el foco de los botones no se pierde.
    function pintarResumen() {
      const { p: actual, e } = item;
      art.dataset.semaforo = e.semaforo.clave;
      abrir.setAttribute("aria-label", `Ver proyecto ${actual.codigo_pry}`);
      chevron.setAttribute("aria-label", `Ver detalle de ${actual.codigo_pry}`);
      cab.querySelectorAll(":scope > .pcard-celda").forEach((c) => c.remove());
      acciones.before(
        celdaEstado(actual, e),
        celdaProyecto(actual),
        celdaFase(actual),
        celdaAvance(e),
        celdaPlazo(actual, e, hoy),
        celdaPresupuesto(actual)
      );
    }

    async function actualizar(codigo) {
      const filtro = new URLSearchParams({ q: codigo, tamanoPagina: "100" });
      const r = await api("GET", `/proyectos?${filtro}`);
      const nuevo =
        r.status === 200 ? r.cuerpo.proyectos.find((x) => x.id === item.p.id) : undefined;
      if (!nuevo) return;
      item.p = nuevo;
      item.e = estadoDe(nuevo, hoy);
      pintarResumen();
      alActualizar();
    }

    function mostrar(visible) {
      abierto = visible ? item.p.id : null;
      det.hidden = !visible;
      art.classList.toggle("abierta", visible);
      chevron.setAttribute("aria-expanded", String(visible));
      det.replaceChildren();
      if (!visible) return;
      const contenido = crear("div", "pdet");
      det.append(contenido);
      window.detalleProyecto(contenido, {
        id: item.p.id,
        cronograma: () => cronograma(item.p, item.e, hoy),
        alCambiar: actualizar,
        recargar,
      });
    }

    function alternar() {
      if (det.hidden) {
        if (alAbrir(item)) mostrar(true);
      } else if (puedeDescartarProyecto()) {
        mostrar(false);
      }
    }
    chevron.addEventListener("click", alternar);
    // toda la fila abre y cierra; no al seleccionar texto ni en sus botones
    cab.addEventListener("click", (evento) => {
      if (evento.target.closest("button, a") || String(window.getSelection())) return;
      alternar();
    });

    chevron.setAttribute("aria-expanded", "false");
    pintarResumen();
    return Object.assign(item, { art, mostrar });
  }

  // Pinta la página de proyectos, con el filtro de semáforo.
  function tarjetasProyectos(proyectos, recargarLista) {
    const hoy = hoyLocal();
    const caja = crear("div", "proyectos-tarjetas");
    const barra = crear("div", "pcards-barra");
    const chips = crear("div", "chips");
    chips.setAttribute("role", "group");
    chips.setAttribute("aria-label", "Filtrar por plazo");
    const leyenda = crear("span", "pcards-leyenda", "avance esperado a hoy");
    barra.append(chips, leyenda);
    const lista = crear("div", "pcards");
    const vacio = crear("p", "subtitulo", "Ningún proyecto de esta página está en ese grupo.");
    vacio.hidden = true;

    function recargar() {
      formularioSucio = false; // el proyecto del panel ya no existe
      abierto = null;
      recargarLista();
    }

    function alAbrir(item) {
      if (!puedeDescartarProyecto()) return false;
      items
        .filter((otro) => otro !== item && otro.p.id === abierto)
        .forEach((otro) => otro.mostrar(false));
      return true;
    }

    const items = proyectos.map((p) =>
      crearItem(p, hoy, { recargar, alAbrir, alActualizar: () => aplicar() })
    );
    lista.append(...items.map((i) => i.art));

    const cuenta = (clave) =>
      clave === "todos" ? items.length : items.filter((i) => i.e.semaforo.clave === clave).length;

    // El proyecto abierto no se oculta aunque cambie de grupo al editarlo.
    function aplicar() {
      let visibles = 0;
      items.forEach((i) => {
        const ver =
          filtroSemaforo === "todos" || i.e.semaforo.clave === filtroSemaforo || i.p.id === abierto;
        i.art.hidden = !ver;
        if (ver) visibles += 1;
      });
      vacio.hidden = visibles > 0;
      [...chips.children].forEach((c) => {
        c.setAttribute("aria-pressed", String(c.dataset.clave === filtroSemaforo));
        c.querySelector(".chip-n").textContent = String(cuenta(c.dataset.clave));
      });
    }

    SEMAFOROS.forEach((s) => {
      const chip = crear("button", "chip");
      chip.type = "button";
      chip.dataset.clave = s.clave;
      chip.append(document.createTextNode(s.texto), crear("span", "chip-n"));
      chip.addEventListener("click", () => {
        filtroSemaforo = s.clave;
        aplicar();
      });
      chips.append(chip);
    });

    caja.append(barra, lista, vacio);
    // el que estaba abierto sigue abierto al volver a la lista o recargarla
    const anterior = items.find((i) => i.p.id === abierto);
    if (anterior) anterior.mostrar(true);
    aplicar();
    return caja;
  }

  window.tarjetasProyectos = tarjetasProyectos;
  window.puedeDescartarProyecto = puedeDescartarProyecto;
})();
