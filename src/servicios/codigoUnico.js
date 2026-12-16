const MAX_INTENTOS = 5;

// Los códigos consecutivos (PRY-, COT-, OC-, EXP-, RST-, AEE-, ACS-) se
// calculan contando los existentes y luego se insertan: si dos personas crean
// un documento en el mismo instante, ambas pueden calcular el mismo código y
// la segunda fallaba con un error interno. Si la base de datos rechaza el
// código por repetido (su índice único), se calcula otro y se reintenta.
// El índice se compara completo: "uq_expedientes_codigo" no es "uq_expedientes_codigo_diseno"
// (MariaDB dice "for key 'indice'"; MySQL 8, "for key 'tabla.indice'").
function indiceDuplicado(error) {
  if (!error || error.code !== "ER_DUP_ENTRY") return null;
  const m = /for key '(?:[^']*\.)?([^'.]+)'/.exec(String(error.sqlMessage || error.message));
  return m ? m[1] : null;
}

async function insertarConCodigoUnico(indiceUnico, generarCodigo, insertar) {
  for (let intento = 1; ; intento += 1) {
    const codigo = await generarCodigo();
    try {
      return await insertar(codigo);
    } catch (error) {
      const codigoRepetido = indiceDuplicado(error) === indiceUnico;
      if (!codigoRepetido || intento >= MAX_INTENTOS) throw error;
    }
  }
}

module.exports = { insertarConCodigoUnico, indiceDuplicado, MAX_INTENTOS };
