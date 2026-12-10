const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

describirSiHayBD("Acta de Entrega de Equipos (integración contra BD real)", () => {
  let app;
  let pool;
  let usuarioId;
  let clienteId;
  let proyectoId;
  let expedienteId;
  let numeroSerie;
  let equipoId;
  let token;
  const correoUsuario = `acta-entrega-test-${Date.now()}@speal.test`;
  const anioActual = new Date().getFullYear();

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
      ["Cliente para Acta de Entrega", `AEE-TEST-${Date.now()}`, usuarioId]
    );
    clienteId = cliente.insertId;

    const [proyecto] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, 'Proyecto para Acta de Entrega', 'prospecto', ?)`,
      [`PRY-${sufijoUnico()}`, clienteId, usuarioId]
    );
    proyectoId = proyecto.insertId;

    // Fase 3a: el serial está en el registro de equipos, ligado al expediente del modelo.
    numeroSerie = `SN-AEE-${sufijoUnico()}`;
    const [expediente] = await pool.query(
      `INSERT INTO expedientes_diseno
        (codigo_expediente, proyecto_id, producto_nombre, modelo, responsable_diseno_id, estado_liberacion)
       VALUES (?, ?, 'Producto para Acta de Entrega', ?, ?, 'aprobado')`,
      [`EXP-${sufijoUnico()}`, proyectoId, `M-AEE-${sufijoUnico()}`, usuarioId]
    );
    expedienteId = expediente.insertId;
    const [equipo] = await pool.query(
      `INSERT INTO equipos (numero_serie, cliente_id, proyecto_id, expediente_id, descripcion, origen)
       VALUES (?, ?, ?, ?, 'Producto para Acta de Entrega', 'expediente')`,
      [numeroSerie, clienteId, proyectoId, expedienteId]
    );
    equipoId = equipo.insertId;

    app = crearApp();
  });

  afterAll(async () => {
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [usuarioId]);
    await pool.query(
      "DELETE FROM acta_entrega_items WHERE acta_id IN (SELECT id FROM actas_entrega_equipos WHERE entregante_id = ?)",
      [usuarioId]
    );
    await pool.query("DELETE FROM actas_entrega_equipos WHERE entregante_id = ?", [usuarioId]);
    await pool.query("DELETE FROM equipos WHERE expediente_id = ?", [expedienteId]);
    await pool.query("DELETE FROM expedientes_diseno WHERE id = ?", [expedienteId]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [proyectoId]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [clienteId]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [usuarioId]);
    await pool.end();
  });

  const autorizacion = () => ({ Authorization: `Bearer ${token}` });
  let actaId;

  test("rechaza crear sin equipos", async () => {
    const respuesta = await request(app)
      .post("/actas-entrega-equipos")
      .set(autorizacion())
      .send({
        proyecto_id: proyectoId,
        cliente_id: clienteId,
        objeto: "Entrega de equipo HidroSpeal",
        receptor_nombre: "Juan Pérez",
        items: [],
      });
    expect(respuesta.status).toBe(400);
  });

  // Fase 4: cada ítem es un equipo del registro o un ítem no serializado.
  test("crea un acta con equipos, numero_acta correcto y entregante automático", async () => {
    const respuesta = await request(app)
      .post("/actas-entrega-equipos")
      .set(autorizacion())
      .send({
        proyecto_id: proyectoId,
        cliente_id: clienteId,
        numero_contrato_oc: "OC-2026-123",
        objeto: "Entrega de equipo HidroSpeal",
        lugar_entrega: "Planta del cliente",
        receptor_nombre: "Juan Pérez",
        receptor_identificacion: "CC 123456",
        receptor_cargo: "Jefe de Planta",
        items: [
          { numero_serie: numeroSerie, cantidad: 1, cumple: "si" },
          {
            no_serializado: true,
            descripcion_equipo: "Manual de usuario",
            cantidad: 1,
            cumple: "si",
          },
        ],
      });

    expect(respuesta.status).toBe(201);
    actaId = respuesta.body.acta.id;
    expect(respuesta.body.acta.numero_acta).toMatch(new RegExp(`^AEE-${anioActual}-\\d{3}$`));
    expect(respuesta.body.acta.entregante_id).toBe(usuarioId);
    expect(respuesta.body.acta.fecha_elaboracion).not.toBeNull();
    expect(respuesta.body.acta.items).toHaveLength(2);
  });

  test("el equipo queda enlazado al registro y a su expediente, con los datos del equipo", async () => {
    const respuesta = await request(app)
      .get(`/actas-entrega-equipos/${actaId}`)
      .set(autorizacion());
    expect(respuesta.status).toBe(200);
    const itemConSerie = respuesta.body.acta.items.find((i) => i.numero_serie === numeroSerie);
    expect(itemConSerie.expediente_id).toBe(expedienteId);
    expect(itemConSerie.equipo_id).toBe(equipoId);
    expect(itemConSerie.no_serializado).toBe(0);
    expect(itemConSerie.descripcion_equipo).toBe("Producto para Acta de Entrega");
  });

  test("el ítem no serializado se guarda sin enlace", async () => {
    const respuesta = await request(app)
      .get(`/actas-entrega-equipos/${actaId}`)
      .set(autorizacion());
    const manual = respuesta.body.acta.items.find((i) => i.descripcion_equipo === "Manual de usuario");
    expect(manual.no_serializado).toBe(1);
    expect(manual.equipo_id).toBeNull();
    expect(manual.expediente_id).toBeNull();
  });

  test("un serial que no está en el registro solo se acepta marcado como no serializado", async () => {
    const base = {
      proyecto_id: proyectoId,
      cliente_id: clienteId,
      objeto: "Entrega con serial mal digitado",
      receptor_nombre: "Juan Pérez",
    };
    const rechazada = await request(app)
      .post("/actas-entrega-equipos")
      .set(autorizacion())
      .send({ ...base, items: [{ numero_serie: "SN-NO-EXISTE", cantidad: 1, cumple: "si" }] });
    expect(rechazada.status).toBe(409);
    expect(rechazada.body.error).toMatch(/no serializado/);

    const aceptada = await request(app)
      .post("/actas-entrega-equipos")
      .set(autorizacion())
      .send({
        ...base,
        items: [
          {
            no_serializado: true,
            descripcion_equipo: "Repuesto de terceros",
            numero_serie: "SN-TERCEROS-1",
            cantidad: 1,
            cumple: "si",
          },
        ],
      });
    expect(aceptada.status).toBe(201);
    expect(aceptada.body.acta.items[0].numero_serie).toBe("SN-TERCEROS-1");
    expect(aceptada.body.acta.items[0].equipo_id).toBeNull();
  });

  test("sin equipo ni marca, o con el mismo equipo dos veces, se rechaza", async () => {
    const base = {
      proyecto_id: proyectoId,
      cliente_id: clienteId,
      objeto: "Entrega incompleta",
      receptor_nombre: "Juan Pérez",
    };
    const sinEquipo = await request(app)
      .post("/actas-entrega-equipos")
      .set(autorizacion())
      .send({ ...base, items: [{ descripcion_equipo: "Algo", cantidad: 1, cumple: "si" }] });
    expect(sinEquipo.status).toBe(400);

    const repetido = await request(app)
      .post("/actas-entrega-equipos")
      .set(autorizacion())
      .send({
        ...base,
        items: [
          { equipo_id: equipoId, cantidad: 1, cumple: "si" },
          { numero_serie: numeroSerie, cantidad: 1, cumple: "si" },
        ],
      });
    expect(repetido.status).toBe(409);
  });

  test("edita el acta y reemplaza los equipos", async () => {
    const respuesta = await request(app)
      .put(`/actas-entrega-equipos/${actaId}`)
      .set(autorizacion())
      .send({ items: [{ equipo_id: equipoId, cantidad: 1, cumple: "si" }] });
    expect(respuesta.status).toBe(200);
    expect(respuesta.body.acta.items).toHaveLength(1);
    expect(respuesta.body.acta.items[0].numero_serie).toBe(numeroSerie);
  });

  test("no elimina el acta firmada: se corrige con una nueva versión", async () => {
    const respuesta = await request(app)
      .delete(`/actas-entrega-equipos/${actaId}`)
      .set(autorizacion());
    expect(respuesta.status).toBe(409);

    const obtener = await request(app)
      .get(`/actas-entrega-equipos/${actaId}`)
      .set(autorizacion());
    expect(obtener.status).toBe(200);
  });
});
