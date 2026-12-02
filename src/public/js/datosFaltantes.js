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
   */
  function bloqueFaltantes({ aviso = "", personas = {}, grupos }) {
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

    conDatos.forEach((grupo) => {
      if (grupo.titulo || grupo.acciones?.length) {
        const barra = crear("div", "faltantes-grupo");
        barra.append(crear("h5", "", grupo.titulo || ""), ...(grupo.acciones || []));
        bloque.append(barra);
      }
      const tabla = crear("table", "faltantes-tabla");
      const titulos = crear("tr");
      ["Dato obligatorio", "Cómo afecta que falte", "A quién afecta", ""].forEach((texto) => {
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
          crear("td", "faltantes-quien", textoAfectados(f.afecta, personas)),
          accion
        );
        tbody.append(fila);
      });
      tabla.append(thead, tbody);
      bloque.append(tabla);
      if (grupo.ayuda) bloque.append(crear("p", "faltantes-ayuda", grupo.ayuda));
    });
    return bloque;
  }

  // Marca en el formulario los campos que faltan, hasta que se escriban.
  function resaltarFaltantes(form, campos) {
    form.querySelectorAll(".campo-falta").forEach((el) => el.classList.remove("campo-falta"));
    form.querySelectorAll(".campo-falta-nota").forEach((el) => el.remove());
    campos.forEach((nombre) => {
      const control = form.elements[nombre];
      const campo = control?.closest(".campo");
      if (!campo) return;
      campo.classList.add("campo-falta");
      const nota = crear("span", "campo-falta-nota", "Falta este dato");
      nota.id = `falta-${nombre}`;
      campo.append(nota);
      control.setAttribute("aria-describedby", nota.id);
      control.addEventListener(
        "input",
        () => {
          campo.classList.remove("campo-falta");
          nota.remove();
          control.removeAttribute("aria-describedby");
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

  window.datosFaltantes = { bloqueFaltantes, enfocar, resaltarFaltantes };
})();
