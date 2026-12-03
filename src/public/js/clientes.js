/* global
   alerta, api, boton, botonCancelar, confirmarCreacion, construirCampo, contenido, encabezado,
   marcarMenu, montarListado, mostrarErroresValidacion */
/* exported formularioDatosCliente, vistaClienteForm, vistaClientes */
// Clientes: lista y formulario.

async function vistaClientes() {
  marcarMenu("clientes");
  const nuevo = boton("Nuevo cliente", () => (window.location.hash = "#/clientes/nuevo"));
  contenido.replaceChildren(encabezado("Clientes", [nuevo]));
  await montarListado({
    clave: "clientes",
    api: "/clientes",
    campo: "clientes",
    titulo: "clientes",
    buscar: "Buscar por nombre, identificación o ciudad",
    filtro: { parametro: "faltantes", texto: "Con datos por completar" },
    vacio: "Aún no hay clientes registrados.",
    // filas que se expanden y se editan ahí mismo (clientesLista.js)
    pintar: window.filasClientes,
    puedeRecargar: window.puedeDescartarCliente,
  });
}

// "alEditar": también se exige al editar. Los demás son obligatorios al crear;
// al editar un cliente viejo se pueden completar por partes (el servidor manda).
const CAMPOS_CLIENTE = [
  {
    nombre: "nombre_razon_social",
    etiqueta: "Nombre o razón social",
    requerido: true,
    alEditar: true,
  },
  {
    nombre: "tipo_identificacion",
    etiqueta: "Tipo de identificación",
    tipo: "select",
    requerido: true,
    alEditar: true,
    opciones: ["NIT", "CC", "CE", "Pasaporte"],
  },
  {
    nombre: "numero_identificacion",
    etiqueta: "Número de identificación",
    requerido: true,
    alEditar: true,
  },
  { nombre: "pais", etiqueta: "País", requerido: true },
  { nombre: "ciudad", etiqueta: "Ciudad", requerido: true },
  { nombre: "direccion", etiqueta: "Dirección", requerido: true },
  { nombre: "contacto_nombre", etiqueta: "Nombre de contacto", requerido: true },
  { nombre: "contacto_telefono", etiqueta: "Teléfono de contacto", requerido: true },
  { nombre: "contacto_email", etiqueta: "Correo de contacto", tipo: "email", requerido: true },
];

// Formulario de datos del cliente (nuevo, ficha y fila expandida de la lista).
// Devuelve [mensaje, form]; alGuardar() se llama cuando el servidor lo guardó.
function formularioDatosCliente({ cliente = null, alGuardar }) {
  const id = cliente?.id;
  const guardados = { ...cliente };
  const mensaje = document.createElement("div");
  const form = document.createElement("form");
  form.noValidate = true;
  const grid = document.createElement("div");
  grid.className = "formulario-grid";
  CAMPOS_CLIENTE.forEach((config) => {
    grid.append(construirCampo(config, cliente ? cliente[config.nombre] : ""));
  });

  const guardar = document.createElement("button");
  guardar.type = "submit";
  guardar.className = "boton boton-pequeno";
  guardar.textContent = id ? "Guardar cambios" : "Crear cliente";
  form.append(grid, guardar);
  if (!id) form.append(botonCancelar("#/clientes"));

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    mensaje.replaceChildren();
    const datos = {};
    CAMPOS_CLIENTE.forEach((config) => {
      const valor = form.elements[config.nombre].value.trim();
      if (valor !== "") datos[config.nombre] = valor;
    });
    const vacios = CAMPOS_CLIENTE.filter((c) => !datos[c.nombre]);
    if (vacios.some((c) => !id || c.alEditar)) {
      mensaje.append(alerta("error", "Completa los campos obligatorios marcados con *."));
      return;
    }
    const borrados = vacios.filter((c) => guardados[c.nombre]);
    if (borrados.length > 0) {
      const nombres = borrados.map((c) => c.etiqueta).join(", ");
      mensaje.append(alerta("error", `No se puede dejar vacío un dato obligatorio: ${nombres}.`));
      return;
    }
    if (!id && !confirmarCreacion("este cliente")) return;

    guardar.disabled = true;
    try {
      const r = id
        ? await api("PUT", `/clientes/${id}`, datos)
        : await api("POST", "/clientes", datos);
      if (r.status === 200 || r.status === 201) {
        Object.assign(guardados, datos);
        await alGuardar();
        return;
      }
      if (r.status === 409) {
        mensaje.append(alerta("error", "Ya existe un cliente con ese número de identificación."));
      } else if (r.status === 400 && Array.isArray(r.cuerpo?.detalles)) {
        const mensajes = mostrarErroresValidacion(form, CAMPOS_CLIENTE, r.cuerpo.detalles);
        mensaje.append(alerta("error", mensajes.join(" · ")));
      } else if (r.status === 400) {
        mensaje.append(alerta("error", "Revisa los datos ingresados."));
      } else {
        mensaje.append(alerta("error", "No se pudo guardar el cliente."));
      }
    } catch (error) {
      if (error.message !== "sesion-expirada") {
        mensaje.append(alerta("error", "No hay conexión con el servidor."));
      }
    } finally {
      guardar.disabled = false;
    }
  });
  return [mensaje, form];
}

async function vistaClienteForm(id) {
  marcarMenu("clientes");
  const volver = boton("Volver a clientes", () => (window.location.hash = "#/clientes"), true);
  contenido.replaceChildren(encabezado(id ? "Editar cliente" : "Nuevo cliente", [volver]));
  if (id) {
    // el mismo panel de la lista: lo que falta, datos, cotizaciones y proyectos
    const panel = document.createElement("div");
    panel.className = "pdet";
    contenido.append(panel);
    await window.detalleCliente(panel, { id });
    return;
  }
  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-ancha";
  tarjeta.append(
    ...formularioDatosCliente({ alGuardar: () => (window.location.hash = "#/clientes") })
  );
  contenido.append(tarjeta);
}
