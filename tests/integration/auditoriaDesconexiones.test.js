const { crearPool } = require("../../src/config/db");
const { auditar } = require("../../scripts/auditar-desconexiones");
const { conectar, esSoloLectura } = require("../../scripts/desconexiones/lectura");
const { sufijoUnico } = require("../helpers/unico");
const { CLAVES: PREGUNTAS_IMPACTO } = require("../../src/dominio/impactoCambio");

// El auditor (Fase 0): cada desconexión armada a propósito aparece en su indicador, y un
// proyecto con todo en regla no aparece en ninguno.
describe("auditor de desconexiones", () => {
  const s = sufijoUnico();
  const creados = []; // [tabla, id] para borrar al final, en orden inverso
  const dias = (n) => new Date(Date.now() + n * 864e5);
  let pool;
  let medicion;

  async function insertar(tabla, fila) {
    const [r] = await pool.query(`INSERT INTO ${tabla} SET ?`, fila);
    creados.push([tabla, r.insertId]);
    return r.insertId;
  }
  const leer = async (sql, parametros) => {
    if (!esSoloLectura(sql)) throw new Error(`no es de lectura: ${sql}`);
    const [filas] = await pool.query(sql, parametros);
    return filas;
  };
  const indicador = (id) =>
    medicion.desconexiones.flatMap((d) => d.indicadores).find((i) => i.id === id);

  // Códigos de cada caso
  const C = {
    pryS: `PRY-S-${s}`,
    cotS: `COT-S-${s}`,
    reqS: `REQ-S-${s}`,
    ocS: `OC-S-${s}`,
    expS: `EXP-S-${s}`,
    actaS: `ACE-S-${s}`,
    cierreS: `ACS-S-${s}`,
    snS: `SN-S-${s}`,
    rstS: `RST-S-${s}`,
    rstF2: `RST-F2-${s}`,
    cotDoble: `COT-DB-${s}`,
    pryF1: `PRY-F1-${s}`,
    pryF2: `PRY-F2-${s}`,
    cotF2: `COT-F2-${s}`,
    cotSuelta: `COT-SU-${s}`,
    expF2: `EXP-F2-${s}`,
    reqF2: `REQ-F2-${s}`,
    snF2: `SN-F2-${s}`,
    ocF2a: `OC-F2A-${s}`,
    ocF2b: `OC-F2B-${s}`,
    pryF3: `PRY-F3-${s}`,
    reqF3: `REQ-F3-${s}`,
    snF3: `SN-F3-${s}`,
    actaF3: `ACE-F3-${s}`,
    cierreF3: `ACS-F3-${s}`,
    rstF3: `RST-F3-${s}`,
    pryF4: `PRY-F4-${s}`,
    expF4: `EXP-F4-${s}`,
    reqF4: `REQ-F4-${s}`,
    ocF4: `OC-F4-${s}`,
    ocF4b: `OC-F4B-${s}`,
    pryF5: `PRY-F5-${s}`,
    reqF5: `REQ-F5-${s}`,
    cotF5: `COT-F5-${s}`,
    pryF6: `PRY-F6-${s}`,
    pryF7: `PRY-F7-${s}`,
    expF7: `EXP-F7-${s}`,
    pryF8: `PRY-F8-${s}`,
    rstF9: `RST-F9-${s}`,
    ocF10: `OC-F10-${s}`,
    cotF11: `COT-F11-${s}`,
    cotF11b: `COT-F11B-${s}`,
  };

  beforeAll(async () => {
    pool = crearPool();
    const usuario = await insertar("usuarios", {
      nombre: "Auditoría Prueba",
      correo: `auditoria-${s}@speal.test`,
      password_hash: "x",
      rol: "admin",
    });
    const cliente = await insertar("clientes", {
      nombre_razon_social: `Cliente auditoría ${s}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `AUD-${s}`,
    });
    const proveedor = await insertar("proveedores", {
      nit_cc: `PROV-${s}`,
      razon_social: `Proveedor auditoría ${s}`,
      tipo_persona: "juridica",
      origen: "nacional",
      clasificacion: "productos",
    });
    const proyecto = (codigo, datos = {}) =>
      insertar("proyectos", {
        codigo_pry: codigo,
        cliente_id: cliente,
        nombre_proyecto: codigo,
        responsable_id: usuario,
        ...datos,
      });
    const cotizacion = async (numero, estado, item) => {
      const id = await insertar("cotizaciones", {
        numero_cotizacion: numero,
        cliente_id: cliente,
        asesor_comercial_id: usuario,
        estado,
      });
      await insertar("cotizacion_items", {
        cotizacion_id: id,
        descripcion: item,
        cantidad: 1,
        valor_unitario: 10000,
        descuento_porcentaje: 0,
        iva_porcentaje: 19,
      });
      return id;
    };
    const requisicion = async (numero, proyectoId, datos = {}, items = []) => {
      const id = await insertar("requisiciones", {
        numero_requisicion: numero,
        proyecto_id: proyectoId,
        solicitante_id: usuario,
        procedencia: "nacional",
        ...datos,
      });
      for (const descripcion of items) {
        await insertar("requisicion_items", {
          requisicion_id: id,
          descripcion,
          cantidad: 1,
          unidad: "und",
        });
      }
      return id;
    };
    // Línea de requisición con código del inventario (Fase 2b).
    const itemInventario = await insertar("inventario_items", {
      tipo: "material",
      codigo: `INV-${s}`,
      descripcion: "Válvula de alivio",
      unidad: "und",
    });
    // extra.bom_item_id: la línea viene de la BOM del expediente (Fase 2c).
    const lineaConCodigo = (requisicionId, extra = {}) =>
      insertar("requisicion_items", {
        requisicion_id: requisicionId,
        inventario_item_id: itemInventario,
        descripcion: "Válvula de alivio",
        cantidad: 1,
        unidad: "und",
        ...extra,
      });
    const lineaBom = (expedienteId, cantidad = 1) =>
      insertar("bom_items", {
        expediente_id: expedienteId,
        inventario_item_id: itemInventario,
        cantidad,
      });
    // extra.linea: enlace y código de la línea de la OC; extra.oc: datos de la OC.
    const orden = async (numero, requisicionId, estado, descripcion, precio, extra = {}) => {
      const id = await insertar("ordenes_compra", {
        numero_oc: numero,
        requisicion_id: requisicionId,
        proveedor_id: proveedor,
        estado,
        ...extra.oc,
      });
      await insertar("orden_compra_items", {
        orden_compra_id: id,
        descripcion,
        cantidad: 1,
        precio_unitario: precio,
        ...extra.linea,
      });
      return id;
    };
    const expediente = (codigo, proyectoId, datos = {}) =>
      insertar("expedientes_diseno", {
        codigo_expediente: codigo,
        proyecto_id: proyectoId,
        producto_nombre: "Planta PSA",
        responsable_diseno_id: usuario,
        ...datos,
      });
    // El proyecto lleva el modelo del expediente (Fase 3a).
    const modeloEn = (proyectoId, expedienteId, cantidad = 1) =>
      insertar("proyecto_modelos", {
        proyecto_id: proyectoId,
        expediente_id: expedienteId,
        cantidad,
      });
    const liberadoEl = (expedienteId, fecha) =>
      insertar("auditoria", {
        tabla: "expedientes_diseno",
        registro_id: expedienteId,
        accion: "actualizar",
        usuario_id: usuario,
        datos_nuevos: JSON.stringify({ estado_liberacion: "aprobado" }),
        creado_en: fecha,
      });
    const acta = (numero, proyectoId) =>
      insertar("actas_entrega_equipos", {
        numero_acta: numero,
        proyecto_id: proyectoId,
        cliente_id: cliente,
        objeto: "Entrega",
        entregante_id: usuario,
        receptor_nombre: "Receptor",
        fecha_elaboracion: dias(0),
      });
    const cierre = (numero, proyectoId, actaId) =>
      insertar("actas_cierre_satisfaccion", {
        numero_acta: numero,
        proyecto_id: proyectoId,
        cliente_id: cliente,
        acta_entrega_id: actaId,
        tipo_entrega: "venta",
        tipo_documento_referencia: "orden_compra",
        objeto: "Cierre",
        responsable_entrega_id: usuario,
        receptor_cliente_nombre: "Receptor",
        fecha_elaboracion: dias(0),
      });

    // S: todo en regla, en Seguimiento
    const cotS = await cotizacion(C.cotS, "aceptada", "Planta PSA 30 Nm3/h");
    // con el costo de sus ítems (Fase 7d, D22.a)
    await pool.query("UPDATE cotizacion_items SET costo_unitario = 6000 WHERE cotizacion_id = ?", [
      cotS,
    ]);
    const pryS = await proyecto(C.pryS, {
      cotizacion_id: cotS,
      presupuesto_estimado: 10000,
      estado: "seguimiento",
    });
    // Fase 4: la cotización es del proyecto
    await pool.query("UPDATE cotizaciones SET proyecto_id = ? WHERE id = ?", [pryS, cotS]);
    const expS = await expediente(C.expS, pryS, {
      modelo: `M-${s}`,
      codigo_diseno: `D-${s}`, // Fase 7b
      numero_serie: C.snS,
      estado_liberacion: "aprobado",
    });
    await modeloEn(pryS, expS);
    await liberadoEl(expS, dias(-2));
    // Gestión de riesgos completa (Fase 6a)
    await insertar("planes_gestion_riesgos", {
      expediente_id: expS,
      uso_previsto: "Generar oxígeno medicinal",
      mal_uso_previsible: "Operar sin mantenimiento",
      fuentes_posproduccion: "Reportes de servicio",
      aprobado_por: usuario,
      aprobado_en: dias(-3),
    });
    await pool.query(
      "UPDATE expedientes_diseno SET resultado_preliberacion = 'aprobada' WHERE id = ?",
      [expS]
    );
    await insertar("riesgos_diseno", {
      expediente_id: expS,
      peligro: "Sobrepresión",
      control: "Válvula de alivio",
      verificacion_control: "Prueba de disparo",
      aceptable: "si",
      responsable_id: usuario,
    });
    const bomS = await lineaBom(expS);
    const requisitoS = await insertar("requisitos_entrada", {
      expediente_id: expS,
      requisito: "Caudal mínimo",
    });
    await insertar("verificaciones", {
      expediente_id: expS,
      requisito_id: requisitoS,
      requisito_verificado: "Caudal mínimo",
    });
    await insertar("validaciones", {
      expediente_id: expS,
      aspecto_validado: "Uso",
      resultado: "Conforme",
    });
    await insertar("transferencias", {
      expediente_id: expS,
      elemento_transferido: "Planos",
      area: "produccion",
      metodo: "entrega_controlada",
      responsable_id: usuario,
      recibido_por: usuario,
      recibido_en: dias(-1),
    });
    const reqS = await requisicion(C.reqS, pryS, { created_at: dias(-1), estado: "convertida_oc" });
    await orden(C.ocS, reqS, "aprobada_pte_pago", "Válvula de alivio", 5000, {
      linea: {
        requisicion_item_id: await lineaConCodigo(reqS, { bom_item_id: bomS, version_diseno: 1 }),
        inventario_item_id: itemInventario,
      },
    });
    const equipoS = await insertar("equipos", {
      numero_serie: C.snS,
      cliente_id: cliente,
      proyecto_id: pryS,
      expediente_id: expS,
      version_diseno: 1,
      descripcion: "Planta PSA",
      origen: "expediente",
    });
    await insertar("pruebas_fat", {
      equipo_id: equipoS,
      fecha: dias(-1),
      resultado: "conforme",
      responsable_id: usuario,
    });
    const actaS = await acta(C.actaS, pryS);
    await insertar("acta_entrega_items", {
      acta_id: actaS,
      descripcion_equipo: "Planta PSA 30",
      cantidad: 1,
      numero_serie: C.snS,
      equipo_id: equipoS,
      no_serializado: 0,
      expediente_id: expS,
      cumple: "si",
    });
    await insertar("acta_entrega_items", {
      acta_id: actaS,
      descripcion_equipo: "Kit de repuestos",
      cantidad: 1,
      no_serializado: 1,
      cumple: "si",
    });
    await cierre(C.cierreS, pryS, actaS);
    // Falla en campo evaluada (Fase 7b, causa diseño) y llevada al expediente como cambio
    // propuesto (Fase 4)
    const rstS = await insertar("reportes_servicio_tecnico", {
      numero_reporte: C.rstS,
      equipo_numero_serie: C.snS,
      cliente_id: cliente,
      proyecto_id: pryS,
      tipo_servicio: "garantia",
      tecnico_responsable_id: usuario,
      hallazgos: "Válvula V-3",
      afecta_diseno: 1,
      causa_falla: "diseno",
      analisis_falla: "El manifold no deja espacio a la válvula",
      evaluado_por: usuario,
      evaluado_en: new Date(),
    });
    await insertar("cambios_diseno", {
      expediente_id: expS,
      numero: 1,
      estado: "pendiente",
      reporte_servicio_id: rstS,
    });
    // Cambio aprobado con la evaluación de impacto completa (Fase 6c; justificación desde la
    // 6e): no sale en D17.
    const cambioS = await insertar("cambios_diseno", {
      expediente_id: expS,
      numero: 2,
      estado: "aprobado",
      documentos_afectados: "Ninguno",
      requiere_verificacion: "no",
      requiere_validacion: "no",
      justificacion_tecnica: "Cambio menor",
    });
    for (const pregunta of PREGUNTAS_IMPACTO) {
      await insertar("cambios_diseno_impacto", { cambio_id: cambioS, pregunta, respuesta: "no" });
    }
    await insertar("proyecto_actividades", {
      proyecto_id: pryS,
      fase: "diseno",
      categoria: "Requisición",
      descripcion: "Crear requisición de materiales",
      estado: "completada",
    });

    // F1: en Seguimiento sin ningún documento
    const pryF1 = await proyecto(C.pryF1, { estado: "seguimiento" });
    await insertar("proyecto_actividades", {
      proyecto_id: pryF1,
      fase: "diseno",
      categoria: "Requisición",
      descripcion: "Crear requisición de materiales",
      estado: "completada",
    });
    await insertar("proyecto_actividades", {
      proyecto_id: pryF1,
      fase: "compras",
      categoria: "Recepción",
      descripcion: "Recibir materiales",
      estado: "completada",
    });
    await insertar("proyecto_actividades", {
      proyecto_id: pryF1,
      fase: "seguimiento",
      categoria: "Cliente",
      descripcion: "Cerrar seguimiento con cliente",
      estado: "pendiente",
    });

    // F2: diseño repetido, compras sin liberar y que no coinciden, costos, nombres
    await cotizacion(C.cotSuelta, "aceptada", "Planta PSA");
    const cotF2 = await cotizacion(C.cotF2, "aceptada", "Servicio de ingeniería");
    const pryF2 = await proyecto(C.pryF2, {
      cotizacion_id: cotF2,
      presupuesto_estimado: 5000,
      estado: "planeacion",
    });
    await pool.query("UPDATE cotizaciones SET proyecto_id = ? WHERE id = ?", [pryF2, cotF2]);
    // Versión 2 vigente; la línea de la BOM pedida y el equipo quedaron con la 1 (D8).
    const expF2 = await expediente(C.expF2, pryF2, { modelo: `m-${s} `, version_diseno: 2 });
    await insertar("requisitos_entrada", { expediente_id: expF2, requisito: "Presión de salida" });
    await insertar("verificaciones", { expediente_id: expF2, requisito_verificado: "Caudal" });
    for (const area of ["Compras", "compras ", ""]) {
      await insertar("transferencias", {
        expediente_id: expF2,
        elemento_transferido: "BOM",
        area_receptora: area,
        responsable_id: usuario,
      });
    }
    const reqF2 = await requisicion(C.reqF2, pryF2, {}, ["Válvula de bola"]);
    await lineaConCodigo(reqF2, { bom_item_id: await lineaBom(expF2), version_diseno: 1 });
    await insertar("equipos", {
      numero_serie: C.snF2,
      cliente_id: cliente,
      proyecto_id: pryF2,
      expediente_id: expF2,
      version_diseno: 1,
      descripcion: "Planta v1",
      origen: "expediente",
    });
    // Hallazgo de campo sin decidir si afecta el diseño (D11.b)
    await insertar("reportes_servicio_tecnico", {
      numero_reporte: C.rstF2,
      equipo_numero_serie: C.snF2,
      cliente_id: cliente,
      proyecto_id: pryF2,
      tipo_servicio: "mantenimiento_correctivo",
      tecnico_responsable_id: usuario,
      hallazgos: "Fuga en el manifold",
    });
    await orden(C.ocF2a, reqF2, "pte_aprobar", "Válvula esfera", 6000);
    // Solo la aprobada cuenta en el costo (5100 > presupuesto 5000); la pendiente no (D5.a).
    await orden(C.ocF2b, reqF2, "aprobada_pte_pago", "Válvula de bola", 5100);
    await insertar("cambios_diseno", {
      expediente_id: expF2,
      numero: 1,
      estado: "aprobado",
      aprobado_en: dias(1),
    });
    await insertar("proyecto_actividades", {
      proyecto_id: pryF2,
      fase: "diseno",
      categoria: "Requisición",
      descripcion: "Crear requisición de materiales",
      estado: "pendiente",
    });

    // F3: equipo sin expediente, entrega con seriales malos, reporte en otro proyecto y, desde la
    // Fase 5, un responsable inactivo (D14.a)
    const inactivo = await insertar("usuarios", {
      nombre: "Auditoría Inactivo",
      correo: `auditoria-inactivo-${s}@speal.test`,
      password_hash: "x",
      rol: "usuario",
      activo: 0,
    });
    const pryF3 = await proyecto(C.pryF3, { estado: "planeacion", responsable_id: inactivo });
    await requisicion(C.reqF3, pryF3, { estado: "convertida_oc" });
    await insertar("equipos", {
      numero_serie: C.snF3,
      cliente_id: cliente,
      proyecto_id: pryF3,
      descripcion: "Equipo histórico",
      origen: "historico",
    });
    const actaF3 = await acta(C.actaF3, pryF3);
    for (const numero_serie of [`SN-NO-EXISTE-${s}`, ""]) {
      await insertar("acta_entrega_items", {
        acta_id: actaF3,
        descripcion_equipo: "Accesorio",
        cantidad: 1,
        numero_serie,
        cumple: "si",
      });
    }
    await cierre(C.cierreF3, pryF3, null);
    await insertar("reportes_servicio_tecnico", {
      numero_reporte: C.rstF3,
      equipo_numero_serie: C.snF3,
      cliente_id: cliente,
      proyecto_id: pryS,
      tipo_servicio: "asistencia",
      tecnico_responsable_id: usuario,
    });
    // El equipo oculto queda como historial: ya no cuenta para D14.a (Fase 5).
    await insertar("proyecto_equipo", {
      proyecto_id: pryF2,
      usuario_id: inactivo,
      rol_en_proyecto: "Apoyo",
    });
    C.tarea = `TAREA-${await insertar("tareas", {
      titulo: "Suelta",
      responsable_id: usuario,
      created_by: usuario,
    })}`;

    // F4: requisición antes de liberar; gasto sin presupuesto
    const pryF4 = await proyecto(C.pryF4, { estado: "planeacion" });
    const expF4 = await expediente(C.expF4, pryF4, { estado_liberacion: "aprobado" });
    // Aprobado antes de la 6a: sin plan ni lista, y un riesgo sin verificar (D16)
    await insertar("riesgos_diseno", {
      expediente_id: expF4,
      peligro: "Fuga de oxígeno",
      control: "Prueba de estanqueidad",
      responsable_id: usuario,
    });
    await modeloEn(pryF4, expF4);
    await liberadoEl(expF4, dias(-1));
    const reqF4 = await requisicion(C.reqF4, pryF4, { created_at: dias(-3) }, ["Tamiz"]);
    await orden(C.ocF4, reqF4, "paga", "Tamiz", 700);
    // Aprobada hace 40 días con una línea del inventario que no ha llegado (D4.d).
    await orden(C.ocF4b, reqF4, "aprobada_pte_pago", "Válvula de alivio", 900, {
      oc: { created_at: dias(-41), aprobado_en: dias(-40) },
      linea: {
        requisicion_item_id: await lineaConCodigo(reqF4),
        inventario_item_id: itemInventario,
      },
    });

    // F7: en Producción con la BOM liberada sin pedir (D3.d)
    const pryF7 = await proyecto(C.pryF7, { estado: "produccion" });
    const expF7 = await expediente(C.expF7, pryF7, { estado_liberacion: "aprobado" });
    await modeloEn(pryF7, expF7);
    await lineaBom(expF7, 2);

    // F5: requisición viva de un proyecto eliminado; F6: proyecto de un cliente eliminado
    const pryF5 = await proyecto(C.pryF5, { estado: "planeacion" });
    await requisicion(C.reqF5, pryF5);
    // Cotización ligada a un proyecto borrado por SQL, de antes de la Fase 5 (D15.a)
    const cotF5 = await cotizacion(C.cotF5, "aceptada", "Planta del proyecto borrado");
    await pool.query("UPDATE cotizaciones SET proyecto_id = ? WHERE id = ?", [pryF5, cotF5]);
    await pool.query("UPDATE proyectos SET deleted_at = NOW() WHERE id = ?", [pryF5]);
    const clienteBorrado = await insertar("clientes", {
      nombre_razon_social: `Cliente borrado ${s}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `AUD-B-${s}`,
      deleted_at: new Date(),
    });
    await insertar("proyectos", {
      codigo_pry: C.pryF6,
      cliente_id: clienteBorrado,
      nombre_proyecto: C.pryF6,
      responsable_id: usuario,
    });

    // Cotización de origen de dos proyectos, de antes de la Fase 4 (D1.e)
    const cotDoble = await cotizacion(C.cotDoble, "aceptada", "Planta compartida");
    await proyecto(`PRY-DB1-${s}`, { cotizacion_id: cotDoble });
    await proyecto(`PRY-DB2-${s}`, { cotizacion_id: cotDoble });

    // Fase 7a: proyecto cerrado antes del cierre verificado, sin actas y con una crítica sin
    // aprobar (D18).
    const cerrado = await proyecto(C.pryF8, { estado: "cerrado" });
    await insertar("proyecto_actividades", {
      proyecto_id: cerrado,
      fase: "sat",
      categoria: "Cierre de puesta en marcha",
      descripcion: "Cargar evidencias SAT",
      estado: "completada",
      es_critica: 1,
    });

    // Fase 7b: expF7, liberado antes de la 7b, tiene un riesgo no aceptable (D19.b) y ningún
    // expediente de prueba salvo el de S tiene código del diseño (D19.a). La falla F9 se llevó
    // a diseño sin evaluación técnica (D20.a).
    await insertar("riesgos_diseno", {
      expediente_id: expF7,
      peligro: "Sobrepresión en el tanque",
      responsable_id: usuario,
      aceptable: "no",
    });
    await insertar("reportes_servicio_tecnico", {
      numero_reporte: C.rstF9,
      equipo_numero_serie: C.snS,
      cliente_id: cliente,
      proyecto_id: pryS,
      tipo_servicio: "garantia",
      tecnico_responsable_id: usuario,
      hallazgos: "Fuga en el regulador",
      afecta_diseno: 1,
    });

    // Fase 7c: lo que lleva 20 días en cuarentena (D21.a) y una OC aprobada por un cargo que no
    // es el de su nivel (D21.b; el nivel desde $0 es del Director Administrativo y Financiero).
    const comprasF10 = await insertar("usuarios", {
      nombre: "Compras auditoría",
      correo: `auditoria-compras-${s}@speal.test`,
      password_hash: "x",
      rol: "tester",
      cargo: "Coordinador de Compras",
      activo: 1,
    });
    const ocF10 = await orden(C.ocF10, reqF2, "aprobada_pte_pago", "Filtro coalescente", 1000, {
      oc: { aprobado_por: comprasF10, aprobado_en: dias(-21) },
    });
    const [[lineaF10]] = await pool.query(
      "SELECT id FROM orden_compra_items WHERE orden_compra_id = ?",
      [ocF10]
    );
    const itemF10 = await insertar("inventario_items", {
      tipo: "material",
      codigo: `FIL-AUD-${s}`,
      descripcion: "Filtro coalescente",
      unidad: "und",
      requiere_inspeccion: 1,
    });
    const recepcionF10 = await insertar("recepciones_oc", {
      orden_compra_id: ocF10,
      fecha: dias(-20),
      created_by: usuario,
    });
    await insertar("recepciones_oc_cuarentena", {
      recepcion_id: recepcionF10,
      orden_compra_item_id: lineaF10.id,
      inventario_item_id: itemF10,
      cantidad: 1,
      costo_unitario: 1000,
      created_by: usuario,
      created_at: dias(-20),
    });

    // Fase 7d: F11 se envió con el costo de sus ítems (no cuenta en D22.a, a diferencia de las
    // aceptadas sin costo) y la decidió en aprobación un Coordinador de Compras (D22.b); F11B
    // la decidió el Gerente Comercial, que es el nivel desde $0.
    const comercialF11 = await insertar("usuarios", {
      nombre: "Comercial auditoría",
      correo: `auditoria-comercial-${s}@speal.test`,
      password_hash: "x",
      rol: "tester",
      cargo: "Gerente Comercial",
      activo: 1,
    });
    const decididaPor = async (numero, usuarioId) => {
      const id = await cotizacion(numero, "enviada", "Planta con costo");
      await pool.query(
        "UPDATE cotizacion_items SET costo_unitario = 6000 WHERE cotizacion_id = ?",
        [id]
      );
      await insertar("auditoria", {
        tabla: "cotizaciones",
        registro_id: id,
        accion: "actualizar",
        usuario_id: usuarioId,
        datos_anteriores: JSON.stringify({ estado: "aprobacion" }),
        datos_nuevos: JSON.stringify({ estado: "enviada" }),
      });
    };
    await decididaPor(C.cotF11, comprasF10);
    await decididaPor(C.cotF11b, comercialF11);

    medicion = await auditar(leer);
  });

  afterAll(async () => {
    await pool.query("UPDATE cotizaciones SET proyecto_id = NULL WHERE numero_cotizacion LIKE ?", [
      `%-${s}`,
    ]);
    for (const [tabla, id] of creados.reverse()) {
      await pool.query(`DELETE FROM ${tabla} WHERE id = ?`, [id]);
    }
    await pool.end();
  });

  test.each([
    ["D1.a", "cotSuelta"],
    ["D1.b", "pryF1"],
    ["D1.c", "pryF1"],
    ["D1.d", "pryF2"],
    ["D1.e", "cotDoble"],
    ["D2.a", "expF2"],
    ["D2.c", "reqF2"],
    ["D2.c", "ocF2a"],
    ["D3.a", "reqF2"],
    ["D3.b", "reqF4"],
    ["D3.c", "reqF2"],
    ["D3.d", "pryF7"],
    ["D4.a", "ocF2a"],
    ["D4.b", "reqF3"],
    ["D4.c", "reqF2"],
    ["D4.d", "ocF4b"],
    ["D5.b", "pryF2"],
    ["D5.c", "pryF4"],
    ["D6.a", "expF2"],
    ["D6.b", "snF3"],
    ["D6.c", "pryF1"],
    ["D7.a", "expF2"],
    ["D8.a", "reqF2"],
    ["D8.b", "snF2"],
    ["D9.a", "expF2"],
    ["D9.b", "expF2"],
    ["D9.c", "expF2"],
    ["D10.a", "actaF3"],
    ["D10.b", "actaF3"],
    ["D10.c", "cierreF3"],
    ["D11.a", "rstF3"],
    ["D11.b", "rstF2"],
    ["D12.a", "pryF1"],
    ["D12.b", "pryF1"],
    ["D12.c", "pryF1"],
    ["D12.d", "pryF1"],
    ["D12.e", "pryF1"],
    ["D12.f", "pryF1"],
    ["D12.g", "pryF1"],
    ["D14.a", "pryF3"],
    ["D14.b", "tarea"],
    ["D14.c", "pryF1"],
    ["D15.a", "reqF5"],
    ["D15.a", "cotF5"],
    ["D15.b", "pryF6"],
    ["D16.a", "expF4"],
    ["D16.b", "expF4"],
  ])("%s detecta el caso armado (%s)", (id, caso) => {
    expect(indicador(id).casos).toContain(C[caso]);
  });

  // Fase 7a: el proyecto cerrado sin actas y con una crítica sin aprobar sale en D18.
  test("D18 muestra los proyectos cerrados que no pasarían el cierre verificado", () => {
    expect(indicador("D18.a").casos).toContain(C.pryF8);
    expect(indicador("D18.b").casos).toContain(C.pryF8);
    expect(indicador("D18.c").casos).not.toContain(C.pryF8);
    expect(indicador("D18.d").casos).toContain(C.pryF8);
    expect(indicador("D18.a").casos).not.toContain(C.pryF1);
  });

  // Fase 7b: liberados sin código o con un incumplimiento crítico, y fallas sin evaluar.
  test("D19 y D20 muestran lo liberado o llevado a diseño antes de la 7b", () => {
    expect(indicador("D19.a").casos).toContain(C.expF4);
    expect(indicador("D19.a").casos).not.toContain(C.expS);
    expect(indicador("D19.b").casos).toContain(C.expF7);
    expect(indicador("D19.b").casos).not.toContain(C.expF4);
    expect(indicador("D20.a").casos).toContain(C.rstF9);
    expect(indicador("D20.a").casos).not.toContain(C.rstS);
  });

  // Fase 7c: la cuarentena sin decidir después de 15 días y la OC aprobada fuera de su nivel.
  test("D21 muestra la cuarentena vencida y la OC aprobada por un cargo distinto del de su nivel", () => {
    expect(indicador("D21.a").casos).toContain(`${C.ocF10} · FIL-AUD-${s}`);
    expect(indicador("D21.b").casos).toContain(C.ocF10);
    expect(indicador("D21.b").casos).not.toContain(C.ocF2b);
  });

  // Fase 7d: lo enviado sin costo (antes de la 7d) y lo decidido fuera del nivel.
  test("D22 muestra las cotizaciones enviadas sin costo y las decididas por otro cargo", () => {
    expect(indicador("D22.a").casos).toContain(C.cotSuelta);
    expect(indicador("D22.a").casos).not.toContain(C.cotF11);
    expect(indicador("D22.b").casos).toContain(C.cotF11);
    expect(indicador("D22.b").casos).not.toContain(C.cotF11b);
  });

  // Fase 6c: el cambio aprobado de F2 no tiene evaluación de impacto (anterior a la 6c).
  test("D17.a muestra los cambios aprobados sin la evaluación de impacto completa", () => {
    expect(indicador("D17.a").casos).toContain(`${C.expF2} cambio N.° 1`);
    expect(indicador("D17.a").casos.some((c) => c.startsWith(C.expS))).toBe(false);
  });

  // Fase 5: las tareas sin proyecto son válidas; D14.b se muestra y no suma.
  test("D14.b es informativo y no suma a los casos de D14", () => {
    const d14 = medicion.desconexiones.find((d) => d.clave === "D14");
    expect(indicador("D14.b").informativo).toBe(true);
    expect(indicador("D14.b").cantidad).toBeGreaterThan(0);
    expect(d14.casos).toBe(indicador("D14.a").cantidad + indicador("D14.c").cantidad);
  });

  test("D14.a ya no cuenta el equipo oculto (pryF2 tiene a un inactivo en el equipo)", () => {
    expect(indicador("D14.a").casos).not.toContain(C.pryF2);
    expect(indicador("D14.a").total).toBeGreaterThan(0);
  });

  // Fase 2b: el costo ya no cuenta la OC pendiente de aprobar de F2.
  test("D5.a queda en cero: el costo solo cuenta OC aprobadas", () => {
    expect(indicador("D5.a").casos).not.toContain(C.pryF2);
    expect(indicador("D5.a").cantidad).toBe(0);
  });

  test("actividades: completada sin documento y documento sin marcar", () => {
    expect(indicador("D13.a").casos).toContain(`${C.pryF1} · Crear requisición de materiales`);
    expect(indicador("D13.b").casos).toContain(`${C.pryF2} · Crear requisición de materiales`);
    // Desde la 2b la recepción se registra en el almacén: D13.c ya no es estructural.
    expect(indicador("D13.c").estructural).toBeFalsy();
    expect(indicador("D13.c").casos).toContain(C.pryF1);
  });

  test("el proyecto en regla no aparece en ningún indicador", () => {
    const delSano = Object.entries(C)
      .filter(([k]) => k.endsWith("S"))
      .map(([, v]) => v);
    medicion.desconexiones
      .flatMap((d) => d.indicadores)
      .filter((i) => !i.estructural)
      .forEach((i) => {
        const encontrados = i.casos.filter((c) => delSano.some((x) => String(c).startsWith(x)));
        expect({ id: i.id, encontrados }).toEqual({ id: i.id, encontrados: [] });
      });
  });

  test("ya no quedan indicadores estructurales y los casos suman", () => {
    const d11 = medicion.desconexiones.find((d) => d.clave === "D11");
    // Desde la 3b quien recibe una transferencia lo confirma (D9.c) y desde la Fase 4 la falla
    // en campo llega al expediente (D11.b): ninguno es estructural.
    expect(
      medicion.desconexiones.flatMap((d) => d.indicadores).filter((i) => i.estructural)
    ).toEqual([]);
    expect(d11.casos).toBe(
      d11.indicadores.filter((i) => !i.estructural).reduce((n, i) => n + i.cantidad, 0)
    );
    expect(medicion.registros.proyectos).toBeGreaterThan(0);
  });
});

describe("el auditor solo lee", () => {
  test.each([
    ["SELECT 1", true],
    ["  -- comentario\nselect id, updated_at, created_at FROM proyectos", true],
    ["WITH x AS (SELECT 1) SELECT * FROM x", true],
    ["SELECT 1;", true],
    ["SELECT 1; DELETE FROM proyectos", false],
    ["DELETE FROM proyectos", false],
    ["UPDATE proyectos SET estado = 'x'", false],
    ["INSERT INTO proyectos SET ?", false],
    ["SELECT * FROM proyectos FOR UPDATE", true],
    ["DROP TABLE proyectos", false],
  ])("%s → %s", (sql, esperado) => {
    expect(esSoloLectura(sql)).toBe(esperado);
  });

  test("la sesión local es de solo lectura: la base rechaza escribir", async () => {
    const conexion = await conectar("local");
    try {
      await expect(conexion.leer("UPDATE proyectos SET estado = estado")).rejects.toThrow(
        "solo ejecuta una sentencia SELECT"
      );
      const [fila] = await conexion.leer("SELECT @@session.transaction_read_only AS solo");
      expect(Number(fila.solo)).toBe(1);
    } finally {
      await conexion.cerrar();
    }
  });
});
