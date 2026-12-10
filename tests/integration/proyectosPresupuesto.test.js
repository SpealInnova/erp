const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { crearLineaRequisicion, borrarCompras } = require("../helpers/compras");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

describirSiHayBD("Presupuesto de proyecto (integración contra BD real)", () => {
  let app;
  let pool;
  let usuarioId;
  let clienteId;
  let proyectoId;
  let requisicionId;
  let proveedorId;
  let token;
  const correoUsuario = `proy-presupuesto-test-${Date.now()}@speal.test`;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();

    const passwordHash = await bcrypt.hash("ClaveSegura123", 10);
    const [usuario] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, activo) VALUES (?, ?, ?, 'tester', 1)",
      ["Usuario de prueba", correoUsuario, passwordHash]
    );
    usuarioId = usuario.insertId;
    token = jwt.sign(
      { id: usuarioId, correo: correoUsuario, rol: "tester" },
      process.env.JWT_SECRET,
      { expiresIn: "1h" }
    );

    const [cliente] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES (?, 'NIT', ?, ?)`,
      ["Cliente para Presupuesto", `PP-TEST-${Date.now()}`, usuarioId]
    );
    clienteId = cliente.insertId;

    const [proveedor] = await pool.query(
      `INSERT INTO proveedores (nit_cc, razon_social, tipo_persona, origen, clasificacion, created_by)
       VALUES (?, 'Proveedor para Presupuesto', 'juridica', 'nacional', 'productos', ?)`,
      [`PROV-PP-TEST-${Date.now()}`, usuarioId]
    );
    proveedorId = proveedor.insertId;

    app = crearApp();
  });

  afterAll(async () => {
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [usuarioId]);
    await borrarCompras(pool, [requisicionId]);
    await pool.query("DELETE FROM proveedores WHERE id = ?", [proveedorId]);
    await pool.query("DELETE FROM proyecto_fase_responsables WHERE proyecto_id = ?", [proyectoId]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [proyectoId]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [clienteId]);
    await pool.query("DELETE FROM notificaciones WHERE usuario_id = ?", [usuarioId]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [usuarioId]);
    await pool.end();
  });

  const autorizacion = () => ({ Authorization: `Bearer ${token}` });

  test("crea un proyecto con presupuesto estimado y sin gasto real todavía", async () => {
    const respuesta = await request(app)
      .post("/proyectos")
      .set(autorizacion())
      .send({
        cliente_id: clienteId,
        responsable_id: usuarioId,
        nombre_proyecto: "Proyecto con presupuesto",
        presupuesto_estimado: 10000,
      });
    expect(respuesta.status).toBe(201);
    proyectoId = respuesta.body.proyecto.id;
    expect(Number(respuesta.body.proyecto.presupuesto_estimado)).toBe(10000);

    const obtener = await request(app).get(`/proyectos/${proyectoId}`).set(autorizacion());
    expect(obtener.status).toBe(200);
    expect(obtener.body.proyecto.costo_real).toBe(0);
  });

  // Fase 2b: un servicio y un cargo adicional son compras directas; cuentan,
  // antes de IVA, desde que la OC se aprueba (D5.a).
  test("el costo real cuenta las compras directas de OC aprobadas, antes de IVA", async () => {
    const requisicion = await pool.query(
      `INSERT INTO requisiciones (numero_requisicion, proyecto_id, solicitante_id, procedencia, estado)
       VALUES (?, ?, ?, 'nacional', 'solicitada')`,
      [`REQ-${sufijoUnico()}`, proyectoId, usuarioId]
    );
    requisicionId = requisicion[0].insertId;
    const servicio = await crearLineaRequisicion(pool, requisicionId, {
      descripcion: "Calibración",
      no_inventariable: 1,
      cantidad: 2,
    });

    const crearOC = await request(app)
      .post("/ordenes-compra")
      .set(autorizacion())
      .send({
        requisicion_id: requisicionId,
        proveedor_id: proveedorId,
        items: [
          { requisicion_item_id: servicio, cantidad: 2, precio_unitario: 1500, iva_pct: 19 },
          { no_inventariable: true, descripcion: "Flete", cantidad: 1, precio_unitario: 500 },
        ],
      });
    expect(crearOC.status).toBe(201);
    expect(crearOC.body.orden.totales).toMatchObject({ subtotal: 3500, iva: 570, total: 4070 });

    const costo = async () =>
      (await request(app).get(`/proyectos/${proyectoId}`).set(autorizacion())).body.proyecto;
    expect(await costo()).toMatchObject({ comprometido: 0, costo_real: 0 });

    await pool.query("UPDATE ordenes_compra SET estado = 'aprobada_pte_pago' WHERE id = ?", [
      crearOC.body.orden.id,
    ]);
    expect(await costo()).toMatchObject({
      comprometido: 3500,
      pagado: 0,
      compras_directas: 3500,
      consumido_almacen: 0,
      costo_real: 3500,
    });
  });

  // La fila de la lista muestra el mismo costo que la ficha.
  async function gastoEnLista() {
    const codigo = (await request(app).get(`/proyectos/${proyectoId}`).set(autorizacion())).body
      .proyecto.codigo_pry;
    const lista = await request(app).get(`/proyectos?q=${codigo}`).set(autorizacion());
    expect(lista.status).toBe(200);
    return Number(lista.body.proyectos.find((p) => p.id === proyectoId).costo_real);
  }

  test("la lista trae el costo real, sin órdenes ni requisiciones eliminadas", async () => {
    expect(await gastoEnLista()).toBe(3500);

    for (const [tabla, columna] of [
      ["ordenes_compra", "requisicion_id"],
      ["requisiciones", "id"],
    ]) {
      await pool.query(`UPDATE ${tabla} SET deleted_at = NOW() WHERE ${columna} = ?`, [
        requisicionId,
      ]);
      expect(await gastoEnLista()).toBe(0);
      await pool.query(`UPDATE ${tabla} SET deleted_at = NULL WHERE ${columna} = ?`, [
        requisicionId,
      ]);
    }
    expect(await gastoEnLista()).toBe(3500);
  });

  test("actualiza el presupuesto estimado de un proyecto", async () => {
    const respuesta = await request(app)
      .put(`/proyectos/${proyectoId}`)
      .set(autorizacion())
      .send({ presupuesto_estimado: 20000 });
    expect(respuesta.status).toBe(200);
    expect(Number(respuesta.body.proyecto.presupuesto_estimado)).toBe(20000);
  });
});
