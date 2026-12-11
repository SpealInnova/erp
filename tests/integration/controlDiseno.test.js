const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const salidasDisenoRepositorio = require("../../src/repositorios/salidasDisenoRepositorio");
const { sufijoUnico } = require("../helpers/unico");
const { completarExpediente, borrarSecciones } = require("../helpers/expediente");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 6d: módulo lógico, planificación, datos sueltos del FO-ID-001 y "Cargar los del
// FO-ID-001".
describirSiHayBD("Módulo lógico, planificación y precarga del FO-ID-001 (integración)", () => {
  let app;
  let pool;
  let token;
  const ids = { expedientes: [] };
  const correo = `control-diseno-${Date.now()}@speal.test`;

  const auth = () => ({ Authorization: `Bearer ${token}` });
  const ruta = (exp, resto = "") => `/expedientes-diseno/${exp}${resto}`;
  const get = (url) => request(app).get(url).set(auth());
  const put = (url, cuerpo) => request(app).put(url).set(auth()).send(cuerpo);
  const post = (url, cuerpo = {}) => request(app).post(url).set(auth()).send(cuerpo);
  const expediente = async (exp) => (await get(ruta(exp))).body.expediente;
  const paso = async (exp, clave) => (await expediente(exp)).pasos.find((p) => p.clave === clave);
  const auditados = async (tabla, registroIds) => {
    const [filas] = await pool.query(
      "SELECT accion FROM auditoria WHERE tabla = ? AND registro_id IN (?) AND usuario_id = ?",
      [tabla, registroIds, ids.usuario]
    );
    return filas.map((f) => f.accion);
  };
  const contar = async (tabla, exp) => {
    const [[{ total }]] = await pool.query(
      `SELECT COUNT(*) AS total FROM ${tabla} WHERE expediente_id = ? AND deleted_at IS NULL`,
      [exp]
    );
    return Number(total);
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    const hash = await bcrypt.hash("ClaveSegura123", 10);
    const [usuario] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, ?, 'tester', 'Gerente General', 1)",
      ["Usuario control de diseño", correo, hash]
    );
    ids.usuario = usuario.insertId;
    token = jwt.sign({ id: ids.usuario, correo, rol: "tester" }, process.env.JWT_SECRET, {
      expiresIn: "1h",
    });
    const [cliente] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES ('Cliente control de diseño', 'NIT', ?, ?)`,
      [`CD-${sufijoUnico()}`, ids.usuario]
    );
    ids.cliente = cliente.insertId;
    const [proyecto] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, 'Proyecto control de diseño', 'prospecto', ?)`,
      [`PRY-${sufijoUnico()}`, ids.cliente, ids.usuario]
    );
    ids.proyecto = proyecto.insertId;
    const crearExpediente = async (estado) => {
      const [fila] = await pool.query(
        `INSERT INTO expedientes_diseno
           (codigo_expediente, proyecto_id, producto_nombre, responsable_diseno_id, estado_liberacion)
         VALUES (?, ?, 'Planta control de diseño', ?, ?)`,
        [`EXP-${sufijoUnico()}`, ids.proyecto, ids.usuario, estado]
      );
      ids.expedientes.push(fila.insertId);
      return fila.insertId;
    };
    ids.exp = await crearExpediente("pendiente");
    ids.otro = await crearExpediente("pendiente");
    ids.liberado = await crearExpediente("aprobado_con_restricciones");
    ids.completo = await crearExpediente("pendiente");
    app = crearApp();
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [ids.usuario]);
    for (const id of ids.expedientes) await borrarSecciones(pool, id);
    await pool.query("DELETE FROM expedientes_diseno WHERE id IN (?)", [ids.expedientes]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [ids.usuario]);
    await pool.end();
  });

  describe("módulo lógico", () => {
    test("sin configuración falta decir si el equipo lo lleva", async () => {
      const r = await get(ruta(ids.exp, "/modulo-logico"));
      expect(r.status).toBe(200);
      expect(r.body.modulo).toEqual({
        configuracion: null,
        ok: false,
        aplica: null,
        faltan: [{ campo: "aplica", etiqueta: "Indicar si el equipo lleva módulo lógico" }],
        editable: true,
      });
      expect(await paso(ids.exp, "modulo_logico")).toMatchObject({ ok: false, total: 0 });
    });

    test("se guarda por partes; el detalle de un No no se guarda; queda auditado", async () => {
      const r = await put(ruta(ids.exp, "/modulo-logico"), {
        aplica: "si",
        marca_modelo: "Siemens LOGO 8",
        respaldo: "no",
        respaldo_ubicacion: "Drive",
      });
      expect(r.status).toBe(200);
      const { configuracion, faltan } = r.body.modulo;
      expect(configuracion).toMatchObject({ aplica: "si", marca_modelo: "Siemens LOGO 8" });
      expect(configuracion.respaldo_ubicacion).toBeNull();
      expect(faltan).toContainEqual({ campo: "respaldo", etiqueta: "Respaldo del programa: Sí" });
      const completo = await put(ruta(ids.exp, "/modulo-logico"), {
        version_hardware: "0BA8",
        version_software: "LOGO Soft Comfort 8.3",
        archivo_programa: "psa-250.lsc",
        version_programa: "v3",
        responsable_id: ids.usuario,
        fecha_carga: "2026-11-07",
        respaldo: "si",
        respaldo_ubicacion: "Carpeta del expediente",
        control_acceso: "no",
        prueba_secuencia: "si",
        prueba_registro: "Registro 9",
        resultado: "conforme",
      });
      expect(completo.status).toBe(200);
      expect(completo.body.modulo).toMatchObject({ ok: true, faltan: [] });
      expect(completo.body.modulo.configuracion).toMatchObject({
        marca_modelo: "Siemens LOGO 8", // lo anterior se conserva
        fecha_carga: "2026-11-07",
        responsable_nombre: "Usuario control de diseño",
      });
      expect(await auditados("configuraciones_modulo_logico", [configuracion.id])).toEqual([
        "crear",
        "actualizar",
      ]);
      expect(await paso(ids.exp, "modulo_logico")).toMatchObject({
        ok: true,
        texto: "Módulo lógico respaldado y probado",
      });
    });

    test("valida lo que llega (400)", async () => {
      const url = ruta(ids.exp, "/modulo-logico");
      expect((await put(url, { aplica: "tal vez" })).status).toBe(400);
      expect((await put(url, { otro: "x" })).status).toBe(400);
      expect((await put(url, { fecha_carga: "07/11/2026" })).status).toBe(400);
      expect((await put(url, { responsable_id: 999999999 })).status).toBe(400);
    });

    test("con el expediente liberado no se edita (409); inexistente, 404", async () => {
      expect((await put(ruta(ids.liberado, "/modulo-logico"), { aplica: "no" })).status).toBe(409);
      expect((await get(ruta(ids.liberado, "/modulo-logico"))).body.modulo.editable).toBe(false);
      expect((await get(ruta(999999999, "/modulo-logico"))).status).toBe(404);
    });
  });

  describe("planificación", () => {
    test("se completa en el expediente y el paso queda listo", async () => {
      const r = await put(ruta(ids.exp), {
        responsable_planificacion_id: ids.usuario,
        fecha_inicio_documentacion: "2026-11-01",
        motivo_documentacion: "Expediente técnico",
        etapas_aplicables: "Todas",
        recursos_requeridos: "Personal técnico",
        criterios_aceptacion_generales: "Pureza, presión y caudal",
      });
      expect(r.status).toBe(200);
      const e = await expediente(ids.exp);
      expect(e).toMatchObject({
        fecha_inicio_documentacion: "2026-11-01",
        responsable_planificacion_nombre: "Usuario control de diseño",
      });
      expect(e.pasos.find((p) => p.clave === "planificacion")).toMatchObject({
        ok: true,
        texto: "Planificación completa",
      });
    });

    test("vaciar un texto lo deja sin dato y vuelve a faltar", async () => {
      expect((await put(ruta(ids.exp), { motivo_documentacion: "" })).status).toBe(200);
      const e = await expediente(ids.exp);
      expect(e.motivo_documentacion).toBeNull();
      expect(e.faltantes.filter((f) => f.paso === "planificacion").map((f) => f.campo)).toEqual([
        "motivo_documentacion",
      ]);
    });

    test("responsable inexistente o fecha mal escrita: 400", async () => {
      expect((await put(ruta(ids.exp), { responsable_planificacion_id: 999999999 })).status).toBe(
        400
      );
      expect((await put(ruta(ids.exp), { fecha_inicio_documentacion: "ayer" })).status).toBe(400);
    });
  });

  describe("Cargar los del FO-ID-001", () => {
    test("carga los riesgos del formato con el responsable de diseño y su auditoría", async () => {
      const r = await post(ruta(ids.exp, "/plantilla/riesgos"));
      expect(r.status).toBe(201);
      expect(r.body).toEqual({ seccion: "riesgos", creados: 10 });
      const [riesgos] = await pool.query(
        "SELECT * FROM riesgos_diseno WHERE expediente_id = ? AND deleted_at IS NULL ORDER BY id",
        [ids.exp]
      );
      expect(riesgos).toHaveLength(10);
      expect(riesgos[0]).toMatchObject({
        peligro: "Pureza de O₂ fuera de especificación",
        severidad: "5",
        probabilidad: "2",
        verificacion_control: "Registro de pureza / calibración",
        aceptable: null,
        responsable_id: ids.usuario,
      });
      const creados = await auditados(
        "riesgos_diseno",
        riesgos.map((x) => x.id)
      );
      expect(creados).toEqual(Array(10).fill("crear"));
    });

    test("solo en una sección vacía (409) y de las secciones con plantilla (400)", async () => {
      const otraVez = await post(ruta(ids.exp, "/plantilla/riesgos"));
      expect(otraVez.status).toBe(409);
      expect(otraVez.body.error).toMatch(/sección vacía/);
      expect(await contar("riesgos_diseno", ids.exp)).toBe(10);
      expect((await post(ruta(ids.exp, "/plantilla/verificaciones"))).status).toBe(400);
    });

    test("las demás secciones: requisitos, salidas, validaciones y transferencias", async () => {
      const cargar = async (seccion) => (await post(ruta(ids.exp, `/plantilla/${seccion}`))).body;
      expect((await cargar("requisitos")).creados).toBe(18);
      expect((await cargar("salidas")).creados).toBe(12);
      expect((await cargar("validaciones")).creados).toBe(6);
      expect((await cargar("transferencias")).creados).toBe(8);
      const [[salida]] = await pool.query(
        "SELECT * FROM salidas_diseno WHERE expediente_id = ? ORDER BY id LIMIT 1",
        [ids.exp]
      );
      expect(salida).toMatchObject({
        salida: "Plano general",
        relacion_entrada: "Dimensiones, configuración general",
        estado: "en_elaboracion",
        responsable_id: ids.usuario,
      });
      const [[validacion]] = await pool.query(
        "SELECT * FROM validaciones WHERE expediente_id = ? ORDER BY id LIMIT 1",
        [ids.exp]
      );
      expect(validacion).toMatchObject({
        criterio_aceptacion: "Pureza 93 ± 3 %, presión 60 psi, caudal 250 cfh",
        evidencia: null, // "Protocolo No. ___" queda por llenar
        responsable_id: ids.usuario,
      });
      const [[transferencia]] = await pool.query(
        "SELECT * FROM transferencias WHERE expediente_id = ? ORDER BY id LIMIT 1",
        [ids.exp]
      );
      expect(transferencia).toMatchObject({ area: "produccion", metodo: "entrega_controlada" });
    });

    test("cargar los riesgos borra el resultado de la lista pre-liberación", async () => {
      await pool.query(
        "UPDATE expedientes_diseno SET resultado_preliberacion = 'no_aprobada' WHERE id = ?",
        [ids.otro]
      );
      expect((await post(ruta(ids.otro, "/plantilla/riesgos"))).status).toBe(201);
      expect((await expediente(ids.otro)).resultado_preliberacion).toBeNull();
    });

    test("todo o nada: si algo falla a mitad de la carga, no queda ninguna fila", async () => {
      jest.spyOn(console, "error").mockImplementation(() => {}); // el 500 esperado
      const crear = salidasDisenoRepositorio.crear;
      let llamadas = 0;
      const espia = jest
        .spyOn(salidasDisenoRepositorio, "crear")
        .mockImplementation(async (...args) => {
          llamadas += 1;
          if (llamadas === 3) throw new Error("falla simulada");
          return crear(...args);
        });
      const r = await post(ruta(ids.otro, "/plantilla/salidas"));
      espia.mockRestore();
      expect(r.status).toBe(500);
      expect(await contar("salidas_diseno", ids.otro)).toBe(0);
      expect((await post(ruta(ids.otro, "/plantilla/salidas"))).status).toBe(201);
    });

    test("con el expediente liberado no se carga (409)", async () => {
      expect((await post(ruta(ids.liberado, "/plantilla/requisitos"))).status).toBe(409);
      expect(await contar("requisitos_entrada", ids.liberado)).toBe(0);
    });
  });

  describe("datos del FO-ID-001 en verificaciones, validaciones y salidas", () => {
    test("la verificación liga una salida de este expediente (400 si no) con responsable y fecha", async () => {
      const [[requisito]] = await pool.query(
        "SELECT id FROM requisitos_entrada WHERE expediente_id = ? ORDER BY id LIMIT 1",
        [ids.exp]
      );
      const [[propia]] = await pool.query(
        "SELECT id FROM salidas_diseno WHERE expediente_id = ? ORDER BY id LIMIT 1",
        [ids.exp]
      );
      const [[ajena]] = await pool.query(
        "SELECT id FROM salidas_diseno WHERE expediente_id = ? ORDER BY id LIMIT 1",
        [ids.otro]
      );
      const url = ruta(ids.exp, "/verificaciones");
      const base = { requisito_id: requisito.id, metodo: "ensayo" };
      const otra = await post(url, { ...base, salida_id: ajena.id });
      expect(otra.status).toBe(400);
      expect(otra.body.error).toBe("Elige una salida de diseño de este expediente");
      expect((await post(url, { ...base, responsable_id: 999999999 })).status).toBe(400);
      const ok = await post(url, {
        ...base,
        salida_id: propia.id,
        responsable_id: ids.usuario,
        fecha: "2026-11-05",
      });
      expect(ok.status).toBe(201);
      expect(ok.body.verificacion).toMatchObject({
        salida_id: propia.id,
        responsable_id: ids.usuario,
      });
      const cambio = await put(`${url}/${ok.body.verificacion.id}`, { salida_id: ajena.id });
      expect(cambio.status).toBe(400);
    });

    test("la validación guarda criterio, evidencia, responsable y fecha", async () => {
      const url = ruta(ids.exp, "/validaciones");
      expect((await post(url, { aspecto_validado: "X", responsable_id: 999999999 })).status).toBe(
        400
      );
      const r = await post(url, {
        aspecto_validado: "Prueba en sitio",
        criterio_aceptacion: "Sin fallas",
        evidencia: "Acta 3",
        responsable_id: ids.usuario,
        fecha: "2026-11-06",
      });
      expect(r.status).toBe(201);
      expect(r.body.validacion).toMatchObject({
        criterio_aceptacion: "Sin fallas",
        evidencia: "Acta 3",
      });
    });

    test("la salida guarda su relación con la entrada", async () => {
      const r = await post(ruta(ids.exp, "/salidas-diseno"), {
        salida: "Ficha de instalación",
        responsable_id: ids.usuario,
        relacion_entrada: "Condiciones ambientales",
      });
      expect(r.status).toBe(201);
      expect(r.body.salida.relacion_entrada).toBe("Condiciones ambientales");
    });
  });

  describe("liberación", () => {
    test("sin decir si lleva módulo lógico no se aprueba; con 'No aplica' sí", async () => {
      await completarExpediente(pool, ids.completo, ids.usuario);
      await pool.query("DELETE FROM configuraciones_modulo_logico WHERE expediente_id = ?", [
        ids.completo,
      ]);
      const aprobar = () =>
        request(app).patch(ruta(ids.completo, "/estado")).set(auth()).send({ estado: "aprobado" });
      const bloqueado = await aprobar();
      expect(bloqueado.status).toBe(409);
      expect(bloqueado.body.error).toContain("Módulo lógico (1)");
      expect((await put(ruta(ids.completo, "/modulo-logico"), { aplica: "no" })).status).toBe(200);
      const liberado = await aprobar();
      expect(liberado.status).toBe(200);
      expect(liberado.body.expediente.estado_liberacion).toBe("aprobado");
    });

    test("una verificación sin responsable ni fecha también bloquea", async () => {
      await pool.query(
        "UPDATE expedientes_diseno SET estado_liberacion = 'pendiente' WHERE id = ?",
        [ids.completo]
      );
      await pool.query(
        "UPDATE verificaciones SET responsable_id = NULL, fecha = NULL WHERE expediente_id = ?",
        [ids.completo]
      );
      const e = await expediente(ids.completo);
      expect(e.faltantes.map((f) => [f.paso, f.campo])).toEqual([
        ["verificaciones", "responsable_id"],
        ["verificaciones", "fecha"],
      ]);
    });
  });
});
