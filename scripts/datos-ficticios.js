// Datos ficticios de la lista de materiales (Fase 2c), por la API.
//
// Uso:  npm run datos-ficticios -- local              (erp_eval, usuario de la evaluación)
//       npm run datos-ficticios -- staging            (solo https://erp-test.speal-pad.com)
//       npm run datos-ficticios -- local --borrar     (quita lo cargado)
//
// Carga un catálogo de ítems FIC-… (scripts/datos-ficticios/catalogo.js) y 4 clientes
// "[Ficticio] …" (hospital, IPS domiciliaria, metalmecánica y distribuidora de gases) con 9
// proyectos de las dos líneas de SPEAL, equipos y gases, cada uno con su expediente y su BOM
// (scripts/datos-ficticios/modelos.js): cinco expedientes liberados (uno con un cambio de diseño
// aprobado) y cuatro pendientes. Sin requisiciones ni OC: las crea el equipo al probar. Desde la
// Fase 7c, 8 ítems piden inspección al recibir (cuarentena); los centros de costo y el nivel de
// aprobación de las OC los crean las migraciones. Tampoco crea cotizaciones (Fase 7d: costo,
// margen y requisitos del cliente): la cotización es el primer paso del flujo que prueba el
// equipo, y un cliente con cotizaciones ya no se elimina con --borrar.
//
// - staging: la excepción que el usuario autorizó (2026-12-04) para probar la 2c; se carga
//   después de desplegarla y solo cuando el usuario lo pide. Entra con una cuenta admin cuyas
//   credenciales están en ~/.erp-datos-ficticios.env (DATOS_CORREO y DATOS_PASSWORD). Este
//   script nunca las muestra; un agente nunca abre ni repite ese archivo.
// - No duplica: si los proyectos ficticios ya existen, no carga nada. Un ítem con el mismo
//   código se reutiliza.
// - Sin avisos ni correos a otras personas: todo responsable es el usuario que carga, los
//   proyectos quedan en Prospecto (cambiar de fase envía correo) y ningún ítem queda bajo el
//   mínimo.
// - --borrar quita lo cargado. Lo que el equipo ligó (requisiciones de los proyectos ficticios;
//   ítems FIC- con movimientos o en una requisición o BOM) se informa y no se toca. Desde la
//   Fase 3a tampoco los proyectos con equipos fabricados (un modelo con equipos no se elimina).

const fs = require("fs");
const os = require("os");
const path = require("path");
const dotenv = require("dotenv");
const entorno = require("./evaluacion/entorno");
const { completarGestionRiesgos } = require("./evaluacion/gestionRiesgos");
const { completarPlanificacionYModulo } = require("./evaluacion/controlDiseno");
const { crearCambioAprobado } = require("./evaluacion/impactoCambio");
const { hoyEnColombia } = require("../src/dominio/fechaColombia");
const { PREFIJO, CATALOGO } = require("./datos-ficticios/catalogo");
const { MODELOS } = require("./datos-ficticios/modelos");

const STAGING = "https://erp-test.speal-pad.com";
const ARCHIVO_CREDENCIALES = path.join(os.homedir(), ".erp-datos-ficticios.env");
const MARCA = "[Ficticio]";
const CLIENTES = {
  hospital: { nombre: `${MARCA} Hospital de pruebas BOM`, ciudad: "Bogotá", dominio: "hospital" },
  ips: { nombre: `${MARCA} IPS domiciliaria de pruebas`, ciudad: "Villavicencio", dominio: "ips" },
  industria: { nombre: `${MARCA} Metalmecánica de pruebas`, ciudad: "Medellín", dominio: "taller" },
  distribuidora: {
    nombre: `${MARCA} Distribuidora de gases de pruebas`,
    ciudad: "Cali",
    dominio: "gases",
  },
};
const RETIRO = "Retiro de los datos ficticios de la Fase 2c";
const CERRADOS = ["cerrado", "cancelado"];

// Un proyecto por modelo: su cliente, su línea de negocio y cómo queda su expediente.
const MEDICINALES = "Gases medicinales";
const INDUSTRIALES = "Gases industriales";
const PROYECTOS = [
  // Equipos
  {
    clave: "O2-10",
    cliente: "hospital",
    linea: MEDICINALES,
    liberacion: "aprobado",
    conCambio: true,
    presupuesto: 95000000,
  },
  {
    clave: "O2-30",
    cliente: "hospital",
    linea: MEDICINALES,
    liberacion: "aprobado_con_restricciones",
    presupuesto: 240000000,
  },
  {
    clave: "N2-20",
    cliente: "industria",
    linea: INDUSTRIALES,
    liberacion: "pendiente",
    presupuesto: 180000000,
  },
  {
    clave: "ANZ",
    cliente: "hospital",
    linea: MEDICINALES,
    liberacion: "pendiente",
    presupuesto: 9500000,
  },
  // Gases: instalaciones, llenado y distribución
  {
    clave: "RED-24",
    cliente: "hospital",
    linea: MEDICINALES,
    liberacion: "aprobado",
    presupuesto: 320000000,
  },
  {
    clave: "CRIO-3000",
    cliente: "hospital",
    linea: MEDICINALES,
    liberacion: "pendiente",
    presupuesto: 520000000,
  },
  {
    clave: "LLE-10",
    cliente: "distribuidora",
    linea: "Producción de gases",
    liberacion: "aprobado_con_restricciones",
    presupuesto: 410000000,
  },
  {
    clave: "IND-8",
    cliente: "industria",
    linea: INDUSTRIALES,
    liberacion: "pendiente",
    presupuesto: 85000000,
  },
  {
    clave: "KIT-DOM",
    cliente: "ips",
    linea: MEDICINALES,
    liberacion: "aprobado_con_restricciones",
    presupuesto: 4200000,
  },
];

const q = (texto) => encodeURIComponent(texto);
// Hoy en Colombia como AAAA-MM-DD.
function hoy() {
  const d = hoyEnColombia();
  const dos = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
}

// Todas las filas de una lista paginada (máximo 100 por página).
async function todos(api, ruta, clave) {
  const filas = [];
  for (let pagina = 1; ; pagina += 1) {
    const separador = ruta.includes("?") ? "&" : "?";
    const { datos } = await api.get(`${ruta}${separador}tamanoPagina=100&pagina=${pagina}`);
    filas.push(...datos[clave]);
    if (datos[clave].length === 0 || filas.length >= datos.total) return filas;
  }
}

// Los clientes ficticios que ya existen, por clave de CLIENTES.
async function buscarClientes(api) {
  const clientes = await todos(api, `/clientes?q=${q(MARCA)}`, "clientes");
  const existentes = new Map();
  for (const [clave, { nombre }] of Object.entries(CLIENTES)) {
    const cliente = clientes.find((c) => c.nombre_razon_social === nombre);
    if (cliente) existentes.set(clave, cliente);
  }
  return existentes;
}

async function proyectosDe(api, cliente) {
  return todos(api, `/proyectos?cliente_id=${cliente.id}`, "proyectos");
}

async function itemsFicticios(api) {
  const items = await todos(api, `/inventario/items?q=${q(PREFIJO)}`, "items");
  return new Map(items.filter((i) => i.codigo.startsWith(PREFIJO)).map((i) => [i.codigo, i]));
}

function lineaBom(linea, items) {
  const { codigo, ...resto } = linea;
  if (!codigo) return resto;
  const item = items.get(codigo);
  if (!item) throw new Error(`El ítem ${codigo} no está en el catálogo ficticio.`);
  return {
    inventario_item_id: item.id,
    cantidad: resto.cantidad,
    observaciones: resto.observaciones,
  };
}

// Los registros que pide la liberación sin restricciones (src/dominio/liberacionExpediente.js).
async function completarExpediente(api, exp, modelo, yo) {
  // Planificación y módulo lógico (Fase 6d).
  await completarPlanificacionYModulo(api, exp, yo, hoy());
  const requisitoIds = [];
  for (const [requisito, valor] of modelo.requisitos) {
    const { principal } = await api.post(`${exp}/requisitos-entrada`, {
      requisito,
      valor,
      fuente: "Ficha técnica del modelo",
      criterio_aceptacion: `≥ ${valor}`,
      evidencia: "Ficha técnica",
      cumple: "si",
    });
    requisitoIds.push(principal.id);
  }
  await api.post(`${exp}/salidas-diseno`, {
    salida: "Planos y lista de materiales (BOM del expediente)",
    codigo_version: "Rev A",
    responsable_id: yo,
    fecha: hoy(),
    estado: "aprobada",
  });
  await api.post(`${exp}/revisiones-diseno`, {
    fecha: hoy(),
    etapa_revisada: "salidas",
    hallazgos: "Sin hallazgos",
    acciones: "Ninguna",
    responsable_id: yo,
    cierre: "si",
  });
  await api.post(`${exp}/riesgos-diseno`, {
    peligro: "Sobrepresión",
    situacion_peligrosa: "Falla del regulador",
    dano_potencial: "Ruptura de tubería",
    severidad: "Alta",
    probabilidad: "Baja",
    control: "Válvula de alivio",
    verificacion_control: "Prueba de disparo de la válvula",
    aceptable: "si",
    responsable_id: yo,
  });
  // Plan FO-ID-009 aprobado y lista FO-ID-010 "aprobada" (Fase 6a).
  await completarGestionRiesgos(api, exp, yo, hoy());
  // La verificación se liga al requisito por su id (Fase 3b).
  for (const requisitoId of requisitoIds) {
    await api.post(`${exp}/verificaciones`, {
      requisito_id: requisitoId,
      metodo: "Medición",
      criterio: "Según requisito",
      resultado: "Conforme",
      evidencia: "Protocolo de prueba",
      responsable_id: yo, // Fase 6d
      fecha: hoy(),
    });
  }
  await api.post(`${exp}/validaciones`, {
    aspecto_validado: "Operación continua 24 h",
    metodo: "Prueba FAT",
    condicion_prueba: "Carga nominal",
    criterio_aceptacion: "Sin fallas críticas en 24 h", // Fase 6d
    resultado: "Conforme",
    evidencia: "Protocolo FAT",
    responsable_id: yo,
    fecha: hoy(),
  });
  await api.post(`${exp}/transferencias`, {
    elemento_transferido: "Planos y BOM rev A",
    area: "produccion",
    metodo: "entrega_controlada",
    responsable_id: yo,
    fecha: hoy(),
    cumple: "si",
  });
}

// ------------------------------------------------------------------------- cargar

async function cargar(api) {
  const yo = api.usuario.id;
  const clientes = await buscarClientes(api);
  const activos = [];
  for (const cliente of clientes.values()) {
    const proyectos = await proyectosDe(api, cliente);
    activos.push(...proyectos.filter((p) => !CERRADOS.includes(p.estado)));
  }
  if (activos.length > 0) {
    console.log(
      `Ya están cargados: ${activos.map((p) => p.codigo_pry).join(", ")}. No se carga nada.`
    );
    return;
  }

  const items = await itemsFicticios(api);
  let itemsCreados = 0;
  for (const datos of CATALOGO) {
    if (items.has(datos.codigo)) continue;
    items.set(datos.codigo, (await api.post("/inventario/items", datos)).principal);
    itemsCreados += 1;
  }

  let numeroCliente = 0;
  for (const [clave, datos] of Object.entries(CLIENTES)) {
    if (clientes.has(clave)) continue;
    numeroCliente += 1;
    const cliente = (
      await api.post("/clientes", {
        nombre_razon_social: datos.nombre,
        tipo_identificacion: "NIT",
        // Único aunque haya uno borrado de una carga anterior (la clave única los incluye).
        numero_identificacion: `FIC-${Date.now()}-${numeroCliente}`,
        pais: "Colombia",
        ciudad: datos.ciudad,
        direccion: "Calle Ficticia 1 # 2-3",
        contacto_nombre: "Contacto Ficticio",
        contacto_telefono: "3000000000",
        contacto_email: `compras@${datos.dominio}-ficticio.test`,
      })
    ).principal;
    clientes.set(clave, cliente);
  }

  const resumen = [];
  let lineas = 0;
  for (const plan of PROYECTOS) {
    const modelo = MODELOS.find((m) => m.clave === plan.clave);
    const proyecto = (
      await api.post("/proyectos", {
        cliente_id: clientes.get(plan.cliente).id,
        responsable_id: yo,
        nombre_proyecto: `${MARCA} ${modelo.producto}`,
        linea_negocio: plan.linea,
        presupuesto_estimado: plan.presupuesto,
      })
    ).principal;
    const expediente = (
      await api.post("/expedientes-diseno", {
        proyecto_id: proyecto.id,
        producto_nombre: `${MARCA} ${modelo.producto}`,
        // El expediente es del modelo (Fase 3a): el proyecto lo lleva con 1 equipo, sin
        // serial hasta que se fabrique (en "Equipos a fabricar").
        modelo: modelo.modelo,
        // Fase 7b: liberar pide el código del diseño (eliminar el expediente lo libera).
        codigo_diseno: `${PREFIJO}${modelo.modelo}`,
        responsable_diseno_id: yo,
      })
    ).principal;
    const exp = `/expedientes-diseno/${expediente.id}`;
    for (const linea of modelo.bom) {
      await api.post(`${exp}/bom`, lineaBom(linea, items));
      lineas += 1;
    }
    if (plan.liberacion === "aprobado") await completarExpediente(api, exp, modelo, yo);
    if (plan.liberacion !== "pendiente") {
      // Aprobar con restricciones exige escribirlas (Fase 3b).
      await api.patch(`${exp}/estado`, {
        estado: plan.liberacion,
        ...(plan.liberacion === "aprobado_con_restricciones"
          ? {
              restricciones_liberacion:
                "Diseño ficticio: liberado para pruebas, sin control completo",
            }
          : {}),
      });
    }
    if (plan.conCambio) {
      // Aprobar el cambio exige su evaluación de impacto (Fase 6c).
      const cambio = await crearCambioAprobado(
        api,
        exp,
        {
          fecha: hoy(),
          descripcion: "Agregar medición de caudal a la salida",
          motivo: `${MARCA} Cambio para probar la BOM de un expediente liberado`,
        },
        { afecta: ["caudal", "componentes"], documentos: "Lista de materiales (BOM)" }
      );
      await api.post(`${exp}/bom`, { ...lineaBom(modelo.porCambio, items), cambio_id: cambio.id });
      lineas += 1;
    }
    resumen.push(
      `  ${proyecto.codigo_pry} · ${expediente.codigo_expediente} · ${plan.liberacion} · ${modelo.producto} (${CLIENTES[plan.cliente].nombre})`
    );
  }

  console.log(resumen.join("\n"));
  console.log(
    `Ítems ${PREFIJO}: ${itemsCreados} creados (${CATALOGO.length - itemsCreados} ya estaban). Líneas de BOM: ${lineas}.`
  );
}

// ------------------------------------------------------------------------- borrar

// Quita las líneas de la BOM. En un expediente liberado eso pide un cambio de diseño aprobado.
async function borrarBom(api, expediente) {
  const exp = `/expedientes-diseno/${expediente.id}`;
  const { datos } = await api.get(`${exp}/bom`);
  if (datos.lineas.length === 0) return 0;
  let cambio = "";
  if (datos.expediente.liberado) {
    const { cambios } = (await api.get(`${exp}/cambios-diseno`)).datos;
    let aprobado = cambios.find((c) => c.estado === "aprobado");
    if (!aprobado) {
      aprobado = await crearCambioAprobado(
        api,
        exp,
        { fecha: hoy(), descripcion: RETIRO, motivo: RETIRO },
        { afecta: ["componentes"], documentos: "Lista de materiales (BOM)" }
      );
    }
    cambio = `?cambio_id=${aprobado.id}`;
  }
  for (const linea of datos.lineas) await api.del(`${exp}/bom/${linea.id}${cambio}`);
  return datos.lineas.length;
}

// Ítems FIC- que el equipo usa: en una requisición o en la BOM de un expediente (también de un
// proyecto ficticio que se dejó). Se revisa después de borrar los proyectos ficticios.
async function itemsEnUso(api) {
  const usados = new Map();
  const anotar = (codigo, donde) => {
    if (codigo && codigo.startsWith(PREFIJO) && !usados.has(codigo)) usados.set(codigo, donde);
  };
  for (const r of await todos(api, "/requisiciones", "requisiciones")) {
    const { requisicion } = (await api.get(`/requisiciones/${r.id}`)).datos;
    requisicion.items.forEach((l) => anotar(l.codigo, requisicion.numero_requisicion));
  }
  for (const e of await todos(api, "/expedientes-diseno", "expedientes")) {
    const { lineas } = (await api.get(`/expedientes-diseno/${e.id}/bom`)).datos;
    lineas.forEach((l) => anotar(l.codigo, `la BOM de ${e.codigo_expediente}`));
  }
  return usados;
}

async function borrar(api, password) {
  const dejados = [];
  let proyectosBorrados = 0;
  let lineas = 0;
  const clientes = await buscarClientes(api);
  const requisiciones =
    clientes.size > 0 ? await todos(api, `/requisiciones?q=${q(MARCA)}`, "requisiciones") : [];
  const expedientes =
    clientes.size > 0 ? await todos(api, `/expedientes-diseno?q=${q(MARCA)}`, "expedientes") : [];
  for (const cliente of clientes.values()) {
    const proyectos = await proyectosDe(api, cliente);
    let borradosDelCliente = 0;
    for (const proyecto of proyectos) {
      const ligadas = requisiciones.filter((r) => r.proyecto_id === proyecto.id);
      if (ligadas.length > 0) {
        dejados.push(
          `${proyecto.codigo_pry}: tiene ${ligadas.map((r) => r.numero_requisicion).join(", ")}`
        );
        continue;
      }
      // Desde la Fase 3a un modelo con equipos fabricados no se elimina. Las cargas de antes
      // de la 3a pusieron serial a los expedientes liberados y la migración 081 los registró
      // como equipos: esos proyectos se dejan.
      const { modelos } = (await api.get(`/proyectos/${proyecto.id}/modelos`)).datos;
      const fabricados = modelos.flatMap((m) => m.equipos.map((e) => e.numero_serie));
      if (fabricados.length > 0) {
        dejados.push(`${proyecto.codigo_pry}: tiene equipos fabricados (${fabricados.join(", ")})`);
        continue;
      }
      for (const expediente of expedientes.filter((e) => e.proyecto_id === proyecto.id)) {
        lineas += await borrarBom(api, expediente);
        await api.del(`/expedientes-diseno/${expediente.id}`);
      }
      const intento = await api.intentar("DELETE", `/proyectos/${proyecto.id}`, {
        password,
        justificacion: RETIRO,
      });
      if (intento.estado === 204) borradosDelCliente += 1;
      else dejados.push(`${proyecto.codigo_pry}: ${intento.error || `HTTP ${intento.estado}`}`);
    }
    proyectosBorrados += borradosDelCliente;
    // Desde la Fase 5 un cliente con cotizaciones o equipos no se elimina (409): por ejemplo, una
    // cotización que el equipo le hizo a un cliente ficticio. Se informa y se deja.
    if (borradosDelCliente === proyectos.length) {
      const intento = await api.intentar("DELETE", `/clientes/${cliente.id}`);
      if (intento.estado !== 204) {
        dejados.push(
          `${cliente.nombre_razon_social}: ${intento.error || `HTTP ${intento.estado}`}`
        );
      }
    }
  }

  const items = await itemsFicticios(api);
  const enUso = items.size > 0 ? await itemsEnUso(api) : new Map();
  let itemsBorrados = 0;
  const itemsDejados = new Map();
  for (const item of items.values()) {
    if (enUso.has(item.codigo)) {
      const donde = `Ítems en ${enUso.get(item.codigo)}`;
      itemsDejados.set(donde, [...(itemsDejados.get(donde) || []), item.codigo]);
      continue;
    }
    // Lo cargado tiene a lo sumo la entrada inicial; más movimientos son del equipo.
    const delCatalogo = CATALOGO.find((i) => i.codigo === item.codigo);
    const propios = delCatalogo && delCatalogo.cantidad_inicial ? 1 : 0;
    const { movimientos } = (
      await api.get(`/inventario/movimientos?item_id=${item.id}&tamanoPagina=100`)
    ).datos;
    // El inventario ficticio de la carga inicial (FIC-I…, scripts/plantilla-carga-inventario.js)
    // tiene a lo sumo su entrada "Carga inicial".
    const deLaCarga =
      !delCatalogo &&
      movimientos.length <= 1 &&
      movimientos.every(
        (m) => m.tipo === "entrada" && /^Carga inicial/.test(m.observaciones || "")
      );
    if (delCatalogo ? movimientos.length > propios : !deLaCarga) {
      dejados.push(`${item.codigo}: tiene ${movimientos.length} movimientos`);
      continue;
    }
    const ruta = `/inventario/items/${item.id}`;
    // Sin mínimo antes de dejarlo en cero: así no avisa "bajo el mínimo".
    if (Number(item.stock_minimo) > 0) await api.put(ruta, { stock_minimo: null });
    if (Number(item.cantidad) !== 0) {
      await api.post(`${ruta}/movimientos`, {
        tipo: "ajuste",
        cantidad: -Number(item.cantidad),
        observaciones: RETIRO,
      });
    }
    // El código queda libre para una carga posterior (la clave única incluye los borrados).
    await api.put(ruta, {
      codigo: `${PREFIJO}X${item.id}-${item.codigo.slice(PREFIJO.length)}`.slice(0, 40),
    });
    await api.del(ruta);
    itemsBorrados += 1;
  }

  console.log(
    `Borrados: ${proyectosBorrados} proyectos con su expediente, ${lineas} líneas de BOM y ${itemsBorrados} ítems ${PREFIJO}.`
  );
  itemsDejados.forEach((codigos, donde) => dejados.push(`${donde}: ${codigos.join(", ")}`));
  if (dejados.length > 0) {
    console.log(`No se tocaron (el equipo los usó):\n  ${dejados.join("\n  ")}`);
  }
}

// ------------------------------------------------------------------------- arranque

function credencialesStaging() {
  const valores = fs.existsSync(ARCHIVO_CREDENCIALES)
    ? dotenv.parse(fs.readFileSync(ARCHIVO_CREDENCIALES))
    : {};
  const correo = process.env.DATOS_CORREO || valores.DATOS_CORREO;
  const password = process.env.DATOS_PASSWORD || valores.DATOS_PASSWORD;
  if (!correo || !password) {
    throw new Error(
      `Faltan las credenciales. Crea ${ARCHIVO_CREDENCIALES} con una cuenta admin de staging:\n` +
        "  DATOS_CORREO=tu-correo\n  DATOS_PASSWORD=tu-contraseña"
    );
  }
  return { correo, password };
}

async function principal() {
  const modo = process.argv[2];
  const quitar = process.argv.includes("--borrar");
  if (!["local", "staging"].includes(modo)) {
    throw new Error("Uso: npm run datos-ficticios -- local|staging [--borrar]");
  }

  let servidor = null;
  let base = STAGING;
  let credenciales = entorno.USUARIO;
  if (modo === "local") {
    entorno.configurarEntorno();
    await entorno.prepararBase();
    servidor = await entorno.iniciarServidor();
    base = servidor.base;
  } else {
    credenciales = credencialesStaging();
  }

  try {
    const api = await entorno.crearClienteApi(base, credenciales);
    const { usuario } = (await api.get("/auth/perfil")).datos;
    if (!usuario.superusuario) {
      throw new Error(
        "La cuenta debe ser admin (o Gerente General): aprueba su propio cambio de diseño."
      );
    }
    console.log(
      `${quitar ? "Borrando" : "Cargando"} datos ficticios en ${modo === "local" ? process.env.DB_NAME : base}…`
    );
    if (quitar) await borrar(api, credenciales.password);
    else await cargar(api);
  } finally {
    if (servidor) await servidor.cerrar();
  }
}

principal().catch((error) => {
  console.error(`Los datos ficticios fallaron: ${error.message}`);
  console.error(
    "Si la carga quedó a medias, corre el mismo comando con --borrar y vuelve a cargar."
  );
  process.exit(1);
});
