const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { DATOS_CLIENTE } = require("../helpers/cliente");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 7d (retroalimentación de Calidad, decisiones del 2026-12-17): costo y margen de la
// cotización y su aprobación por nivel (filas 2.5 y 2.6), requisitos del cliente (3.1) y
// rentabilidad del proyecto (7.2).
describirSiHayBD("Comercial, costos y rentabilidad (Fase 7d, integración)", () => {
  let app;
  let pool;
  const s = sufijoUnico();
  const u = {};
  const ids = { cotizaciones: [], niveles: [] };
  // Un monto y un margen que solo usa esta prueba: el nivel alto no cruza las cotizaciones de
  // las demás pruebas que corren en paralelo.
  const MONTO_ALTO = 987654321;
  const MARGEN_LIMITE = -90;

  const PERFILES = {
    gerente: "Gerente General",
    comercial: "Gerente Comercial",
    coordinador: "Coordinador Comercial",
  };
  const como = (perfil) => ({
    Authorization: `Bearer ${jwt.sign({ id: u[perfil], rol: "tester" }, process.env.JWT_SECRET)}`,
  });
  const api = {
    get: (ruta, perfil = "coordinador") => request(app).get(ruta).set(como(perfil)),
    post: (ruta, datos, perfil = "coordinador") =>
      request(app).post(ruta).set(como(perfil)).send(datos),
    put: (ruta, datos, perfil = "coordinador") =>
      request(app).put(ruta).set(como(perfil)).send(datos),
    patch: (ruta, datos, perfil = "coordinador") =>
      request(app).patch(ruta).set(como(perfil)).send(datos),
  };
  const q = (sql, p) => pool.query(sql, p).then(([r]) => r);

  async function nuevaCotizacion(items, extra = {}) {
    const r = await api.post("/cotizaciones", {
      cliente_id: ids.cliente,
      asesor_comercial_id: u.coordinador,
      fecha_validez: "2099-12-31",
      items,
      ...extra,
    });
    expect(r.status).toBe(201);
    ids.cotizaciones.push(r.body.cotizacion.id);
    return r.body.cotizacion;
  }
  const estado = (id, destino, perfil = "coordinador") =>
    api.patch(`/cotizaciones/${id}/estado`, { estado: destino }, perfil);
  async function hastaAprobacion(id) {
    expect((await estado(id, "revision")).status).toBe(200);
    expect((await estado(id, "aprobacion")).status).toBe(200);
  }

  const REQUISITOS = [
    { tipo: "tecnico", descripcion: "Pureza mínima 93 %" },
    { tipo: "tecnico", descripcion: "Presión de salida 4 bar" },
    { tipo: "comercial", descripcion: "Pago a 30 días" },
    { tipo: "contractual", descripcion: "Póliza de cumplimiento" },
  ];
  // venta = 100.000.000 + 10.000.000 × 0,95 = 109.500.000; costo = 75.000.000
  const ITEMS = [
    { descripcion: "Planta PSA", cantidad: 1, valor_unitario: 100000000, costo_unitario: 70000000 },
    {
      descripcion: "Instalación",
      cantidad: 1,
      valor_unitario: 10000000,
      costo_unitario: 5000000,
      descuento_porcentaje: 5,
    },
  ];

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    for (const [clave, cargo] of Object.entries(PERFILES)) {
      u[clave] = (
        await q(
          "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
          [`7d ${clave} ${s}`, `7d-${clave}-${s}@speal.test`, cargo]
        )
      ).insertId;
    }
    ids.cliente = (
      await q(
        `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion,
           pais, ciudad, direccion, contacto_nombre, contacto_telefono, contacto_email, created_by)
         VALUES (?, 'NIT', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [`Cliente 7d ${s}`, `7D-${s}`, ...Object.values(DATOS_CLIENTE), u.gerente]
      )
    ).insertId;
    ids.proyecto = (
      await q(
        `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
         VALUES (?, ?, ?, 'diseno', ?)`,
        [`PRY-7D-${s}`.slice(0, 20), ids.cliente, `Proyecto 7d ${s}`, u.comercial]
      )
    ).insertId;
    ids.expediente = (
      await q(
        `INSERT INTO expedientes_diseno
           (codigo_expediente, proyecto_id, producto_nombre, modelo, responsable_diseno_id,
            estado_liberacion)
         VALUES (?, ?, 'Planta PSA 7d', ?, ?, 'pendiente')`,
        [`EXP-7D-${s}`.slice(0, 20), ids.proyecto, `M-7D-${s}`, u.comercial]
      )
    ).insertId;
    app = crearApp();
  });

  afterAll(async () => {
    const usuarios = Object.values(u);
    await q("DELETE FROM requisitos_entrada WHERE expediente_id = ?", [ids.expediente]);
    await q("DELETE FROM expedientes_diseno WHERE id = ?", [ids.expediente]);
    if (ids.cotizaciones.length) {
      await q("UPDATE cotizaciones SET proyecto_id = NULL WHERE id IN (?)", [ids.cotizaciones]);
      for (const tabla of ["cotizacion_requisitos", "cotizacion_items"]) {
        await q(`DELETE FROM ${tabla} WHERE cotizacion_id IN (?)`, [ids.cotizaciones]);
      }
      await q(
        "DELETE FROM documento_versiones WHERE tabla = 'cotizaciones' AND registro_id IN (?)",
        [ids.cotizaciones]
      );
      await q("DELETE FROM cotizaciones WHERE id IN (?)", [ids.cotizaciones]);
    }
    if (ids.niveles.length) {
      await q("DELETE FROM niveles_aprobacion WHERE id IN (?)", [ids.niveles]);
    }
    await q("DELETE FROM auditoria WHERE usuario_id IN (?)", [usuarios]);
    await q("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
    await q("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await borrarUsuariosConAvisos(pool, usuarios);
    await pool.end();
  });

  describe("costo, margen y quién aprueba (filas 2.5 y 2.6)", () => {
    test("la cotización guarda costo y requisitos y dice su margen y su nivel", async () => {
      const cot = await nuevaCotizacion(ITEMS, { requisitos: REQUISITOS });
      ids.principal = cot.id;
      expect(cot.items.map((i) => Number(i.costo_unitario))).toEqual([70000000, 5000000]);
      expect(cot.requisitos.map((r) => r.tipo)).toEqual([
        "tecnico",
        "tecnico",
        "comercial",
        "contractual",
      ]);
      const vista = (await api.get(`/cotizaciones/${cot.id}`, "comercial")).body.cotizacion;
      expect(vista.aprobacion).toMatchObject({
        nivel: { cargo: "Gerente Comercial", monto_desde: 0 },
        resumen: { venta_neta: 109500000, costo: 75000000, margen: 31.51, descuento_max: 5 },
        puede_aprobar: true,
      });
      const delCoordinador = (await api.get(`/cotizaciones/${cot.id}`)).body.cotizacion;
      expect(delCoordinador.aprobacion.puede_aprobar).toBe(false);
      const enLista = await api.get(`/cotizaciones?q=${cot.numero_cotizacion}`, "comercial");
      expect(enLista.body.cotizaciones[0].aprobacion.resumen.margen).toBe(31.51);
    });

    test("no pasa a aprobación sin el costo de todos sus ítems, y lo dice", async () => {
      const cot = await nuevaCotizacion([
        {
          descripcion: "Analizador",
          cantidad: 1,
          valor_unitario: 5000000,
          costo_unitario: 3000000,
        },
        { descripcion: "Repuestos", cantidad: 2, valor_unitario: 100000 },
      ]);
      const vista = (await api.get(`/cotizaciones/${cot.id}`)).body.cotizacion;
      expect(vista.faltantes.map((f) => f.etiqueta)).toContain("1 ítem sin costo");
      const conFaltantes = await api.get(`/cotizaciones?faltantes=1&q=${cot.numero_cotizacion}`);
      expect(conFaltantes.body.cotizaciones.map((c) => c.id)).toContain(cot.id);
      expect((await estado(cot.id, "revision")).status).toBe(200);
      const bloqueada = await estado(cot.id, "aprobacion");
      expect(bloqueada.status).toBe(409);
      expect(bloqueada.body.error).toBe(
        "No se puede pasar la cotización a aprobación. Falta: 1 ítem sin costo."
      );
    });

    test("los niveles de cotización los configura Gerencia, con límites solo por encima de $0", async () => {
      const nivel = {
        documento: "cotizacion",
        monto_desde: MONTO_ALTO,
        margen_hasta: MARGEN_LIMITE,
        cargo: "Gerente General",
      };
      expect((await api.post("/niveles-aprobacion", nivel, "comercial")).status).toBe(403);
      const creado = await api.post("/niveles-aprobacion", nivel, "gerente");
      expect(creado.status).toBe(201);
      expect(creado.body.nivel).toMatchObject({
        margen_hasta: MARGEN_LIMITE,
        descuento_desde: null,
      });
      ids.niveles.push(creado.body.nivel.id);
      const [auditado] = await q(
        "SELECT accion FROM auditoria WHERE tabla = 'niveles_aprobacion' AND registro_id = ?",
        [creado.body.nivel.id]
      );
      expect(auditado.accion).toBe("crear");
      // el de $0 aplica siempre; los de OC no llevan límites; el descuento va de 0 a 100
      const base = { documento: "cotizacion", cargo: "Gerente General" };
      expect(
        (
          await api.post(
            "/niveles-aprobacion",
            { ...base, monto_desde: 0, descuento_desde: 5 },
            "gerente"
          )
        ).status
      ).toBe(400);
      expect(
        (
          await api.post(
            "/niveles-aprobacion",
            {
              documento: "orden_compra",
              monto_desde: 123,
              cargo: "Gerente General",
              margen_hasta: 5,
            },
            "gerente"
          )
        ).status
      ).toBe(400);
      expect(
        (
          await api.post(
            "/niveles-aprobacion",
            { ...base, monto_desde: 5, descuento_desde: 150 },
            "gerente"
          )
        ).status
      ).toBe(400);
      const lista = (await api.get("/niveles-aprobacion?documento=cotizacion")).body.niveles;
      expect(lista.map((n) => n.cargo)).toContain("Gerente Comercial");
    });

    test("pasar el monto o el margen del nivel alto la sube al Gerente General", async () => {
      // margen de -400 %: menor al límite del nivel alto
      const margenBajo = await nuevaCotizacion([
        { descripcion: "Visita urgente", cantidad: 1, valor_unitario: 1000, costo_unitario: 5000 },
      ]);
      // total con IVA de 1.071.000.000: pasa el monto del nivel alto
      const grande = await nuevaCotizacion([
        { descripcion: "Planta grande", cantidad: 1, valor_unitario: 900000000, costo_unitario: 1 },
      ]);
      for (const cot of [margenBajo, grande]) {
        await hastaAprobacion(cot.id);
        const negada = await estado(cot.id, "enviada", "comercial");
        expect(negada.status).toBe(403);
        expect(negada.body.error).toContain("la decide Gerente General");
        const vista = (await api.get(`/cotizaciones/${cot.id}`, "comercial")).body.cotizacion;
        expect(vista.aprobacion.puede_aprobar).toBe(false);
        expect((await estado(cot.id, "enviada", "gerente")).status).toBe(200);
      }
      const vista = (await api.get(`/cotizaciones/${margenBajo.id}`, "gerente")).body.cotizacion;
      expect(vista.aprobacion.motivos).toEqual(["margen de -400 %, menor a -90 %"]);
    });

    test("una nueva versión no deja sin costo una cotización en aprobación", async () => {
      const cot = await nuevaCotizacion([
        {
          descripcion: "Mantenimiento",
          cantidad: 1,
          valor_unitario: 2000000,
          costo_unitario: 900000,
        },
      ]);
      await hastaAprobacion(cot.id);
      const version = await api.post(
        `/cotizaciones/${cot.id}/versiones`,
        {
          motivo: "Quitar el costo",
          items: [{ descripcion: "Mantenimiento", cantidad: 1, valor_unitario: 2000000 }],
        },
        "comercial"
      );
      expect(version.status).toBe(409);
      expect(version.body.error).toContain("dejar sin costo una cotización en aprobación");
      // la de $0 la decide el Gerente Comercial, igual que antes de la 7d
      expect((await estado(cot.id, "borrador", "comercial")).status).toBe(200);
    });
  });

  describe("requisitos del cliente (fila 3.1) y rentabilidad (fila 7.2)", () => {
    test("se reemplazan al editar la cotización en borrador", async () => {
      const cot = await nuevaCotizacion(ITEMS, { requisitos: REQUISITOS.slice(0, 2) });
      const editada = await api.put(`/cotizaciones/${cot.id}`, {
        requisitos: [{ tipo: "contractual", descripcion: "Garantía de 2 años" }],
      });
      expect(editada.status).toBe(200);
      expect(editada.body.cotizacion.requisitos).toEqual([
        expect.objectContaining({ tipo: "contractual", descripcion: "Garantía de 2 años" }),
      ]);
      expect(
        (
          await api.put(`/cotizaciones/${cot.id}`, {
            requisitos: [{ tipo: "otro", descripcion: "x" }],
          })
        ).status
      ).toBe(400);
    });

    test("la aceptada ligada al proyecto lleva sus requisitos y su rentabilidad a la ficha", async () => {
      const id = ids.principal;
      await hastaAprobacion(id);
      expect((await estado(id, "enviada", "comercial")).status).toBe(200);
      expect((await estado(id, "aceptada")).status).toBe(200);
      const ligada = await api.post(`/proyectos/${ids.proyecto}/cotizaciones`, {
        cotizacion_id: id,
      });
      expect(ligada.status).toBe(200);
      expect(ligada.body.requisitos.map((r) => r.descripcion)).toEqual([
        "Pureza mínima 93 %",
        "Presión de salida 4 bar",
        "Pago a 30 días",
        "Póliza de cumplimiento",
      ]);
      const proyecto = (await api.get(`/proyectos/${ids.proyecto}`)).body.proyecto;
      expect(proyecto.rentabilidad).toEqual({
        venta: 109500000,
        presupuesto_costos: 75000000,
        items_sin_costo: 0,
        margen_estimado: 31.51,
        costo_real: 0,
        rentabilidad_real: 109500000,
        margen_real: 100,
      });
      const gerencial = (await api.get("/tableros/gerencial", "gerente")).body.tablero;
      const fila = gerencial.rentabilidad.find((f) => f.id === ids.proyecto);
      expect(fila).toMatchObject({
        venta: 109500000,
        presupuesto_costos: 75000000,
        margen_real: 100,
      });
    });

    test("el expediente carga los técnicos que faltan, una vez y solo pendiente", async () => {
      const base = `/expedientes-diseno/${ids.expediente}/requisitos-cotizacion`;
      // ya está la pureza (con otra escritura): solo falta la presión
      await q(
        "INSERT INTO requisitos_entrada (expediente_id, requisito, created_by) VALUES (?, ?, ?)",
        [ids.expediente, "pureza MINIMA 93 %", u.comercial]
      );
      const antes = (await api.get(base)).body;
      expect(antes).toEqual({
        por_cargar: [{ requisito: "Presión de salida 4 bar", fuente: "cliente" }],
        editable: true,
      });
      const cargados = await api.post(base, {});
      expect(cargados.status).toBe(201);
      expect(cargados.body).toEqual({ creados: 1 });
      const [nuevo] = await q(
        "SELECT id, fuente FROM requisitos_entrada WHERE expediente_id = ? AND requisito = ?",
        [ids.expediente, "Presión de salida 4 bar"]
      );
      expect(nuevo.fuente).toBe("cliente");
      const [auditado] = await q(
        "SELECT accion FROM auditoria WHERE tabla = 'requisitos_entrada' AND registro_id = ?",
        [nuevo.id]
      );
      expect(auditado.accion).toBe("crear");
      expect((await api.post(base, {})).status).toBe(409);
      await q("UPDATE expedientes_diseno SET estado_liberacion = 'aprobado' WHERE id = ?", [
        ids.expediente,
      ]);
      expect((await api.get(base)).body.editable).toBe(false);
      expect((await api.post(base, {})).status).toBe(409);
    });
  });
});
