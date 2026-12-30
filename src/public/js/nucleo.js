/* global formatoFechaHora, normalizarOpciones */
/* exported
   alerta, aplicarPermisosMenu, botonCancelar, cargarPerfil, celda, confirmarCreacion,
   encabezado, estadoPill, marcarMenu, mostrarCargando, mostrarErroresValidacion,
   notaActividadConDocumento, notaSinPermisoEstado, opcionesSegunPermiso, puedeAprobarDocumento,
   puedeAprobarOc */
// Núcleo de la aplicación: sesión y api(), perfil y permisos, piezas de interfaz (alerta, pill,
// boton…), menú y pestañas de módulo, barra superior y notificaciones.

const token = sessionStorage.getItem("erp_token");
const contenido = document.getElementById("contenido");

function cerrarSesion() {
  sessionStorage.removeItem("erp_token");
  sessionStorage.removeItem("erp_usuario");
  window.location.replace("/login");
}

if (!token) {
  window.location.replace("/login");
}

async function api(metodo, ruta, cuerpo) {
  const respuesta = await fetch(ruta, {
    method: metodo,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  if (respuesta.status === 401) {
    cerrarSesion();
    throw new Error("sesion-expirada");
  }
  const texto = respuesta.status === 204 ? null : await respuesta.json().catch(() => null);
  return { status: respuesta.status, cuerpo: texto };
}

/* Perfil del usuario (cargo y permisos, de GET /auth/perfil). Solo decide qué
   acciones se muestran: el servidor valida cada una de todas formas. Sin
   perfil, no se muestra ninguna acción restringida. */
let PERFIL = { id: null, rol: null, cargo: null, permisos: [], superusuario: false };

async function cargarPerfil() {
  try {
    const r = await api("GET", "/auth/perfil");
    if (r.status === 200 && r.cuerpo?.usuario) {
      PERFIL = { ...PERFIL, ...r.cuerpo.usuario, permisos: r.cuerpo.usuario.permisos || [] };
    }
  } catch {
    // sin perfil: las acciones restringidas quedan ocultas
  }
}

function puede(permiso) {
  return PERFIL.permisos.includes(permiso);
}

// Muestra los enlaces del menú marcados con data-permiso solo a quien lo tiene.
function aplicarPermisosMenu() {
  document.querySelectorAll(".menu [data-permiso]").forEach((el) => {
    el.hidden = !puede(el.dataset.permiso);
  });
  // Producción (Fase 8a-2): solo quien ve el panel (supervisores, Calidad, gerencia y
  // responsables de etapa), administra operarios o, desde la 8a-3, gestiona ausencias
  // (Talento Humano y SST, que entran directo a Ausencias). El servidor da 403 a los demás.
  document.querySelectorAll('.menu [data-modulo="produccion"]').forEach((el) => {
    const panel = Boolean(PERFIL && PERFIL.alcance_produccion);
    el.hidden = !(
      PERFIL &&
      (panel || puede("gestionar_operarios") || puede("gestionar_ausencias"))
    );
    if (el.tagName === "A") {
      el.setAttribute(
        "href",
        panel || puede("gestionar_operarios") ? "#/produccion" : "#/produccion/ausencias"
      );
    }
  });
}

// Aprobar exige el permiso y, salvo admin o Gerente General, no haber creado
// el documento (separación de funciones, igual que en el servidor).
function puedeAprobarDocumento(permiso, creadoPor) {
  return puede(permiso) && (PERFIL.superusuario || !creadoPor || creadoPor !== PERFIL.id);
}

// Una OC la aprueba el cargo de su nivel (Fase 7c, niveles de aprobación por monto), o el
// admin o el Gerente General; nunca quien la creó, salvo ellos. El servidor decide igual.
function puedeAprobarOc(nivelCargo, creadoPor) {
  const normal = (t) =>
    String(t || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  if (PERFIL.superusuario) return true;
  if (creadoPor && creadoPor === PERFIL.id) return false;
  return Boolean(nivelCargo) && normal(nivelCargo) === normal(PERFIL.cargo);
}

// Opciones de un selector de estado que el usuario puede elegir; la actual
// siempre se incluye.
function opcionesSegunPermiso(opciones, actual, permitido) {
  return opciones.filter((o) => o.valor === actual || permitido(o.valor));
}

function notaSinPermisoEstado(texto) {
  const p = document.createElement("p");
  p.className = "subtitulo";
  p.textContent = texto;
  return p;
}

// Actividades que se marcan solas con su documento (src/dominio/requisitosDeFase.js):
// su estado no se cambia a mano. documento: { texto, enlace } que manda el servidor.
function notaActividadConDocumento(documento) {
  const p = document.createElement("p");
  p.className = "subtitulo nota-documento";
  p.append(`Se marca sola con: ${documento.texto}.`);
  if (documento.enlace) {
    const enlace = document.createElement("a");
    enlace.href = documento.enlace;
    enlace.textContent = "Ver documento";
    p.append(" ", enlace);
  }
  return p;
}

function alerta(tipo, mensaje) {
  const div = document.createElement("div");
  div.className = `alerta ${tipo}`;
  div.setAttribute("role", tipo === "error" ? "alert" : "status");
  div.textContent = mensaje;
  return div;
}

function pill(texto, tipo = "mute") {
  const span = document.createElement("span");
  span.className = `pill pill--${tipo}`;
  span.textContent = texto;
  return span;
}

function estadoPill(texto, tipo) {
  return { pill: texto, tipo };
}

function celda(valor) {
  const td = document.createElement("td");
  if (valor && typeof valor === "object" && "pill" in valor) {
    td.append(pill(valor.pill, valor.tipo));
  } else {
    td.textContent = valor;
  }
  return td;
}

function formatoEjemploCampo(config) {
  if (!config) return null;
  if (config.tipo === "email") return "ejemplo: nombre@dominio.com";
  if (config.tipo === "date") return "selecciona una fecha del calendario";
  if (config.tipo === "select" && config.opciones) {
    const opciones = normalizarOpciones(config.opciones).map((o) => o.texto);
    return `opciones válidas: ${opciones.join(", ")}`;
  }
  return null;
}

function traducirDetalleIssue(issue, config) {
  if (config && config.tipo === "email") {
    return "el formato de correo no es válido";
  }
  if (issue.code === "too_small" && issue.type === "string") {
    return "es obligatorio";
  }
  if (issue.code === "too_small") {
    return `debe ser mayor o igual a ${issue.minimum}`;
  }
  if (issue.code === "too_big") {
    return `debe ser menor o igual a ${issue.maximum}`;
  }
  if (issue.code === "invalid_type") {
    return "falta este dato o tiene un formato incorrecto";
  }
  if (issue.code === "invalid_enum_value" || issue.code === "invalid_value") {
    return "el valor elegido no es una opción válida";
  }
  return issue.message;
}

function mostrarErroresValidacion(form, campos, detalles) {
  form.querySelectorAll(".campo-error").forEach((el) => el.classList.remove("campo-error"));
  const mensajes = [];
  (detalles || []).forEach((issue) => {
    let nombreCampo = issue.path[0];
    let prefijo = "";
    if (nombreCampo === "items" && issue.path.length >= 3) {
      prefijo = `Ítem ${Number(issue.path[1]) + 1} — `;
      nombreCampo = issue.path[2];
    }
    const config = campos.find((c) => c.nombre === nombreCampo);
    const input = prefijo ? null : form.elements[nombreCampo];
    if (input) {
      const contenedor = input.closest(".campo");
      if (contenedor) contenedor.classList.add("campo-error");
    }
    const etiqueta = prefijo + (config ? config.etiqueta : nombreCampo);
    const ejemplo = formatoEjemploCampo(config);
    const detalle = traducirDetalleIssue(issue, config);
    mensajes.push(`${etiqueta}: ${detalle}${ejemplo ? " (" + ejemplo + ")" : ""}`);
  });
  return mensajes;
}

function encabezado(titulo, botones = []) {
  const bloque = document.createElement("div");
  bloque.className = "encabezado";
  const h = document.createElement("h2");
  h.textContent = titulo;
  bloque.append(h, ...botones);
  return bloque;
}

function boton(texto, onClick, secundario = false) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = secundario ? "boton boton-secundario boton-pequeno" : "boton boton-pequeno";
  b.textContent = texto;
  b.addEventListener("click", onClick);
  return b;
}

function botonCancelar(rutaVolver) {
  return boton("Cancelar", () => (window.location.hash = rutaVolver), true);
}

function confirmarCreacion(nombreObjeto) {
  return window.confirm(`¿Confirmas crear ${nombreObjeto}?`);
}

function mostrarCargando() {
  contenido.replaceChildren();
  const p = document.createElement("p");
  p.className = "subtitulo";
  p.textContent = "Cargando…";
  contenido.append(p);
}

// El menú lateral muestra módulos; los módulos con varias entidades las
// recorren con pestañas horizontales sobre el contenido. Cada vista sigue
// llamando a marcarMenu() con su propia sección (p. ej. "clientes").
const SECCIONES_POR_MODULO = {
  comercial: [
    { seccion: "resumen-comercial", texto: "Resumen", ruta: "#/comercial" },
    { seccion: "cotizaciones", texto: "Cotizaciones", ruta: "#/cotizaciones" },
    { seccion: "clientes", texto: "Clientes", ruta: "#/clientes" },
    // Fase 7d: quién aprueba cada cotización (monto, descuento y margen; configuracionCompras.js).
    {
      seccion: "niveles-aprobacion-cotizacion",
      texto: "Niveles de aprobación",
      ruta: "#/comercial/niveles-aprobacion",
    },
  ],
  compras: [
    { seccion: "resumen-compras", texto: "Resumen", ruta: "#/compras" },
    { seccion: "requisiciones", texto: "Requisiciones", ruta: "#/requisiciones" },
    { seccion: "ordenes-compra", texto: "Órdenes de compra", ruta: "#/ordenes-compra" },
    { seccion: "proveedores", texto: "Proveedores", ruta: "#/proveedores" },
    // Fase 7c: los consulta cualquiera; los editan su permiso (configuracionCompras.js).
    { seccion: "centros-costo", texto: "Centros de costo", ruta: "#/compras/centros-costo" },
    {
      seccion: "niveles-aprobacion",
      texto: "Niveles de aprobación",
      ruta: "#/compras/niveles-aprobacion",
    },
  ],
  // Almacén (almacen.js): FO-AM-001
  almacen: [
    { seccion: "almacen-inventario", texto: "Inventario", ruta: "#/almacen" },
    { seccion: "almacen-movimientos", texto: "Movimientos", ruta: "#/almacen/movimientos" },
    { seccion: "almacen-prestamos", texto: "Préstamos", ruta: "#/almacen/prestamos" },
    { seccion: "almacen-por-recibir", texto: "Por recibir", ruta: "#/almacen/por-recibir" },
    { seccion: "almacen-por-entregar", texto: "Por entregar", ruta: "#/almacen/por-entregar" },
    { seccion: "almacen-cuarentena", texto: "Cuarentena", ruta: "#/almacen/cuarentena" },
  ],
  diseno: [
    { seccion: "resumen-diseno", texto: "Resumen", ruta: "#/diseno" },
    { seccion: "expedientes-diseno", texto: "Expedientes", ruta: "#/expedientes-diseno" },
  ],
  soporte: [
    { seccion: "resumen-soporte", texto: "Resumen", ruta: "#/soporte" },
    { seccion: "reportes-servicio", texto: "Reportes de servicio", ruta: "#/reportes-servicio" },
    { seccion: "equipos", texto: "Equipos", ruta: "#/equipos" },
    { seccion: "listado-servicios", texto: "Listado maestro", ruta: "#/listado-servicios" },
  ],
  entregas: [
    { seccion: "resumen-entregas", texto: "Resumen", ruta: "#/entregas" },
    { seccion: "actas-entrega", texto: "Actas de entrega", ruta: "#/actas-entrega" },
    { seccion: "actas-cierre", texto: "Actas de cierre", ruta: "#/actas-cierre" },
  ],
  // Fase 8a: módulo Producción (produccion.js).
  // Tablero y Novedades, solo con alcance (8a-2); Ausencias con gestionar_ausencias (8a-3).
  produccion: [
    {
      seccion: "produccion-tablero",
      texto: "Tablero",
      ruta: "#/produccion",
      mostrar: () => Boolean(PERFIL.alcance_produccion),
    },
    {
      seccion: "produccion-novedades",
      texto: "Novedades",
      ruta: "#/produccion/novedades",
      mostrar: () => Boolean(PERFIL.alcance_produccion),
    },
    {
      seccion: "produccion-ausencias",
      texto: "Ausencias",
      ruta: "#/produccion/ausencias",
      permiso: "gestionar_ausencias",
    },
    {
      seccion: "produccion-operarios",
      texto: "Operarios",
      ruta: "#/produccion/operarios",
      permiso: "gestionar_operarios",
    },
  ],
  // "permiso": la pestaña solo aparece a quien lo tiene (el servidor también
  // lo exige); "mostrar": otra condición del perfil
  usuarios: [
    { seccion: "usuarios", texto: "Usuarios", ruta: "#/usuarios" },
    { seccion: "auditoria", texto: "Auditoría", ruta: "#/auditoria", permiso: "ver_auditoria" },
    // Mensajes de difusión (difusiones.js): Calidad, Gerencia y los Directores.
    {
      seccion: "difusiones",
      texto: "Difusiones",
      ruta: "#/difusiones",
      permiso: "enviar_difusiones",
    },
  ],
};

const MODULO_DE_SECCION = {};
Object.entries(SECCIONES_POR_MODULO).forEach(([modulo, secciones]) => {
  secciones.forEach((s) => (MODULO_DE_SECCION[s.seccion] = modulo));
});

function pintarPestanasModulo(modulo, seccionActual) {
  const nav = document.getElementById("subtabs");
  if (!nav) return;
  const secciones = (SECCIONES_POR_MODULO[modulo] || []).filter(
    (s) => (!s.permiso || puede(s.permiso)) && (!s.mostrar || s.mostrar())
  );
  // con una sola pestaña visible no hace falta la barra
  if (secciones.length < 2) {
    nav.hidden = true;
    nav.replaceChildren();
    return;
  }
  nav.replaceChildren(
    ...secciones.map((s) => {
      const a = document.createElement("a");
      a.href = s.ruta;
      a.textContent = s.texto;
      if (s.seccion === seccionActual) a.setAttribute("aria-current", "page");
      return a;
    })
  );
  nav.hidden = false;
}

function marcarMenu(seccion) {
  const modulo = MODULO_DE_SECCION[seccion] || seccion;
  const crumb = document.getElementById("crumb-modulo");
  document.querySelectorAll(".menu a[data-modulo]").forEach((a) => {
    if (a.dataset.modulo === modulo) {
      a.setAttribute("aria-current", "page");
      if (crumb) crumb.textContent = a.querySelector(".lbl")?.textContent || modulo;
    } else {
      a.removeAttribute("aria-current");
    }
  });
  pintarPestanasModulo(modulo, seccion);
}

function inicializarTopbar() {
  const nombre = sessionStorage.getItem("erp_usuario");
  if (!nombre) return;
  const iniciales = nombre
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0].toUpperCase())
    .join("");
  const avatar = document.getElementById("topbar-avatar");
  const nombreEl = document.getElementById("topbar-nombre");
  if (avatar) avatar.textContent = iniciales || "--";
  if (nombreEl) nombreEl.textContent = nombre;
}
inicializarTopbar();

const INTERVALO_NOTIFICACIONES_MS = 45000;

function inicializarNotificaciones() {
  const boton = document.getElementById("btn-notificaciones");
  const contador = document.getElementById("campana-contador");
  const panel = document.getElementById("panel-notificaciones");
  if (!boton || !panel) return;

  function pintarContador(noLeidas) {
    if (noLeidas > 0) {
      contador.hidden = false;
      contador.textContent = noLeidas > 99 ? "99+" : String(noLeidas);
    } else {
      contador.hidden = true;
    }
  }

  async function actualizarContador() {
    try {
      const r = await api("GET", "/notificaciones");
      if (r.status === 200) pintarContador(r.cuerpo.no_leidas);
    } catch {
      // silencioso: no interrumpe la navegación por un fallo de red puntual
    }
  }

  function renderPanel(notificaciones) {
    panel.replaceChildren();

    if (notificaciones.length === 0) {
      const vacio = document.createElement("p");
      vacio.className = "notificacion-vacio";
      vacio.textContent = "No tienes notificaciones.";
      panel.append(vacio);
      return;
    }

    const marcarTodas = document.createElement("button");
    marcarTodas.type = "button";
    marcarTodas.className = "boton boton-pequeno boton-secundario";
    marcarTodas.style.margin = "0 0 8px";
    marcarTodas.textContent = "Marcar todas como leídas";
    marcarTodas.addEventListener("click", async () => {
      await api("PATCH", "/notificaciones/leer-todas");
      await cargarYRenderizar();
    });
    panel.append(marcarTodas);

    notificaciones.forEach((notificacion) => {
      const item = document.createElement("a");
      item.className = notificacion.leida_en ? "notificacion-item" : "notificacion-item no-leida";
      item.href = notificacion.enlace || "#";

      const mensaje = document.createElement("span");
      mensaje.className = "notificacion-mensaje";
      mensaje.textContent = notificacion.mensaje;

      const fecha = document.createElement("span");
      fecha.className = "notificacion-fecha";
      fecha.textContent = formatoFechaHora(notificacion.created_at);

      item.append(mensaje, fecha);
      item.addEventListener("click", async () => {
        if (!notificacion.leida_en) {
          await api("PATCH", `/notificaciones/${notificacion.id}/leida`);
        }
        abrir(false);
      });
      panel.append(item);
    });
  }

  async function cargarYRenderizar() {
    const r = await api("GET", "/notificaciones");
    if (r.status !== 200) return;
    pintarContador(r.cuerpo.no_leidas);
    renderPanel(r.cuerpo.notificaciones);
  }

  function abrir(abierto) {
    panel.classList.toggle("oculto", !abierto);
    boton.setAttribute("aria-expanded", String(abierto));
    if (abierto) cargarYRenderizar();
  }

  boton.addEventListener("click", () => abrir(panel.classList.contains("oculto")));

  document.addEventListener("click", (evento) => {
    // contains(): el clic suele caer en el ícono (svg) dentro del botón
    if (
      !panel.classList.contains("oculto") &&
      !panel.contains(evento.target) &&
      !boton.contains(evento.target)
    ) {
      abrir(false);
    }
  });

  document.addEventListener("keydown", (evento) => {
    if (evento.key === "Escape" && !panel.classList.contains("oculto")) {
      abrir(false);
      boton.focus();
    }
  });

  actualizarContador();
  setInterval(actualizarContador, INTERVALO_NOTIFICACIONES_MS);
}
// Arranca cuando ya cargaron todos los scripts de la aplicación: lo que pinta
// usa piezas de otros archivos (p. ej. formatoFechaHora, en documentos.js).
document.addEventListener("DOMContentLoaded", inicializarNotificaciones);
