const inventario = require("../servicios/inventario");
const cargaInventario = require("../servicios/cargaInventario");
const ordenesCompra = require("../servicios/ordenesCompra");
const requisiciones = require("../servicios/requisiciones");
const cuarentena = require("../servicios/cuarentena");
const { esquemaListado } = require("../validaciones/listados");
const {
  crearItemSchema,
  actualizarItemSchema,
  registrarMovimientoSchema,
  listarItemsQuerySchema,
  listarMovimientosQuerySchema,
  listarPrestamosQuerySchema,
  listarCuarentenaQuerySchema,
  decisionCuarentenaSchema,
  archivoCargaSchema,
} = require("../validaciones/inventarioSchemas");
const { AREAS, BLOQUES, NIVELES } = require("../dominio/inventario");

function crearInventarioControlador(pool) {
  async function listarItems(req, res) {
    const query = listarItemsQuerySchema.parse(req.query);
    const { filas, total, porSolicitar } = await inventario.listarItems(pool, query);
    res.status(200).json({
      items: filas,
      total,
      por_solicitar: porSolicitar,
      pagina: query.pagina,
      tamanoPagina: query.tamanoPagina,
    });
  }

  async function crearItem(req, res) {
    const datos = crearItemSchema.parse(req.body);
    const item = await inventario.crearItem(pool, datos, req.usuario.id);
    res.status(201).json({ item });
  }

  async function obtenerItem(req, res) {
    const item = await inventario.obtenerItem(pool, Number(req.params.id));
    res.status(200).json({ item });
  }

  async function actualizarItem(req, res) {
    const datos = actualizarItemSchema.parse(req.body);
    const item = await inventario.actualizarItem(
      pool,
      Number(req.params.id),
      datos,
      req.usuario.id
    );
    res.status(200).json({ item });
  }

  async function eliminarItem(req, res) {
    await inventario.eliminarItem(pool, Number(req.params.id), req.usuario.id);
    res.status(204).send();
  }

  async function registrarMovimiento(req, res) {
    const datos = registrarMovimientoSchema.parse(req.body);
    const resultado = await inventario.registrarMovimiento(
      pool,
      Number(req.params.id),
      datos,
      req.usuario.id
    );
    res.status(201).json(resultado);
  }

  async function listarMovimientos(req, res) {
    const query = listarMovimientosQuerySchema.parse(req.query);
    const { filas, total } = await inventario.listarMovimientos(pool, query);
    res.status(200).json({
      movimientos: filas,
      total,
      pagina: query.pagina,
      tamanoPagina: query.tamanoPagina,
    });
  }

  async function listarPrestamos(req, res) {
    const query = listarPrestamosQuerySchema.parse(req.query);
    const { filas, total } = await inventario.listarPrestamos(pool, query);
    res.status(200).json({
      prestamos: filas,
      total,
      pagina: query.pagina,
      tamanoPagina: query.tamanoPagina,
    });
  }

  // Colas de trabajo de almacén (Fase 2b): OC aprobadas por recibir y
  // requisiciones con algo por entregar.
  async function porRecibir(req, res) {
    const query = esquemaListado().parse(req.query);
    const { filas, total } = await ordenesCompra.listarPorRecibir(pool, query);
    res.status(200).json({
      ordenes: filas,
      total,
      pagina: query.pagina,
      tamanoPagina: query.tamanoPagina,
    });
  }

  // Cuarentena (Fase 7c): lo recibido que espera la decisión de Calidad.
  async function listarCuarentena(req, res) {
    const query = listarCuarentenaQuerySchema.parse(req.query);
    const { filas, total } = await cuarentena.listar(pool, { ...query, itemId: query.item_id });
    res.status(200).json({
      lineas: filas,
      total,
      pagina: query.pagina,
      tamanoPagina: query.tamanoPagina,
    });
  }

  async function obtenerCuarentena(req, res) {
    res.status(200).json({ linea: await cuarentena.obtener(pool, Number(req.params.id)) });
  }

  async function decidirCuarentena(req, res) {
    const datos = decisionCuarentenaSchema.parse(req.body);
    // 201: la decisión queda registrada (y lo aceptado, como entrada del kardex).
    const linea = await cuarentena.decidir(pool, Number(req.params.id), datos, req.usuario.id);
    res.status(201).json({ linea });
  }

  async function porEntregar(req, res) {
    const query = esquemaListado().parse(req.query);
    const { filas, total } = await requisiciones.listarPorEntregar(pool, query);
    res.status(200).json({
      requisiciones: filas,
      total,
      pagina: query.pagina,
      tamanoPagina: query.tamanoPagina,
    });
  }

  // Carga inicial desde el Excel FO-AM-001: revisar (no guarda) y cargar (todo o nada).
  async function revisarCarga(req, res) {
    const archivo = req.file ? archivoCargaSchema.parse(req.file) : null;
    res.status(200).json(await cargaInventario.revisar(pool, archivo, req.usuario.id));
  }

  async function cargarInicial(req, res) {
    const archivo = req.file ? archivoCargaSchema.parse(req.file) : null;
    res.status(201).json(await cargaInventario.cargar(pool, archivo, req.usuario.id));
  }

  // Listas de ubicación del formato, para los selectores.
  function ubicaciones(req, res) {
    res.status(200).json({ areas: AREAS, bloques: BLOQUES, niveles: NIVELES });
  }

  return {
    listarItems,
    crearItem,
    obtenerItem,
    actualizarItem,
    eliminarItem,
    registrarMovimiento,
    listarMovimientos,
    listarPrestamos,
    porRecibir,
    porEntregar,
    listarCuarentena,
    obtenerCuarentena,
    decidirCuarentena,
    ubicaciones,
    revisarCarga,
    cargarInicial,
  };
}

module.exports = { crearInventarioControlador };
