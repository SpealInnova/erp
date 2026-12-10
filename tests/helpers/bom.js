const { sufijoUnico } = require("./unico");

// Lista de materiales (Fase 2c): expedientes y cambios de diseño de prueba, y su
// limpieza. Las líneas de la BOM se crean por la API en cada prueba.

// El expediente es de un modelo (Fase 3a): el proyecto lo lleva con "equipos" equipos.
async function crearExpediente(
  pool,
  { proyectoId, responsableId, estado = "pendiente", equipos = 1 }
) {
  const s = sufijoUnico();
  const [r] = await pool.query("INSERT INTO expedientes_diseno SET ?", {
    codigo_expediente: `EXP-${s}`.slice(0, 20),
    proyecto_id: proyectoId,
    producto_nombre: "Equipo de prueba",
    modelo: `M-${s}`,
    responsable_diseno_id: responsableId,
    estado_liberacion: estado,
  });
  await agregarModelo(pool, { proyectoId, expedienteId: r.insertId, cantidad: equipos });
  return r.insertId;
}

// El proyecto lleva el modelo (línea de proyecto_modelos).
async function agregarModelo(pool, { proyectoId, expedienteId, cantidad = 1 }) {
  const [r] = await pool.query("INSERT INTO proyecto_modelos SET ?", {
    proyecto_id: proyectoId,
    expediente_id: expedienteId,
    cantidad,
  });
  return r.insertId;
}

async function crearCambio(pool, expedienteId, { numero = 1, estado = "aprobado" } = {}) {
  const [r] = await pool.query("INSERT INTO cambios_diseno SET ?", {
    expediente_id: expedienteId,
    numero,
    descripcion: "Cambio de prueba",
    estado,
  });
  return r.insertId;
}

// Borra las líneas de la BOM, los cambios y los expedientes. Las requisiciones que
// apuntan a la BOM se borran antes (helpers/compras.js, borrarCompras).
async function borrarBom(pool, expedienteIds) {
  if (!expedienteIds.length) return;
  await pool.query("DELETE FROM proyecto_modelos WHERE expediente_id IN (?)", [expedienteIds]);
  await pool.query("DELETE FROM bom_items WHERE expediente_id IN (?)", [expedienteIds]);
  await pool.query("DELETE FROM cambios_diseno WHERE expediente_id IN (?)", [expedienteIds]);
  await pool.query("DELETE FROM expedientes_diseno WHERE id IN (?)", [expedienteIds]);
}

module.exports = { crearExpediente, agregarModelo, crearCambio, borrarBom };
