/* Sellos de la auditoría (reglas en dominio/cadenaAuditoria.js). */

// Huella del contenido de un registro. La calcula la base al insertarlo (con los valores que
// quedan guardados) y al comprobarlo; la migración 138 usa la misma expresión.
const HUELLA_SQL = `SHA2(CONCAT_WS('|', tabla, registro_id, accion, COALESCE(usuario_id, '-'),
    COALESCE(CHAR_LENGTH(datos_anteriores), '-'), COALESCE(datos_anteriores, ''),
    COALESCE(CHAR_LENGTH(datos_nuevos), '-'), COALESCE(datos_nuevos, '')), 256)`;

// La fecha como texto: no depende de la zona horaria de la conexión.
const COLUMNAS = `id, DATE_FORMAT(creado_en, '%Y-%m-%d %H:%i:%s') AS creado_en,
    hash_anterior, hash, ${HUELLA_SQL} AS huella`;

// El registro con el que empieza la cadena (migración 138).
async function idInicio(db) {
  const [filas] = await db.query(
    "SELECT MIN(id) AS id FROM auditoria WHERE tabla = 'auditoria' AND registro_id = 0"
  );
  return filas[0].id;
}

// Un solo sellado a la vez: quien bloquea el inicio de la cadena, sella.
async function bloquearInicio(conexion, inicioId) {
  await conexion.query("SELECT id FROM auditoria WHERE id = ? FOR UPDATE", [inicioId]);
}

// Hash del último registro de la cadena: el que nadie lleva como anterior.
async function ultimoHash(conexion) {
  const [filas] = await conexion.query(
    `SELECT a.hash
     FROM auditoria a LEFT JOIN auditoria s ON s.hash_anterior = a.hash
     WHERE a.hash_anterior IS NOT NULL AND s.id IS NULL
     ORDER BY a.id DESC LIMIT 1`
  );
  return filas.length ? filas[0].hash : null;
}

// Registros por sellar: los que traen su huella intacta y los anteriores al inicio. El de inicio
// va aparte, porque es el primero de la cadena.
async function pendientes(conexion, inicioId, limite) {
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS}
     FROM auditoria
     WHERE hash_anterior IS NULL AND id <> ?
       AND ((hash IS NULL AND id < ?) OR hash = ${HUELLA_SQL})
     ORDER BY id LIMIT ?`,
    [inicioId, inicioId, limite]
  );
  return filas;
}

async function inicioPendiente(conexion, inicioId) {
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS} FROM auditoria
     WHERE id = ? AND hash_anterior IS NULL AND hash = ${HUELLA_SQL}`,
    [inicioId]
  );
  return filas[0] || null;
}

async function sellar(conexion, { id, hash_anterior: hashAnterior, hash }) {
  await conexion.query(
    "UPDATE auditoria SET hash_anterior = ?, hash = ? WHERE id = ? AND hash_anterior IS NULL",
    [hashAnterior, hash, id]
  );
}

// Toda la auditoría, sin los datos: solo lo que hace falta para comprobarla.
async function todos(db) {
  const [filas] = await db.query(`SELECT ${COLUMNAS} FROM auditoria ORDER BY id`);
  return filas;
}

async function registroConHash(db, hash) {
  const [filas] = await db.query(
    "SELECT id FROM auditoria WHERE hash = ? AND hash_anterior IS NOT NULL",
    [hash]
  );
  return filas.length ? filas[0].id : null;
}

module.exports = {
  HUELLA_SQL,
  idInicio,
  bloquearInicio,
  ultimoHash,
  pendientes,
  inicioPendiente,
  sellar,
  todos,
  registroConHash,
};
