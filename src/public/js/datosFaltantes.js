/* ------------------------------------------------------------------
   Datos obligatorios que faltan: el bloque "Falta por completar" (dato, cómo
   afecta y a quién) y el resaltado de esos campos en el formulario.

   Qué falta lo decide el servidor (src/dominio/datosObligatorios.js, llega en
   "faltantes"): aquí solo se pinta.
   ------------------------------------------------------------------ */
(function () {
  const { crear } = window.filasExpandibles;

  // "Asesor comercial (Ana Ruiz), Servicio técnico"
  function textoAfectados(afecta, personas) {
    return afecta
      .map((quien) => {
        const nombres = personas[quien] || [];
        return nombres.length ? `${quien} (${nombres.join(", ")})` : quien;
      })
      .join(", ");
  }

  /**
   * opciones:
   *  - aviso: frase bajo el título (p. ej. "No se puede enviar…").
   *  - personas: { "Asesor comercial": ["Ana Ruiz"] }, nombres concretos.
   *  - grupos: [{ titulo, faltantes, ayuda, accion(faltante), acciones: [nodos] }]
   *    ayuda: cómo corregirlos; accion: botón de cada dato (opcional);
   *    acciones: botones del grupo (opcional).
   *  - plegable: cada grupo se abre y se cierra; empieza abierto el primero.
   */
  function bloqueFaltantes({ aviso = "", personas = {}, grupos, plegable = false }) {
    const conDatos = grupos.filter((g) => g.faltantes.length > 0);
    const total = conDatos.reduce((n, g) => n + g.faltantes.length, 0);
    const bloque = crear("section", "faltantes");
    if (total === 0) {
      bloque.hidden = true;
      return bloque;
    }
    bloque.setAttribute("aria-label", "Falta por completar");
    bloque.append(crear("h4", "", `Falta por completar (${total})`));
    if (aviso) bloque.append(crear("p", "faltantes-aviso", aviso));

    conDatos.forEach((grupo, i) => {
      let caja = bloque;
      if (plegable) {
        caja = crear("details", "faltantes-plegable");
        caja.dataset.grupo = grupo.titulo;
        caja.open = i === 0;
        caja.append(crear("summary", "", `${grupo.titulo} (${grupo.faltantes.length})`));
        bloque.append(caja);
      } else if (grupo.titulo || grupo.acciones?.length) {
        const barra = crear("div", "faltantes-grupo");
        barra.append(crear("h5", "", grupo.titulo || ""), ...(grupo.acciones || []));
        bloque.append(barra);
      }
      const tabla = crear("table", "faltantes-tabla");
      // "Al completarlo" solo si completar alguno cambia algo en el ERP
      const conEfecto = grupo.faltantes.some((f) => f.alCompletar);
      const titulos = crear("tr");
      [
        "Dato obligatorio",
        "Cómo afecta que falte",
        ...(conEfecto ? ["Al completarlo"] : []),
        "A quién afecta",
        "",
      ].forEach((texto) => {
        const th = crear(texto ? "th" : "td", "", texto);
        if (texto) th.scope = "col";
        titulos.append(th);
      });
      const thead = crear("thead");
      thead.append(titulos);
      const tbody = crear("tbody");
      grupo.faltantes.forEach((f) => {
        const fila = crear("tr");
        const dato = crear("th", "faltantes-dato", f.etiqueta);
        dato.scope = "row";
        const accion = crear("td", "faltantes-accion");
        const control = grupo.accion?.(f);
        if (control) accion.append(control);
        fila.append(
          dato,
          crear("td", "", f.efecto),
          ...(conEfecto ? [crear("td", "", f.alCompletar || "—")] : []),
          crear("td", "faltantes-quien", textoAfectados(f.afecta, personas)),
          accion
        );
        tbody.append(fila);
      });
      tabla.append(thead, tbody);
      caja.append(tabla);
      if (grupo.ayuda) caja.append(crear("p", "faltantes-ayuda", grupo.ayuda));
    });
    return bloque;
  }

  // Cambia el bloque sin cerrar los grupos que el usuario tenía abiertos.
  function reemplazarFaltantes(contenedor, bloque) {
    const antes = [...contenedor.querySelectorAll(".faltantes-plegable")];
    const abiertos = antes.filter((d) => d.open).map((d) => d.dataset.grupo);
    const nuevos = [...bloque.querySelectorAll(".faltantes-plegable")];
    if (nuevos.some((d) => abiertos.includes(d.dataset.grupo))) {
      nuevos.forEach((d) => (d.open = abiertos.includes(d.dataset.grupo)));
    }
    contenedor.replaceChildren(bloque);
  }

  // Bajo cada campo, qué cambia en el ERP al completarlo. efectos: [{ campo, texto }].
  function notasAlCompletar(form, efectos, prefijo = "") {
    efectos.forEach(({ campo, texto }) => {
      const control = form.elements[`${prefijo}${campo}`];
      const caja = control?.closest(".campo");
      if (!caja) return;
      const nota = crear("span", "campo-efecto", texto);
      nota.id = `efecto-${prefijo}${campo}`;
      control.setAttribute("aria-describedby", nota.id);
      caja.append(nota);
    });
  }

  // Marca en el formulario los campos que faltan, hasta que se escriban.
  function resaltarFaltantes(form, campos) {
    form.querySelectorAll(".campo-falta").forEach((el) => el.classList.remove("campo-falta"));
    form.querySelectorAll(".campo-falta-nota").forEach((el) => el.remove());
    campos.forEach((nombre) => {
      const control = form.elements[nombre];
      // un dato de los ítems (p. ej. costo_unitario, Fase 7d) es una lista de controles: su
      // tabla ya lo marca
      if (!(control instanceof Element)) return;
      const campo = control.closest(".campo");
      if (!campo) return;
      campo.classList.add("campo-falta");
      const nota = crear("span", "campo-falta-nota", "Falta este dato");
      nota.id = `falta-${nombre}`;
      campo.append(nota);
      const descripcion = (control.getAttribute("aria-describedby") || "")
        .split(" ")
        .filter((id) => id && id !== nota.id)
        .join(" ");
      control.setAttribute("aria-describedby", `${nota.id} ${descripcion}`.trim());
      control.addEventListener(
        "input",
        () => {
          campo.classList.remove("campo-falta");
          nota.remove();
          if (descripcion) control.setAttribute("aria-describedby", descripcion);
          else control.removeAttribute("aria-describedby");
        },
        { once: true }
      );
    });
  }

  function enfocar(control) {
    if (!control) return;
    control.scrollIntoView({ block: "center" });
    control.focus({ preventScroll: true });
  }

  window.datosFaltantes = {
    bloqueFaltantes,
    enfocar,
    notasAlCompletar,
    reemplazarFaltantes,
    resaltarFaltantes,
  };
})();
