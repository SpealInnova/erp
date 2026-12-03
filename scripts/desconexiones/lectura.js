// Conexión de SOLO LECTURA para el auditor de desconexiones.
//
// - La sesión se abre con SET SESSION TRANSACTION READ ONLY: la base rechaza cualquier escritura.
// - Además, leer() solo acepta una sentencia SELECT (o WITH ... SELECT); cualquier otra cosa se
//   rechaza antes de enviarla.
// - local: variables DB_* (como la aplicación). staging / produccion: AUDITORIA_STAGING_* o
//   AUDITORIA_PROD_* del archivo ~/.erp-auditoria.env (fuera del repositorio; AUDITORIA_ARCHIVO
//   cambia la ruta). Las credenciales nunca se imprimen.

const os = require("os");
const path = require("path");
const mysql = require("mysql2/promise");

const PREFIJOS = { staging: "AUDITORIA_STAGING", produccion: "AUDITORIA_PROD" };
const ENTORNOS = ["local", ...Object.keys(PREFIJOS)];

// Una sola sentencia de lectura: empieza por SELECT o WITH y no trae otra detrás.
function esSoloLectura(sql) {
  const limpio = String(sql)
    .replace(/--[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .trim()
    .replace(/;\s*$/, "");
  if (!/^(select|with)\b/i.test(limpio)) return false;
  if (limpio.includes(";")) return false;
  return !/\b(insert|update|delete|replace|drop|alter|create|truncate|grant|revoke|lock|call|set|load|handler|rename)\b\s/i.test(
    limpio.replace(/'[^']*'/g, "''")
  );
}

function datosDeConexion(entorno) {
  if (!ENTORNOS.includes(entorno)) {
    throw new Error(`Entorno desconocido: "${entorno}". Usa: ${ENTORNOS.join(", ")}.`);
  }
  if (entorno === "local") {
    return {
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT) || 3306,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
    };
  }
  const archivo = process.env.AUDITORIA_ARCHIVO || path.join(os.homedir(), ".erp-auditoria.env");
  require("dotenv").config({ path: archivo, quiet: true });
  const p = PREFIJOS[entorno];
  const datos = {
    host: process.env[`${p}_HOST`],
    port: Number(process.env[`${p}_PORT`]) || 3306,
    user: process.env[`${p}_USER`],
    password: process.env[`${p}_PASSWORD`],
    database: process.env[`${p}_NAME`],
  };
  const faltan = ["HOST", "USER", "PASSWORD", "NAME"].filter((k) => !process.env[`${p}_${k}`]);
  if (faltan.length) {
    throw new Error(
      `Faltan ${faltan.map((k) => `${p}_${k}`).join(", ")} en ${archivo} (o en el entorno).`
    );
  }
  return datos;
}

async function conectar(entorno) {
  const datos = datosDeConexion(entorno);
  const destino = `base ${datos.database} en ${datos.host}:${datos.port}`;
  let conexion;
  try {
    conexion = await mysql.createConnection({
      ...datos,
      charset: "utf8mb4",
      connectTimeout: 20000,
      multipleStatements: false,
    });
  } catch (error) {
    // Dice a dónde intentó conectar (nunca el usuario ni la contraseña).
    throw new Error(`${error.message} (${entorno} · ${destino})`, { cause: error });
  }
  await conexion.query("SET SESSION TRANSACTION READ ONLY");
  async function leer(sql, parametros = []) {
    if (!esSoloLectura(sql)) {
      throw new Error("El auditor solo ejecuta una sentencia SELECT por vez.");
    }
    const [filas] = await conexion.query(sql, parametros);
    return filas;
  }
  return {
    leer,
    descripcion: `${entorno} · base ${datos.database} en ${datos.host}`,
    cerrar: () => conexion.end(),
  };
}

module.exports = { conectar, esSoloLectura, ENTORNOS };
