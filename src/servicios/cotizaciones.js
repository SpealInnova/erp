const cotizacionesRepositorio = require("../repositorios/cotizacionesRepositorio");
const cotizacionItemsRepositorio = require("../repositorios/cotizacionItemsRepositorio");
const cotizacionRequisitosRepositorio = require("../repositorios/cotizacionRequisitosRepositorio");
const nivelesAprobacion = require("./nivelesAprobacion");
const { DOCUMENTOS } = require("../dominio/nivelesAprobacion");
const { completarResumen, sinCosto: esSinCosto } = require("../dominio/margenCotizacion");
const clientesRepositorio = require("../repositorios/clientesRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const proyectosRepositorio = require("../repositorios/proyectosRepositorio");
const proyectoCotizaciones = require("./proyectoCotizaciones");
const coherencia = require("./coherenciaProyecto");
const comercial = require("../dominio/comercialEntrega");
const { ErrorProyectoNoEncontrado } = require("../dominio/erroresProyectos");
const auditoria = require("./auditoria");
const { aLimites } = require("../repositorios/consultaListado");
const { insertarConCodigoUnico } = require("./codigoUnico");
const versiones = require("./versiones");
const { exigirPermiso } = require("./autorizacion");
const { ErrorEliminacionBloqueada } = require("../dominio/erroresVersiones");
const { formatearCodigoCot } = require("../dominio/codigoCotizacion");
const { transicionar, ESTADOS } = require("../dominio/estadoCotizacion");
const { faltantesCotizacion } = require("../dominio/datosObligatorios");
const {
  ErrorCotizacionNoEncontrada,
  ErrorClienteNoExiste,
  ErrorAsesorNoExiste,
  ErrorCotizacionNoEditable,
  ErrorItemsVacios,
  ErrorDatosIncompletos,
} = require("../dominio/erroresCotizaciones");

const TABLA = "cotizaciones";
const MAX_INTENTOS_CODIGO = 3;

async function generarNumeroCotizacion(pool) {
  const anio = new Date().getFullYear();
  const cantidadBase = await cotizacionesRepositorio.contarPorAnio(pool, anio);

  for (let intento = 0; intento < MAX_INTENTOS_CODIGO; intento += 1) {
    const candidato = formatearCodigoCot(anio, cantidadBase + 1 + intento);
    const existente = await cotizacionesRepositorio.buscarPorNumero(pool, candidato);
    if (!existente) {
      return candidato;
    }
  }
  throw new Error("No se pudo generar un número de cotización único");
}

async function obtenerConItems(pool, id) {
  const cotizacion = await cotizacionesRepositorio.obtenerPorId(pool, id);
  if (!cotizacion) {
    throw new ErrorCotizacionNoEncontrada();
  }
  const items = await cotizacionItemsRepositorio.listarPorCotizacion(pool, id);
  // Fase 7d: los requisitos del cliente van con la cotización (y en la foto de cada versión).
  const requisitos = await cotizacionRequisitosRepositorio.listarPorCotizacion(pool, id);
  return { ...cotizacion, items, requisitos };
}

async function crearCotizacion(pool, datos, usuarioId) {
  if (!datos.items || datos.items.length === 0) {
    throw new ErrorItemsVacios();
  }
  const cliente = await clientesRepositorio.obtenerPorId(pool, datos.cliente_id);
  if (!cliente) {
    throw new ErrorClienteNoExiste();
  }
  const asesor = await usuariosRepositorio.buscarPorId(pool, datos.asesor_comercial_id);
  if (!asesor) {
    throw new ErrorAsesorNoExiste();
  }
  // Cotización adicional de un proyecto (Fase 4): del mismo cliente y con el proyecto activo.
  if (datos.proyecto_id) {
    const proyecto = await proyectosRepositorio.obtenerPorId(pool, datos.proyecto_id);
    if (!proyecto) throw new ErrorProyectoNoEncontrado();
    coherencia.exigirProyectoActivo(proyecto);
    comercial.exigirCotizacionLigable(
      { numero_cotizacion: "nueva", cliente_id: datos.cliente_id, proyecto_id: null },
      proyecto
    );
  }

  const id = await insertarConCodigoUnico(
    "uq_cotizaciones_numero",
    () => generarNumeroCotizacion(pool),
    (numero) =>
      cotizacionesRepositorio.crear(pool, {
        numero_cotizacion: numero,
        cliente_id: datos.cliente_id,
        proyecto_id: datos.proyecto_id,
        asesor_comercial_id: datos.asesor_comercial_id,
        estado: ESTADOS.BORRADOR,
        fecha_validez: datos.fecha_validez,
        created_by: usuarioId,
      })
  );
  await cotizacionItemsRepositorio.insertarMuchos(pool, id, datos.items);
  await cotizacionRequisitosRepositorio.insertarMuchos(pool, id, datos.requisitos);

  const cotizacion = await obtenerConItems(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "crear",
    usuarioId,
    datosAnteriores: null,
    datosNuevos: cotizacion,
  });

  return cotizacion;
}

// "estado": el que se evalúa (al enviar, el destino).
function faltantesDe(fila, estado = fila.estado) {
  return faltantesCotizacion({
    estado,
    fechaValidez: fila.fecha_validez,
    itemsEnCero: Number(fila.items_en_cero),
    itemsSinCosto: Number(fila.items_sin_costo),
    cliente: fila.cliente,
  });
}

// Fase 7d: margen y nivel de aprobación con las sumas de la fila (sin leer los ítems).
const resumenDeFila = (fila) => completarResumen({ ...fila, total: fila.valor });

function conFaltantes(fila, niveles, usuario) {
  const datos = {
    ...fila,
    faltantes: faltantesDe(fila),
    aprobacion: nivelesAprobacion.aprobacionCotizacion(
      niveles,
      { resumen: resumenDeFila(fila) },
      usuario
    ),
  };
  delete datos.cliente; // solo servía para el cálculo
  return datos;
}

const nivelesYUsuario = (pool, usuarioId) =>
  Promise.all([
    nivelesAprobacion.listar(pool, DOCUMENTOS.COTIZACION),
    usuarioId ? usuariosRepositorio.buscarPorId(pool, usuarioId) : null,
  ]);

// Página de la lista con búsqueda y filtro; devuelve { filas, total }. Cada fila trae lo que
// le falta y su aprobación (nivel, motivos, margen y si este usuario la decide).
async function listarCotizaciones(pool, query, usuarioId = null) {
  const { pagina, tamanoPagina, q, estado, faltantes, cliente_id } = query;
  const { filas, total } = await cotizacionesRepositorio.listar(pool, {
    ...aLimites({ pagina, tamanoPagina }),
    q,
    estado,
    clienteId: cliente_id,
    conFaltantes: faltantes,
  });
  const [niveles, usuario] = await nivelesYUsuario(pool, usuarioId);
  return { filas: filas.map((f) => conFaltantes(f, niveles, usuario)), total };
}

// Para mostrarla: con lo que le falta, los proyectos que la usan y su aprobación (Fase 7d:
// nivel, motivos, margen y si este usuario la decide). La auditoría y las versiones usan
// obtenerConItems, sin estos datos calculados.
async function obtenerConFaltantes(pool, id, usuarioId = null) {
  const cotizacion = await obtenerConItems(pool, id);
  const fila = await cotizacionesRepositorio.obtenerFila(pool, id);
  const proyectos = await cotizacionesRepositorio.listarProyectosQueLaUsan(pool, id);
  const [niveles, usuario] = await nivelesYUsuario(pool, usuarioId);
  return {
    ...cotizacion,
    cliente_nombre: fila.cliente_nombre,
    asesor_nombre: fila.asesor_nombre,
    faltantes: faltantesDe(fila),
    aprobacion: nivelesAprobacion.aprobacionCotizacion(niveles, cotizacion, usuario),
    proyectos,
  };
}

// opciones.comoVersion: una nueva versión corrige la cotización en cualquier
// estado (la edición normal solo se permite en borrador).
async function actualizarCotizacion(pool, id, datos, usuarioId, opciones = {}) {
  const anterior = await obtenerConItems(pool, id);
  if (!opciones.comoVersion && anterior.estado !== ESTADOS.BORRADOR) {
    throw new ErrorCotizacionNoEditable();
  }

  if (datos.asesor_comercial_id) {
    const asesor = await usuariosRepositorio.buscarPorId(pool, datos.asesor_comercial_id);
    if (!asesor) {
      throw new ErrorAsesorNoExiste();
    }
  }

  const { items, requisitos, ...cabecera } = datos;
  if (Object.keys(cabecera).length > 0) {
    await cotizacionesRepositorio.actualizar(pool, id, cabecera);
  }
  if (items) {
    if (items.length === 0) {
      throw new ErrorItemsVacios();
    }
    // Fase 7d: una cotización en aprobación no se queda sin costos (su margen decide quién la
    // aprueba): una nueva versión con ítems sin costo da 409.
    const sinCosto = items.filter(esSinCosto).length;
    if (anterior.estado === ESTADOS.APROBACION && sinCosto > 0) {
      throw new ErrorDatosIncompletos(
        faltantesCotizacion({
          estado: ESTADOS.APROBACION,
          itemsSinCosto: sinCosto,
          cliente: {},
        }).filter((f) => f.campo === "costo_unitario"),
        "dejar sin costo una cotización en aprobación"
      );
    }
    await cotizacionItemsRepositorio.eliminarPorCotizacion(pool, id);
    await cotizacionItemsRepositorio.insertarMuchos(pool, id, items);
  }
  if (requisitos) {
    await cotizacionRequisitosRepositorio.eliminarPorCotizacion(pool, id);
    await cotizacionRequisitosRepositorio.insertarMuchos(pool, id, requisitos);
  }

  const actualizada = await obtenerConItems(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizada,
  });

  return actualizada;
}

async function cambiarEstadoCotizacion(pool, id, estadoDestino, usuarioId) {
  const anterior = await obtenerConItems(pool, id);
  transicionar(anterior.estado, estadoDestino);
  // Sacar una cotización de "en aprobación" (enviarla o devolverla a borrador) es decidir
  // sobre ella: lo hace el cargo de su nivel de aprobación (Fase 7d, niveles por monto,
  // descuento y margen; antes, el permiso fijo aprobar_cotizacion).
  if (anterior.estado === ESTADOS.APROBACION) {
    await nivelesAprobacion.exigirAprobadorDeCotizacion(pool, anterior, usuarioId);
  }
  // Fase 7d: pasa a aprobación solo con el costo de todos sus ítems (sin él no hay margen).
  if (estadoDestino === ESTADOS.APROBACION) {
    const fila = await cotizacionesRepositorio.obtenerFila(pool, id);
    const sinCosto = faltantesDe(fila, estadoDestino).filter((f) => f.campo === "costo_unitario");
    if (sinCosto.length > 0) {
      throw new ErrorDatosIncompletos(sinCosto, "pasar la cotización a aprobación");
    }
  }
  if (estadoDestino === ESTADOS.ENVIADA) {
    const fila = await cotizacionesRepositorio.obtenerFila(pool, id);
    const faltantes = faltantesDe(fila, estadoDestino);
    if (faltantes.length > 0) {
      throw new ErrorDatosIncompletos(faltantes);
    }
  }

  await cotizacionesRepositorio.actualizarEstado(pool, id, estadoDestino);
  const actualizada = await obtenerConItems(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "actualizar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: actualizada,
  });
  // Aceptada, entra al presupuesto de su proyecto (Fase 4).
  if (estadoDestino === ESTADOS.ACEPTADA && actualizada.proyecto_id) {
    await proyectoCotizaciones.recalcularPresupuesto(pool, actualizada.proyecto_id, usuarioId);
  }

  return actualizada;
}

async function eliminarCotizacion(pool, id, usuarioId) {
  const anterior = await obtenerConItems(pool, id);
  // la cotización de origen de un proyecto no se elimina: se versiona
  const proyectos = await cotizacionesRepositorio.listarProyectosQueLaUsan(pool, id);
  if (proyectos.length > 0) {
    throw new ErrorEliminacionBloqueada(
      `La cotización ${anterior.numero_cotizacion} es del proyecto ${proyectos
        .map((p) => p.codigo_pry)
        .join(", ")}: no se puede eliminar. Para corregirla, crea una nueva versión.`,
      { proyectos: proyectos.map((p) => p.codigo_pry) }
    );
  }
  await cotizacionesRepositorio.softDelete(pool, id);

  await auditoria.registrar(pool, {
    tabla: TABLA,
    registroId: id,
    accion: "eliminar",
    usuarioId,
    datosAnteriores: anterior,
    datosNuevos: null,
  });
}

async function crearVersionCotizacion(pool, id, { motivo, ...datos }, usuarioId) {
  await exigirPermiso(pool, usuarioId, "versionar_cotizacion");
  await versiones.crearNuevaVersion(pool, {
    tabla: TABLA,
    registroId: id,
    motivo,
    usuarioId,
    obtener: (conexion) => obtenerConItems(conexion, id),
    actualizar: (conexion) =>
      actualizarCotizacion(conexion, id, datos, usuarioId, { comoVersion: true }),
  });
  const cotizacion = await obtenerConItems(pool, id);
  // La nueva versión de una aceptada cambia el presupuesto de su proyecto (Fase 4).
  if (cotizacion.proyecto_id && cotizacion.estado === ESTADOS.ACEPTADA) {
    await proyectoCotizaciones.recalcularPresupuesto(pool, cotizacion.proyecto_id, usuarioId);
  }
  return cotizacion;
}

module.exports = {
  crearCotizacion,
  crearVersionCotizacion,
  obtenerConItems,
  obtenerConFaltantes,
  listarCotizaciones,
  actualizarCotizacion,
  cambiarEstadoCotizacion,
  eliminarCotizacion,
};
