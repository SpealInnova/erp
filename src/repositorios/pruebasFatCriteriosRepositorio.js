// Criterios de cada prueba FAT (Fase 7b, dominio/fatCriterios.js): copia del protocolo con el
// valor medido y si cumple. No se editan: repetir la prueba es otra FAT.

// Lo que arma el protocolo: requisitos de entrada y validaciones vivos del expediente.
async function fuentesDelProtocolo(pool, expedienteId) {
  const [requisitos] = await pool.query(
    `SELECT id, requisito, valor, criterio_aceptacion FROM requisitos_entrada
     WHERE expediente_id = ? AND deleted_at IS NULL ORDER BY id`,
    [expedienteId]
  );
  const [validaciones] = await pool.query(
    `SELECT id, aspecto_validado, criterio_aceptacion FROM validaciones
     WHERE expediente_id = ? AND deleted_at IS NULL ORDER BY id`,
    [expedienteId]
  );
  return { requisitos, validaciones };
}

// conexion: la de la transacción que crea la FAT.
async function crearMuchos(conexion, pruebaFatId, filas, usuarioId) {
  if (filas.length === 0) return;
  await conexion.query(
    `INSERT INTO pruebas_fat_criterios
      (prueba_fat_id, origen, origen_id, criterio, valor_esperado, criterio_aceptacion,
       valor_medido, cumple, observaciones, created_by)
     VALUES ?`,
    [
      filas.map((f) => [
        pruebaFatId,
        f.origen,
        f.origen_id,
        f.criterio,
        f.valor_esperado,
        f.criterio_aceptacion,
        f.valor_medido,
        f.cumple,
        f.observaciones,
        usuarioId,
      ]),
    ]
  );
}

async function listarPorPruebas(pool, pruebaIds) {
  if (pruebaIds.length === 0) return [];
  const [filas] = await pool.query(
    `SELECT id, prueba_fat_id, origen, origen_id, criterio, valor_esperado, criterio_aceptacion,
            valor_medido, cumple, observaciones
     FROM pruebas_fat_criterios WHERE prueba_fat_id IN (?) ORDER BY prueba_fat_id, id`,
    [pruebaIds]
  );
  return filas;
}

module.exports = { fuentesDelProtocolo, crearMuchos, listarPorPruebas };
