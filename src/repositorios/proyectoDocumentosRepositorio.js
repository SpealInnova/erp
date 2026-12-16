// Documentos de otros módulos que pertenecen a un proyecto. Solo lectura;
// las fechas salen como texto 'YYYY-MM-DD' para no depender de zonas horarias.
const { estadoDeModelos } = require("../dominio/modelosProyecto");
const proyectoModelosRepositorio = require("./proyectoModelosRepositorio");
const { ESTADOS: ESTADOS_EXPEDIENTE } = require("../dominio/estadoExpedienteDiseno");
const { ESTADOS: ESTADOS_OC } = require("../dominio/estadoOrdenCompra");
const { ESTADOS: ESTADOS_COTIZACION } = require("../dominio/estadoCotizacion");
const { ESTADOS: ESTADOS_REQUISICION } = require("../dominio/estadoRequisicion");
const { subtotalSql, totalSql } = require("./valorOrdenCompra");

const ESTADO_COTIZACION_ACEPTADA = ESTADOS_COTIZACION.ACEPTADA;

async function obtenerCotizacion(pool, cotizacionId) {
  const [filas] = await pool.query(
    `SELECT co.id, co.numero_cotizacion, co.estado, co.cliente_id,
            DATE_FORMAT(co.created_at, '%Y-%m-%d') AS creada,
            DATE_FORMAT(co.fecha_validez, '%Y-%m-%d') AS fecha_validez,
            COALESCE(SUM(ci.cantidad * ci.valor_unitario
              * (1 - ci.descuento_porcentaje / 100) * (1 + ci.iva_porcentaje / 100)), 0) AS valor
     FROM cotizaciones co
     LEFT JOIN cotizacion_items ci ON ci.cotizacion_id = co.id
     WHERE co.id = ? AND co.deleted_at IS NULL
     GROUP BY co.id, co.numero_cotizacion, co.estado, co.cliente_id, co.created_at, co.fecha_validez`,
    [cotizacionId]
  );
  return filas[0] ? { ...filas[0], valor: Number(filas[0].valor) } : null;
}

// Expedientes de los modelos del proyecto (Fase 3a): los diseñados en él y los reutilizados.
async function listarExpedientes(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT e.id, e.codigo_expediente, e.producto_nombre, e.modelo, m.cantidad,
            e.estado_liberacion, u.nombre AS responsable, (e.proyecto_id = m.proyecto_id) AS propio,
            DATE_FORMAT(e.created_at, '%Y-%m-%d') AS creado
     FROM proyecto_modelos m
     JOIN expedientes_diseno e ON e.id = m.expediente_id AND e.deleted_at IS NULL
     LEFT JOIN usuarios u ON u.id = e.responsable_diseno_id
     WHERE m.proyecto_id = ? AND m.deleted_at IS NULL
     ORDER BY m.id`,
    [proyectoId]
  );
  return filas.map((f) => ({ ...f, cantidad: Number(f.cantidad), propio: Boolean(f.propio) }));
}

async function listarRequisiciones(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT r.id, r.numero_requisicion, r.estado, r.procedencia, u.nombre AS solicitante,
            DATE_FORMAT(r.created_at, '%Y-%m-%d') AS creada,
            (SELECT COUNT(*) FROM requisicion_items ri WHERE ri.requisicion_id = r.id) AS items
     FROM requisiciones r
     LEFT JOIN usuarios u ON u.id = r.solicitante_id
     WHERE r.proyecto_id = ? AND r.deleted_at IS NULL
     ORDER BY r.created_at, r.id`,
    [proyectoId]
  );
  return filas.map((f) => ({ ...f, items: Number(f.items) }));
}

async function listarOrdenesCompra(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT oc.id, oc.numero_oc, oc.estado, pr.razon_social AS proveedor,
            r.id AS requisicion_id, r.numero_requisicion,
            DATE_FORMAT(oc.created_at, '%Y-%m-%d') AS creada,
            COALESCE(SUM(${totalSql("oci")}), 0) AS valor,
            COALESCE(SUM(${subtotalSql("oci")}), 0) AS subtotal
     FROM ordenes_compra oc
     JOIN requisiciones r ON r.id = oc.requisicion_id AND r.deleted_at IS NULL
     JOIN proveedores pr ON pr.id = oc.proveedor_id
     LEFT JOIN orden_compra_items oci ON oci.orden_compra_id = oc.id
     WHERE r.proyecto_id = ? AND oc.deleted_at IS NULL
     GROUP BY oc.id, oc.numero_oc, oc.estado, pr.razon_social, r.id, r.numero_requisicion, oc.created_at
     ORDER BY oc.created_at, oc.id`,
    [proyectoId]
  );
  return filas.map((f) => ({ ...f, valor: Number(f.valor), subtotal: Number(f.subtotal) }));
}

// Reportes del proyecto y también los de sus equipos registrados en otro
// proyecto (p. ej. un contrato de mantenimiento posterior del mismo cliente).
async function listarReportesServicio(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT r.id, r.numero_reporte, r.tipo_servicio, r.equipo_numero_serie, r.en_garantia,
            r.proyecto_id, pr.codigo_pry AS proyecto_codigo, r.cliente_id,
            q.proyecto_id AS proyecto_equipo_id, q.cliente_id AS cliente_equipo_id,
            u.nombre AS tecnico,
            DATE_FORMAT(r.fecha_servicio, '%Y-%m-%d') AS fecha_servicio,
            DATE_FORMAT(r.created_at, '%Y-%m-%d') AS creado
     FROM reportes_servicio_tecnico r
     JOIN proyectos pr ON pr.id = r.proyecto_id
     LEFT JOIN equipos q ON q.numero_serie = r.equipo_numero_serie
     LEFT JOIN usuarios u ON u.id = r.tecnico_responsable_id
     WHERE r.deleted_at IS NULL AND (r.proyecto_id = ? OR q.proyecto_id = ?)
     ORDER BY COALESCE(r.fecha_servicio, DATE(r.created_at)), r.id`,
    [proyectoId, proyectoId]
  );
  return filas.map((f) => ({ ...f, en_garantia: Boolean(f.en_garantia) }));
}

async function listarEquipos(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT id, numero_serie, descripcion, origen
     FROM equipos WHERE proyecto_id = ? AND deleted_at IS NULL
     ORDER BY numero_serie`,
    [proyectoId]
  );
  return filas;
}

async function listarActasEntrega(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT a.id, a.numero_acta, a.cliente_id, a.receptor_nombre,
            DATE_FORMAT(a.fecha_elaboracion, '%Y-%m-%d') AS fecha_elaboracion,
            (SELECT COUNT(*) FROM acta_entrega_items i WHERE i.acta_id = a.id) AS equipos,
            (SELECT COUNT(*) FROM acta_entrega_items i
              JOIN expedientes_diseno e ON e.id = i.expediente_id
              WHERE i.acta_id = a.id AND e.proyecto_id <> a.proyecto_id) AS equipos_de_otro_proyecto
     FROM actas_entrega_equipos a
     WHERE a.proyecto_id = ? AND a.deleted_at IS NULL
     ORDER BY a.fecha_elaboracion, a.id`,
    [proyectoId]
  );
  return filas.map((f) => ({
    ...f,
    equipos: Number(f.equipos),
    equipos_de_otro_proyecto: Number(f.equipos_de_otro_proyecto),
  }));
}

async function listarActasCierre(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT a.id, a.numero_acta, a.cliente_id, a.tipo_entrega, a.acta_entrega_id,
            ae.numero_acta AS acta_entrega_numero, ae.proyecto_id AS acta_entrega_proyecto_id,
            DATE_FORMAT(a.fecha_elaboracion, '%Y-%m-%d') AS fecha_elaboracion
     FROM actas_cierre_satisfaccion a
     LEFT JOIN actas_entrega_equipos ae ON ae.id = a.acta_entrega_id AND ae.deleted_at IS NULL
     WHERE a.proyecto_id = ? AND a.deleted_at IS NULL
     ORDER BY a.fecha_elaboracion, a.id`,
    [proyectoId]
  );
  return filas;
}

// Cuántos documentos de otros módulos dependen del proyecto (lo que impide
// eliminarlo). Actividades, equipo de trabajo y evidencias son del propio
// proyecto y no cuentan.
async function contarDocumentosEnlazados(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM expedientes_diseno WHERE proyecto_id = ? AND deleted_at IS NULL) AS expedientes,
       (SELECT COUNT(*) FROM requisiciones WHERE proyecto_id = ? AND deleted_at IS NULL) AS requisiciones,
       (SELECT COUNT(*) FROM ordenes_compra oc JOIN requisiciones r ON r.id = oc.requisicion_id
          WHERE r.proyecto_id = ? AND oc.deleted_at IS NULL) AS ordenes_compra,
       (SELECT COUNT(*) FROM reportes_servicio_tecnico WHERE proyecto_id = ? AND deleted_at IS NULL) AS reportes_servicio,
       (SELECT COUNT(*) FROM actas_entrega_equipos WHERE proyecto_id = ? AND deleted_at IS NULL) AS actas_entrega,
       (SELECT COUNT(*) FROM actas_cierre_satisfaccion WHERE proyecto_id = ? AND deleted_at IS NULL) AS actas_cierre,
       (SELECT COUNT(*) FROM equipos WHERE proyecto_id = ? AND deleted_at IS NULL) AS equipos`,
    Array(7).fill(proyectoId)
  );
  return Object.fromEntries(Object.entries(filas[0]).map(([k, v]) => [k, Number(v)]));
}

// Primer documento de cada clave de dominio/requisitosDeFase.js (id o null): lo que
// exigen las fases y con lo que se marcan solas las actividades. Liberado, equipos y FAT
// se cuentan sobre los modelos del proyecto (Fase 3a, dominio/modelosProyecto.js).
const OC_APROBADA = [ESTADOS_OC.APROBADA_PTE_PAGO, ESTADOS_OC.PAGA, ESTADOS_OC.CONTABILIZADA];

async function documentosDelProyecto(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT
       (SELECT id FROM proyectos WHERE id = ? AND deleted_at IS NULL) AS proyecto,
       (SELECT MIN(c.id) FROM proyectos p JOIN cotizaciones c
          ON (c.id = p.cotizacion_id OR c.proyecto_id = p.id)
          WHERE p.id = ? AND c.deleted_at IS NULL AND c.estado = ?) AS cotizacion_aceptada,
       (SELECT MIN(id) FROM requisiciones WHERE proyecto_id = ? AND deleted_at IS NULL) AS requisicion,
       (SELECT MIN(oc.id) FROM ordenes_compra oc JOIN requisiciones r ON r.id = oc.requisicion_id
          WHERE r.proyecto_id = ? AND oc.deleted_at IS NULL AND r.deleted_at IS NULL) AS orden_compra,
       (SELECT MIN(oc.id) FROM ordenes_compra oc JOIN requisiciones r ON r.id = oc.requisicion_id
          WHERE r.proyecto_id = ? AND oc.deleted_at IS NULL AND r.deleted_at IS NULL
            AND oc.estado IN (?)) AS oc_aprobada,
       (SELECT MIN(id) FROM actas_entrega_equipos WHERE proyecto_id = ? AND deleted_at IS NULL) AS acta_entrega,
       (SELECT MIN(id) FROM actas_cierre_satisfaccion WHERE proyecto_id = ? AND deleted_at IS NULL) AS acta_cierre`,
    [
      proyectoId,
      proyectoId,
      ESTADO_COTIZACION_ACEPTADA,
      proyectoId,
      proyectoId,
      proyectoId,
      OC_APROBADA,
      proyectoId,
      proyectoId,
    ]
  );
  const modelos = estadoDeModelos(
    await proyectoModelosRepositorio.datosParaFases(pool, proyectoId)
  );
  return {
    ...filas[0],
    expediente_liberado: modelos.expediente_liberado,
    equipo: modelos.equipo,
    fat_conforme: modelos.fat_conforme,
  };
}

// A qué documento lleva "Ir a…" de cada actividad (dominio/destinosActividades.js): el
// expediente pendiente (o el primero) de los modelos del proyecto, la requisición y la OC que
// siguen abiertas, el equipo con su serial y el primer reporte de servicio de cada tipo.
async function destinosDelProyecto(pool, proyectoId) {
  const [filas] = await pool.query(
    `SELECT
       (SELECT e.id FROM proyecto_modelos m
          JOIN expedientes_diseno e ON e.id = m.expediente_id AND e.deleted_at IS NULL
          WHERE m.proyecto_id = ? AND m.deleted_at IS NULL
          ORDER BY e.estado_liberacion = ? DESC, m.id LIMIT 1) AS expediente,
       (SELECT MIN(id) FROM requisiciones WHERE proyecto_id = ? AND deleted_at IS NULL
          AND estado <> ?) AS requisicion_abierta,
       (SELECT MIN(oc.id) FROM ordenes_compra oc JOIN requisiciones r ON r.id = oc.requisicion_id
          WHERE r.proyecto_id = ? AND oc.deleted_at IS NULL AND r.deleted_at IS NULL
            AND oc.estado <> ?) AS orden_compra_abierta,
       (SELECT numero_serie FROM equipos WHERE proyecto_id = ? AND deleted_at IS NULL
          ORDER BY id LIMIT 1) AS numero_serie`,
    [
      proyectoId,
      ESTADOS_EXPEDIENTE.PENDIENTE,
      proyectoId,
      ESTADOS_REQUISICION.CERRADA,
      proyectoId,
      ESTADOS_OC.CONTABILIZADA,
      proyectoId,
    ]
  );
  const [reportes] = await pool.query(
    `SELECT tipo_servicio, MIN(id) AS id FROM reportes_servicio_tecnico
     WHERE proyecto_id = ? AND deleted_at IS NULL GROUP BY tipo_servicio`,
    [proyectoId]
  );
  return {
    ...filas[0],
    reportes: Object.fromEntries(reportes.map((r) => [r.tipo_servicio, r.id])),
  };
}

// Lo que revisa el cierre verificado (Fase 7a, dominio/cierreProyecto.js): los documentos del
// proyecto más las críticas sin aprobar, las OC sin pagar y las requisiciones abiertas.
const OC_PAGADA = [ESTADOS_OC.PAGA, ESTADOS_OC.CONTABILIZADA];

async function hechosParaCierre(pool, proyectoId) {
  const documentos = await documentosDelProyecto(pool, proyectoId);
  const [[fila]] = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM proyecto_modelos
          WHERE proyecto_id = ? AND deleted_at IS NULL) AS lineas_modelo,
       (SELECT COUNT(*) FROM proyecto_actividades
          WHERE proyecto_id = ? AND deleted_at IS NULL AND es_critica = 1
            AND (estado <> 'completada' OR aprobada_en IS NULL)) AS criticas_sin_aprobar,
       (SELECT COUNT(*) FROM ordenes_compra oc JOIN requisiciones r ON r.id = oc.requisicion_id
          WHERE r.proyecto_id = ? AND oc.deleted_at IS NULL AND r.deleted_at IS NULL
            AND oc.estado NOT IN (?)) AS oc_sin_pagar,
       (SELECT COUNT(*) FROM requisiciones
          WHERE proyecto_id = ? AND deleted_at IS NULL AND estado <> ?) AS requisiciones_abiertas`,
    [proyectoId, proyectoId, proyectoId, OC_PAGADA, proyectoId, ESTADOS_REQUISICION.CERRADA]
  );
  return {
    ...documentos,
    con_modelos: Number(fila.lineas_modelo) > 0,
    criticas_sin_aprobar: Number(fila.criticas_sin_aprobar),
    oc_sin_pagar: Number(fila.oc_sin_pagar),
    requisiciones_abiertas: Number(fila.requisiciones_abiertas),
  };
}

module.exports = {
  documentosDelProyecto,
  hechosParaCierre,
  destinosDelProyecto,
  contarDocumentosEnlazados,
  obtenerCotizacion,
  listarExpedientes,
  listarRequisiciones,
  listarOrdenesCompra,
  listarReportesServicio,
  listarEquipos,
  listarActasEntrega,
  listarActasCierre,
};
