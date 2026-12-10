const { ESTADOS: ESTADOS_EXPEDIENTE } = require("./estadoExpedienteDiseno");
const { normal } = require("./liberacionExpediente");
const { ErrorModeloNoCabe } = require("./erroresModelos");

/* Modelos del proyecto, equipos fabricados y FAT por equipo (Fase 3a). Única fuente de
   las reglas; la usan el servicio, los requisitos de fase (por documentosDelProyecto) y
   el auditor de desconexiones.

   Decisiones del usuario (2026-12-09):
   - el expediente de diseño es del modelo y se reutiliza: el proyecto dice qué modelos
     lleva y cuántos equipos de cada uno (proyecto_modelos); un segundo expediente del
     mismo modelo no se crea;
   - cada equipo fabricado tiene su serial en el registro de equipos;
   - cada equipo tiene su prueba FAT; cuenta la última. */

const LIBERADOS = [ESTADOS_EXPEDIENTE.APROBADO, ESTADOS_EXPEDIENTE.APROBADO_CON_RESTRICCIONES];
const RESULTADOS_FAT = { CONFORME: "conforme", NO_CONFORME: "no_conforme" };

const estaLiberado = (estado) => LIBERADOS.includes(estado);

// Clave para no repetir un modelo: sin tildes ni mayúsculas, con los espacios colapsados.
function claveModelo(modelo) {
  return normal(modelo).replace(/\s+/g, " ");
}

// Un expediente rechazado no se usa en un proyecto (su diseño no está aprobado).
function exigirExpedienteUsable(expediente) {
  if (expediente.estado_liberacion === ESTADOS_EXPEDIENTE.RECHAZADO) {
    throw new ErrorModeloNoCabe(
      `El expediente ${expediente.codigo_expediente} está rechazado: su modelo no se usa en proyectos.`
    );
  }
}

// La cantidad no baja de los equipos ya registrados.
function exigirCantidad(linea, cantidad, registrados) {
  if (Number(cantidad) < Number(registrados)) {
    throw new ErrorModeloNoCabe(
      `${linea.codigo_expediente} ya tiene ${registrados} equipos registrados en el proyecto: la cantidad no puede ser menor.`
    );
  }
}

// Un modelo con equipos registrados o con compras de su BOM en el proyecto no se quita.
function exigirQuitable(linea, { registrados, pedidas }) {
  if (registrados > 0) {
    throw new ErrorModeloNoCabe(
      `${linea.codigo_expediente} tiene ${registrados} equipos registrados en el proyecto: no se puede quitar.`
    );
  }
  if (pedidas > 0) {
    throw new ErrorModeloNoCabe(
      `Hay requisiciones del proyecto con materiales de la lista de ${linea.codigo_expediente}: no se puede quitar.`
    );
  }
}

// Un equipo se registra con el expediente liberado y hasta la cantidad del modelo.
function exigirPuedeRegistrarEquipo(linea, registrados) {
  if (!estaLiberado(linea.estado_liberacion)) {
    throw new ErrorModeloNoCabe(
      `El expediente ${linea.codigo_expediente} aún no está liberado: sus equipos se registran después de liberar el diseño.`
    );
  }
  if (Number(registrados) >= Number(linea.cantidad)) {
    throw new ErrorModeloNoCabe(
      `Ya están registrados los ${linea.cantidad} equipos de ${linea.codigo_expediente}: sube la cantidad del modelo para registrar otro.`
    );
  }
}

// Última FAT de cada equipo (la de fecha más reciente; a igual fecha, la última creada).
function ultimaFatPorEquipo(fats) {
  const ultimas = new Map();
  fats.forEach((fat) => {
    const previa = ultimas.get(Number(fat.equipo_id));
    const masReciente =
      !previa ||
      String(fat.fecha) > String(previa.fecha) ||
      (String(fat.fecha) === String(previa.fecha) && Number(fat.id) > Number(previa.id));
    if (masReciente) ultimas.set(Number(fat.equipo_id), fat);
  });
  return ultimas;
}

const minimo = (ids) => (ids.length ? Math.min(...ids.map(Number)) : null);

/**
 * Cómo van los modelos del proyecto, para sus fases y para la pantalla.
 * lineas: [{ id, expediente_id, cantidad, estado_liberacion }]
 * equipos: equipos del proyecto con expediente [{ id, expediente_id }]
 * fats: pruebas FAT de esos equipos [{ id, equipo_id, fecha, resultado }]
 * Devuelve los hechos de requisitosDeFase.js (id o null) y el avance de cada línea.
 */
function estadoDeModelos({ lineas, equipos, fats }) {
  const ultimas = ultimaFatPorEquipo(fats);
  const conforme = (equipo) => {
    const fat = ultimas.get(Number(equipo.id));
    return Boolean(fat) && fat.resultado === RESULTADOS_FAT.CONFORME;
  };
  const avance = lineas.map((linea) => {
    const suyos = equipos.filter((e) => Number(e.expediente_id) === Number(linea.expediente_id));
    return {
      linea_id: linea.id,
      registrados: suyos.length,
      faltan: Math.max(Number(linea.cantidad) - suyos.length, 0),
      fat_conformes: suyos.filter(conforme).length,
    };
  });
  const hayLineas = lineas.length > 0;
  const todasLiberadas = hayLineas && lineas.every((l) => estaLiberado(l.estado_liberacion));
  const todosRegistrados = hayLineas && avance.every((a) => a.faltan === 0);
  const deLineas = equipos.filter((e) =>
    lineas.some((l) => Number(l.expediente_id) === Number(e.expediente_id))
  );
  const todosConforme = todosRegistrados && deLineas.length > 0 && deLineas.every(conforme);
  return {
    expediente_liberado: todasLiberadas ? minimo(lineas.map((l) => l.expediente_id)) : null,
    equipo: todosRegistrados ? minimo(deLineas.map((e) => e.id)) : null,
    fat_conforme: todosConforme ? minimo(deLineas.map((e) => e.id)) : null,
    avance,
  };
}

module.exports = {
  LIBERADOS,
  RESULTADOS_FAT,
  estaLiberado,
  claveModelo,
  exigirExpedienteUsable,
  exigirCantidad,
  exigirQuitable,
  exigirPuedeRegistrarEquipo,
  ultimaFatPorEquipo,
  estadoDeModelos,
};
