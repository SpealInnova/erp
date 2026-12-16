const { listarPaginado } = require("./consultaListado");

const COLUMNAS_FILA = `e.*, DATE_FORMAT(e.created_at, '%Y-%m-%d') AS creado,
  DATE_FORMAT(e.fecha_inicio_documentacion, '%Y-%m-%d') AS fecha_inicio_documentacion,
  pl.nombre AS responsable_planificacion_nombre,
  p.codigo_pry AS proyecto_codigo, p.nombre_proyecto AS proyecto_nombre,
  p.estado AS proyecto_estado, c.id AS cliente_id, c.nombre_razon_social AS cliente_nombre,
  u.nombre AS responsable_nombre, r.nombre AS proyecto_responsable_nombre,
  (SELECT MIN(q.id) FROM equipos q
    WHERE q.expediente_id = e.id AND q.deleted_at IS NULL) AS equipo_id,
  (SELECT COUNT(*) FROM equipos q
    WHERE q.expediente_id = e.id AND q.deleted_at IS NULL) AS equipos_fabricados,
  (SELECT COUNT(*) FROM proyecto_modelos m JOIN proyectos pm ON pm.id = m.proyecto_id
    WHERE m.expediente_id = e.id AND m.deleted_at IS NULL AND pm.deleted_at IS NULL)
    AS proyectos_que_lo_usan`;

const DESDE = `FROM expedientes_diseno e
  LEFT JOIN proyectos p ON p.id = e.proyecto_id
  LEFT JOIN clientes c ON c.id = p.cliente_id
  LEFT JOIN usuarios u ON u.id = e.responsable_diseno_id
  LEFT JOIN usuarios pl ON pl.id = e.responsable_planificacion_id
  LEFT JOIN usuarios r ON r.id = p.responsable_id`;

// Lo registrado en cada paso, con los datos que revisa
// dominio/liberacionExpediente.js.
const PASOS = {
  requisitos: ["requisitos_entrada", "requisito, fuente, criterio_aceptacion, evidencia, cumple"],
  salidas: ["salidas_diseno", "codigo_version, fecha, estado"],
  revisiones: ["revisiones_diseno", "fecha, hallazgos, acciones, cierre"],
  riesgos: [
    "riesgos_diseno",
    "peligro, situacion_peligrosa, severidad, probabilidad, control, verificacion_control, aceptable",
  ],
  // Desde la 3b la verificación va ligada a su requisito por id (requisito_id; si el requisito
  // se eliminó, cuenta como sin ligar) y la transferencia lleva el área de la lista (area).
  verificaciones: [
    "verificaciones",
    `(SELECT r.id FROM requisitos_entrada r
       WHERE r.id = verificaciones.requisito_id AND r.deleted_at IS NULL) AS requisito_id,
     requisito_verificado, metodo, criterio, resultado, evidencia, responsable_id, fecha`,
  ],
  validaciones: [
    "validaciones",
    "aspecto_validado, metodo, condicion_prueba, criterio_aceptacion, resultado, evidencia, responsable_id, fecha",
  ],
  cambios: ["cambios_diseno", "estado"],
  transferencias: ["transferencias", "area, area_receptora, fecha, cumple"],
  // Gestión de riesgos (Fase 6a): el plan FO-ID-009 y los criterios del FO-ID-010 marcados a
  // mano. El resultado de la lista va en el expediente (resultado_preliberacion).
  planes: [
    "planes_gestion_riesgos",
    "uso_previsto, mal_uso_previsible, fuentes_posproduccion, aprobado_en",
  ],
  criterios: ["preliberacion_criterios", "criterio, cumple, evidencia"],
  // Módulo lógico (Fase 6d): uno por expediente, con sus pruebas de funciones (Fase 6e).
  modulos: ["configuraciones_modulo_logico", "*"],
  pruebas_modulo: ["pruebas_modulo_logico", "funcion, resultado_obtenido, cumple"],
};

async function listarPasos(pool, ids) {
  const claves = Object.keys(PASOS);
  if (!ids.length) return Object.fromEntries(claves.map((clave) => [clave, []]));
  // Una consulta tras otra: en paralelo, cada petición tomaba todas las conexiones del pool
  // (son 13 listas desde la Fase 6e y el pool tiene 10).
  const listas = {};
  for (const clave of claves) {
    const [tabla, columnas] = PASOS[clave];
    const [filas] = await pool.query(
      `SELECT ${columnas === "*" ? "*" : `id, expediente_id, ${columnas}`} FROM ${tabla}
       WHERE deleted_at IS NULL AND expediente_id IN (?) ORDER BY id`,
      [ids]
    );
    listas[clave] = filas;
  }
  return listas;
}

async function contarPorAnio(pool, anio) {
  const [filas] = await pool.query(
    "SELECT COUNT(*) AS total FROM expedientes_diseno WHERE codigo_expediente LIKE ?",
    [`EXP-${anio}-%`]
  );
  return filas[0].total;
}

async function buscarPorCodigo(pool, codigo) {
  const [filas] = await pool.query(
    "SELECT id FROM expedientes_diseno WHERE codigo_expediente = ?",
    [codigo]
  );
  return filas[0] || null;
}

// Expedientes vigentes con modelo, para no repetir un modelo (Fase 3a). Se comparan en
// memoria con claveModelo (dominio/modelosProyecto.js): son decenas.
async function listarModelos(pool, excluirId = null) {
  const [filas] = await pool.query(
    `SELECT id, codigo_expediente, modelo, estado_liberacion FROM expedientes_diseno
     WHERE deleted_at IS NULL AND modelo IS NOT NULL AND modelo <> '' AND id <> ?`,
    [excluirId || 0]
  );
  return filas;
}

// Los textos de la planificación (Fase 6d) llegan con los del FO-ID-001.
// Códigos de diseño ya usados (Fase 7b). Un expediente eliminado ya no tiene código (softDelete
// lo libera); se leen igual por si alguno quedó. Se comparan en memoria con claveCodigoDiseno
// (dominio/trazabilidadDiseno.js).
async function listarCodigosDiseno(pool, excluirId = null) {
  const [filas] = await pool.query(
    `SELECT id, codigo_expediente, codigo_diseno, modelo, deleted_at FROM expedientes_diseno
     WHERE codigo_diseno IS NOT NULL AND id <> ?`,
    [excluirId || 0]
  );
  return filas;
}

async function crear(pool, datos) {
  const [resultado] = await pool.query(
    `INSERT INTO expedientes_diseno
      (codigo_expediente, proyecto_id, producto_nombre, modelo, codigo_diseno, capacidad_nominal,
       tecnologia, responsable_diseno_id, estado_liberacion, motivo_documentacion,
       etapas_aplicables, recursos_requeridos, criterios_aceptacion_generales, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      datos.codigo_expediente,
      datos.proyecto_id,
      datos.producto_nombre,
      datos.modelo || null,
      datos.codigo_diseno || null,
      datos.capacidad_nominal || null,
      datos.tecnologia || null,
      datos.responsable_diseno_id,
      datos.estado_liberacion,
      datos.motivo_documentacion || null,
      datos.etapas_aplicables || null,
      datos.recursos_requeridos || null,
      datos.criterios_aceptacion_generales || null,
      datos.created_by,
    ]
  );
  return resultado.insertId;
}

async function obtenerPorId(pool, id) {
  const [filas] = await pool.query(
    "SELECT * FROM expedientes_diseno WHERE id = ? AND deleted_at IS NULL",
    [id]
  );
  return filas[0] || null;
}

// Página de la lista (más recientes primero) con búsqueda por texto y estado;
// trae resueltos los nombres que la fila muestra. Devuelve { filas, total }.
async function listar(pool, { limite, offset, q, estado }) {
  return listarPaginado(pool, {
    columnas: COLUMNAS_FILA,
    desde: DESDE,
    condiciones: ["e.deleted_at IS NULL"],
    q,
    buscarEn: [
      "e.codigo_expediente",
      "e.producto_nombre",
      "e.modelo",
      "e.codigo_diseno",
      "p.codigo_pry",
      "p.nombre_proyecto",
      "c.nombre_razon_social",
    ],
    filtros: { "e.estado_liberacion": estado },
    orden: "e.id DESC",
    limite,
    offset,
  });
}

// Un solo expediente con las columnas de la lista.
async function obtenerFila(pool, id) {
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS_FILA} ${DESDE} WHERE e.id = ? AND e.deleted_at IS NULL`,
    [id]
  );
  return filas[0] || null;
}

async function actualizar(pool, id, datos) {
  const campos = Object.keys(datos);
  if (campos.length === 0) {
    return;
  }
  const asignaciones = campos.map((campo) => `${campo} = ?`).join(", ");
  const valores = campos.map((campo) => datos[campo]);
  await pool.query(`UPDATE expedientes_diseno SET ${asignaciones} WHERE id = ?`, [...valores, id]);
}

// restricciones: las de una liberación con restricciones (Fase 3b); NULL en otro estado.
async function actualizarEstado(pool, id, estado, restricciones = null) {
  await pool.query(
    "UPDATE expedientes_diseno SET estado_liberacion = ?, restricciones_liberacion = ? WHERE id = ?",
    [estado, restricciones, id]
  );
}

// Bloquea el expediente hasta el fin de la transacción: dos cambios aprobados a la vez no
// dejan la misma versión (Fase 3b).
async function bloquear(conexion, id) {
  const [filas] = await conexion.query(
    "SELECT id, version_diseno FROM expedientes_diseno WHERE id = ? FOR UPDATE",
    [id]
  );
  return filas[0] || null;
}

async function fijarVersion(conexion, id, version) {
  await conexion.query("UPDATE expedientes_diseno SET version_diseno = ? WHERE id = ?", [
    version,
    id,
  ]);
}

// Eliminar libera el código del diseño (Fase 7b): el índice único cuenta también los
// eliminados. El código queda en la auditoría de la eliminación.
async function softDelete(pool, id) {
  await pool.query(
    "UPDATE expedientes_diseno SET deleted_at = NOW(), codigo_diseno = NULL WHERE id = ?",
    [id]
  );
}

module.exports = {
  contarPorAnio,
  buscarPorCodigo,
  listarModelos,
  listarCodigosDiseno,
  crear,
  obtenerPorId,
  listar,
  obtenerFila,
  listarPasos,
  actualizar,
  actualizarEstado,
  bloquear,
  fijarVersion,
  softDelete,
};
