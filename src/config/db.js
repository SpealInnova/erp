const mysql = require("mysql2/promise");

// Conexiones inactivas que el pool guarda y por cuánto tiempo. Por defecto (sin las variables),
// las de mysql2: hasta 10 y 60 s. Las pruebas las bajan (tests/setup/pool.js): cada suite abre
// su pool y no lo cierra, y con las inactivas de todas la base se queda sin conexiones.
function opcionesInactivas() {
  const maxIdle = Number(process.env.DB_POOL_MAX_IDLE);
  const idleTimeout = Number(process.env.DB_POOL_IDLE_MS);
  return {
    ...(process.env.DB_POOL_MAX_IDLE && maxIdle >= 0 ? { maxIdle } : {}),
    ...(process.env.DB_POOL_IDLE_MS && idleTimeout > 0 ? { idleTimeout } : {}),
  };
}

function crearPool() {
  return mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: "utf8mb4",
    waitForConnections: true,
    connectionLimit: 10,
    ...opcionesInactivas(),
  });
}

module.exports = { crearPool };
