/* global alerta, api, boton, contenido, encabezado, formatoFechaHora, marcarMenu,
   mostrarCargando, pill */
/* ------------------------------------------------------------------
   Mensajes de difusión (2026-12-30), en Control › Difusiones:

   - Al entrar y cada 45 s (o al volver a la pestaña), los mensajes por ver
     salen en la ventana que bloquea hasta "Entendido" (ventanaDifusion.js).
   - #/difusiones: los enviados (el Jefe SIG y Gerencia ven todos; los
     Directores, los suyos) con cuántos dieron "Entendido".
   - #/difusiones/nuevo: título, mensaje, a todos o a algunos cargos, y
     "Enviar también por correo". Antes de enviar dice a cuántas personas
     les llega.
   - #/difusiones/<id>: la constancia (quién dio "Entendido" y cuándo, y
     quién falta) y "Retirar mensaje".

   Las reglas son del servidor (src/dominio/difusiones.js).
   ------------------------------------------------------------------ */
(function () {
  const INTERVALO_MS = 45000;
  const ESTADOS = { vigente: ["Vigente", "good"], retirada: ["Retirado", "mute"] };

  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto !== undefined && texto !== null) el.textContent = texto;
    return el;
  }

  const personas = (n) => `${n} ${n === 1 ? "persona" : "personas"}`;
  const textoError = (r, porDefecto) =>
    r.cuerpo?.problemas?.join(" ") || r.cuerpo?.error || porDefecto;

  // --------------------------------------------------- Ventana de los pendientes

  async function confirmarEntendido(d) {
    const r = await api("POST", `/difusiones/${d.id}/entendido`, {});
    return r.status === 200 ? null : textoError(r, "No se pudo guardar. Intenta de nuevo.");
  }

  async function revisarPendientes() {
    try {
      const r = await api("GET", "/difusiones/pendientes");
      if (r.status === 200 && r.cuerpo.difusiones.length) {
        window.ventanaDifusion.mostrar(r.cuerpo.difusiones, { confirmar: confirmarEntendido });
      }
    } catch {
      // sin red: se revisa en la siguiente vuelta
    }
  }

  // Lo llama inicio.js con el perfil cargado (el operario usa su propia página).
  function iniciar() {
    revisarPendientes();
    setInterval(revisarPendientes, INTERVALO_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") revisarPendientes();
    });
  }

  // ------------------------------------------------------------- Lista

  function paraQuien(d) {
    return d.destino === "todos" ? "Todos" : d.cargos.join(", ");
  }

  function avance(d) {
    const caja = crear("span", "difusion-avance");
    const medidor = crear("meter");
    medidor.min = 0;
    medidor.max = d.destinatarios || 1;
    medidor.value = d.entendidos;
    medidor.setAttribute("aria-hidden", "true");
    caja.append(medidor, `${d.entendidos} de ${d.destinatarios}`);
    return caja;
  }

  function tabla(columnas, filas) {
    const tarjeta = crear("div", "tarjeta-ancha tabla-desplazable");
    const t = crear("table", "tabla-kardex");
    const cabecera = crear("tr");
    columnas.forEach((texto) => {
      const th = crear("th", "", texto);
      th.scope = "col";
      cabecera.append(th);
    });
    const thead = crear("thead");
    thead.append(cabecera);
    const cuerpo = crear("tbody");
    filas.forEach((celdas) => {
      const fila = crear("tr");
      celdas.forEach((c) => {
        const td = crear("td");
        td.append(c ?? "");
        fila.append(td);
      });
      cuerpo.append(fila);
    });
    t.append(thead, cuerpo);
    tarjeta.append(t);
    return tarjeta;
  }

  async function vistaDifusiones() {
    marcarMenu("difusiones");
    mostrarCargando();
    const r = await api("GET", "/difusiones");
    contenido.replaceChildren(
      encabezado("Mensajes de difusión", [
        boton("Nuevo mensaje", () => (window.location.hash = "#/difusiones/nuevo")),
      ])
    );
    contenido.append(
      crear(
        "p",
        "subtitulo",
        "Le aparecen en pantalla a cada persona hasta que da «Entendido», también si no tenía la sesión abierta al enviarlo. Aquí ves quién ya lo leyó."
      )
    );
    if (r.status !== 200) {
      contenido.append(alerta("error", textoError(r, "No se pudieron cargar los mensajes.")));
      return;
    }
    const { difusiones, ve_todas: veTodas } = r.cuerpo;
    if (!difusiones.length) {
      contenido.append(alerta("aviso", "Aún no hay mensajes enviados."));
      return;
    }
    const columnas = ["Enviado", "Título"];
    if (veTodas) columnas.push("Enviado por");
    columnas.push("Para", "Entendido", "Estado");
    contenido.append(
      tabla(
        columnas,
        difusiones.map((d) => {
          const enlace = crear("a", "", d.titulo);
          enlace.href = `#/difusiones/${d.id}`;
          const [texto, tipo] = ESTADOS[d.estado] || [d.estado, "mute"];
          const celdas = [formatoFechaHora(d.created_at), enlace];
          if (veTodas) celdas.push(d.enviado_por_nombre);
          celdas.push(paraQuien(d), avance(d), pill(texto, tipo));
          return celdas;
        })
      )
    );
  }

  // ------------------------------------------------------------- Nuevo mensaje

  function campoTexto({ id, etiqueta, maximo, area = false }) {
    const div = crear("div", "campo");
    const label = crear("label", "", `${etiqueta} *`);
    label.htmlFor = id;
    const entrada = crear(area ? "textarea" : "input");
    if (area) entrada.rows = 6;
    else entrada.type = "text";
    entrada.id = id;
    entrada.name = id;
    entrada.maxLength = maximo;
    entrada.required = true;
    div.append(label, entrada);
    return { div, entrada };
  }

  function opcion(nombre, valor, texto, marcado = false) {
    const label = crear("label", "casilla");
    const entrada = crear("input");
    entrada.type = "radio";
    entrada.name = nombre;
    entrada.value = valor;
    entrada.checked = marcado;
    label.append(entrada, ` ${texto}`);
    return label;
  }

  async function vistaDifusionNueva() {
    marcarMenu("difusiones");
    mostrarCargando();
    const r = await api("GET", "/difusiones/cargos");
    contenido.replaceChildren(encabezado("Nuevo mensaje de difusión"));
    if (r.status !== 200) {
      contenido.append(alerta("error", textoError(r, "No se pudieron cargar los cargos.")));
      return;
    }
    const { cargos, total } = r.cuerpo;
    contenido.append(
      crear(
        "p",
        "subtitulo",
        "Le aparece en pantalla a cada persona y no se quita hasta que da «Entendido». Llega a los usuarios activos de ese momento; los que se creen después no lo reciben."
      )
    );

    const tarjeta = crear("div", "tarjeta-ancha");
    const form = crear("form", "difusion-form");
    form.noValidate = true;
    const mensajeError = crear("div");
    const titulo = campoTexto({ id: "difusion_titulo", etiqueta: "Título", maximo: 150 });
    const texto = campoTexto({
      id: "difusion_mensaje",
      etiqueta: "Mensaje",
      maximo: 4000,
      area: true,
    });

    const destino = crear("fieldset", "difusion-destino");
    destino.append(
      crear("legend", "", "¿A quién le llega? *"),
      opcion("destino", "todos", `A todos (${personas(total)})`, true),
      opcion("destino", "cargos", "A algunos cargos")
    );
    const listaCargos = crear("div", "difusion-cargos");
    listaCargos.setAttribute("role", "group");
    listaCargos.setAttribute("aria-label", "Cargos que lo reciben");
    listaCargos.hidden = true;
    cargos.forEach((c) => {
      const label = crear("label");
      const casilla = crear("input");
      casilla.type = "checkbox";
      casilla.name = "cargo";
      casilla.value = c.cargo;
      casilla.dataset.usuarios = c.usuarios;
      label.append(casilla, `${c.cargo} (${c.usuarios})`);
      listaCargos.append(label);
    });
    destino.append(listaCargos);

    const correo = crear("label", "casilla");
    const casillaCorreo = crear("input");
    casillaCorreo.type = "checkbox";
    casillaCorreo.name = "enviar_correo";
    correo.append(casillaCorreo, " Enviar también por correo");

    const alcance = crear("p", "difusion-alcance");
    alcance.setAttribute("aria-live", "polite");

    const elegidos = () => [...listaCargos.querySelectorAll("input:checked")];
    const porCargos = () => form.elements.destino.value === "cargos";
    const cuantos = () =>
      porCargos() ? elegidos().reduce((n, c) => n + Number(c.dataset.usuarios), 0) : total;
    const pintarAlcance = () => {
      listaCargos.hidden = !porCargos();
      alcance.textContent =
        porCargos() && !elegidos().length
          ? "Elige al menos un cargo."
          : `Le llegará a ${personas(cuantos())}.`;
    };
    form.addEventListener("change", pintarAlcance);

    const datos = () => ({
      titulo: titulo.entrada.value.trim(),
      mensaje: texto.entrada.value.trim(),
      destino: porCargos() ? "cargos" : "todos",
      ...(porCargos() ? { cargos: elegidos().map((c) => c.value) } : {}),
      enviar_correo: casillaCorreo.checked,
    });
    const problemas = (d) => {
      const lista = [];
      if (!d.titulo) lista.push("Escribe el título del mensaje.");
      if (!d.mensaje) lista.push("Escribe el mensaje.");
      if (d.destino === "cargos" && !d.cargos.length) lista.push("Elige al menos un cargo.");
      return lista;
    };

    const vistaPrevia = boton(
      "Vista previa",
      () => {
        const d = datos();
        window.ventanaDifusion.mostrar(
          [
            {
              id: "vista-previa",
              titulo: d.titulo || "(sin título)",
              mensaje: d.mensaje || "(sin mensaje)",
              enviado_en: new Date().toISOString(),
              enviado_por: { nombre: sessionStorage.getItem("erp_usuario") || "" },
            },
          ],
          { confirmar: async () => null }
        );
      },
      true
    );
    const enviar = crear("button", "boton boton-pequeno", "Enviar mensaje");
    enviar.type = "submit";
    const acciones = crear("div", "dialogo-acciones");
    acciones.append(
      enviar,
      vistaPrevia,
      boton("Cancelar", () => (window.location.hash = "#/difusiones"), true)
    );

    form.append(titulo.div, texto.div, destino, correo, alcance, acciones);
    tarjeta.append(mensajeError, form);
    contenido.append(tarjeta);
    pintarAlcance();

    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      mensajeError.replaceChildren();
      const d = datos();
      const lista = problemas(d);
      if (lista.length) {
        mensajeError.append(alerta("error", lista.join(" ")));
        return;
      }
      const confirmado = window.confirm(
        `¿Enviar «${d.titulo}» a ${personas(cuantos())}? Le aparecerá en pantalla a cada una hasta que dé «Entendido».`
      );
      if (!confirmado) return;
      enviar.disabled = true;
      try {
        const respuesta = await api("POST", "/difusiones", d);
        if (respuesta.status === 201) {
          window.location.hash = `#/difusiones/${respuesta.cuerpo.difusion.id}`;
          return;
        }
        mensajeError.append(alerta("error", textoError(respuesta, "No se pudo enviar.")));
      } finally {
        enviar.disabled = false;
      }
    });
  }

  // ------------------------------------------------------------- Constancia

  function dialogoRetiro(d, alListo) {
    const dialogo = crear("dialog", "dialogo");
    dialogo.setAttribute("aria-label", "Retirar mensaje");
    const cabecera = crear("div", "dialogo-cabecera");
    cabecera.append(crear("h3", "", `Retirar «${d.titulo}»`));
    const cuerpo = crear("div", "dialogo-cuerpo");
    const error = crear("div");
    const campo = campoTexto({ id: "motivo_retiro", etiqueta: "Motivo", maximo: 500, area: true });
    campo.entrada.rows = 3;
    const acciones = crear("div", "dialogo-acciones");
    const retirar = boton("Retirar", async () => {
      error.replaceChildren();
      const motivo = campo.entrada.value.trim();
      if (!motivo) {
        error.append(alerta("error", "Escribe por qué se retira el mensaje."));
        return;
      }
      retirar.disabled = true;
      const r = await api("POST", `/difusiones/${d.id}/retiro`, { motivo });
      retirar.disabled = false;
      if (r.status !== 200) {
        error.append(alerta("error", textoError(r, "No se pudo retirar.")));
        return;
      }
      dialogo.close();
      await alListo();
    });
    acciones.append(
      retirar,
      boton("Cancelar", () => dialogo.close(), true)
    );
    cuerpo.append(
      crear(
        "p",
        "",
        "Deja de aparecerle a quienes no lo han visto. La constancia de quién ya dio «Entendido» se conserva."
      ),
      error,
      campo.div,
      acciones
    );
    dialogo.append(cabecera, cuerpo);
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();
  }

  async function vistaDifusion(id) {
    marcarMenu("difusiones");
    mostrarCargando();
    const r = await api("GET", `/difusiones/${id}`);
    contenido.replaceChildren(encabezado("Mensaje de difusión"));
    if (r.status !== 200) {
      contenido.append(alerta("error", textoError(r, "No se pudo cargar el mensaje.")));
      return;
    }
    const { difusion: d, destinatarios } = r.cuerpo;
    const botones = crear("div", "difusion-botones");
    if (d.estado === "vigente") {
      botones.append(
        boton("Retirar mensaje", () => dialogoRetiro(d, () => vistaDifusion(id)), true)
      );
    }
    botones.append(boton("Volver", () => (window.location.hash = "#/difusiones"), true));
    contenido.replaceChildren(encabezado(d.titulo, [botones]));

    const [texto, tipo] = ESTADOS[d.estado] || [d.estado, "mute"];
    const datos = crear("div", "tarjeta-ancha");
    datos.dataset.destino = "difusion";
    const meta = crear("p", "subtitulo");
    meta.append(
      pill(texto, tipo),
      ` Enviado por ${d.enviado_por_nombre}${d.enviado_por_cargo ? ` (${d.enviado_por_cargo})` : ""} el ${formatoFechaHora(d.created_at)} · Para: ${paraQuien(d)} · Correo: ${d.enviar_correo ? "sí" : "no"}`
    );
    datos.append(meta, crear("div", "difusion-texto", d.mensaje));
    if (d.estado === "retirada") {
      datos.append(
        alerta(
          "aviso",
          `Retirado por ${d.retirada_por_nombre} el ${formatoFechaHora(d.retirada_en)}: ${d.motivo_retiro}`
        )
      );
    }
    contenido.append(datos);

    const resumen = crear(
      "h3",
      "difusion-resumen",
      `Entendido: ${d.entendidos} de ${d.destinatarios}`
    );
    resumen.dataset.destino = "constancia";
    contenido.append(
      resumen,
      tabla(
        ["Persona", "Cargo", "Entendido"],
        destinatarios.map((p) => [
          p.nombre,
          p.cargo || "",
          p.entendido_en ? formatoFechaHora(p.entendido_en) : pill("Pendiente", "warn"),
        ])
      )
    );
  }

  window.difusiones = { iniciar, revisarPendientes };
  window.vistaDifusiones = vistaDifusiones;
  window.vistaDifusionNueva = vistaDifusionNueva;
  window.vistaDifusion = vistaDifusion;
})();
