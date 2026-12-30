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
const { completarGestionRiesgos } = require("./evaluacion/gestionRiesgos");
const { completarPlanificacionYModulo } = require("./evaluacion/controlDiseno");
const { crearCambioAprobado } = require("./evaluacion/impactoCambio");
const { actividadConDocumento } = require("../src/dominio/requisitosDeFase");

// Lo que hoy no se puede registrar en el ERP (se anota, no se inventa un atajo).
// Desde la Fase 4 todo el recorrido se registra en el ERP: la cotización adicional se liga al
// proyecto, el acta elige los equipos del registro y la falla en campo llega al expediente.
const NO_SOPORTADO = [];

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
  // El expediente es del modelo y no se repite (Fase 3a): uno por corrida en erp_eval.
  const MODELO = `PSA-30-${s}`;

  // 1. Cliente y cotizaciones
  const cliente = (
    await api.post(
      "/clientes",
      {
        nombre_razon_social: `Clínica Ficticia ${s} S.A.S.`,
        tipo_identificacion: "NIT",
        numero_identificacion: `900${parseInt(s, 16)}`,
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

  async function cotizacionAceptada(items, paso, extra = {}) {
    const cot = (
      await api.post(
        "/cotizaciones",
        { cliente_id: cliente.id, asesor_comercial_id: yo, fecha_validez: hoy(), items, ...extra },
        paso
      )
    ).principal;
    for (const estado of ["revision", "aprobacion", "enviada", "aceptada"]) {
      await api.patch(`/cotizaciones/${cot.id}/estado`, { estado }, paso);
    }
    return cot;
  }
  // Fase 7d: cada ítem con su costo estimado (margen) y los requisitos del cliente.
  const principal = await cotizacionAceptada(
    [
      {
        descripcion: PRODUCTO,
        cantidad: 1,
        valor_unitario: 150000000,
        costo_unitario: 105000000,
      },
      {
        descripcion: "Instalación y puesta en marcha",
        cantidad: 1,
        valor_unitario: 12000000,
        costo_unitario: 7000000,
      },
    ],
    "Cotización principal",
    {
      requisitos: [
        { tipo: "tecnico", descripcion: "Caudal de oxígeno" },
        { tipo: "tecnico", descripcion: "Pureza de oxígeno" },
        { tipo: "tecnico", descripcion: "Presión de salida" },
        { tipo: "comercial", descripcion: "Anticipo del 50 % y saldo contra entrega" },
        { tipo: "contractual", descripcion: "Garantía de 24 meses" },
      ],
    }
  );

  // 2. Proyecto ligado a la principal; el presupuesto sale de la cotización (Fase 4)
  const proyecto = (
    await api.post(
      "/proyectos",
      {
        cliente_id: cliente.id,
        responsable_id: yo,
        nombre_proyecto: `Planta de oxígeno ${s}`,
        linea_negocio: "Gases medicinales",
        cotizacion_id: principal.id,
      },
      "Proyecto"
    )
  ).principal;
  codigos.proyecto = proyecto.codigo_pry;
  // La cotización adicional se crea desde el proyecto y, aceptada, suma al presupuesto.
  const adicional = await cotizacionAceptada(
    [
      {
        descripcion: "Kit de repuestos para 2 años",
        cantidad: 1,
        valor_unitario: 8000000,
        costo_unitario: 5000000,
      },
    ],
    "Cotización adicional",
    { proyecto_id: proyecto.id }
  );
  codigos.cotizaciones = [principal.numero_cotizacion, adicional.numero_cotizacion];
  codigos.presupuesto = (await api.get(`/proyectos/${proyecto.id}/cotizaciones`)).datos.presupuesto;
  const fase = (estado) =>
    api.patch(`/proyectos/${proyecto.id}/estado`, { estado }, `Fase: ${estado}`);
  await fase("planeacion");
  await fase("diseno");

  // 3. Expediente del modelo, completo y liberado. El proyecto lo lleva con 1 equipo; el
  // serial se registra en "Equipos a fabricar" cuando se fabrica (Fase 3a).
  const expediente = (
    await api.post(
      "/expedientes-diseno",
      {
        proyecto_id: proyecto.id,
        producto_nombre: PRODUCTO,
        modelo: MODELO,
        codigo_diseno: `SP-PSA-${s}`, // Fase 7b: código · modelo · Rev. N
        capacidad_nominal: "30 Nm3/h",
        tecnologia: "SP",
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
  // Fase 7d (Calidad 3.1): los técnicos que el cliente pidió en la cotización se cargan con
  // "Cargar los de la cotización" y se completan con su valor y criterio.
  await api.post(`${exp}/requisitos-cotizacion`, {}, "Expediente: requisitos del cliente");
  const { requisitos: cargados } = (await api.get(`${exp}/requisitos-entrada`)).datos;
  const requisitoIds = [];
  for (const [requisito, valor] of requisitos) {
    const registrado = cargados.find((r) => r.requisito === requisito);
    await api.put(
      `${exp}/requisitos-entrada/${registrado.id}`,
      {
        valor,
        criterio_aceptacion: `≥ ${valor}`,
        evidencia: "Ficha técnica",
        cumple: "si",
      },
      "Expediente: requisitos"
    );
    requisitoIds.push(registrado.id);
  }
  // Los ítems se escriben una vez, en el inventario; dos ya tienen existencias (Fase 2a).
  const item = async (codigo, descripcion, unidad, extra = {}) =>
    (
      await api.post(
        "/inventario/items",
        {
          tipo: "material",
          codigo: `${codigo}-${s}`,
          descripcion,
          unidad,
          area: "ALMACEN 1 PISO",
          bloque: "BLOQUE A1",
          nivel: "NIVEL 1",
          ...extra,
        },
        "Almacén: ítems"
      )
    ).principal;
  const tamiz = await item("MAT-TAMIZ", "Tamiz molecular 13X", "kg", {
    cantidad_inicial: 50,
    costo_inicial: 40000,
    stock_minimo: 20,
  });
  const valvula = await item("MAT-VALV", "Válvula solenoide 1/2 pulgada", "und", {
    cantidad_inicial: 10,
    costo_inicial: 350000,
    stock_minimo: 2,
  });

  // La BOM del expediente (Fase 2c): ítems del inventario y materiales nuevos (sin código: lo
  // toman cuando Compras los compra). La requisición se llena desde ella.
  const bom = {};
  for (const [clave, linea] of [
    ["tamiz", { inventario_item_id: tamiz.id, cantidad: 200, observaciones: "Columnas A y B" }],
    ["valvula", { inventario_item_id: valvula.id, cantidad: 4, observaciones: "Manifold" }],
    ["compresor", { descripcion: "Compresor de tornillo 7.5 kW", unidad: "und", cantidad: 1 }],
    ["manometro", { descripcion: "Manómetro de glicerina", unidad: "und", cantidad: 2 }],
    ["tablero", { descripcion: "Tablero eléctrico de control", unidad: "und", cantidad: 2 }],
  ]) {
    bom[clave] = (await api.post(`${exp}/bom`, linea, "Expediente: BOM")).principal;
  }
  await api.post(
    `${exp}/salidas-diseno`,
    {
      salida: "Planos y lista de materiales (BOM del expediente)",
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
      etapa_revisada: "salidas",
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
      verificacion_control: "Prueba de disparo de la válvula",
      aceptable: "si",
      responsable_id: yo,
    },
    "Expediente: riesgos"
  );
  // Plan FO-ID-009 aprobado y lista FO-ID-010 "aprobada" (Fase 6a).
  await completarGestionRiesgos(api, exp, yo, hoy());
  // Planificación y módulo lógico (Fase 6d).
  await completarPlanificacionYModulo(api, exp, yo, hoy());
  // La verificación se liga al requisito por su id (Fase 3b), no por el nombre.
  for (const requisitoId of requisitoIds) {
    await api.post(
      `${exp}/verificaciones`,
      {
        requisito_id: requisitoId,
        metodo: "Medición",
        criterio: "Según requisito",
        resultado: "Conforme",
        evidencia: "Protocolo de prueba",
        responsable_id: yo, // Fase 6d
        fecha: hoy(),
      },
      "Expediente: verificaciones"
    );
  }
  const validacion = (
    await api.post(
      `${exp}/validaciones`,
      {
        aspecto_validado: "Operación continua 24 h",
        metodo: "Prueba FAT",
        condicion_prueba: "Carga nominal",
        criterio_aceptacion: "Sin fallas críticas en 24 h", // Fase 6d
        resultado: "Conforme",
        evidencia: "Protocolo FAT",
        responsable_id: yo,
        fecha: hoy(),
      },
      "Expediente: validación"
    )
  ).principal;
  // Área y método de la lista (Fase 3b); quien recibe lo confirma.
  const transferencia = (
    await api.post(
      `${exp}/transferencias`,
      {
        elemento_transferido: "Planos y BOM rev A",
        area: "produccion",
        metodo: "entrega_controlada",
        responsable_id: yo,
        fecha: hoy(),
        cumple: "si",
      },
      "Expediente: transferencia"
    )
  ).principal;
  await api.post(
    `${exp}/transferencias/${transferencia.id}/recibido`,
    undefined,
    "Expediente: recibido"
  );
  // Aprobar con restricciones exige escribirlas (Fase 3b): se intenta antes de liberar.
  const sinRestricciones = await api.intentar("PATCH", `${exp}/estado`, {
    estado: "aprobado_con_restricciones",
  });
  // Fase 7b: con un incumplimiento crítico (aquí, la validación no conforme) no se libera, ni
  // con restricciones. La validación se cambia y se devuelve sin contarlo como pasos: no es
  // trabajo del usuario.
  await api.intentar("PUT", `${exp}/validaciones/${validacion.id}`, { resultado: "no_conforme" });
  const conIncumplimiento = await api.intentar("PATCH", `${exp}/estado`, {
    estado: "aprobado_con_restricciones",
    restricciones_liberacion: "Solo para pruebas internas",
  });
  await api.intentar("PUT", `${exp}/validaciones/${validacion.id}`, { resultado: "Conforme" });
  await api.patch(`${exp}/estado`, { estado: "aprobado" }, "Expediente: liberar");
  // Un cambio aprobado antes de comprar sube el diseño a la versión 2 (Fase 3b): lo que se
  // pide y se fabrica después queda con la v2, sin nada en la versión anterior. Aprobarlo
  // exige su evaluación de impacto (Fase 6c).
  const cambio = await crearCambioAprobado(
    api,
    exp,
    {
      fecha: hoy(),
      descripcion: "Manómetro con escala 0-10 bar",
      motivo: "Revisión con el cliente",
    },
    { afecta: ["presion", "documentacion_cliente"], documentos: "Plano P&ID y manual de operación" }
  );
  const { cambios } = (await api.get(`${exp}/cambios-diseno`)).datos;
  const aprobado = cambios.find((c) => c.id === cambio.id);
  codigos.version = {
    del_cambio: cambio.version_nueva,
    con_version_anterior:
      aprobado.con_version_anterior.requisiciones.length +
      aprobado.con_version_anterior.equipos.length,
  };
  await fase("compras");

  // 4. Compras conectadas (Fase 2b): la requisición lleva el código del inventario, la OC se
  // liga línea a línea (hasta lo pedido), lo comprado entra al almacén con la recepción y el
  // costo llega al proyecto con la entrega (salida al promedio ponderado).
  const proveedores = [];
  // El NIT sale del sufijo de la corrida (único) y del número del proveedor, no al azar.
  for (const [nombre, clasificacion, n] of [
    ["Proveedor Ficticio Neumática", "productos", 1],
    ["Proveedor Ficticio Compresores", "ambos", 2],
  ]) {
    proveedores.push(
      (
        await api.post(
          "/proveedores",
          {
            nit_cc: `800${parseInt(s, 16)}${n}`,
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
  // Las líneas salen de la BOM (código, descripción y unidad los pone ella).
  const req1 = await requisicion(1, "nacional", [
    { bom_item_id: bom.tamiz.id, cantidad: 200 },
    { bom_item_id: bom.valvula.id, cantidad: 4 },
    { bom_item_id: bom.compresor.id, cantidad: 1 },
    {
      descripcion: "Instalación neumática",
      cantidad: 1,
      unidad: "servicio",
      no_inventariable: true,
    },
    // A propósito: un material nuevo que aún no se compra queda sin código (D2.c).
    { bom_item_id: bom.manometro.id, cantidad: 2 },
    // A propósito: un consumible fuera de la BOM, con su motivo (D3.c).
    {
      descripcion: "Cinta de teflón 1/2 pulgada",
      cantidad: 10,
      unidad: "und",
      motivo_fuera_bom: "Consumible de montaje",
    },
  ]);
  const req2 = await requisicion(2, "importacion", [{ bom_item_id: bom.tablero.id, cantidad: 2 }]);
  codigos.requisiciones = [req1.numero_requisicion, req2.numero_requisicion];
  for (const r of [req1, req2]) {
    await api.patch(`/requisiciones/${r.id}/estado`, { estado: "en_cotizacion" }, "Requisiciones");
  }
  const linea = (documento, texto) => documento.items.find((l) => l.descripcion.startsWith(texto));

  // Materiales nuevos: Compras crea su código al comprarlos (sin cantidad: entran con la recepción).
  const compresor = await item("MAT-COMP", "Compresor de tornillo 7.5 kW", "und");
  const tablero = await item("MAT-TAB", "Tablero eléctrico de control", "und");

  const orden = async (req, proveedor, items) =>
    (
      await api.post(
        "/ordenes-compra",
        { requisicion_id: req.id, proveedor_id: proveedor.id, items },
        "Órdenes de compra"
      )
    ).principal;
  const oc1 = await orden(req1, proveedores[0], [
    {
      requisicion_item_id: linea(req1, "Tamiz").id,
      cantidad: 200,
      precio_unitario: 45000,
      iva_pct: 19,
    },
    {
      requisicion_item_id: linea(req1, "Válvula").id,
      cantidad: 4,
      precio_unitario: 380000,
      descuento_pct: 5,
      iva_pct: 19,
    },
  ]);
  // A propósito: la requisición queda con dos órdenes (D4.c). El compresor toma aquí su código;
  // el flete es un cargo adicional (sin requisición, no entra al almacén).
  const oc2 = await orden(req1, proveedores[1], [
    {
      requisicion_item_id: linea(req1, "Compresor").id,
      inventario_item_id: compresor.id,
      cantidad: 1,
      precio_unitario: 28000000,
      iva_pct: 19,
    },
    {
      requisicion_item_id: linea(req1, "Instalación").id,
      cantidad: 1,
      precio_unitario: 1500000,
      iva_pct: 19,
    },
    { no_inventariable: true, descripcion: "Flete a planta", cantidad: 1, precio_unitario: 350000 },
  ]);
  // Orden parcial (1 de 2 tableros) que sigue pendiente de aprobar: no cuenta en el costo.
  const oc3 = await orden(req2, proveedores[0], [
    {
      requisicion_item_id: req2.items[0].id,
      inventario_item_id: tablero.id,
      cantidad: 1,
      precio_unitario: 9500000,
      iva_pct: 19,
    },
  ]);
  codigos.ordenes = [oc1.numero_oc, oc2.numero_oc, oc3.numero_oc];
  const { lineas: lineasBom } = (await api.get(`${exp}/bom`)).datos;
  const compresorEnBom = lineasBom.find((l) => l.id === bom.compresor.id);
  codigos.bom = {
    lineas: lineasBom.length,
    por_pedir: lineasBom.filter((l) => l.por_pedir > 0).length,
    compresor_con_codigo: compresorEnBom.codigo === compresor.codigo,
  };

  // Lo que antes se podía y desde la 2b el ERP rechaza (no cuenta como paso).
  const prevenidas = [];
  const intento = async (que, antes, ruta, cuerpo, esperado, metodo = "POST") => {
    const { estado, error } = await api.intentar(metodo, ruta, cuerpo);
    prevenidas.push({ que, antes, esperado, estado, error, ok: estado === esperado });
  };
  // Fase 3b: verificaciones, transferencias y liberación con datos de la lista.
  await intento(
    "Verificación ligada al requisito por el nombre, sin elegirlo",
    "D7.a",
    `${exp}/verificaciones`,
    { requisito_verificado: "caudal de oxigeno", resultado: "Conforme" },
    400
  );
  await intento(
    "Transferencia a un área escrita a mano",
    "D9.b",
    `${exp}/transferencias`,
    { elemento_transferido: "Manual", area: "Producción ", responsable_id: yo },
    400
  );
  await intento(
    "Confirmar dos veces el recibido de una transferencia",
    "D9.c",
    `${exp}/transferencias/${transferencia.id}/recibido`,
    undefined,
    409
  );
  prevenidas.push({
    que: "Liberar con restricciones sin escribirlas",
    antes: "FO-ID-001",
    esperado: 400,
    ...sinRestricciones,
    ok: sinRestricciones.estado === 400,
  });
  prevenidas.push({
    que: "Liberar con restricciones con una validación no conforme",
    antes: "Calidad 4.7",
    esperado: 409,
    ...conIncumplimiento,
    ok: conIncumplimiento.estado === 409,
  });
  // Fase 6d: las filas del FO-ID-001 solo se cargan en una sección vacía.
  await intento(
    "Cargar las filas del FO-ID-001 en una sección que ya tiene registros",
    "FO-ID-001",
    `${exp}/plantilla/salidas`,
    undefined,
    409
  );
  // Fase 6c: aprobar un cambio exige su evaluación de impacto (no queda nada creado).
  await intento(
    "Cambio de diseño aprobado sin evaluación de impacto",
    "D17.a",
    `${exp}/cambios-diseno`,
    { descripcion: "Cambio sin evaluar", estado: "aprobado" },
    409
  );
  await intento(
    "OC con el ítem descrito distinto y sin enlace a la requisición",
    "D4.a",
    "/ordenes-compra",
    {
      requisicion_id: req1.id,
      proveedor_id: proveedores[1].id,
      items: [
        { descripcion: "Compresor de tornillo 7.5 kW", cantidad: 1, precio_unitario: 28000000 },
      ],
    },
    400
  );
  await intento(
    "OC que pasa lo pedido (10 kg más de tamiz)",
    "D4.c",
    "/ordenes-compra",
    {
      requisicion_id: req1.id,
      proveedor_id: proveedores[1].id,
      items: [
        { requisicion_item_id: linea(req1, "Tamiz").id, cantidad: 10, precio_unitario: 45000 },
      ],
    },
    409
  );
  await intento(
    "Recibir en almacén una OC sin aprobar",
    "D5.a",
    `/ordenes-compra/${oc3.id}/recepciones`,
    { items: [{ orden_compra_item_id: oc3.items[0].id, cantidad: 1 }] },
    409
  );
  // Desde la 2c: la requisición no pasa la BOM, la BOM liberada solo cambia con un cambio de
  // diseño aprobado y lo que está fuera de ella lleva motivo.
  const requisicionDePrueba = (n, items) => ({
    numero_requisicion: `REQ-E-${s}-X${n}`,
    proyecto_id: proyecto.id,
    procedencia: "nacional",
    items,
  });
  await intento(
    "Requisición que pasa la BOM (1 kg más de tamiz)",
    "D3.c",
    "/requisiciones",
    requisicionDePrueba(1, [{ bom_item_id: bom.tamiz.id, cantidad: 1 }]),
    409
  );
  await intento(
    "Cambiar la BOM del expediente liberado sin cambio de diseño",
    "D3.c",
    `${exp}/bom/${bom.tamiz.id}`,
    { inventario_item_id: tamiz.id, cantidad: 250 },
    409,
    "PUT"
  );
  await intento(
    "Material fuera de la BOM sin motivo",
    "D3.c",
    "/requisiciones",
    requisicionDePrueba(2, [{ descripcion: "Cinta aislante", cantidad: 5, unidad: "und" }]),
    400
  );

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

  // 4b. Almacén: recepción parcial y total (entra al neto sin IVA) y entrega al proyecto.
  const recibir = (oc, lineas, documento) =>
    api.post(
      `/ordenes-compra/${oc.id}/recepciones`,
      {
        documento_proveedor: documento,
        items: lineas.map(([l, cantidad]) => ({ orden_compra_item_id: l.id, cantidad })),
      },
      "Almacén: recepciones"
    );
  await recibir(
    oc1,
    [
      [linea(oc1, "Tamiz"), 120],
      [linea(oc1, "Válvula"), 4],
    ],
    `REM-${s}-1`
  );
  await recibir(oc1, [[linea(oc1, "Tamiz"), 80]], `REM-${s}-2`);
  await recibir(oc2, [[linea(oc2, "Compresor"), 1]], `FAC-${s}-1`);
  await api.post(
    `/requisiciones/${req1.id}/entregas`,
    {
      entregado_a: "Jefe de producción",
      items: [
        [linea(req1, "Tamiz"), 200],
        [linea(req1, "Válvula"), 4],
        [linea(req1, "Compresor"), 1],
      ].map(([l, cantidad]) => ({ requisicion_item_id: l.id, cantidad })),
    },
    "Almacén: entregas"
  );
  const ficha = (await api.get(`/proyectos/${proyecto.id}`)).datos.proyecto;
  codigos.almacen = {
    items: [tamiz.codigo, valvula.codigo, compresor.codigo],
    consumido: ficha.consumido_almacen,
  };
  codigos.costo = {
    comprometido: Number(ficha.comprometido),
    pagado: Number(ficha.pagado),
    consumido: Number(ficha.consumido_almacen),
    directas: Number(ficha.compras_directas),
    costo_real: Number(ficha.costo_real),
  };
  codigos.prevenidas = prevenidas;

  // 4c. Fase 7c (Calidad 5.2 y 5.6): una requisición de mantenimiento con su centro de costo y
  // un repuesto que requiere inspección: lo recibido queda en cuarentena hasta que Calidad
  // decide; lo aceptado entra al almacén y lo rechazado vuelve a quedar pendiente en la OC.
  const { centros } = (await api.get("/centros-costo?activos=1")).datos;
  const mto = centros.find((c) => c.codigo === "MTO");
  const deMantenimiento = (n, extra) => ({
    numero_requisicion: `REQ-E-${s}-${n}`,
    tipo: "mantenimiento",
    procedencia: "nacional",
    items: [{ descripcion: "Filtro de aire", cantidad: 1, unidad: "und" }],
    ...extra,
  });
  await intento(
    "Requisición de mantenimiento sin centro de costo",
    "Calidad 5.2",
    "/requisiciones",
    deMantenimiento("X3", {}),
    400
  );
  await intento(
    "Requisición de mantenimiento ligada a un proyecto",
    "Calidad 5.2",
    "/requisiciones",
    deMantenimiento("X4", { centro_costo_id: mto.id, proyecto_id: proyecto.id }),
    400
  );
  const filtro = await item("MAT-FILT", "Filtro coalescente para compresor", "und");
  await api.put(
    `/inventario/items/${filtro.id}`,
    { requiere_inspeccion: true },
    "Almacén: inspección al recibir"
  );
  const reqMto = (
    await api.post(
      "/requisiciones",
      {
        numero_requisicion: `REQ-E-${s}-M1`,
        tipo: "mantenimiento",
        centro_costo_id: mto.id,
        procedencia: "nacional",
        items: [{ inventario_item_id: filtro.id, cantidad: 4 }],
      },
      "Requisiciones"
    )
  ).principal;
  const ocMto = await orden(reqMto, proveedores[1], [
    {
      requisicion_item_id: reqMto.items[0].id,
      cantidad: 4,
      precio_unitario: 250000,
      iva_pct: 19,
    },
  ]);
  await api.patch(
    `/ordenes-compra/${ocMto.id}/estado`,
    { estado: "aprobada_pte_pago" },
    "Órdenes de compra: estados"
  );
  await recibir(ocMto, [[ocMto.items[0], 4]], `REM-${s}-M`);
  await intento(
    "Entregar lo que está en cuarentena",
    "Calidad 5.6",
    `/requisiciones/${reqMto.id}/entregas`,
    { items: [{ requisicion_item_id: reqMto.items[0].id, cantidad: 1 }] },
    409
  );
  const [enCuarentena] = (await api.get(`/inventario/cuarentena?item_id=${filtro.id}`)).datos
    .lineas;
  const decision = `/inventario/cuarentena/${enCuarentena.id}/decision`;
  await intento(
    "Aceptar más de lo recibido",
    "Calidad 5.6",
    decision,
    { cantidad_aceptada: 5, cantidad_rechazada: 0 },
    400
  );
  await intento(
    "Rechazar sin motivo",
    "Calidad 5.6",
    decision,
    { cantidad_aceptada: 3, cantidad_rechazada: 1 },
    400
  );
  await api.post(
    decision,
    { cantidad_aceptada: 3, cantidad_rechazada: 1, motivo_rechazo: "Empaque roto" },
    "Calidad: inspección"
  );
  await api.post(
    `/requisiciones/${reqMto.id}/entregas`,
    {
      entregado_a: "Técnico de mantenimiento",
      items: [{ requisicion_item_id: reqMto.items[0].id, cantidad: 3 }],
    },
    "Almacén: entregas"
  );
  const ocMtoDespues = (await api.get(`/ordenes-compra/${ocMto.id}`)).datos.orden;
  const { movimientos: kardexFiltro } = (
    await api.get(`/inventario/movimientos?item_id=${filtro.id}`)
  ).datos;
  const lineaMto = ocMtoDespues.items[0];
  codigos.calidad7c = {
    requisicion: reqMto.numero_requisicion,
    oc: ocMto.numero_oc,
    pendiente_oc: Number(lineaMto.cantidad) - Number(lineaMto.recibido),
    entradas: kardexFiltro.filter((m) => m.tipo === "entrada").length,
    centro_salida: kardexFiltro.find((m) => m.tipo === "salida")?.centro_costo_codigo || null,
    nivel: ocMtoDespues.aprobacion?.nivel?.cargo || null,
  };

  // 4d. Fase 7d (Calidad 2.5, 2.6, 3.1 y 7.2): sin el costo de cada ítem no hay margen ni
  // aprobación; los requisitos del cliente quedan en la ficha y en el expediente; la ficha
  // muestra la rentabilidad.
  const sinCosto = (
    await api.post(
      "/cotizaciones",
      {
        cliente_id: cliente.id,
        asesor_comercial_id: yo,
        fecha_validez: hoy(),
        items: [{ descripcion: "Visita de diagnóstico", cantidad: 1, valor_unitario: 900000 }],
      },
      "Cotización sin costo"
    )
  ).principal;
  await api.patch(
    `/cotizaciones/${sinCosto.id}/estado`,
    { estado: "revision" },
    "Cotización sin costo"
  );
  await intento(
    "Pasar a aprobación una cotización sin el costo de sus ítems",
    "Calidad 2.6",
    `/cotizaciones/${sinCosto.id}/estado`,
    { estado: "aprobacion" },
    409,
    "PATCH"
  );
  await intento(
    "Nivel de cotización desde $0 con límite de descuento",
    "Calidad 2.5",
    "/niveles-aprobacion",
    { documento: "cotizacion", monto_desde: 0, descuento_desde: 5, cargo: "Gerente General" },
    400
  );
  await intento(
    "Cargar los requisitos de la cotización en un expediente liberado",
    "Calidad 3.1",
    `${exp}/requisitos-cotizacion`,
    {},
    409
  );
  const fichaPrincipal = (await api.get(`/cotizaciones/${principal.id}`)).datos.cotizacion;
  const fichaProyecto = (await api.get(`/proyectos/${proyecto.id}`)).datos.proyecto;
  const deProyecto = (await api.get(`/proyectos/${proyecto.id}/cotizaciones`)).datos;
  codigos.calidad7d = {
    margen_principal: fichaPrincipal.aprobacion?.resumen?.margen ?? null,
    nivel_principal: fichaPrincipal.aprobacion?.nivel?.cargo || null,
    requisitos_proyecto: deProyecto.requisitos.length,
    requisitos_expediente: cargados.filter((r) => r.fuente === "cliente").length,
    rentabilidad: fichaProyecto.rentabilidad,
  };
  // Desde la 3a: un expediente por modelo, los equipos hasta la cantidad y la FAT de cada uno.
  await intento(
    "Otro expediente del mismo modelo (rediseñarlo)",
    "D6.a",
    "/expedientes-diseno",
    {
      proyecto_id: proyecto.id,
      producto_nombre: PRODUCTO,
      modelo: ` ${MODELO.toLowerCase()} `,
      responsable_diseno_id: yo,
    },
    409
  );

  await fase("produccion");
  // 4c. Equipos a fabricar: el equipo de la planta, con su serial.
  const { modelos } = (await api.get(`/proyectos/${proyecto.id}/modelos`)).datos;
  const lineaPlanta = modelos.find((m) => m.expediente_id === expediente.id);
  const equipoPlanta = (
    await api.post(
      `/proyectos/${proyecto.id}/modelos/${lineaPlanta.id}/equipos`,
      { numero_serie: SERIAL_PLANTA, fecha_fabricacion: hoy() },
      "Equipos a fabricar: equipo"
    )
  ).principal;
  await intento(
    "Registrar un equipo más de los que lleva el proyecto",
    "D6.c",
    `/proyectos/${proyecto.id}/modelos/${lineaPlanta.id}/equipos`,
    { numero_serie: `${SERIAL_PLANTA}-X` },
    409
  );

  // 4e. Fase 8a (Calidad 4: asignación de personal y tiempos de mano de obra). Producción (aquí,
  // el admin) crea dos operarios y les asigna tareas de la etapa con instrucciones, tiempo
  // estimado y el equipo; el primero trabaja desde el celular (iniciar, foto, pausar, novedad y
  // finalizar) y Producción responde la novedad. El segundo deja su tarea pendiente.
  const operarios = [];
  for (const [n, cargo] of [
    [1, "Operario de Planta"],
    [2, "Técnico Mantenimiento y Ensamble"],
  ]) {
    operarios.push(
      (
        await api.post(
          "/produccion/operarios",
          {
            nombre: `Operario Ficticio ${n} ${s}`,
            correo: `operario${n}-${s}@speal.local`,
            cedula: `7${parseInt(s, 16)}${n}`,
            cargo,
          },
          "Operario"
        )
      ).principal
    );
  }
  const porAsignar = (await api.get(`/proyectos/${proyecto.id}/actividades`)).datos.actividades
    .filter(
      (a) =>
        a.fase === "produccion" &&
        a.estado === "pendiente" &&
        !a.es_critica &&
        !actividadConDocumento(a)
    )
    .slice(0, 2);
  for (const [i, tarea] of porAsignar.entries()) {
    await api.put(
      `/proyectos/${proyecto.id}/actividades/${tarea.id}`,
      {
        responsable_id: operarios[i].id,
        instrucciones: `${tarea.descripcion}: según la lista de materiales y los planos del expediente.`,
        tiempo_estimado_min: i === 0 ? 240 : 120,
        equipo_id: equipoPlanta.id,
      },
      "Asignar tarea al operario"
    );
  }
  const [tareaA, tareaB] = porAsignar;
  const operarioA = await api.como(operarios[0]);
  const operarioB = await api.como(operarios[1]);
  const rutaA = `/produccion/mis-tareas/${tareaA.id}`;
  const idInicio = crypto.randomUUID();
  await operarioA.post(`${rutaA}/iniciar`, { id_cliente: idInicio }, "Operario: iniciar");
  // Sin señal el celular puede reenviar el mismo registro: cuenta uno (no es un paso).
  await operarioA.intentar("POST", `${rutaA}/iniciar`, { id_cliente: idInicio });
  const foto = new FormData();
  foto.append(
    "archivo",
    new Blob([Buffer.from("foto-de-avance")], { type: "image/jpeg" }),
    "avance.jpg"
  );
  foto.append("id_cliente", crypto.randomUUID());
  await operarioA.subir(`${rutaA}/fotos`, foto, "Operario: foto");
  await operarioA.post(`${rutaA}/pausar`, { id_cliente: crypto.randomUUID() }, "Operario: pausar");
  const novedad = (
    await operarioA.post(
      `${rutaA}/novedades`,
      {
        id_cliente: crypto.randomUUID(),
        tipo: "falta_material",
        descripcion: 'Faltan 4 racores de 1/2" para el manifold',
        detiene: false,
      },
      "Operario: novedad"
    )
  ).principal;
  await operarioA.post(
    `${rutaA}/finalizar`,
    { id_cliente: crypto.randomUUID() },
    "Operario: finalizar"
  );
  await api.post(
    `/produccion/novedades/${novedad.id}/respuesta`,
    { respuesta: "Los racores llegan mañana con la OC del proyecto." },
    "Responder novedad"
  );
  const consulta = await operarioB.intentar("GET", "/clientes");
  prevenidas.push({
    que: "Un operario consulta los clientes",
    antes: "Fase 8a",
    esperado: 403,
    ...consulta,
    ok: consulta.estado === 403,
  });
  const sinEvidencia = await operarioB.intentar(
    "POST",
    `/produccion/mis-tareas/${tareaB.id}/finalizar`,
    {}
  );
  prevenidas.push({
    que: "Finalizar una tarea de producción sin foto ni evidencia",
    antes: "Calidad 4",
    esperado: 409,
    ...sinEvidencia,
    ok: sinEvidencia.estado === 409,
  });
  const terminada = (await operarioA.get(rutaA)).datos.tarea;
  const { operarios: enTablero } = (await api.get("/produccion/tablero")).datos;
  const filaB = enTablero.find((o) => o.id === operarios[1].id);
  codigos.produccion8a = {
    operarios: operarios.length,
    estado_a: terminada.estado_operario,
    periodos_a: terminada.periodos.length,
    fotos_a: terminada.fotos.length,
    novedad_atendida: Boolean(terminada.novedades[0]?.atendida_en),
    pendientes_b: filaB ? filaB.pendientes : null,
  };

  // 4f. Fase 8a-3: el segundo operario reporta un atraso (Producción lo aplaza a la fecha que
  // propone) y avisa que mañana no estará (Producción lo aprueba); el primero pide corregir su
  // tiempo (10 minutos antes) y Producción lo aprueba.
  const masDias = (iso, dias) => {
    const d = new Date(`${iso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + dias);
    return d.toISOString().slice(0, 10);
  };
  const rutaB = `/produccion/mis-tareas/${tareaB.id}`;
  const tareaDeB = (await operarioB.get(rutaB)).datos.tarea;
  const finB = tareaDeB.fecha_fin ? String(tareaDeB.fecha_fin).slice(0, 10) : null;
  const propuesta =
    finB && masDias(finB, 1) > masDias(hoy(), 10) ? masDias(finB, 1) : masDias(hoy(), 10);
  const corto = await operarioB.intentar("POST", `${rutaB}/atrasos`, {
    causa: "proveedor",
    fecha_fin_propuesta: propuesta,
    justificacion: "Sin material",
  });
  prevenidas.push({
    que: "Reportar un atraso sin justificarlo (menos de 20 caracteres)",
    antes: "Fase 8a-3",
    esperado: 400,
    ...corto,
    ok: corto.estado === 400,
  });
  const atrasoB = (
    await operarioB.post(
      `${rutaB}/atrasos`,
      {
        id_cliente: crypto.randomUUID(),
        causa: "proveedor",
        fecha_fin_propuesta: propuesta,
        justificacion: "El proveedor no ha entregado las válvulas del manifold.",
      },
      "Operario: reportar atraso"
    )
  ).principal;
  await api.post(
    `/produccion/atrasos/${atrasoB.id}/decision`,
    { accion: "aplazar", fecha_fin: propuesta },
    "Decidir atraso (aplazar)"
  );
  await intento(
    "Decidir dos veces el mismo atraso",
    "Fase 8a-3",
    `/produccion/atrasos/${atrasoB.id}/decision`,
    { accion: "rechazar", respuesta: "Ya se decidió" },
    409
  );
  const manana = masDias(hoy(), 1);
  const ausenciaB = (
    await operarioB.post(
      "/produccion/mis-ausencias",
      {
        id_cliente: crypto.randomUUID(),
        tipo: "cita_medica",
        desde: `${manana}T07:30:00-05:00`,
        hasta: `${manana}T17:30:00-05:00`,
        justificacion: "Cita de control con el especialista",
      },
      "Operario: no disponible"
    )
  ).principal;
  await api.post(
    `/produccion/ausencias/${ausenciaB.id}/decision`,
    { aprobar: true },
    "Aprobar ausencia"
  );
  const periodoA = terminada.periodos[0];
  const correccionA = (
    await operarioA.post(
      `${rutaA}/periodos/${periodoA.id}/correccion`,
      {
        id_cliente: crypto.randomUUID(),
        inicio: new Date(new Date(periodoA.inicio).getTime() - 10 * 60000).toISOString(),
        fin: new Date(periodoA.fin).toISOString(),
        justificacion: "Empecé 10 minutos antes y olvidé iniciar en el celular.",
      },
      "Operario: corregir tiempo"
    )
  ).principal;
  await api.post(
    `/produccion/correcciones/${correccionA.id}/decision`,
    { aprobar: true },
    "Aprobar corrección de tiempo"
  );
  const semanaB = (await operarioB.get("/produccion/mi-semana")).datos.semana.solicitudes;
  const tareaACorregida = (await operarioA.get(rutaA)).datos.tarea;
  codigos.produccion8a3 = {
    atraso: (semanaB.atrasos.find((x) => x.id === atrasoB.id) || {}).estado || null,
    fecha_fin_b: String((await operarioB.get(rutaB)).datos.tarea.fecha_fin || "").slice(0, 10),
    propuesta,
    ausencia: (semanaB.ausencias.find((x) => x.id === ausenciaB.id) || {}).estado || null,
    correccion:
      (tareaACorregida.periodos.find((x) => x.id === periodoA.id) || {}).correccion?.estado || null,
  };

  // 4g. Mensajes de difusión (2026-12-30): Gerencia avisa a los técnicos de mantenimiento; el
  // segundo operario lo ve y da "Entendido" (dos veces: cuenta una), no ve la constancia, y al
  // final el mensaje se retira con su motivo. La constancia queda.
  const difusion = (
    await api.post(
      "/difusiones",
      {
        titulo: `Uso obligatorio de guantes ${s}`,
        mensaje: "Desde hoy, guantes de nitrilo en toda la línea de ensamble.",
        destino: "cargos",
        cargos: ["Técnico Mantenimiento y Ensamble"],
      },
      "Enviar mensaje de difusión"
    )
  ).principal;
  const porVerB = (await operarioB.get("/difusiones/pendientes")).datos.difusiones;
  await operarioB.post(`/difusiones/${difusion.id}/entendido`, {}, "Operario: Entendido");
  const repetido = await operarioB.intentar("POST", `/difusiones/${difusion.id}/entendido`, {});
  const constanciaOperario = await operarioB.intentar("GET", `/difusiones/${difusion.id}`);
  prevenidas.push({
    que: "Un operario abre la constancia de un mensaje de difusión",
    antes: "Difusiones",
    esperado: 403,
    ...constanciaOperario,
    ok: constanciaOperario.estado === 403,
  });
  const sinMotivo = await api.intentar("POST", `/difusiones/${difusion.id}/retiro`, {});
  prevenidas.push({
    que: "Retirar un mensaje de difusión sin motivo",
    antes: "Difusiones",
    esperado: 400,
    ...sinMotivo,
    ok: sinMotivo.estado === 400,
  });
  await api.post(
    `/difusiones/${difusion.id}/retiro`,
    { motivo: "Prueba del escenario de evaluación." },
    "Retirar mensaje de difusión"
  );
  const constancia = (await api.get(`/difusiones/${difusion.id}`)).datos;
  codigos.difusiones = {
    le_llego: porVerB.some((d) => d.id === difusion.id),
    repetido: repetido.estado,
    entendido_b: Boolean(
      constancia.destinatarios.find((d) => d.usuario_id === operarios[1].id)?.entendido_en
    ),
    estado: constancia.difusion.estado,
  };
  await fase("calidad_fat");
  await intento(
    "Pasar a Logística sin la FAT del equipo",
    "D12",
    `/proyectos/${proyecto.id}/estado`,
    { estado: "logistica" },
    409,
    "PATCH"
  );
  // Fase 7b: la FAT se registra criterio por criterio con el protocolo del expediente y el
  // resultado lo calcula el ERP; elegirlo a mano ya no se puede.
  await intento(
    "Prueba FAT con el resultado elegido a mano, sin criterios",
    "Calidad 6.3",
    `/equipos/${equipoPlanta.id}/fat`,
    { fecha: hoy(), resultado: "conforme", responsable_id: yo },
    400
  );
  const protocolo = (await api.get(`/equipos/${equipoPlanta.id}/fat/protocolo`)).datos.criterios;
  const fat = (
    await api.post(
      `/equipos/${equipoPlanta.id}/fat`,
      {
        fecha: hoy(),
        responsable_id: yo,
        observaciones: "Operación continua 24 h a carga nominal: pureza 93 %",
        criterios: protocolo.map((c) => ({
          origen: c.origen,
          origen_id: c.origen_id,
          valor_medido: c.valor_esperado || "Sin fallas en 24 h",
          cumple: "si",
        })),
      },
      "Prueba FAT"
    )
  ).principal;
  codigos.fat = { criterios: protocolo.length, resultado: fat.resultado };
  await fase("logistica");

  // 5. Segundo equipo (sin expediente, D6.b) y acta de entrega con los equipos del registro
  const analizador = (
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
    )
  ).principal;
  const cabeceraActa = {
    proyecto_id: proyecto.id,
    cliente_id: cliente.id,
    numero_contrato_oc: `OC-CLIENTE-${s}`,
    objeto: "Entrega de planta PSA y analizador",
    lugar_entrega: "Sede ficticia",
    receptor_nombre: "Receptor Ficticio",
    receptor_identificacion: "1000000000",
    receptor_cargo: "Jefe de mantenimiento",
    fecha_elaboracion: hoy(),
  };
  // Fase 4: el serial mal digitado ya no pasa (antes era D10.a).
  await intento(
    "Acta de entrega con un serial mal digitado",
    "D10.a",
    "/actas-entrega-equipos",
    {
      ...cabeceraActa,
      items: [
        { numero_serie: SERIAL_ANALIZADOR.replace(/-02$/, "-O2"), cantidad: 1, cumple: "si" },
      ],
    },
    409
  );
  const acta = (
    await api.post(
      "/actas-entrega-equipos",
      {
        ...cabeceraActa,
        items: [
          { equipo_id: equipoPlanta.id, cantidad: 1, cumple: "si" },
          { equipo_id: analizador.id, cantidad: 1, cumple: "si" },
          {
            no_serializado: true,
            descripcion_equipo: "Kit de repuestos para 2 años",
            cantidad: 1,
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
  // Fase 7b: la falla se evalúa (causa y análisis); con causa "diseño" llega al expediente del
  // modelo como cambio propuesto (Fase 4).
  const evaluado = (
    await api.post(
      `/reportes-servicio-tecnico/${reporte.id}/evaluacion`,
      {
        causa_falla: "diseno",
        analisis_falla: "El manifold no deja espacio para el retorno de la válvula V-3",
      },
      "Evaluación de la falla"
    )
  ).principal;
  codigos.cambioFalla = evaluado.cambio_diseno;
  await intento(
    "Cambiar a fabricación la causa de una falla que ya es un cambio de diseño",
    "Calidad 6.5",
    `/reportes-servicio-tecnico/${reporte.id}/evaluacion`,
    { causa_falla: "fabricacion", analisis_falla: "Error de ensamble" },
    409
  );
  const cabeceraCierre = {
    proyecto_id: proyecto.id,
    cliente_id: cliente.id,
    tipo_entrega: "venta",
    tipo_documento_referencia: "orden_compra",
    numero_documento_referencia: `OC-CLIENTE-${s}`,
    objeto: "Cierre del proyecto de la planta PSA",
    receptor_cliente_nombre: "Receptor Ficticio",
    receptor_cliente_cargo: "Jefe de mantenimiento",
    fecha_elaboracion: hoy(),
    items: [{ elemento: PRODUCTO, cantidad: 1, cumple: "si" }],
  };
  await intento(
    "Acta de cierre sin acta de entrega",
    "D10.c",
    "/actas-cierre-satisfaccion",
    cabeceraCierre,
    400
  );
  const cierre = (
    await api.post(
      "/actas-cierre-satisfaccion",
      { ...cabeceraCierre, acta_entrega_id: acta.id },
      "Acta de cierre"
    )
  ).principal;
  codigos.actaCierre = cierre.numero_acta;
  // Seguimiento exige el acta de cierre (src/dominio/requisitosDeFase.js).
  await fase("seguimiento");

  // 7. Las actividades ligadas a un documento se marcan solas (Fase 1): solo se cuentan.
  const vigentes = (await api.get(`/proyectos/${proyecto.id}/actividades`)).datos.actividades;
  // Fase 7a: una actividad crítica no se finaliza sin evidencia (no queda nada cambiado).
  const critica = vigentes.find((a) => a.es_critica && a.estado !== "completada");
  if (critica) {
    await intento(
      "Actividad crítica finalizada sin evidencia",
      "Calidad 3.4",
      `/proyectos/${proyecto.id}/actividades/${critica.id}`,
      { estado: "completada" },
      409,
      "PUT"
    );
  }
  codigos.actividadesCriticas = vigentes.filter((a) => a.es_critica).length;
  const ligadas = vigentes.filter((a) => actividadConDocumento(a));
  codigos.actividadesSolas = {
    ligadas: ligadas.length,
    completadas: ligadas.filter((a) => a.estado === "completada").length,
  };

  // 8. Un segundo proyecto del mismo modelo, sin rediseñarlo (Fase 3a): solo dice el modelo y
  // cuántos equipos. Se compara lo que se digita con el expediente completo del primero.
  const segundo = (
    await api.post(
      "/proyectos",
      {
        cliente_id: cliente.id,
        responsable_id: yo,
        nombre_proyecto: `Segunda planta de oxígeno ${s}`,
        linea_negocio: "Gases medicinales",
      },
      "Segundo proyecto"
    )
  ).principal;
  await api.post(
    `/proyectos/${segundo.id}/modelos`,
    { expediente_id: expediente.id, cantidad: 2 },
    "Segundo proyecto: modelo"
  );
  const digitadosEn = (prefijo) =>
    api.pasos.filter((p) => p.paso.startsWith(prefijo)).reduce((n, p) => n + p.digitados, 0);
  codigos.proyecto2 = segundo.codigo_pry;
  codigos.reutilizacion = {
    proyecto: segundo.codigo_pry,
    digitados_expediente: digitadosEn("Expediente"),
    digitados_modelo: digitadosEn("Segundo proyecto: modelo"),
  };

  codigos.seriales = [SERIAL_PLANTA, SERIAL_ANALIZADOR];
  return { codigos, producto: PRODUCTO, seriales: [SERIAL_PLANTA, SERIAL_ANALIZADOR] };
}

// Desconexiones provocadas a propósito: [indicador, de qué código]. Desde la 2b, D4.a (OC sin
// enlace) y D5.a (costo con OC sin aprobar) ya no se pueden provocar: el escenario comprueba que
// el ERP las rechaza (codigos.prevenidas).
// Desde la Fase 4, D1.a (cotización adicional suelta) y D10.a (serial mal digitado) tampoco.
const ESPERADAS = [
  ["D2.c", (c) => c.requisiciones[0]],
  ["D3.c", (c) => c.requisiciones[0]],
  ["D4.c", (c) => c.requisiciones[0]],
  ["D6.b", (c) => c.seriales[1]],
];

const pesos = (valor) =>
  `$${Number(valor).toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
    c.proyecto2,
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
    .filter((i) => !i.estructural && !i.informativo)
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
  if (!NO_SOPORTADO.length) console.log("  (nada)");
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
  console.log(`Actividades críticas del proyecto (Fase 7a): ${c.actividadesCriticas}`);
  console.log(
    `FAT por criterios (Fase 7b): ${c.fat.criterios} criterios del protocolo, resultado ${c.fat.resultado}`
  );
  console.log(
    `Consumido de almacén del proyecto (${c.almacen.items.join(", ")}): ${pesos(c.almacen.consumido)}`
  );
  const costo = c.costo;
  console.log(
    `Costo del proyecto antes de IVA: comprometido ${pesos(costo.comprometido)} · pagado ${pesos(costo.pagado)} · consumido ${pesos(costo.consumido)} · compras directas ${pesos(costo.directas)} · costo real ${pesos(costo.costo_real)}`
  );
  // El costo real es consumido + directas, al centavo.
  const cuadra =
    Math.round((costo.consumido + costo.directas) * 100) === Math.round(costo.costo_real * 100);
  console.log(`  ${cuadra ? "✓" : "✗"} costo real = consumido de almacén + compras directas`);
  const b = c.bom;
  console.log(
    `\nBOM del expediente: ${b.lineas} líneas, ${b.por_pedir} por pedir. ${b.compresor_con_codigo ? "✓" : "✗"} el compresor tomó en la BOM el código que le puso la OC`
  );
  const reuso = c.reutilizacion;
  console.log(
    `Segundo proyecto del mismo modelo (${reuso.proyecto}): ${reuso.digitados_modelo} campos digitados para llevar el modelo, frente a ${reuso.digitados_expediente} del expediente completo`
  );
  const version = c.version;
  console.log(
    `Cambio aprobado antes de comprar: el diseño pasó a v${version.del_cambio}; quedaron con la versión anterior ${version.con_version_anterior} requisiciones o equipos`
  );
  const presupuesto = c.presupuesto;
  const presupuestoOk = presupuesto.automatico && presupuesto.actual === 170000000;
  console.log(
    `Presupuesto de las cotizaciones aceptadas (origen + adicional), antes de IVA: ${pesos(presupuesto.actual)} ${presupuestoOk ? "✓" : "✗ (se esperaba $170.000.000,00)"}`
  );
  const falla = c.cambioFalla;
  console.log(
    `Falla en campo del reporte ${c.reporte}: ${falla ? `${falla.codigo_expediente}, cambio N° ${falla.numero} (${falla.estado}) ✓` : "no llegó al expediente ✗"}`
  );
  const q = c.calidad7c;
  const calidadOk = q.pendiente_oc === 1 && q.entradas === 1 && q.centro_salida === "MTO";
  console.log(
    `Fase 7c: ${q.requisicion} (mantenimiento) y ${q.oc}, aprobada por nivel (${q.nivel}). ${
      calidadOk ? "✓" : "✗"
    } la cuarentena aceptó 3 (una entrada al kardex) y rechazó 1, que quedó pendiente en la OC; la salida se cargó al centro ${q.centro_salida}`
  );
  const d = c.calidad7d;
  const coma = (v) => String(v).replace(".", ",");
  const r7d = d.rentabilidad || {};
  // venta 170.000.000 y costo estimado 117.000.000 (principal 112.000.000 + adicional 5.000.000)
  const costosOk =
    r7d.venta === 170000000 &&
    r7d.presupuesto_costos === 117000000 &&
    d.requisitos_proyecto === 5 &&
    d.requisitos_expediente === 3;
  console.log(
    `Fase 7d: la principal tiene margen de ${coma(d.margen_principal)} % y la decide ${d.nivel_principal}; ${
      d.requisitos_proyecto
    } requisitos del cliente en la ficha y ${d.requisitos_expediente} técnicos cargados al expediente. ${
      costosOk ? "✓" : "✗"
    } venta ${pesos(r7d.venta || 0)}, presupuesto de costos ${pesos(
      r7d.presupuesto_costos || 0
    )}, costo real ${pesos(r7d.costo_real || 0)}, rentabilidad real ${pesos(
      r7d.rentabilidad_real || 0
    )} (${coma(r7d.margen_real)} %)`
  );
  const p8 = c.produccion8a;
  const produccionOk =
    p8.operarios === 2 &&
    p8.estado_a === "finalizada" &&
    p8.periodos_a === 1 &&
    p8.fotos_a === 1 &&
    p8.novedad_atendida &&
    p8.pendientes_b === 1;
  console.log(
    `Fase 8a: ${p8.operarios} operarios. ${produccionOk ? "✓" : "✗"} el primero finalizó su tarea (${
      p8.estado_a
    }) con ${p8.periodos_a} periodo (el inicio enviado dos veces cuenta uno), ${p8.fotos_a} foto y la novedad ${
      p8.novedad_atendida ? "atendida" : "sin atender"
    }; el segundo tiene ${p8.pendientes_b} tarea pendiente en el tablero`
  );
  const p83 = c.produccion8a3;
  const solicitudesOk =
    p83.atraso === "aplazada" &&
    p83.fecha_fin_b === p83.propuesta &&
    p83.ausencia === "aprobada" &&
    p83.correccion === "aprobada";
  console.log(
    `Fase 8a-3: ${solicitudesOk ? "✓" : "✗"} atraso ${p83.atraso} (fin ${p83.fecha_fin_b}), ausencia ${
      p83.ausencia
    } y corrección de tiempo ${p83.correccion}`
  );
  const pd = c.difusiones;
  const difusionesOk =
    pd.le_llego && pd.repetido === 200 && pd.entendido_b && pd.estado === "retirada";
  console.log(
    `Difusiones: ${difusionesOk ? "✓" : "✗"} le llegó al operario (${pd.le_llego ? "sí" : "no"}), "Entendido" ${
      pd.entendido_b ? "registrado" : "sin registrar"
    } (repetido: ${pd.repetido}) y mensaje ${pd.estado}`
  );
  console.log(
    "\nPrevenidas desde la 2b, la 2c, la 3a, la 3b, la 4, la 6, la 7a a la 7d, la 8a y la 8a-3 (el ERP las rechaza):"
  );
  c.prevenidas.forEach((p) =>
    console.log(
      `  ${p.ok ? "✓" : "✗"} ${p.antes.padEnd(5)} ${p.que}: ${p.estado}${p.ok ? "" : ` (se esperaba ${p.esperado})`}`
    )
  );
  if (c.evidencia) console.log(`\nEvidencia en el Drive local: ${c.evidencia}`);

  fs.mkdirSync(entorno.CARPETA, { recursive: true });
  const archivo = path.join(
    entorno.CARPETA,
    `escenario-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`
  );
  fs.writeFileSync(archivo, JSON.stringify(informe, null, 2));
  console.log(`\nGuardado en ${path.relative(process.cwd(), archivo)}`);
  if (
    esperadas.some((e) => !e.encontrada) ||
    c.prevenidas.some((p) => !p.ok) ||
    !cuadra ||
    !presupuestoOk ||
    !falla ||
    !calidadOk ||
    !costosOk ||
    !produccionOk
  ) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  principal().catch((error) => {
    console.error(`El escenario falló: ${error.message}`);
    process.exit(1);
  });
}

// La carga de volumen repite el mismo recorrido.
module.exports = { recorrer };
