// Escenario de evaluación (Fase 0, docs/EVALUACION.md). SOLO LOCAL, base erp_eval.
//
// Uso:  npm run escenario                          (sin evidencia)
//       npm run escenario -- --evidencia <ruta.pdf>  (sube el PDF a la actividad de Instalación)
//
// Recorre por la API un proyecto ficticio completo, de la cotización al acta de cierre, como lo
// haría un usuario. Cuenta los pasos, los campos que se digitan y cuántas veces se escribe el mismo
// dato; anota lo que hoy no se puede registrar; y al final corre el auditor de desconexiones.
// Algunas desconexiones se provocan a propósito (ESPERADAS) y el auditor debe encontrarlas.
//
// El PDF se sube con el nombre "evidencia-instalacion.pdf" al Drive local
// (evaluacion-resultados/drive-local, que git ignora). Nunca va a staging ni a producción.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const entorno = require("./evaluacion/entorno");
const { actividadConDocumento } = require("../src/dominio/requisitosDeFase");

// Lo que hoy no se puede registrar en el ERP (se anota, no se inventa un atajo).
const NO_SOPORTADO = [
  "Ligar la cotización adicional al proyecto (el proyecto admite una sola cotización).",
  "Ligar la lista de materiales (BOM) del expediente con la requisición: se vuelve a digitar.",
  "Ligar cada ítem de la orden de compra con su ítem de requisición.",
  "Registrar que la orden de compra es parcial y cuánto queda pendiente por comprar.",
  "Registrar la recepción de lo comprado (cantidad recibida, fecha, quién recibe).",
  "Elegir los equipos del acta de entrega desde el registro de equipos: el serial se digita.",
  "Llevar el hallazgo del reporte de servicio al expediente como cambio de diseño.",
];

function argumento(nombre) {
  const i = process.argv.indexOf(nombre);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const hoy = () => new Date().toISOString().slice(0, 10);

async function recorrer(api, s, evidencia) {
  const yo = api.usuario.id;
  const codigos = {};
  const PRODUCTO = "Planta PSA 30 Nm3/h";
  const SERIAL_PLANTA = `SN-EVAL-${s}-01`;
  const SERIAL_ANALIZADOR = `SN-EVAL-${s}-02`;

  // 1. Cliente y cotizaciones
  const cliente = (
    await api.post(
      "/clientes",
      {
        nombre_razon_social: `Clínica Ficticia ${s} S.A.S.`,
        tipo_identificacion: "NIT",
        numero_identificacion: `900${parseInt(s, 16) % 1e6}`,
        pais: "Colombia",
        ciudad: "Bogotá",
        direccion: "Calle Ficticia 1 # 2-3",
        contacto_nombre: "Contacto Ficticio",
        contacto_telefono: "3000000000",
        contacto_email: `compras-${s}@clinica-ficticia.test`,
      },
      "Cliente"
    )
  ).principal;

  async function cotizacionAceptada(items, paso) {
    const cot = (
      await api.post(
        "/cotizaciones",
        { cliente_id: cliente.id, asesor_comercial_id: yo, fecha_validez: hoy(), items },
        paso
      )
    ).principal;
    for (const estado of ["revision", "aprobacion", "enviada", "aceptada"]) {
      await api.patch(`/cotizaciones/${cot.id}/estado`, { estado }, paso);
    }
    return cot;
  }
  const principal = await cotizacionAceptada(
    [
      { descripcion: PRODUCTO, cantidad: 1, valor_unitario: 150000000 },
      { descripcion: "Instalación y puesta en marcha", cantidad: 1, valor_unitario: 12000000 },
    ],
    "Cotización principal"
  );
  const adicional = await cotizacionAceptada(
    [{ descripcion: "Kit de repuestos para 2 años", cantidad: 1, valor_unitario: 8000000 }],
    "Cotización adicional"
  );
  codigos.cotizaciones = [principal.numero_cotizacion, adicional.numero_cotizacion];

  // 2. Proyecto ligado a la principal
  const proyecto = (
    await api.post(
      "/proyectos",
      {
        cliente_id: cliente.id,
        responsable_id: yo,
        nombre_proyecto: `Planta de oxígeno ${s}`,
        linea_negocio: "Gases medicinales",
        cotizacion_id: principal.id,
        presupuesto_estimado: 162000000,
      },
      "Proyecto"
    )
  ).principal;
  codigos.proyecto = proyecto.codigo_pry;
  const fase = (estado) =>
    api.patch(`/proyectos/${proyecto.id}/estado`, { estado }, `Fase: ${estado}`);
  await fase("planeacion");
  await fase("diseno");

  // 3. Expediente completo y liberado (crea el equipo con su serial)
  const expediente = (
    await api.post(
      "/expedientes-diseno",
      {
        proyecto_id: proyecto.id,
        producto_nombre: PRODUCTO,
        modelo: "PSA-30",
        numero_serie: SERIAL_PLANTA,
        responsable_diseno_id: yo,
      },
      "Expediente"
    )
  ).principal;
  codigos.expediente = expediente.codigo_expediente;
  const exp = `/expedientes-diseno/${expediente.id}`;
  const requisitos = [
    ["Caudal de oxígeno", "30 Nm3/h"],
    ["Pureza de oxígeno", "93 % ± 3"],
    ["Presión de salida", "4 bar"],
  ];
  for (const [requisito, valor] of requisitos) {
    await api.post(
      `${exp}/requisitos-entrada`,
      {
        requisito,
        valor,
        fuente: "Cotización principal",
        criterio_aceptacion: `≥ ${valor}`,
        evidencia: "Ficha técnica",
        cumple: "si",
      },
      "Expediente: requisitos"
    );
  }
  // La BOM del expediente: hoy es una salida de texto, sin ítems ni cantidades.
  await api.post(
    `${exp}/salidas-diseno`,
    {
      salida:
        "Lista de materiales (BOM): tamiz 13X 200 kg, 4 válvulas solenoide, compresor, tablero x2",
      codigo_version: "BOM rev A",
      responsable_id: yo,
      fecha: hoy(),
      estado: "aprobada",
    },
    "Expediente: salidas (BOM)"
  );
  await api.post(
    `${exp}/revisiones-diseno`,
    {
      fecha: hoy(),
      hallazgos: "Sin hallazgos",
      acciones: "Ninguna",
      responsable_id: yo,
      cierre: "si",
    },
    "Expediente: revisión"
  );
  await api.post(
    `${exp}/riesgos-diseno`,
    {
      peligro: "Sobrepresión",
      situacion_peligrosa: "Falla del regulador",
      dano_potencial: "Ruptura de tubería",
      severidad: "Alta",
      probabilidad: "Baja",
      control: "Válvula de alivio",
      responsable_id: yo,
    },
    "Expediente: riesgos"
  );
  for (const [requisito] of requisitos) {
    await api.post(
      `${exp}/verificaciones`,
      {
        requisito_verificado: requisito,
        metodo: "Medición",
        criterio: "Según requisito",
        resultado: "Conforme",
        evidencia: "Protocolo de prueba",
      },
      "Expediente: verificaciones"
    );
  }
  await api.post(
    `${exp}/validaciones`,
    {
      aspecto_validado: "Operación continua 24 h",
      metodo: "Prueba FAT",
      condicion_prueba: "Carga nominal",
      resultado: "Conforme",
    },
    "Expediente: validación"
  );
  await api.post(
    `${exp}/transferencias`,
    {
      elemento_transferido: "Planos y BOM rev A",
      area_receptora: "Producción",
      responsable_id: yo,
      fecha: hoy(),
      cumple: "si",
    },
    "Expediente: transferencia"
  );
  await api.patch(`${exp}/estado`, { estado: "aprobado" }, "Expediente: liberar");
  await fase("compras");

  // 4. Compras: la BOM se vuelve a digitar en las requisiciones
  const proveedores = [];
  for (const [nombre, clasificacion] of [
    ["Proveedor Ficticio Neumática", "productos"],
    ["Proveedor Ficticio Compresores", "ambos"],
  ]) {
    proveedores.push(
      (
        await api.post(
          "/proveedores",
          {
            nit_cc: `800${crypto.randomInt(1e6)}`,
            razon_social: `${nombre} ${s}`,
            tipo_persona: "juridica",
            origen: "nacional",
            clasificacion,
          },
          "Proveedores"
        )
      ).principal
    );
  }
  const requisicion = async (n, procedencia, items) =>
    (
      await api.post(
        "/requisiciones",
        { numero_requisicion: `REQ-E-${s}-${n}`, proyecto_id: proyecto.id, procedencia, items },
        "Requisiciones"
      )
    ).principal;
  const req1 = await requisicion(1, "nacional", [
    { descripcion: "Tamiz molecular 13X", cantidad: 200, unidad: "kg" },
    { descripcion: "Válvula solenoide 1/2 pulgada", cantidad: 4, unidad: "und" },
    { descripcion: "Compresor de aire", cantidad: 1, unidad: "und" },
  ]);
  const req2 = await requisicion(2, "importacion", [
    { descripcion: "Tablero eléctrico de control", cantidad: 2, unidad: "und" },
  ]);
  codigos.requisiciones = [req1.numero_requisicion, req2.numero_requisicion];
  for (const r of [req1, req2]) {
    await api.patch(`/requisiciones/${r.id}/estado`, { estado: "en_cotizacion" }, "Requisiciones");
  }
  const orden = async (req, proveedor, items) =>
    (
      await api.post(
        "/ordenes-compra",
        { requisicion_id: req.id, proveedor_id: proveedor.id, items },
        "Órdenes de compra"
      )
    ).principal;
  const oc1 = await orden(req1, proveedores[0], [
    { descripcion: "Tamiz molecular 13X", cantidad: 200, precio_unitario: 45000 },
    { descripcion: "Válvula solenoide 1/2 pulgada", cantidad: 4, precio_unitario: 380000 },
  ]);
  // A propósito: el proveedor describe el ítem distinto a la requisición (D4.a) y la requisición
  // queda con dos órdenes (D4.c).
  const oc2 = await orden(req1, proveedores[1], [
    { descripcion: "Compresor de tornillo 7.5 kW", cantidad: 1, precio_unitario: 28000000 },
  ]);
  // A propósito: orden parcial (1 de 2 tableros) que sigue pendiente de aprobar (D5.a).
  const oc3 = await orden(req2, proveedores[0], [
    { descripcion: "Tablero eléctrico de control", cantidad: 1, precio_unitario: 9500000 },
  ]);
  codigos.ordenes = [oc1.numero_oc, oc2.numero_oc, oc3.numero_oc];
  for (const [oc, estados] of [
    [oc1, ["aprobada_pte_pago", "paga"]],
    [oc2, ["aprobada_pte_pago"]],
  ]) {
    for (const estado of estados) {
      await api.patch(`/ordenes-compra/${oc.id}/estado`, { estado }, "Órdenes de compra: estados");
    }
  }
  for (const r of [req1, req2]) {
    await api.patch(`/requisiciones/${r.id}/estado`, { estado: "convertida_oc" }, "Requisiciones");
  }
  // 4b. Almacén (Fase 2a): los ítems se crean una vez; lo comprado entra a mano (la recepción
  // de la OC llega en la 2b) y sale al proyecto, que suma su consumido al costo promedio.
  const item = async (codigo, descripcion, unidad, cantidad, costo, minimo) =>
    (
      await api.post(
        "/inventario/items",
        {
          tipo: "material",
          codigo: `${codigo}-${s}`,
          descripcion,
          unidad,
          cantidad_inicial: cantidad,
          costo_inicial: costo,
          stock_minimo: minimo,
          area: "ALMACEN 1 PISO",
          bloque: "BLOQUE A1",
          nivel: "NIVEL 1",
        },
        "Almacén: ítems"
      )
    ).principal;
  const tamiz = await item("MAT-TAMIZ", "Tamiz molecular 13X", "kg", 50, 40000, 20);
  const valvula = await item("MAT-VALV", "Válvula solenoide 1/2 pulgada", "und", 10, 350000, 2);
  const mover = (it, datos, paso) =>
    api.post(`/inventario/items/${it.id}/movimientos`, datos, paso);
  await mover(
    tamiz,
    {
      tipo: "entrada",
      cantidad: 200,
      costo_unitario: 45000,
      observaciones: `Recibido de ${oc1.numero_oc}`,
    },
    "Almacén: entradas"
  );
  await mover(
    valvula,
    {
      tipo: "entrada",
      cantidad: 4,
      costo_unitario: 380000,
      observaciones: `Recibido de ${oc1.numero_oc}`,
    },
    "Almacén: entradas"
  );
  for (const [it, cantidad] of [
    [tamiz, 200],
    [valvula, 4],
  ]) {
    await mover(it, { tipo: "salida", cantidad, proyecto_id: proyecto.id }, "Almacén: salidas");
  }
  codigos.almacen = {
    items: [tamiz.codigo, valvula.codigo],
    consumido: (await api.get(`/proyectos/${proyecto.id}`)).datos.proyecto.consumido_almacen,
  };

  await fase("produccion");
  await fase("calidad_fat");
  await fase("logistica");

  // 5. Segundo equipo (sin expediente, D6.b) y acta de entrega con un serial mal digitado (D10.a)
  await api.post(
    "/equipos",
    {
      numero_serie: SERIAL_ANALIZADOR,
      cliente_id: cliente.id,
      proyecto_id: proyecto.id,
      descripcion: "Analizador de oxígeno",
      marca: "SPEAL",
      modelo: "ANZ-1",
    },
    "Equipo adicional"
  );
  const acta = (
    await api.post(
      "/actas-entrega-equipos",
      {
        proyecto_id: proyecto.id,
        cliente_id: cliente.id,
        numero_contrato_oc: `OC-CLIENTE-${s}`,
        objeto: "Entrega de planta PSA y analizador",
        lugar_entrega: "Sede ficticia",
        receptor_nombre: "Receptor Ficticio",
        receptor_identificacion: "1000000000",
        receptor_cargo: "Jefe de mantenimiento",
        fecha_elaboracion: hoy(),
        items: [
          {
            descripcion_equipo: PRODUCTO,
            cantidad: 1,
            marca: "SPEAL",
            modelo: "PSA-30",
            numero_serie: SERIAL_PLANTA,
            cumple: "si",
          },
          {
            descripcion_equipo: "Analizador de oxígeno",
            cantidad: 1,
            marca: "SPEAL",
            modelo: "ANZ-1",
            numero_serie: SERIAL_ANALIZADOR.replace(/-02$/, "-O2"),
            cumple: "si",
          },
        ],
      },
      "Acta de entrega"
    )
  ).principal;
  codigos.actaEntrega = acta.numero_acta;
  await fase("instalacion");

  // 6. Evidencia de la Instalación (PDF), servicio con falla en campo y cierre
  const { actividades } = (await api.get(`/proyectos/${proyecto.id}/actividades`)).datos;
  if (evidencia) {
    const instalacion = actividades.find((a) => a.fase === "instalacion");
    const formulario = new FormData();
    formulario.append("tabla", "proyecto_actividades");
    formulario.append("registro_id", String(instalacion.id));
    formulario.append(
      "archivo",
      new Blob([fs.readFileSync(evidencia)], { type: "application/pdf" }),
      "evidencia-instalacion.pdf"
    );
    const subido = (await api.subir("/archivos-adjuntos", formulario, "Evidencia (PDF)")).principal;
    codigos.evidencia = subido.drive_enlace;
  }
  await fase("sat");
  const reporte = (
    await api.post(
      "/reportes-servicio-tecnico",
      {
        equipo_numero_serie: SERIAL_PLANTA,
        cliente_id: cliente.id,
        proyecto_id: proyecto.id,
        tipo_servicio: "garantia",
        en_garantia: true,
        tecnico_responsable_id: yo,
        motivo: "Baja pureza de oxígeno",
        hallazgos: "La válvula solenoide V-3 no conmuta; pureza medida 88 %",
        recomendaciones: "Cambiar la válvula y revisar el diseño del manifold",
        fecha_servicio: hoy(),
      },
      "Reporte de servicio"
    )
  ).principal;
  codigos.reporte = reporte.numero_reporte;
  const cierre = (
    await api.post(
      "/actas-cierre-satisfaccion",
      {
        proyecto_id: proyecto.id,
        cliente_id: cliente.id,
        acta_entrega_id: acta.id,
        tipo_entrega: "venta",
        tipo_documento_referencia: "orden_compra",
        numero_documento_referencia: `OC-CLIENTE-${s}`,
        objeto: "Cierre del proyecto de la planta PSA",
        receptor_cliente_nombre: "Receptor Ficticio",
        receptor_cliente_cargo: "Jefe de mantenimiento",
        fecha_elaboracion: hoy(),
        items: [{ elemento: PRODUCTO, cantidad: 1, cumple: "si" }],
      },
      "Acta de cierre"
    )
  ).principal;
  codigos.actaCierre = cierre.numero_acta;
  // Seguimiento exige el acta de cierre (src/dominio/requisitosDeFase.js).
  await fase("seguimiento");

  // 7. Las actividades ligadas a un documento se marcan solas (Fase 1): solo se cuentan.
  const vigentes = (await api.get(`/proyectos/${proyecto.id}/actividades`)).datos.actividades;
  const ligadas = vigentes.filter((a) => actividadConDocumento(a));
  codigos.actividadesSolas = {
    ligadas: ligadas.length,
    completadas: ligadas.filter((a) => a.estado === "completada").length,
  };

  codigos.seriales = [SERIAL_PLANTA, SERIAL_ANALIZADOR];
  return { codigos, producto: PRODUCTO, seriales: [SERIAL_PLANTA, SERIAL_ANALIZADOR] };
}

// Desconexiones provocadas a propósito: [indicador, de qué código]
const ESPERADAS = [
  ["D1.a", (c) => c.cotizaciones[1]],
  ["D4.a", (c) => c.ordenes[1]],
  ["D4.c", (c) => c.requisiciones[0]],
  ["D5.a", (c) => c.proyecto],
  ["D6.b", (c) => c.seriales[1]],
  ["D10.a", (c) => c.actaEntrega],
];

// Veces que se escribe (o se elige) el mismo dato a lo largo del proyecto.
function datosRepetidos(cuerpos, { producto, seriales }) {
  const reglas = [
    ["Nombre del producto", (k, v) => typeof v === "string" && v.includes(producto)],
    ["Serial de la planta", (k, v) => v === seriales[0]],
    ["Serial del analizador", (k, v) => typeof v === "string" && /SN-EVAL-.*-(02|O2)$/.test(v)],
    [
      "Materiales de la BOM",
      (k, v) =>
        ["descripcion", "salida"].includes(k) && /tamiz|v[aá]lvula|compresor|tablero/i.test(v),
    ],
    [
      "Cantidades de compra",
      (k, v, paso) => k === "cantidad" && /Requisiciones|Órdenes de compra/.test(paso),
    ],
    ["Cliente (se elige)", (k) => k === "cliente_id"],
    ["Proyecto (se elige)", (k) => k === "proyecto_id"],
  ];
  return reglas.map(([dato, coincide]) => {
    const donde = [];
    cuerpos.forEach(({ paso, cuerpo }) => {
      const recorrer = (valor, clave) => {
        if (Array.isArray(valor)) valor.forEach((v) => recorrer(v, clave));
        else if (valor && typeof valor === "object")
          Object.entries(valor).forEach(([k, v]) => recorrer(v, k));
        else if (coincide(clave, valor, paso)) donde.push(paso);
      };
      recorrer(cuerpo);
    });
    return { dato, veces: donde.length, donde: [...new Set(donde)] };
  });
}

async function principal() {
  const evidencia = argumento("--evidencia");
  if (evidencia && !fs.existsSync(evidencia)) throw new Error(`No existe ${evidencia}`);
  entorno.configurarEntorno();
  await entorno.prepararBase();
  const servidor = await entorno.iniciarServidor();
  const s = crypto.randomBytes(4).toString("hex");
  const inicio = performance.now();
  let resultado;
  let api;
  try {
    api = await entorno.crearClienteApi(servidor.base);
    // Guarda los cuerpos enviados para contar datos repetidos.
    const cuerpos = [];
    for (const m of ["post", "put", "patch"]) {
      const original = api[m];
      api[m] = (ruta, cuerpo, paso) => {
        cuerpos.push({ paso, cuerpo });
        return original(ruta, cuerpo, paso);
      };
    }
    resultado = await recorrer(api, s, evidencia);
    resultado.repetidos = datosRepetidos(cuerpos, resultado);
  } finally {
    await servidor.cerrar();
  }
  const duracion = performance.now() - inicio;

  // Auditor sobre erp_eval: solo lo de este escenario
  const { conectar } = require("./desconexiones/lectura");
  const { auditar } = require("./auditar-desconexiones");
  const conexion = await conectar("local");
  let medicion;
  try {
    medicion = await auditar(conexion.leer);
  } finally {
    await conexion.cerrar();
  }
  const c = resultado.codigos;
  const propios = [
    c.proyecto,
    ...c.cotizaciones,
    c.expediente,
    ...c.requisiciones,
    ...c.ordenes,
    c.actaEntrega,
    c.actaCierre,
    c.reporte,
    ...c.seriales,
  ];
  const indicadores = medicion.desconexiones.flatMap((d) => d.indicadores);
  const esperadas = ESPERADAS.map(([id, codigo]) => ({
    id,
    codigo: codigo(c),
    encontrada: indicadores.find((i) => i.id === id).casos.includes(codigo(c)),
  }));
  const otras = indicadores
    .filter((i) => !i.estructural)
    .map((i) => ({
      id: i.id,
      texto: i.texto,
      casos: i.casos.filter((x) => propios.some((p) => String(x).startsWith(p))),
    }))
    .filter((i) => i.casos.length && !esperadas.some((e) => e.id === i.id));

  const pasos = api.pasos;
  const porPaso = Object.values(
    pasos.reduce((acc, p) => {
      const clave = p.paso.startsWith("Fase:") ? "Cambios de fase" : p.paso;
      acc[clave] = acc[clave] || { paso: clave, peticiones: 0, digitados: 0, elegidos: 0 };
      acc[clave].peticiones += 1;
      acc[clave].digitados += p.digitados;
      acc[clave].elegidos += p.elegidos;
      return acc;
    }, {})
  );
  const informe = {
    medido_en: new Date().toISOString(),
    base: process.env.DB_NAME,
    codigos: c,
    totales: {
      peticiones: pasos.length,
      digitados: pasos.reduce((n, p) => n + p.digitados, 0),
      elegidos: pasos.reduce((n, p) => n + p.elegidos, 0),
      duracion_ms: Math.round(duracion),
      ms_por_peticion: Math.round(pasos.reduce((n, p) => n + p.ms, 0) / pasos.length),
    },
    por_paso: porPaso,
    datos_repetidos: resultado.repetidos,
    no_soportado: NO_SOPORTADO,
    esperadas,
    otras_desconexiones: otras,
  };

  console.log(`\nEscenario de evaluación — proyecto ${c.proyecto} en ${process.env.DB_NAME}\n`);
  porPaso.forEach((p) =>
    console.log(
      `  ${p.paso.padEnd(34)} ${String(p.peticiones).padStart(3)} pet. · ${String(p.digitados).padStart(3)} digitados · ${p.elegidos} elegidos`
    )
  );
  const t = informe.totales;
  console.log(
    `  ${"TOTAL".padEnd(34)} ${String(t.peticiones).padStart(3)} pet. · ${String(t.digitados).padStart(3)} digitados · ${t.elegidos} elegidos · ${t.duracion_ms} ms`
  );
  console.log("\nMismo dato escrito o elegido varias veces:");
  informe.datos_repetidos.forEach((d) =>
    console.log(
      `  ${d.dato.padEnd(24)} ${String(d.veces).padStart(2)} veces  (${d.donde.join(", ")})`
    )
  );
  console.log("\nNo se puede registrar hoy:");
  NO_SOPORTADO.forEach((n) => console.log(`  - ${n}`));
  console.log("\nDesconexiones provocadas a propósito:");
  esperadas.forEach((e) =>
    console.log(`  ${e.encontrada ? "✓" : "✗"} ${e.id.padEnd(6)} ${e.codigo}`)
  );
  console.log("\nOtras desconexiones del proyecto:");
  if (!otras.length) console.log("  (ninguna)");
  otras.forEach((o) => console.log(`  ${o.id.padEnd(6)} ${o.texto}: ${o.casos.join(", ")}`));
  const solas = c.actividadesSolas;
  console.log(
    `\nActividades ligadas a un documento marcadas solas: ${solas.completadas} de ${solas.ligadas}`
  );
  console.log(
    `Consumido de almacén del proyecto (${c.almacen.items.join(", ")}): $${Number(c.almacen.consumido).toLocaleString("es-CO")}`
  );
  if (c.evidencia) console.log(`\nEvidencia en el Drive local: ${c.evidencia}`);

  fs.mkdirSync(entorno.CARPETA, { recursive: true });
  const archivo = path.join(
    entorno.CARPETA,
    `escenario-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`
  );
  fs.writeFileSync(archivo, JSON.stringify(informe, null, 2));
  console.log(`\nGuardado en ${path.relative(process.cwd(), archivo)}`);
  if (esperadas.some((e) => !e.encontrada)) process.exitCode = 1;
}

if (require.main === module) {
  principal().catch((error) => {
    console.error(`El escenario falló: ${error.message}`);
    process.exit(1);
  });
}

// La carga de volumen repite el mismo recorrido.
module.exports = { recorrer };
