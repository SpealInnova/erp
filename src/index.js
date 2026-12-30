const { crearApp } = require("./app");
const { crearPool } = require("./config/db");
const { ejecutarMigraciones } = require("./migrador");
const { programarAvisos } = require("./servicios/avisosActividades");
const { programarCopias } = require("./servicios/copiasSeguridad");
const { programarSellado } = require("./servicios/integridadAuditoria");
const { programarAvisosProduccion } = require("./servicios/avisosProduccion");

const PORT = process.env.PORT || 3000;
const APP_ENV = process.env.APP_ENV || "desconocido";

async function iniciar() {
  const poolMigraciones = crearPool();
  try {
    await ejecutarMigraciones(poolMigraciones);
    console.log("Migraciones al día.");
  } finally {
    await poolMigraciones.end();
  }

  const app = crearApp();
  app.listen(PORT, () => {
    console.log(`SPEAL Project Control (${APP_ENV}) escuchando en puerto ${PORT}`);
  });
  programarAvisos(app.locals.pool);
  // Copia diaria a Drive: solo donde COPIAS_DIARIAS=1 (producción).
  programarCopias(app.locals.pool);
  // Encadena cada minuto los registros nuevos de la auditoría (Fase 7e).
  programarSellado(app.locals.pool);
  // Cada 10 minutos avisa de los periodos de trabajo abiertos fuera de la jornada (Fase 8a-2).
  programarAvisosProduccion(app.locals.pool);
}

iniciar().catch((error) => {
  console.error("No se pudo iniciar la aplicación (fallo en migraciones):", error);
  process.exit(1);
});
