const equiposRepositorio = require("../repositorios/equiposRepositorio");
const pruebasFatRepositorio = require("../repositorios/pruebasFatRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const clientesRepositorio = require("../repositorios/clientesRepositorio");
const produccionRepositorio = require("../repositorios/produccionRepositorio");
const periodosTrabajoRepositorio = require("../repositorios/periodosTrabajoRepositorio");
const { minutosTrabajados } = require("../dominio/tiempoTrabajado");
const auditoria = require("./auditoria");
const { aLimites } = require("../repositorios/consultaListado");
const coherencia = require("./coherenciaProyecto");
const {
  ErrorEquipoNoEncontrado,
  ErrorNumeroSerieEnUso,
  ErrorEquipoDeExpediente,
  ErrorEquipoConReportes,
} = require("../dominio/erroresEquipos");
const {
  ErrorClienteNoExiste,
  ErrorProyectoNoExiste,
} = require("../dominio/erroresReportesServicioTecnico");

// Registro de equipos instalados. Hay dos orígenes:
// - "expediente": equipo fabricado de un modelo del proyecto (Fase 3a); se registra en
//   "Equipos a fabricar" de la ficha del proyecto con su serial (crearEquipoDeModelo).
// - "historico": equipos anteriores al ERP, sin expediente, que se registran
//   a mano para poder hacerles reportes de servicio y tener su trazabilidad.
const TABLA = "equipos";

// Página del registro con filtros y búsqueda; devuelve { filas, total }.
async function listarEquipos(pool, { pagina, tamanoPagina, ...filtros }) {
  return equiposRepositorio.listar(pool, { ...filtros, ...aLimites({ pagina, tamanoPagina }) });
}

// Fase 8a-2: las tareas de fabricación del equipo, con quién trabajó y cuánto tiempo.
async function fabricacion(pool, equipoId, ahora = new Date()) {
  const tareas = await produccionRepositorio.listarFabricacionDeEquipo(pool, equipoId);
  const periodos = await periodosTrabajoRepositorio.listarPorActividades(
    pool,
    tareas.map((t) => t.id)
  );
  return tareas.map((tarea) => {
    const suyos = periodos.filter((p) => p.actividad_id === tarea.id);
    return {
      ...tarea,
      minutos_trabajados: minutosTrabajados(suyos, ahora),
      trabajaron: [...new Set(suyos.map((p) => p.usuario_nombre))],
    };
  });
}

async function obtenerEquipo(pool, id) {
  const equipo = await equiposRepositorio.obtenerPorId(pool, id);
  if (!equipo) {
    throw new ErrorEquipoNoEncontrado();
  }
  const reportes = await equiposRepositorio.listarReportes(pool, equipo.numero_serie);
  const fat = await pruebasFatRepositorio.listarPorEquipos(pool, [equipo.id]);
  return {
    ...equipo,
    historial_reportes: reportes,
    historial_fat: fat,
    fabricacion: await fabricacion(pool, equipo.id),
  };
}

// exigirActivo: el equipo queda en un proyecto nuevo para él (al registrarlo o
// al cambiarlo de proyecto); editar otros datos de uno ya cerrado sí se puede.
async function validarClienteYProyecto(pool, clienteId, proyectoId, { exigirActivo = true } = {}) {
  const cliente = await clientesRepositorio.obtenerPorId(pool, clienteId);
  if (!cliente) {
    throw new ErrorClienteNoExiste();
  }
  const proyecto = await proyectosRepositorio.obtenerPorId(pool, proyectoId);
  if (!proyecto) {
    throw new ErrorProyectoNoExiste();
  }
  if (exigirActivo) coherencia.exigirProyectoActivo(proyecto);
  await coherencia.exigirClienteDelProyecto(pool, proyecto, clienteId);
}

async function exigirSerialLibre(pool, numeroSerie, equipoIdPropio = null) {
  const existente = await equiposRepositorio.buscarPorNumeroSerie(pool, numeroSerie, {
    incluirEliminados: true,
  });
  if (existente && existente.id !== equipoIdPropio) {
    throw new ErrorNumeroSerieEnUso(numeroSerie);
  }
}

async function crearEquipoHistorico(pool, datos, usuarioId) {
  await validarClienteYProyecto(pool, datos.cliente_id, datos.proyecto_id);
  await exigirSerialLibre(pool, datos.numero_serie);

  const id = await equiposRepositorio.crear(pool, {
    ...datos,
    origen: "historico",
    created_by: usuarioId,
  });
  const equipo = await equiposRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: equipo,
  });
  return equipo;
}

// De un equipo fabricado (de un expediente) solo se corrigen estos datos: el cliente, el
// proyecto, la descripción y el modelo salen del proyecto y del expediente.
const CAMPOS_DE_FABRICADO = ["numero_serie", "marca", "fecha_fabricacion", "fecha_instalacion"];

async function actualizarEquipo(pool, id, datos, usuarioId) {
  const anterior = await equiposRepositorio.obtenerPorId(pool, id);
  if (!anterior) {
    throw new ErrorEquipoNoEncontrado();
  }
  if (
    anterior.origen !== "historico" &&
    Object.keys(datos).some((campo) => !CAMPOS_DE_FABRICADO.includes(campo))
  ) {
    throw new ErrorEquipoDeExpediente();
  }
  if (datos.cliente_id || datos.proyecto_id) {
    await validarClienteYProyecto(
      pool,
      datos.cliente_id || anterior.cliente_id,
      datos.proyecto_id || anterior.proyecto_id,
      { exigirActivo: coherencia.cambiaDeProyecto(datos, anterior) }
    );
  }
  if (datos.numero_serie && datos.numero_serie !== anterior.numero_serie) {
    if ((await equiposRepositorio.contarReportes(pool, anterior.numero_serie)) > 0) {
      throw new ErrorEquipoConReportes(anterior.numero_serie);
    }
    await exigirSerialLibre(pool, datos.numero_serie, id);
  }

  await equiposRepositorio.actualizar(pool, id, datos);
  const actualizado = await equiposRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizado,
  });
  return actualizado;
}

// Equipo fabricado de un modelo del proyecto (Fase 3a): cliente, descripción y modelo
// salen del proyecto y del expediente. "linea" es la de proyecto_modelos con su
// expediente; las reglas de cantidad y liberación las aplica proyectoModelos.js.
async function crearEquipoDeModelo(pool, { proyecto, linea, datos }, usuarioId) {
  coherencia.exigirProyectoActivo(proyecto);
  await exigirSerialLibre(pool, datos.numero_serie);
  const id = await equiposRepositorio.crear(pool, {
    numero_serie: datos.numero_serie,
    cliente_id: proyecto.cliente_id,
    proyecto_id: proyecto.id,
    expediente_id: linea.expediente_id,
    // La versión vigente del diseño al registrarlo (Fase 3b).
    version_diseno: linea.version_diseno,
    descripcion: linea.producto_nombre,
    modelo: linea.modelo || null,
    fecha_fabricacion: datos.fecha_fabricacion || null,
    origen: "expediente",
    created_by: usuarioId,
  });
  const equipo = await equiposRepositorio.obtenerPorId(pool, id);
  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: equipo,
  });
  return equipo;
}

module.exports = {
  listarEquipos,
  obtenerEquipo,
  crearEquipoHistorico,
  crearEquipoDeModelo,
  actualizarEquipo,
};
