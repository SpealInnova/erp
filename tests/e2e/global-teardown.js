const { crearPool } = require("../../src/config/db");
const { USUARIO_PRINCIPAL, USUARIO_COLEGA, PREFIJO_DATOS_E2E } = require("./fixtures");

module.exports = async function globalTeardown() {
  const pool = crearPool();
  try {
    const [usuarios] = await pool.query("SELECT id FROM usuarios WHERE correo IN (?, ?)", [
      USUARIO_PRINCIPAL.correo,
      USUARIO_COLEGA.correo,
    ]);
    const idsUsuarios = usuarios.map((u) => u.id);
    if (idsUsuarios.length === 0) return;

    await pool.query("DELETE FROM notificaciones WHERE usuario_id IN (?)", [idsUsuarios]);
    // Tareas (gestor de tareas) y transiciones de estado (horómetro): antes
    // que usuarios, clientes y proyectos por las llaves foráneas.
    await pool.query(
      `DELETE te FROM transiciones_estado te
       JOIN tareas t ON t.id = te.registro_id AND te.entidad = 'tarea'
       WHERE t.created_by IN (?) OR t.responsable_id IN (?)`,
      [idsUsuarios, idsUsuarios]
    );
    await pool.query("DELETE FROM tareas WHERE created_by IN (?) OR responsable_id IN (?)", [
      idsUsuarios,
      idsUsuarios,
    ]);
    await pool.query("DELETE FROM transiciones_estado WHERE usuario_id IN (?)", [idsUsuarios]);
    await pool.query("DELETE FROM proyecto_equipo WHERE usuario_id IN (?)", [idsUsuarios]);
    await pool.query(
      "DELETE FROM proyecto_fase_responsables WHERE usuario_id IN (?) OR created_by IN (?)",
      [idsUsuarios, idsUsuarios]
    );
    await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [idsUsuarios]);
    // Archivos subidos en las pruebas (Fase 6b; van al Drive local del servidor de pruebas).
    await pool.query("DELETE FROM archivos_adjuntos WHERE subido_por IN (?)", [idsUsuarios]);
    await pool.query("DELETE FROM documento_versiones WHERE reemplazada_por IN (?)", [idsUsuarios]);
    // Almacén: los ítems de las pruebas con su kardex (antes que los proyectos, a
    // los que apuntan las salidas) y las requisiciones de reposición (sin proyecto).
    const itemsE2E = "SELECT id FROM inventario_items WHERE created_by IN (?) OR codigo LIKE ?";
    const parametrosItems = [idsUsuarios, `${PREFIJO_DATOS_E2E}%`];
    // Fase 7c: la cuarentena apunta a las recepciones y a las entradas del kardex.
    await pool.query(
      `DELETE FROM recepciones_oc_cuarentena
       WHERE inventario_item_id IN (${itemsE2E}) OR created_by IN (?) OR decidido_por IN (?)`,
      [...parametrosItems, idsUsuarios, idsUsuarios]
    );
    await pool.query(
      `UPDATE inventario_movimientos SET prestamo_id = NULL
       WHERE item_id IN (${itemsE2E}) OR created_by IN (?)`,
      [...parametrosItems, idsUsuarios]
    );
    await pool.query(
      `DELETE FROM inventario_movimientos WHERE item_id IN (${itemsE2E}) OR created_by IN (?)`,
      [...parametrosItems, idsUsuarios]
    );
    // Compras creadas por las pruebas (p. ej. la aprobación de OC del tablero):
    // se borran antes que los proyectos por las llaves foráneas, y antes que los
    // ítems del inventario (las líneas apuntan a sus códigos, Fase 2b). Las
    // recepciones, después del kardex (sus entradas apuntan a ellas).
    const proyectosE2E = `SELECT id FROM proyectos WHERE responsable_id IN (?) OR nombre_proyecto LIKE ?`;
    const parametrosE2E = [idsUsuarios, `${PREFIJO_DATOS_E2E}%`];
    await pool.query(
      `DELETE rc FROM recepciones_oc rc
       JOIN ordenes_compra oc ON oc.id = rc.orden_compra_id
       JOIN requisiciones r ON r.id = oc.requisicion_id
       WHERE rc.created_by IN (?) OR r.proyecto_id IN (${proyectosE2E})
          OR (r.proyecto_id IS NULL AND r.solicitante_id IN (?))`,
      [idsUsuarios, ...parametrosE2E, idsUsuarios]
    );
    // OC de las reposiciones de almacén (sin proyecto) de las pruebas.
    await pool.query(
      `DELETE oci FROM orden_compra_items oci
       JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id
       JOIN requisiciones r ON r.id = oc.requisicion_id
       WHERE r.proyecto_id IS NULL AND r.solicitante_id IN (?)`,
      [idsUsuarios]
    );
    await pool.query(
      `DELETE oc FROM ordenes_compra oc
       JOIN requisiciones r ON r.id = oc.requisicion_id
       WHERE r.proyecto_id IS NULL AND r.solicitante_id IN (?)`,
      [idsUsuarios]
    );
    await pool.query(
      `DELETE oci FROM orden_compra_items oci
       JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id
       JOIN requisiciones r ON r.id = oc.requisicion_id
       WHERE r.proyecto_id IN (${proyectosE2E})`,
      parametrosE2E
    );
    await pool.query(
      `DELETE oc FROM ordenes_compra oc
       JOIN requisiciones r ON r.id = oc.requisicion_id
       WHERE r.proyecto_id IN (${proyectosE2E})`,
      parametrosE2E
    );
    await pool.query(
      `DELETE ri FROM requisicion_items ri
       JOIN requisiciones r ON r.id = ri.requisicion_id
       WHERE r.proyecto_id IN (${proyectosE2E})`,
      parametrosE2E
    );
    await pool.query(
      `DELETE FROM requisiciones WHERE proyecto_id IN (${proyectosE2E})`,
      parametrosE2E
    );
    await pool.query(
      `DELETE ri FROM requisicion_items ri
       JOIN requisiciones r ON r.id = ri.requisicion_id
       WHERE r.proyecto_id IS NULL AND r.solicitante_id IN (?)`,
      [idsUsuarios]
    );
    await pool.query(
      "DELETE FROM requisiciones WHERE proyecto_id IS NULL AND solicitante_id IN (?)",
      [idsUsuarios]
    );
    // Líneas de la BOM (Fase 2c): después de las requisiciones que las piden y antes de
    // los ítems, los cambios de diseño y los expedientes a los que apuntan.
    await pool.query(
      `DELETE FROM bom_items
       WHERE expediente_id IN (SELECT id FROM expedientes_diseno WHERE proyecto_id IN (${proyectosE2E}))
          OR inventario_item_id IN (${itemsE2E})`,
      [...parametrosE2E, ...parametrosItems]
    );
    await pool.query(
      "DELETE FROM inventario_items WHERE created_by IN (?) OR codigo LIKE ?",
      parametrosItems
    );
    // Actas de entrega y de cierre de las pruebas (las crea tests/helpers/fase.js para
    // poder avanzar de fase), con sus ítems.
    for (const [items, acta] of [
      ["acta_items_verificados", "actas_cierre_satisfaccion"],
      ["acta_entrega_items", "actas_entrega_equipos"],
    ]) {
      await pool.query(
        `DELETE FROM ${items} WHERE acta_id IN (
           SELECT id FROM ${acta} WHERE proyecto_id IN (${proyectosE2E}))`,
        parametrosE2E
      );
      await pool.query(`DELETE FROM ${acta} WHERE proyecto_id IN (${proyectosE2E})`, parametrosE2E);
    }
    // Equipos y reportes de servicio de las pruebas (dependen de proyectos y
    // clientes); primero los parámetros medidos de esos reportes.
    await pool.query(
      `DELETE FROM parametros_medidos WHERE reporte_id IN (
         SELECT id FROM reportes_servicio_tecnico
          WHERE created_by IN (?) OR proyecto_id IN (${proyectosE2E}))`,
      [idsUsuarios, ...parametrosE2E]
    );
    // El cambio de diseño que nació de una falla en campo apunta a su reporte (Fase 4).
    await pool.query(
      `UPDATE cambios_diseno SET reporte_servicio_id = NULL WHERE reporte_servicio_id IN (
         SELECT id FROM reportes_servicio_tecnico
          WHERE created_by IN (?) OR proyecto_id IN (${proyectosE2E}))`,
      [idsUsuarios, ...parametrosE2E]
    );
    await pool.query(
      `DELETE FROM reportes_servicio_tecnico
       WHERE created_by IN (?) OR proyecto_id IN (${proyectosE2E})`,
      [idsUsuarios, ...parametrosE2E]
    );
    // Pruebas FAT de esos equipos (Fase 3a), antes que los equipos; sus criterios (Fase 7b),
    // antes que ellas.
    await pool.query(
      `DELETE c FROM pruebas_fat_criterios c JOIN pruebas_fat f ON f.id = c.prueba_fat_id
       WHERE f.created_by IN (?) OR f.equipo_id IN (
         SELECT id FROM equipos WHERE created_by IN (?) OR proyecto_id IN (${proyectosE2E}))`,
      [idsUsuarios, idsUsuarios, ...parametrosE2E]
    );
    await pool.query(
      `DELETE FROM pruebas_fat WHERE created_by IN (?) OR equipo_id IN (
         SELECT id FROM equipos WHERE created_by IN (?) OR proyecto_id IN (${proyectosE2E}))`,
      [idsUsuarios, idsUsuarios, ...parametrosE2E]
    );
    await pool.query(
      `DELETE FROM equipos WHERE created_by IN (?) OR proyecto_id IN (${proyectosE2E})`,
      [idsUsuarios, ...parametrosE2E]
    );
    await pool.query("DELETE FROM proveedores WHERE created_by IN (?) OR razon_social LIKE ?", [
      idsUsuarios,
      `${PREFIJO_DATOS_E2E}%`,
    ]);
    // Expedientes de diseño de las pruebas y sus secciones (antes que los proyectos). La
    // verificación apunta a su requisito (Fase 3b) y a su salida (Fase 6d): se borra antes.
    const expedientesE2E = `SELECT id FROM expedientes_diseno WHERE proyecto_id IN (${proyectosE2E})`;
    // La evaluación de impacto apunta a su cambio, y el cambio a su riesgo (Fase 6c).
    await pool.query(
      `DELETE i FROM cambios_diseno_impacto i JOIN cambios_diseno c ON c.id = i.cambio_id
        WHERE c.expediente_id IN (${expedientesE2E})`,
      parametrosE2E
    );
    for (const seccion of [
      "verificaciones",
      "requisitos_entrada",
      "salidas_diseno",
      "validaciones",
      "revisiones_diseno",
      "cambios_diseno",
      "riesgos_diseno",
      "transferencias",
      "planes_gestion_riesgos",
      "preliberacion_criterios",
      "configuraciones_modulo_logico", // Fase 6d
      "pruebas_modulo_logico", // Fase 6e
    ]) {
      await pool.query(
        `DELETE FROM ${seccion} WHERE expediente_id IN (${expedientesE2E})`,
        parametrosE2E
      );
    }
    // Modelos de los proyectos (Fase 3a): los de esos proyectos y los que usan sus expedientes.
    await pool.query(
      `DELETE FROM proyecto_modelos
       WHERE proyecto_id IN (${proyectosE2E}) OR expediente_id IN (${expedientesE2E})`,
      [...parametrosE2E, ...parametrosE2E]
    );
    await pool.query(
      `DELETE FROM expedientes_diseno WHERE proyecto_id IN (${proyectosE2E})`,
      parametrosE2E
    );
    await pool.query(
      `DELETE pa FROM proyecto_actividades pa
       JOIN proyectos p ON p.id = pa.proyecto_id
       WHERE p.responsable_id IN (?) OR p.nombre_proyecto LIKE ?`,
      [idsUsuarios, `${PREFIJO_DATOS_E2E}%`]
    );
    // Carpeta de Drive del proyecto: la crea la primera evidencia (p. ej. la de una actividad
    // crítica, Fase 7a).
    await pool.query(
      `DELETE FROM proyecto_drive_carpetas WHERE proyecto_id IN (${proyectosE2E})`,
      parametrosE2E
    );
    // Las cotizaciones apuntan a su proyecto (Fase 4): se sueltan antes.
    await pool.query(
      `UPDATE cotizaciones SET proyecto_id = NULL WHERE proyecto_id IN (${proyectosE2E})`,
      parametrosE2E
    );
    await pool.query(
      "DELETE FROM proyectos WHERE responsable_id IN (?) OR nombre_proyecto LIKE ?",
      [idsUsuarios, `${PREFIJO_DATOS_E2E}%`]
    );
    // Cotizaciones de esos clientes (después de los proyectos, que las referencian).
    const clientesE2E =
      "SELECT id FROM clientes WHERE created_by IN (?) OR nombre_razon_social LIKE ?";
    const cotizacionesE2E = `SELECT id FROM cotizaciones WHERE cliente_id IN (${clientesE2E})`;
    // ítems y requisitos del cliente (Fase 7d)
    for (const tabla of ["cotizacion_items", "cotizacion_requisitos"]) {
      await pool.query(
        `DELETE FROM ${tabla} WHERE cotizacion_id IN (${cotizacionesE2E})`,
        parametrosE2E
      );
    }
    await pool.query(
      `DELETE FROM cotizaciones WHERE cliente_id IN (${clientesE2E})`,
      parametrosE2E
    );
    await pool.query("DELETE FROM clientes WHERE created_by IN (?) OR nombre_razon_social LIKE ?", [
      idsUsuarios,
      `${PREFIJO_DATOS_E2E}%`,
    ]);
    // niveles de aprobación que crearon (Fase 7d: se agregan y se quitan); los de base no
    await pool.query("DELETE FROM niveles_aprobacion WHERE created_by IN (?) AND monto_desde > 0", [
      idsUsuarios,
    ]);
    await pool.query("UPDATE niveles_aprobacion SET updated_by = NULL WHERE updated_by IN (?)", [
      idsUsuarios,
    ]);
    await pool.query("DELETE FROM usuarios WHERE id IN (?)", [idsUsuarios]);
  } finally {
    await pool.end();
  }
};
