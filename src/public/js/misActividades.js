/* global api, pill, enrutar */
/* ------------------------------------------------------------------
   Ventana "Actividades pendientes" (botón junto a la campana).

   Muestra las actividades de proyecto y las tareas (gestor de tareas) del
   usuario que están vencidas o por vencer, con un botón que lleva directo a
   cada una: la actividad en el Gantt de su proyecto
   (#/proyectos/<id>/actividades/<id>) y la tarea en Mis tareas
   (#/tareas/<id>). Se abre sola una vez por sesión si hay algo vencido o por
   vencer; después, desde el botón.

   Los avisos en la campana los crea el servidor (servicios/avisosActividades.js).
   Se carga después de inicio.js: usa api(), pill() y enrutar().
   ------------------------------------------------------------------ */
(function () {
  const UN_DIA_MS = 24 * 60 * 60 * 1000;
  const CLAVE_SESION = "actividades-pendientes-mostradas";
  // Preferencia de este navegador: "0" = no abrirla sola al iniciar sesión.
  const CLAVE_AUTOMATICA = "actividades-pendientes-auto";
  const INTERVALO_MS = 5 * 60 * 1000;
  const MAXIMO_POR_GRUPO = 5;
  // Una página grande: las vencidas llegan primero, de la más atrasada a la más
  // reciente. Los conteos salen del resumen del servidor (exactos, sin importar la página).
  const RUTA_PENDIENTES = "/actividades/pendientes?tamanoPagina=200";

  const boton = document.getElementById("btn-mis-actividades");
  const contador = document.getElementById("actividades-contador");
  const ventana = document.getElementById("ventana-actividades");
  if (!boton || !ventana) return;

  let grupos = {
    vencidas: [],
    porVencer: [],
    totalVencidas: 0,
    totalPorVencer: 0,
    otras: 0,
    diasAviso: 3,
  };

  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  function abrirSolaActivo() {
    try {
      return localStorage.getItem(CLAVE_AUTOMATICA) !== "0";
    } catch {
      return true;
    }
  }

  function opcionAbrirSola() {
    const label = crear("label", "ventana-actividades-opcion");
    const casilla = document.createElement("input");
    casilla.type = "checkbox";
    casilla.checked = abrirSolaActivo();
    casilla.addEventListener("change", () => {
      try {
        localStorage.setItem(CLAVE_AUTOMATICA, casilla.checked ? "1" : "0");
      } catch {
        // sin almacenamiento: la preferencia no se guarda
      }
    });
    label.append(casilla, document.createTextNode(" Abrir sola al iniciar sesión"));
    return label;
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

  // Listas con las actividades de la página y las tareas; conteos con el resumen del
  // servidor (todas las actividades) más las tareas.
  function clasificar({ actividades, tareas = [], dias_aviso: diasAviso, resumen }) {
    const hoy = hoyLocal();
    const resultado = { vencidas: [], porVencer: [], otras: 0, diasAviso };
    const deTareas = { vencidas: 0, porVencer: 0, otras: 0 };
    [
      ...actividades.map((actividad) => ({ tipo: "actividad", actividad })),
      ...tareas.map((actividad) => ({ tipo: "tarea", actividad })),
    ].forEach(({ tipo, actividad }) => {
      const fin = deISO(actividad.fecha_fin);
      const dias = fin ? Math.round((fin - hoy) / UN_DIA_MS) : null;
      let clase = "otras";
      if (dias !== null && dias < 0) clase = "vencidas";
      else if (dias !== null && dias <= diasAviso) clase = "porVencer";
      if (tipo === "tarea") deTareas[clase] += 1;
      if (clase === "otras") resultado.otras += 1;
      else resultado[clase].push({ tipo, actividad, dias });
    });
    // actividades y tareas juntas, de la más atrasada a la más holgada
    resultado.vencidas.sort((a, b) => a.dias - b.dias);
    resultado.porVencer.sort((a, b) => a.dias - b.dias);
    resultado.totalVencidas = resultado.vencidas.length;
    resultado.totalPorVencer = resultado.porVencer.length;
    if (resumen) {
      resultado.totalVencidas = resumen.vencidas + deTareas.vencidas;
      resultado.totalPorVencer = resumen.por_vencer + deTareas.porVencer;
      resultado.otras = resumen.otras + deTareas.otras;
    }
    return resultado;
  }

  function textoPlazo(dias) {
    if (dias < -1) return `Venció hace ${-dias} días`;
    if (dias === -1) return "Venció ayer";
    if (dias === 0) return "Vence hoy";
    if (dias === 1) return "Vence mañana";
    return `Vence en ${dias} días`;
  }

  function pintarContador() {
    const urgentes = grupos.totalVencidas + grupos.totalPorVencer;
    contador.hidden = urgentes === 0;
    contador.textContent = urgentes > 99 ? "99+" : String(urgentes);
    contador.classList.toggle("campana-contador--aviso", grupos.totalVencidas === 0);
    boton.setAttribute(
      "aria-label",
      urgentes > 0
        ? `Actividades pendientes: ${grupos.totalVencidas} vencidas, ${grupos.totalPorVencer} por vencer`
        : "Actividades pendientes"
    );
  }

  function irA(tipo, actividad) {
    const destino =
      tipo === "tarea"
        ? `#/tareas/${actividad.id}`
        : `#/proyectos/${actividad.proyecto_id}/actividades/${actividad.id}`;
    abrir(false);
    if (window.location.hash === destino) enrutar();
    else window.location.hash = destino;
  }

  function origenTarea(tarea) {
    const partes = ["Tarea"];
    if (tarea.proyecto_codigo) partes.push(tarea.proyecto_codigo);
    if (tarea.created_by !== tarea.responsable_id) partes.push(`de ${tarea.creador_nombre}`);
    return partes.join(" · ");
  }

  function itemActividad({ tipo, actividad, dias }) {
    const esTarea = tipo === "tarea";
    const titulo = esTarea ? actividad.titulo : actividad.descripcion;
    const li = crear("li", "item-actividad");
    const textos = crear("div", "item-actividad-textos");
    textos.append(
      crear("b", "", titulo),
      crear(
        "span",
        "subtitulo",
        esTarea ? origenTarea(actividad) : `${actividad.codigo_pry} · ${actividad.nombre_proyecto}`
      )
    );
    const etiquetas = crear("div", "item-actividad-etiquetas");
    etiquetas.append(pill(textoPlazo(dias), dias < 0 ? "crit" : "warn"));
    if (actividad.estado === "en_curso") etiquetas.append(pill("En curso", "info"));
    if (actividad.estado === "por_aprobar") etiquetas.append(pill("Por aprobar", "warn"));
    // La prioridad Normal no se muestra: Alta en amarillo, Urgente en rojo.
    if (actividad.prioridad === "alta") etiquetas.append(pill("Alta", "alta"));
    if (actividad.prioridad === "urgente") etiquetas.append(pill("Urgente", "crit"));
    if (!esTarea && !actividad.responsable_id) etiquetas.append(pill("Sin responsable", "mute"));
    textos.append(etiquetas);

    const destino = esTarea ? "la tarea" : "la actividad";
    const ir = crear("button", "boton boton-pequeno boton-secundario", `Ir a ${destino}`);
    ir.type = "button";
    ir.setAttribute("aria-label", `Ir a ${destino} ${titulo}`);
    ir.addEventListener("click", () => irA(tipo, actividad));
    li.append(textos, ir);
    return li;
  }

  function grupo(titulo, clase, lista, total) {
    const seccion = crear("section", `grupo-actividades ${clase}`);
    seccion.append(crear("h3", "", `${titulo} (${total})`));
    const ul = crear("ul");
    const visibles = lista.slice(0, MAXIMO_POR_GRUPO);
    visibles.forEach((item) => ul.append(itemActividad(item)));
    seccion.append(ul);
    if (total > visibles.length) {
      seccion.append(crear("p", "subtitulo", `y ${total - visibles.length} más.`));
    }
    return seccion;
  }

  function render() {
    const { vencidas, porVencer, totalVencidas, totalPorVencer, otras, diasAviso } = grupos;
    const cabecera = crear("header", "ventana-actividades-cabecera");
    const titulos = crear("div");
    const h2 = crear("h2", "", "Actividades pendientes");
    h2.id = "titulo-ventana-actividades";
    titulos.append(
      h2,
      crear(
        "p",
        "subtitulo",
        totalVencidas + totalPorVencer > 0
          ? `${totalVencidas} ${totalVencidas === 1 ? "vencida" : "vencidas"} · ${totalPorVencer} por vencer (próximos ${diasAviso} días)`
          : "Nada vencido ni por vencer."
      )
    );
    const cerrar = crear("button", "boton-icono", "×");
    cerrar.type = "button";
    cerrar.setAttribute("aria-label", "Cerrar actividades pendientes");
    cerrar.addEventListener("click", () => abrir(false, true));
    cabecera.append(titulos, cerrar);

    const cuerpo = crear("div", "ventana-actividades-cuerpo");
    if (totalVencidas > 0) {
      cuerpo.append(grupo("Vencidas", "grupo-vencidas", vencidas, totalVencidas));
    }
    if (totalPorVencer > 0) {
      cuerpo.append(grupo("Por vencer", "grupo-por-vencer", porVencer, totalPorVencer));
    }
    if (otras > 0) {
      cuerpo.append(
        crear(
          "p",
          "subtitulo ventana-actividades-pie",
          `Además tienes ${otras} ${otras === 1 ? "pendiente" : "pendientes"} con más plazo o sin fechas.`
        )
      );
    } else if (totalVencidas + totalPorVencer === 0) {
      cuerpo.append(
        crear(
          "p",
          "subtitulo ventana-actividades-pie",
          "No tienes actividades ni tareas pendientes."
        )
      );
    }
    const todas = crear("a", "enlace-pie", "Ver todas mis tareas →");
    todas.href = "#/tareas";
    todas.addEventListener("click", () => abrir(false));
    cuerpo.append(todas, opcionAbrirSola());
    ventana.replaceChildren(cabecera, cuerpo);
  }

  async function cargar() {
    try {
      const r = await api("GET", RUTA_PENDIENTES);
      if (r.status !== 200) return false;
      grupos = clasificar(r.cuerpo);
      pintarContador();
      if (!ventana.hidden) render();
      return true;
    } catch {
      return false; // sin conexión: se reintenta en la próxima revisión
    }
  }

  function abrir(abierta, devolverFoco = false) {
    ventana.hidden = !abierta;
    boton.setAttribute("aria-expanded", String(abierta));
    if (abierta) render();
    else if (devolverFoco) boton.focus();
  }

  boton.addEventListener("click", async () => {
    if (!ventana.hidden) {
      abrir(false);
      return;
    }
    await cargar();
    abrir(true);
    ventana.querySelector(".boton-icono").focus();
  });

  document.addEventListener("keydown", (evento) => {
    if (evento.key === "Escape" && !ventana.hidden && ventana.contains(document.activeElement)) {
      abrir(false, true);
    }
  });

  // El Gantt la llama al guardar, mover o quitar una actividad.
  window.actualizarMisActividades = cargar;

  (async function iniciar() {
    if (!(await cargar()) || !abrirSolaActivo()) return;
    if (grupos.totalVencidas + grupos.totalPorVencer === 0) return;
    // Se abre sola una vez por sesión, sin quitarle el foco a la página.
    try {
      if (sessionStorage.getItem(CLAVE_SESION) === "1") return;
      sessionStorage.setItem(CLAVE_SESION, "1");
    } catch {
      // sin almacenamiento de sesión: se muestra en cada carga
    }
    abrir(true);
  })();
  setInterval(cargar, INTERVALO_MS);
})();
