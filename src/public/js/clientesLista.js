/* global alerta, api, boton, formularioDatosCliente, pill, textoEstadoCotizacion, textoEstadoProyecto,
          tipoPillCotizacion */
/* ------------------------------------------------------------------
   Clientes: una fila compacta por cliente, que se expande (filasExpandibles.js).

   La fila dice si los datos obligatorios están completos y cuánto se mueve el
   cliente. El panel (detalleCliente, también en la ficha) muestra qué falta,
   cómo afecta y a quién, los datos editables y sus cotizaciones y proyectos.

   Usa funciones de la aplicación (se llaman al pintar, cuando ya existen).
   ------------------------------------------------------------------ */
(function () {
  const { celda, crear, crearLista, pesosCompletos, pesosCortos, plural, seccion } =
    window.filasExpandibles;
  const { bloqueFaltantes, enfocar, resaltarFaltantes } = window.datosFaltantes;
  const COTIZACION_ABIERTA = ["borrador", "revision", "aprobacion", "enviada"];
  const PROYECTO_INACTIVO = ["cerrado", "cancelado"];
  const listaClientes = crearLista({ nombre: "este cliente" });

  // El dato, o "Sin …" resaltado si falta.
  function datoOFalta(clase, valor, falta) {
    return valor ? crear("div", clase, valor) : crear("div", `${clase} pcard-falta`, falta);
  }

  function celdaEstado(c) {
    const n = c.faltantes.length;
    const estado = celda(
      "pcard-estado",
      n ? pill(n === 1 ? "Falta 1 dato" : `Faltan ${n} datos`, "warn") : pill("Completo", "good")
    );
    if (n) {
      const nombres = c.faltantes.map((f) => f.etiqueta).join(", ");
      const nota = crear("div", "pcard-nota pcard-recorta", nombres);
      estado.title = `Falta: ${nombres}`;
      estado.append(nota);
    }
    return estado;
  }

  function celdaDatos(c) {
    const identificacion = `${c.tipo_identificacion} ${c.numero_identificacion}`;
    const datos = celda(
      "pcard-datos",
      crear("div", "pcard-cod", identificacion),
      crear("h3", "pcard-nom", c.nombre_razon_social),
      datoOFalta("pcard-cli", [c.ciudad, c.pais].filter(Boolean).join(", "), "Sin ciudad ni país")
    );
    datos.title = c.nombre_razon_social;
    return datos;
  }

  function celdaContacto(c) {
    const contacto = celda(
      "pcard-contacto",
      datoOFalta("pcard-dato pcard-recorta", c.contacto_nombre, "Sin contacto"),
      datoOFalta("pcard-nota pcard-recorta", c.contacto_telefono, "Sin teléfono")
    );
    contacto.title = [c.contacto_nombre, c.contacto_telefono, c.contacto_email]
      .filter(Boolean)
      .join(" · ");
    return contacto;
  }

  function celdaCifra(clase, valor, nota) {
    return celda(clase, crear("div", "pcard-dato", valor), crear("div", "pcard-nota", nota));
  }

  function crearItem(cliente) {
    let actual = cliente;
    const fila = listaClientes.crearFila({
      id: cliente.id,
      alAbrir: () => (window.location.hash = `#/clientes/${cliente.id}`),
      pintarPanel: (contenido) =>
        detalleCliente(contenido, { id: cliente.id, alCambiar: actualizar }),
    });

    function pintarResumen() {
      const valor = Number(actual.valor_aceptado) || 0;
      const aceptado = celdaCifra("pcard-valor", pesosCortos(valor), "aceptado");
      aceptado.title = `Cotizaciones aceptadas: ${pesosCompletos(valor)}`;
      fila.pintar({
        semaforo: actual.faltantes.length ? "en_riesgo" : "a_tiempo",
        textoAbrir: `Editar ${actual.nombre_razon_social}`,
        textoDetalle: `Ver detalle de ${actual.nombre_razon_social}`,
        celdas: [
          celdaEstado(actual),
          celdaDatos(actual),
          celdaContacto(actual),
          celdaCifra(
            "pcard-cotizaciones",
            String(actual.cotizaciones_abiertas),
            Number(actual.cotizaciones_abiertas) === 1 ? "cotiz. abierta" : "cotiz. abiertas"
          ),
          celdaCifra(
            "pcard-proyectos",
            String(actual.proyectos_activos),
            Number(actual.proyectos_activos) === 1 ? "proyecto activo" : "proyectos activos"
          ),
          aceptado,
        ],
      });
    }

    async function actualizar(numero) {
      const filtro = new URLSearchParams({ q: numero, tamanoPagina: "100" });
      const r = await api("GET", `/clientes?${filtro}`);
      const nuevo =
        r.status === 200 ? r.cuerpo.clientes.find((x) => x.id === cliente.id) : undefined;
      if (!nuevo) return;
      actual = nuevo;
      pintarResumen();
    }

    pintarResumen();
    return fila.art;
  }

  function filasClientes(clientes) {
    listaClientes.vaciar();
    const lista = crear("div", "pcards pcards--clientes");
    lista.append(...clientes.map(crearItem));
    listaClientes.reabrir();
    return lista;
  }

  // ---------- Panel ----------
  const sinRepetir = (nombres) => [...new Set(nombres.filter(Boolean))];

  // Nombres concretos detrás de "a quién afecta".
  function personasDe(cotizaciones, proyectos) {
    return {
      "Asesor comercial": sinRepetir(
        cotizaciones
          .filter((c) => COTIZACION_ABIERTA.includes(c.estado))
          .map((c) => c.asesor_nombre)
      ),
      Proyectos: sinRepetir(
        proyectos
          .filter((p) => !PROYECTO_INACTIVO.includes(p.estado))
          .map((p) => p.responsable_nombre)
      ),
    };
  }

  function listaEnlaces(filas, vacio) {
    if (filas.length === 0) return crear("p", "subtitulo", vacio);
    const lista = crear("ul", "lista-simple");
    filas.forEach(({ ruta, codigo, detalle, estado }) => {
      const item = crear("li");
      const textos = crear("div");
      const enlace = crear("a", "", codigo);
      enlace.href = ruta;
      textos.append(enlace, crear("div", "muted", detalle));
      item.append(textos, estado);
      lista.append(item);
    });
    return lista;
  }

  function seccionCotizaciones(cotizaciones) {
    const bloque = seccion(`Cotizaciones (${cotizaciones.length})`);
    bloque.append(
      listaEnlaces(
        cotizaciones.map((c) => ({
          ruta: `#/cotizaciones/${c.id}`,
          codigo: c.numero_cotizacion,
          detalle: [pesosCompletos(Number(c.valor) || 0), c.asesor_nombre]
            .filter(Boolean)
            .join(" · "),
          estado: pill(textoEstadoCotizacion(c.estado), tipoPillCotizacion(c.estado)),
        })),
        "Sin cotizaciones."
      )
    );
    return bloque;
  }

  function seccionProyectos(proyectos) {
    const bloque = seccion(`Proyectos (${proyectos.length})`);
    bloque.append(
      listaEnlaces(
        proyectos.map((p) => ({
          ruta: `#/proyectos/${p.id}`,
          codigo: p.codigo_pry,
          detalle: [p.nombre_proyecto, p.responsable_nombre].filter(Boolean).join(" · "),
          estado: pill(
            textoEstadoProyecto(p.estado),
            PROYECTO_INACTIVO.includes(p.estado) ? "mute" : "info"
          ),
        })),
        "Sin proyectos."
      )
    );
    return bloque;
  }

  // alCambiar(numero): después de guardar, para actualizar la fila (opcional).
  async function detalleCliente(contenedor, { id, alCambiar }) {
    contenedor.replaceChildren(crear("p", "subtitulo", "Cargando…"));
    let carga;
    try {
      carga = await Promise.all([
        api("GET", `/clientes/${id}`),
        api("GET", `/cotizaciones?cliente_id=${id}&tamanoPagina=100`),
        api("GET", `/proyectos?cliente_id=${id}&tamanoPagina=100`),
      ]);
    } catch (error) {
      if (error.message === "sesion-expirada") return;
      carga = [{ status: 0 }];
    }
    if (!contenedor.isConnected) return; // se cerró mientras cargaba
    if (carga.some((r) => r.status !== 200)) {
      contenedor.replaceChildren(
        alerta(
          "error",
          carga[0].status === 404 ? "No se encontró el cliente." : "No se pudo cargar el cliente."
        )
      );
      return;
    }
    const [rCliente, rCotizaciones, rProyectos] = carga;
    const { cotizaciones } = rCotizaciones.cuerpo;
    const { proyectos } = rProyectos.cuerpo;
    const abiertas = cotizaciones.filter((c) =>
      ["borrador", "revision", "aprobacion"].includes(c.estado)
    ).length;

    const faltan = crear("div", "pdet-faltan");
    const datos = seccion("Datos del cliente", "pdet-datos");
    const [mensaje, form] = formularioDatosCliente({
      cliente: rCliente.cuerpo.cliente,
      alGuardar: async () => {
        mensaje.replaceChildren(alerta("ok", "Cambios guardados."));
        const r = await api("GET", `/clientes/${id}`);
        if (r.status !== 200 || !contenedor.isConnected) return;
        pintarFaltantes(r.cuerpo.cliente);
        await alCambiar?.(r.cuerpo.cliente.numero_identificacion);
      },
    });
    datos.append(mensaje, form);

    function pintarFaltantes({ faltantes }) {
      faltan.replaceChildren(
        bloqueFaltantes({
          aviso: abiertas
            ? `${plural(abiertas, "cotización", "cotizaciones")} de este cliente sin enviar: no se ${abiertas === 1 ? "puede" : "pueden"} enviar hasta completarlo.`
            : "Sus cotizaciones no se podrán enviar hasta completarlo.",
          personas: personasDe(cotizaciones, proyectos),
          grupos: [
            {
              faltantes,
              accion: (f) => {
                const completar = boton("Completar", () => enfocar(form.elements[f.campo]), true);
                completar.setAttribute("aria-label", `Completar ${f.etiqueta}`);
                return completar;
              },
            },
          ],
        })
      );
      resaltarFaltantes(
        form,
        faltantes.map((f) => f.campo)
      );
    }
    pintarFaltantes(rCliente.cuerpo.cliente);

    const columnas = crear("div", "pdet-mitades");
    columnas.append(seccionCotizaciones(cotizaciones), seccionProyectos(proyectos));
    contenedor.replaceChildren(faltan, datos, columnas);
  }

  window.filasClientes = filasClientes;
  window.puedeDescartarCliente = listaClientes.puedeDescartar;
  window.detalleCliente = detalleCliente;
})();
