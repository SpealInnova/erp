const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

jest.mock("../../src/servicios/correo", () => ({
  enviarCorreo: jest.fn().mockResolvedValue(undefined),
}));

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 4 (decisiones del 2026-12-10): varias cotizaciones por proyecto (cada una de un solo
// proyecto), presupuesto automático antes de IVA y la falla en campo que llega al expediente
// del modelo como cambio propuesto.
describirSiHayBD("Comercial, entrega y servicio (Fase 4, integración)", () => {
  let app;
  let pool;
  const s = sufijoUnico();
  const u = {};
  const ids = { cotizaciones: [], proyectos: [], reportes: [] };

  const como = (perfil = "proyectos") => ({
    Authorization: `Bearer ${jwt.sign({ id: u[perfil], rol: "tester" }, process.env.JWT_SECRET)}`,
  });
  const api = {
    get: (ruta) => request(app).get(ruta).set(como()),
    post: (ruta, datos, perfil) => request(app).post(ruta).set(como(perfil)).send(datos),
    put: (ruta, datos, perfil) => request(app).put(ruta).set(como(perfil)).send(datos),
    patch: (ruta, datos, perfil) => request(app).patch(ruta).set(como(perfil)).send(datos),
    del: (ruta, perfil) => request(app).delete(ruta).set(como(perfil)),
  };
  const q = (sql, p) => pool.query(sql, p).then(([r]) => r);
  const presupuestoDe = async (proyectoId) =>
    Number((await q("SELECT presupuesto_estimado FROM proyectos WHERE id = ?", [proyectoId]))[0]
      .presupuesto_estimado);

  // Cotización con sus líneas, directo en la base (estado a elección).
  let numeroCot = 0;
  async function cotizacion(estado, items, { clienteId = ids.cliente, proyectoId = null } = {}) {
    numeroCot += 1;
    const id = (
      await q(
        `INSERT INTO cotizaciones
           (numero_cotizacion, cliente_id, proyecto_id, asesor_comercial_id, estado, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [`COT-F4-${numeroCot}-${s}`.slice(0, 20), clienteId, proyectoId, u.proyectos, estado, u.proyectos]
      )
    ).insertId;
    for (const [cantidad, valor, descuento = 0] of items) {
      await q(
        `INSERT INTO cotizacion_items
           (cotizacion_id, descripcion, cantidad, valor_unitario, descuento_porcentaje, iva_porcentaje)
         VALUES (?, 'Línea', ?, ?, ?, 19)`,
        [id, cantidad, valor, descuento]
      );
    }
    ids.cotizaciones.push(id);
    return id;
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    for (const [clave, cargo] of Object.entries({
      proyectos: "Jefe de Proyectos",
      comercial: "Gerente Comercial",
      soporte: "Jefe de Soporte Tecnico y mantenimiento", // evalúa fallas (Fase 7b)
    })) {
      u[clave] = (
        await q(
          "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
          [`F4 ${clave} ${s}`, `f4-${clave}-${s}@speal.test`, cargo]
        )
      ).insertId;
    }
    const cliente = async (nombre) =>
      (
        await q(
          `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
           VALUES (?, 'NIT', ?, ?)`,
          [`${nombre} ${s}`, `F4-${nombre}-${s}`.slice(0, 30), u.proyectos]
        )
      ).insertId;
    ids.cliente = await cliente("A");
    ids.otroCliente = await cliente("B");
    app = crearApp();
  });

  afterAll(async () => {
    const usuarios = Object.values(u);
    if (ids.reportes.length) {
      await q("DELETE FROM cambios_diseno WHERE reporte_servicio_id IN (?)", [ids.reportes]);
      await q("DELETE FROM reportes_servicio_tecnico WHERE id IN (?)", [ids.reportes]);
    }
    if (ids.equipos) await q("DELETE FROM equipos WHERE id IN (?)", [ids.equipos]);
    if (ids.expediente) await q("DELETE FROM expedientes_diseno WHERE id = ?", [ids.expediente]);
    await q("DELETE FROM documento_versiones WHERE tabla = 'cotizaciones' AND registro_id IN (?)", [
      ids.cotizaciones,
    ]);
    await q("UPDATE cotizaciones SET proyecto_id = NULL WHERE id IN (?)", [ids.cotizaciones]);
    if (ids.proyectos.length) {
      await q("DELETE FROM proyecto_actividades WHERE proyecto_id IN (?)", [ids.proyectos]);
      await q("DELETE FROM transiciones_estado WHERE proyecto_id IN (?)", [ids.proyectos]);
      await q("DELETE FROM proyecto_fase_responsables WHERE proyecto_id IN (?)", [ids.proyectos]);
      await q("DELETE FROM proyectos WHERE id IN (?)", [ids.proyectos]);
    }
    await q("DELETE FROM cotizacion_items WHERE cotizacion_id IN (?)", [ids.cotizaciones]);
    await q("DELETE FROM cotizaciones WHERE id IN (?)", [ids.cotizaciones]);
    await q("DELETE FROM auditoria WHERE usuario_id IN (?)", [usuarios]);
    await q("DELETE FROM clientes WHERE id IN (?)", [[ids.cliente, ids.otroCliente]]);
    await borrarUsuariosConAvisos(pool, usuarios);
    await pool.end();
  });

  describe("cotizaciones del proyecto y presupuesto automático", () => {
    test("crear el proyecto con su cotización de origen la liga y toma su valor antes de IVA", async () => {
      ids.origen = await cotizacion("aceptada", [
        [1, 150000000],
        [1, 12000000],
      ]);
      // con cotización, el presupuesto no se escribe a mano
      const manual = await api.post("/proyectos", {
        cliente_id: ids.cliente,
        responsable_id: u.proyectos,
        nombre_proyecto: `Planta F4 ${s}`,
        cotizacion_id: ids.origen,
        presupuesto_estimado: 1,
      });
      expect(manual.status).toBe(400);

      const r = await api.post("/proyectos", {
        cliente_id: ids.cliente,
        responsable_id: u.proyectos,
        nombre_proyecto: `Planta F4 ${s}`,
        cotizacion_id: ids.origen,
      });
      expect(r.status).toBe(201);
      ids.proyecto = r.body.proyecto.id;
      ids.proyectos.push(ids.proyecto);
      expect(Number(r.body.proyecto.presupuesto_estimado)).toBe(162000000);
      const [cot] = await q("SELECT proyecto_id FROM cotizaciones WHERE id = ?", [ids.origen]);
      expect(cot.proyecto_id).toBe(ids.proyecto);
      const [aud] = await q(
        "SELECT COUNT(*) AS n FROM auditoria WHERE tabla = 'cotizaciones' AND registro_id = ?",
        [ids.origen]
      );
      expect(aud.n).toBeGreaterThan(0);
    });

    test("otro proyecto no puede tomar la misma cotización (409)", async () => {
      const r = await api.post("/proyectos", {
        cliente_id: ids.cliente,
        responsable_id: u.proyectos,
        nombre_proyecto: `Otro F4 ${s}`,
        cotizacion_id: ids.origen,
      });
      expect(r.status).toBe(409);
      expect(r.body.error).toMatch(/ya es del proyecto/);
    });

    test("la cotización adicional se crea desde el proyecto y suma al aceptarse", async () => {
      const otroCliente = await api.post("/cotizaciones", {
        cliente_id: ids.otroCliente,
        proyecto_id: ids.proyecto,
        asesor_comercial_id: u.comercial,
        items: [{ descripcion: "Kit", cantidad: 1, valor_unitario: 8000000 }],
      });
      expect(otroCliente.status).toBe(409);

      const r = await api.post("/cotizaciones", {
        cliente_id: ids.cliente,
        proyecto_id: ids.proyecto,
        asesor_comercial_id: u.comercial,
        items: [{ descripcion: "Kit de repuestos", cantidad: 1, valor_unitario: 8000000 }],
      });
      expect(r.status).toBe(201);
      ids.adicional = r.body.cotizacion.id;
      ids.cotizaciones.push(ids.adicional);
      expect(r.body.cotizacion.proyecto_id).toBe(ids.proyecto);
      // en borrador no cuenta
      expect(await presupuestoDe(ids.proyecto)).toBe(162000000);

      await q("UPDATE cotizaciones SET estado = 'enviada' WHERE id = ?", [ids.adicional]);
      const aceptar = await api.patch(`/cotizaciones/${ids.adicional}/estado`, {
        estado: "aceptada",
      });
      expect(aceptar.status).toBe(200);
      expect(await presupuestoDe(ids.proyecto)).toBe(170000000);
    });

    test("lista las cotizaciones del proyecto con la de origen y el presupuesto", async () => {
      const r = await api.get(`/proyectos/${ids.proyecto}/cotizaciones`);
      expect(r.status).toBe(200);
      expect(r.body.cotizaciones.map((c) => [c.id, c.origen])).toEqual([
        [ids.origen, true],
        [ids.adicional, false],
      ]);
      expect(r.body.cotizaciones[0].subtotal).toBe(162000000);
      expect(r.body.presupuesto).toEqual({
        actual: 170000000,
        de_cotizaciones: 170000000,
        automatico: true,
        por_revisar: false,
      });
    });

    test("editar el presupuesto a mano da 400; reenviar el mismo valor no", async () => {
      const otro = await api.put(`/proyectos/${ids.proyecto}`, { presupuesto_estimado: 99 });
      expect(otro.status).toBe(400);
      const igual = await api.put(`/proyectos/${ids.proyecto}`, {
        presupuesto_estimado: 170000000,
        nombre_proyecto: `Planta F4 editada ${s}`,
      });
      expect(igual.status).toBe(200);
      expect(await presupuestoDe(ids.proyecto)).toBe(170000000);
    });

    test("ligar una aceptada: suma; la de otro cliente o de otro proyecto da 409", async () => {
      const suelta = await cotizacion("aceptada", [[2, 1000000, 50]]);
      const r = await api.post(`/proyectos/${ids.proyecto}/cotizaciones`, {
        cotizacion_id: suelta,
      });
      expect(r.status).toBe(200);
      expect(r.body.presupuesto.actual).toBe(171000000);
      ids.suelta = suelta;

      const deOtro = await cotizacion("aceptada", [[1, 5]], { clienteId: ids.otroCliente });
      const otroCliente = await api.post(`/proyectos/${ids.proyecto}/cotizaciones`, {
        cotizacion_id: deOtro,
      });
      expect(otroCliente.status).toBe(409);

      const segundo = (
        await api.post("/proyectos", {
          cliente_id: ids.cliente,
          responsable_id: u.proyectos,
          nombre_proyecto: `Segundo F4 ${s}`,
        })
      ).body.proyecto;
      ids.proyectos.push(segundo.id);
      const tomada = await api.post(`/proyectos/${segundo.id}/cotizaciones`, {
        cotizacion_id: suelta,
      });
      expect(tomada.status).toBe(409);
      // una en borrador no se liga desde aquí
      const borrador = await cotizacion("borrador", [[1, 5]]);
      const enBorrador = await api.post(`/proyectos/${segundo.id}/cotizaciones`, {
        cotizacion_id: borrador,
      });
      expect(enBorrador.status).toBe(400);
    });

    test("la de origen no se quita; la adicional sí y el presupuesto baja", async () => {
      const origen = await api.del(`/proyectos/${ids.proyecto}/cotizaciones/${ids.origen}`);
      expect(origen.status).toBe(409);
      const ajena = await api.del(`/proyectos/${ids.proyecto}/cotizaciones/999999999`);
      expect(ajena.status).toBe(404);
      const r = await api.del(`/proyectos/${ids.proyecto}/cotizaciones/${ids.suelta}`);
      expect(r.status).toBe(200);
      expect(r.body.presupuesto.actual).toBe(170000000);
    });

    test("una cotización con proyecto no se elimina", async () => {
      const r = await api.del(`/cotizaciones/${ids.adicional}`);
      expect(r.status).toBe(409);
    });

    test("una nueva versión de una aceptada recalcula el presupuesto", async () => {
      const r = await api.post(
        `/cotizaciones/${ids.adicional}/versiones`,
        {
          motivo: "Cambió el kit",
          items: [{ descripcion: "Kit ampliado", cantidad: 1, valor_unitario: 9000000 }],
        },
        "comercial"
      );
      expect(r.status).toBe(200);
      expect(await presupuestoDe(ids.proyecto)).toBe(171000000);
    });

    test("un presupuesto anterior que no cuadra queda por revisar hasta usar el de las cotizaciones", async () => {
      await q("UPDATE proyectos SET presupuesto_estimado = 5 WHERE id = ?", [ids.proyecto]);
      const antes = await api.get(`/proyectos/${ids.proyecto}/cotizaciones`);
      expect(antes.body.presupuesto.por_revisar).toBe(true);
      const r = await api.post(`/proyectos/${ids.proyecto}/cotizaciones/presupuesto`, {});
      expect(r.status).toBe(200);
      expect(r.body.presupuesto).toMatchObject({ actual: 171000000, por_revisar: false });
    });
  });

  describe("falla en campo que afecta el diseño", () => {
    const SERIAL = `SN-F4-${s}`;
    const SERIAL_SIN_EXP = `SN-F4H-${s}`;

    beforeAll(async () => {
      ids.expediente = (
        await q(
          `INSERT INTO expedientes_diseno
             (codigo_expediente, proyecto_id, producto_nombre, modelo, responsable_diseno_id, estado_liberacion)
           VALUES (?, ?, 'Planta F4', ?, ?, 'aprobado')`,
          [`EXP-F4-${s}`, ids.proyecto, `F4-${s}`, u.proyectos]
        )
      ).insertId;
      const equipo = async (serial, expedienteId) =>
        (
          await q(
            `INSERT INTO equipos (numero_serie, cliente_id, proyecto_id, expediente_id, descripcion, origen)
             VALUES (?, ?, ?, ?, 'Planta', ?)`,
            [serial, ids.cliente, ids.proyecto, expedienteId, expedienteId ? "expediente" : "historico"]
          )
        ).insertId;
      ids.equipos = [await equipo(SERIAL, ids.expediente), await equipo(SERIAL_SIN_EXP, null)];
    });

    const reporte = (extra) => ({
      equipo_numero_serie: SERIAL,
      cliente_id: ids.cliente,
      tipo_servicio: "garantia",
      motivo: "Baja pureza",
      hallazgos: "La válvula V-3 no conmuta",
      fecha_servicio: "2026-12-10",
      ...extra,
    });
    const crearReporte = async (extra) => {
      const r = await api.post("/reportes-servicio-tecnico", reporte(extra));
      expect(r.status).toBe(201);
      ids.reportes.push(r.body.reporte.id);
      return r.body.reporte;
    };
    // Fase 7b: la falla se evalúa (causa y análisis) con el permiso evaluar_falla.
    const evaluar = (id, causa, perfil = "soporte", analisis = "El manifold no deja espacio") =>
      api.post(
        `/reportes-servicio-tecnico/${id}/evaluacion`,
        { causa_falla: causa, analisis_falla: analisis },
        perfil
      );
    const cambiosDe = async (reporteId) =>
      (
        await q("SELECT COUNT(*) AS n FROM cambios_diseno WHERE reporte_servicio_id = ?", [
          reporteId,
        ])
      )[0].n;

    test("la falla ya no se marca a mano: afecta_diseno al crear o editar no hace nada", async () => {
      const creado = await crearReporte({ afecta_diseno: true });
      expect(creado.afecta_diseno).toBeNull();
      expect(creado.cambio_diseno).toBeNull();
      expect(creado.evaluacion).toBeNull();
      const editado = await api.put(`/reportes-servicio-tecnico/${creado.id}`, {
        afecta_diseno: true,
      });
      expect(editado.status).toBe(200);
      expect(editado.body.reporte.afecta_diseno).toBeNull();
      expect(await cambiosDe(creado.id)).toBe(0);
    });

    test("evaluar pide el permiso, los hallazgos, el análisis y, si es de diseño, un expediente", async () => {
      const r = await crearReporte();
      expect((await evaluar(r.id, "diseno", "proyectos")).status).toBe(403);
      expect((await evaluar(r.id, "diseno", "soporte", "")).status).toBe(400);
      expect((await evaluar(r.id, "magia")).status).toBe(400);
      const sinHallazgos = await crearReporte({ hallazgos: "" });
      expect((await evaluar(sinHallazgos.id, "fabricacion")).status).toBe(400);
      const historico = await crearReporte({ equipo_numero_serie: SERIAL_SIN_EXP });
      const aDiseno = await evaluar(historico.id, "diseno");
      expect(aDiseno.status).toBe(400);
      expect(aDiseno.body.error).toMatch(/no tiene expediente/);
      // otra causa sí se registra en un equipo histórico
      const instalacion = await evaluar(historico.id, "instalacion");
      expect(instalacion.status).toBe(200);
      expect(instalacion.body.reporte).toMatchObject({ afecta_diseno: 0, cambio_diseno: null });
      expect(instalacion.body.reporte.evaluacion).toMatchObject({
        causa: "instalacion",
        texto: "Instalación",
        evaluado_por: u.soporte,
      });
    });

    test("la causa diseño crea un cambio propuesto ligado al reporte, una sola vez", async () => {
      const r = await crearReporte();
      ids.reporte = r.id;
      const evaluado = await evaluar(r.id, "diseno");
      expect(evaluado.status).toBe(200);
      expect(evaluado.body.reporte.afecta_diseno).toBe(1);
      expect(evaluado.body.reporte.evaluacion).toMatchObject({
        causa: "diseno",
        texto: "Diseño",
        analisis: "El manifold no deja espacio",
        evaluado_por_nombre: `F4 soporte ${s}`,
      });
      expect(evaluado.body.reporte.cambio_diseno).toMatchObject({
        estado: "pendiente",
        expediente_id: ids.expediente,
        codigo_expediente: `EXP-F4-${s}`,
      });

      const cambios = await api.get(`/expedientes-diseno/${ids.expediente}/cambios-diseno`);
      expect(cambios.status).toBe(200);
      const lista = cambios.body.cambios || cambios.body;
      const delReporte = lista.filter((c) => c.reporte_servicio_id === r.id);
      expect(delReporte).toHaveLength(1);
      expect(delReporte[0]).toMatchObject({
        descripcion: "La válvula V-3 no conmuta",
        reporte_numero: r.numero_reporte,
      });
      expect(delReporte[0].motivo).toBe(
        `Falla en campo ${r.numero_reporte}: Baja pureza. Análisis técnico: El manifold no deja espacio`
      );

      // corregir el análisis o editar el reporte no crea otro
      expect((await evaluar(r.id, "diseno", "soporte", "Revisado: manifold")).status).toBe(200);
      const otraVez = await api.put(`/reportes-servicio-tecnico/${r.id}`, {
        recomendaciones: "Cambiar la válvula",
      });
      expect(otraVez.status).toBe(200);
      expect(await cambiosDe(r.id)).toBe(1);
      const [[auditada]] = await pool.query(
        `SELECT COUNT(*) AS n FROM auditoria
          WHERE tabla = 'reportes_servicio_tecnico' AND registro_id = ? AND accion = 'actualizar'
            AND usuario_id = ?`,
        [r.id, u.soporte]
      );
      expect(auditada.n).toBe(2);
    });

    test("con el cambio creado, la causa sigue siendo diseño (409)", async () => {
      const r = await evaluar(ids.reporte, "fabricacion");
      expect(r.status).toBe(409);
      expect(r.body.error).toMatch(/cambio N°/);
    });

    test("otra causa no crea el cambio; corregirla a diseño antes del cambio sí lo crea", async () => {
      const r = await crearReporte({ hallazgos: "Fuga en el manifold" });
      const fabricacion = await evaluar(r.id, "fabricacion");
      expect(fabricacion.status).toBe(200);
      expect(fabricacion.body.reporte).toMatchObject({ afecta_diseno: 0, cambio_diseno: null });
      const diseno = await evaluar(r.id, "diseno");
      expect(diseno.status).toBe(200);
      expect(diseno.body.reporte.cambio_diseno).toMatchObject({ estado: "pendiente" });
      expect(await cambiosDe(r.id)).toBe(1);
    });
  });
});
