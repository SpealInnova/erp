// Jest (setupFiles): cada suite abre pools que no cierra (crearApp y los suyos). Con las
// conexiones inactivas de todos, la base de prueba llega a su máximo ("Too many connections").
// Aquí cada pool guarda a lo sumo 1 inactiva y la suelta a los 2 s (src/config/db.js).
process.env.DB_POOL_MAX_IDLE = process.env.DB_POOL_MAX_IDLE || "1";
process.env.DB_POOL_IDLE_MS = process.env.DB_POOL_IDLE_MS || "2000";
