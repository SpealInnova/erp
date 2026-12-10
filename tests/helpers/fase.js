const { sufijoUnico } = require("./unico");
const { FASES_EN_ORDEN, ESTADOS } = require("../../src/dominio/estadoProyecto");

// Documentos mínimos para que un proyecto pueda pasar hasta `fase` en las pruebas
// que no son de la regla de fases (src/dominio/requisitosDeFase.js). Se insertan
// directo en la base; las transiciones siguen pasando por la API real.
// Devuelve los ids creados ({ cotizacion, expediente, requisicion, orden, equipo, ... });
// borrarDocumentos(pool, ids) los quita (antes de borrar el proyecto y el cliente).
async function documentosHasta(pool, proyectoId, fase) {
  const hasta = FASES_EN_ORDEN.indexOf(fase === ESTADOS.CERRADO ? ESTADOS.SEGUIMIENTO : fase);
  const llega = (f) => FASES_EN_ORDEN.indexOf(f) <= hasta;
  const s = sufijoUnico();
  const [[proyecto]] = await pool.query(
    "SELECT cliente_id, responsable_id, cotizacion_id FROM proyectos WHERE id = ?",
    [proyectoId]
  );
  const usuario = proyecto.responsable_id;
  const ids = { creados: [] };
  const insertar = async (tabla, fila) => {
    const [r] = await pool.query(`INSERT INTO ${tabla} SET ?`, fila);
    ids.creados.push([tabla, r.insertId]);
    return r.insertId;
  };

  if (llega(ESTADOS.DISENO) && !proyecto.cotizacion_id) {
    ids.cotizacion = await insertar("cotizaciones", {
      numero_cotizacion: `COT-T-${s}`,
      cliente_id: proyecto.cliente_id,
      asesor_comercial_id: usuario,
      estado: "aceptada",
    });
    await pool.query("UPDATE proyectos SET cotizacion_id = ? WHERE id = ?", [
      ids.cotizacion,
      proyectoId,
    ]);
  }
  // Desde la Fase 3a: un modelo (expediente liberado) con 1 equipo, el equipo con su
  // serial y su FAT conforme (src/dominio/modelosProyecto.js).
  if (llega(ESTADOS.COMPRAS)) {
    ids.expediente = await insertar("expedientes_diseno", {
      codigo_expediente: `EXP-T-${s}`,
      proyecto_id: proyectoId,
      producto_nombre: "Equipo de prueba",
      modelo: `M-T-${s}`,
      responsable_diseno_id: usuario,
      estado_liberacion: "aprobado",
    });
    ids.modelo = await insertar("proyecto_modelos", {
      proyecto_id: proyectoId,
      expediente_id: ids.expediente,
      cantidad: 1,
      created_by: usuario,
    });
  }
  if (llega(ESTADOS.PRODUCCION)) {
    const proveedor = await insertar("proveedores", {
      nit_cc: `PRV-T-${s}`,
      razon_social: `Proveedor prueba ${s}`,
      tipo_persona: "juridica",
      origen: "nacional",
      clasificacion: "productos",
      created_by: usuario,
    });
    ids.requisicion = await insertar("requisiciones", {
      numero_requisicion: `REQ-T-${s}`,
      proyecto_id: proyectoId,
      solicitante_id: usuario,
      procedencia: "nacional",
      estado: "convertida_oc",
    });
    ids.orden = await insertar("ordenes_compra", {
      numero_oc: `OC-T-${s}`,
      requisicion_id: ids.requisicion,
      proveedor_id: proveedor,
      estado: "aprobada_pte_pago",
    });
  }
  if (llega(ESTADOS.CALIDAD_FAT)) {
    ids.equipo = await insertar("equipos", {
      numero_serie: `SN-T-${s}`,
      cliente_id: proyecto.cliente_id,
      proyecto_id: proyectoId,
      expediente_id: ids.expediente,
      descripcion: "Equipo de prueba",
      modelo: `M-T-${s}`,
      origen: "expediente",
    });
  }
  if (llega(ESTADOS.LOGISTICA)) {
    ids.fat = await insertar("pruebas_fat", {
      equipo_id: ids.equipo,
      fecha: "2026-11-15",
      resultado: "conforme",
      responsable_id: usuario,
    });
  }
  if (llega(ESTADOS.INSTALACION)) {
    ids.actaEntrega = await insertar("actas_entrega_equipos", {
      numero_acta: `ACE-T-${s}`,
      proyecto_id: proyectoId,
      cliente_id: proyecto.cliente_id,
      objeto: "Entrega de prueba",
      entregante_id: usuario,
      receptor_nombre: "Receptor",
      fecha_elaboracion: new Date(),
    });
  }
  if (llega(ESTADOS.SEGUIMIENTO)) {
    ids.actaCierre = await insertar("actas_cierre_satisfaccion", {
      numero_acta: `ACS-T-${s}`,
      proyecto_id: proyectoId,
      cliente_id: proyecto.cliente_id,
      acta_entrega_id: ids.actaEntrega,
      tipo_entrega: "venta",
      tipo_documento_referencia: "orden_compra",
      objeto: "Cierre de prueba",
      responsable_entrega_id: usuario,
      receptor_cliente_nombre: "Receptor",
      fecha_elaboracion: new Date(),
    });
  }
  return ids;
}

// Quita lo que creó documentosHasta, en orden inverso. La cotización se desliga
// del proyecto antes de borrarla.
async function borrarDocumentos(pool, ...listas) {
  for (const ids of listas) {
    if (!ids) continue;
    if (ids.cotizacion) {
      await pool.query("UPDATE proyectos SET cotizacion_id = NULL WHERE cotizacion_id = ?", [
        ids.cotizacion,
      ]);
    }
    for (const [tabla, id] of [...ids.creados].reverse()) {
      await pool.query(`DELETE FROM ${tabla} WHERE id = ?`, [id]);
    }
  }
}

module.exports = { documentosHasta, borrarDocumentos };
