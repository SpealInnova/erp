const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { completarExpediente, borrarSecciones } = require("../helpers/expediente");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 6a: plan FO-ID-009, lista pre-liberación FO-ID-010 y su resultado.
describirSiHayBD("Gestión de riesgos del expediente (integración)", () => {
  let app;
  let pool;
  const sufijo = sufijoUnico();
  const u = {};
  const ids = { expedientes: [] };
  const como = (quien) => ({
    Authorization: `Bearer ${jwt.sign({ id: u[quien], rol: "tester" }, process.env.JWT_SECRET)}`,
  });
  const ruta = (expedienteId, resto = "") =>
    `/expedientes-diseno/${expedienteId}/gestion-riesgos${resto}`;

  async function crearUsuario(clave, cargo) {
    const [r] = await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
      [`GR ${clave}`, `gr-${clave}-${sufijo}@speal.test`, cargo]
    );
    u[clave] = r.insertId;
  }

  async function crearExpediente(nombre) {
    const [e] = await pool.query(
      `INSERT INTO expedientes_diseno
         (codigo_expediente, proyecto_id, producto_nombre, modelo, responsable_diseno_id, estado_liberacion)
       VALUES (?, ?, ?, ?, ?, 'pendiente')`,
      [
        `EXP-GR-${nombre}-${sufijo}`,
        ids.proyecto,
        `Producto ${nombre}`,
        `GR-${nombre}-${sufijo}`,
        u.disenador,
      ]
    );
    ids.expedientes.push(e.insertId);
    return e.insertId;
  }

  const planCompleto = () => ({
    uso_previsto: "Suministro de oxígeno medicinal",
    mal_uso_previsible: "Operar sin mantenimiento",
    responsable_id: u.disenador,
    fecha_elaboracion: "2026-11-01",
    equipo_participante: "Diseño, Calidad y Producción",
    etapas_cubiertas: ["diseno", "produccion", "uso"],
    metodo_analisis: "matriz",
    criterios_aceptabilidad: "Nivel menor que 10",
    criterio_residual_global: "Todos los riesgos aceptables",
    fuentes_posproduccion: "Reportes de servicio técnico",
    registros_requeridos: "Matriz de riesgos",
  });
  const criterio = (gestion, clave) => gestion.criterios.find((c) => c.clave === clave);

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    await crearUsuario("disenador", "Ingeniero de Diseño y Producción");
    await crearUsuario("jefe", "Jefe de I+D+i");
    await crearUsuario("tecnico", "Técnico de Servicio");
    const [cliente] = await pool.query(
      `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
       VALUES ('Cliente GR', 'NIT', ?, ?)`,
      [`GR-${sufijo}`, u.disenador]
    );
    ids.cliente = cliente.insertId;
    const [proyecto] = await pool.query(
      `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
       VALUES (?, ?, 'Proyecto GR', 'diseno', ?)`,
      [`GR-${sufijo}`, ids.cliente, u.disenador]
    );
    ids.proyecto = proyecto.insertId;
    ids.expediente = await crearExpediente("A");
    app = crearApp();
  });

  afterAll(async () => {
    const personas = Object.values(u);
    await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [personas]);
    for (const id of ids.expedientes) await borrarSecciones(pool, id);
    await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM expedientes_diseno WHERE id IN (?)", [ids.expedientes]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await borrarUsuariosConAvisos(pool, personas);
    await pool.end();
  });

  test("pide sesión y un expediente que exista", async () => {
    expect((await request(app).get(ruta(ids.expediente))).status).toBe(401);
    expect((await request(app).get(ruta(999999999)).set(como("tecnico"))).status).toBe(404);
  });

  test("sin plan ni riesgos: 0 de 13, con los catálogos del FO-ID-009 y FO-ID-010", async () => {
    const r = await request(app).get(ruta(ids.expediente)).set(como("tecnico"));
    expect(r.status).toBe(200);
    const { gestion } = r.body;
    expect(gestion).toMatchObject({ plan: null, cumplidos: 0, total: 13, editable: true });
    expect(gestion.resultado).toEqual({ valor: null, por: null, en: null });
    expect(gestion.catalogos.metodos.map((m) => m.clave)).toContain("amef");
    expect(gestion.catalogos.resultados).toHaveLength(4);
    expect(criterio(gestion, "plan_aprobado").porque).toBe("Falta registrar el plan (FO-ID-009)");
  });

  test("el plan se guarda por partes, con auditoría, y valida sus datos", async () => {
    const parcial = await request(app)
      .put(ruta(ids.expediente, "/plan"))
      .set(como("disenador"))
      .send({ uso_previsto: "Oxígeno medicinal", etapas_cubiertas: ["diseno", "uso"] });
    expect(parcial.status).toBe(200);
    expect(parcial.body.gestion.plan).toMatchObject({
      uso_previsto: "Oxígeno medicinal",
      etapas_cubiertas: ["diseno", "uso"],
      aprobado_en: null,
    });
    expect(parcial.body.gestion.plan_faltantes).toContain("Mal uso razonablemente previsible");
    const malo = await request(app)
      .put(ruta(ids.expediente, "/plan"))
      .set(como("disenador"))
      .send({ etapas_cubiertas: ["luna"] });
    expect(malo.status).toBe(400);
    const sinResponsable = await request(app)
      .put(ruta(ids.expediente, "/plan"))
      .set(como("disenador"))
      .send({ responsable_id: 999999999 });
    expect(sinResponsable.status).toBe(400);
    const [auditoria] = await pool.query(
      "SELECT accion FROM auditoria WHERE tabla = 'planes_gestion_riesgos' AND registro_id = ? ORDER BY id",
      [parcial.body.gestion.plan.id]
    );
    expect(auditoria.map((a) => a.accion)).toEqual(["crear"]);
  });

  test("aprobar el plan: con permiso, completo y por otra persona; editarlo borra la aprobación", async () => {
    const aprobar = (quien) =>
      request(app).post(ruta(ids.expediente, "/plan/aprobacion")).set(como(quien));
    expect((await aprobar("tecnico")).status).toBe(403);
    expect((await aprobar("disenador")).status).toBe(403);
    const incompleto = await aprobar("jefe");
    expect(incompleto.status).toBe(409);
    expect(incompleto.body.detalle.faltan).toContain("Criterios de aceptabilidad");

    await request(app)
      .put(ruta(ids.expediente, "/plan"))
      .set(como("disenador"))
      .send(planCompleto());
    const aprobado = await aprobar("jefe");
    expect(aprobado.status).toBe(200);
    expect(aprobado.body.gestion.plan).toMatchObject({ aprobado_por_nombre: "GR jefe" });
    expect(criterio(aprobado.body.gestion, "plan_aprobado").ok).toBe(true);

    const editado = await request(app)
      .put(ruta(ids.expediente, "/plan"))
      .set(como("disenador"))
      .send({ registros_requeridos: "Matriz y actas" });
    expect(editado.body.gestion.plan.aprobado_en).toBeNull();
    expect(criterio(editado.body.gestion, "plan_aprobado").porque).toBe("El plan no está aprobado");
    expect((await aprobar("jefe")).status).toBe(200);
  });

  test("quien creó el plan no lo aprueba", async () => {
    const otro = await crearExpediente("B");
    await request(app).put(ruta(otro, "/plan")).set(como("jefe")).send(planCompleto());
    const r = await request(app).post(ruta(otro, "/plan/aprobacion")).set(como("jefe"));
    expect(r.status).toBe(403);
  });

  test("los criterios manuales se marcan; los calculados y 'no aplica' indebido no", async () => {
    const marcar = (clave, datos) =>
      request(app)
        .put(ruta(ids.expediente, `/criterios/${clave}`))
        .set(como("disenador"))
        .send(datos);
    expect((await marcar("plan_aprobado", { cumple: "si" })).status).toBe(400);
    expect((await marcar("residual_global", { cumple: "no_aplica" })).status).toBe(400);
    expect((await marcar("inventado", { cumple: "si" })).status).toBe(400);
    const sinEvidencia = await marcar("residual_global", { cumple: "si" });
    expect(sinEvidencia.status).toBe(200);
    expect(criterio(sinEvidencia.body.gestion, "residual_global")).toMatchObject({
      ok: false,
      porque: "Falta la evidencia",
    });
    for (const [clave, cumple] of [
      ["caracteristicas_seguridad", "si"],
      ["riesgos_por_controles", "si"],
      ["residual_global", "si"],
      ["beneficio_riesgo", "no_aplica"],
      ["archivo_completo", "si"],
    ]) {
      const r = await marcar(clave, { cumple, evidencia: cumple === "si" ? "Acta R-1" : null });
      expect(r.status).toBe(200);
    }
    const [filas] = await pool.query(
      "SELECT criterio FROM preliberacion_criterios WHERE expediente_id = ?",
      [ids.expediente]
    );
    expect(filas).toHaveLength(5); // una fila por criterio, aunque se marque dos veces
  });

  test("los riesgos alimentan sus criterios; 'aprobada' exige todo y todos aceptables", async () => {
    const riesgo = await request(app)
      .post(`/expedientes-diseno/${ids.expediente}/riesgos-diseno`)
      .set(como("disenador"))
      .send({
        peligro: "Sobrepresión",
        situacion_peligrosa: "Tanque sobre 10 bar",
        severidad: "4",
        probabilidad: "2",
        control: "Válvula de alivio",
        responsable_id: u.disenador,
      });
    expect(riesgo.status).toBe(201);
    ids.riesgo = riesgo.body.riesgo.id;
    const fijar = (quien, resultado) =>
      request(app).put(ruta(ids.expediente, "/resultado")).set(como(quien)).send({ resultado });

    const faltan = await fijar("jefe", "aprobada");
    expect(faltan.status).toBe(409);
    expect(faltan.body.detalle.faltan.join(" ")).toContain("Se verificó eficacia de controles");

    await request(app)
      .put(`/expedientes-diseno/${ids.expediente}/riesgos-diseno/${ids.riesgo}`)
      .set(como("disenador"))
      .send({ verificacion_control: "Prueba de disparo", aceptable: "no" });
    const noAceptable = await fijar("jefe", "aprobada");
    expect(noAceptable.status).toBe(409);
    expect(noAceptable.body.detalle.faltan).toEqual(["1 riesgo no aceptable"]);
    // los otros resultados se pueden fijar siempre, pero solo con permiso
    expect((await fijar("tecnico", "requiere_acciones")).status).toBe(403);
    expect((await fijar("jefe", "requiere_acciones")).status).toBe(200);

    await request(app)
      .put(`/expedientes-diseno/${ids.expediente}/riesgos-diseno/${ids.riesgo}`)
      .set(como("disenador"))
      .send({ aceptable: "si" });
    const aprobada = await fijar("jefe", "aprobada");
    expect(aprobada.status).toBe(200);
    expect(aprobada.body.gestion).toMatchObject({ cumplidos: 13, falta_para_aprobar: [] });
    expect(aprobada.body.gestion.resultado).toMatchObject({ valor: "aprobada", por: "GR jefe" });
  });

  test("cambiar un riesgo, un criterio o el plan borra el resultado, con auditoría", async () => {
    const resultado = async () =>
      (await request(app).get(ruta(ids.expediente)).set(como("tecnico"))).body.gestion.resultado
        .valor;
    await request(app)
      .put(`/expedientes-diseno/${ids.expediente}/riesgos-diseno/${ids.riesgo}`)
      .set(como("disenador"))
      .send({ control: "Válvula de alivio calibrada" });
    expect(await resultado()).toBeNull();

    await request(app)
      .put(ruta(ids.expediente, "/resultado"))
      .set(como("jefe"))
      .send({ resultado: "aprobada" });
    await request(app)
      .put(ruta(ids.expediente, "/criterios/archivo_completo"))
      .set(como("disenador"))
      .send({ cumple: "si", evidencia: "Carpeta del expediente" });
    expect(await resultado()).toBeNull();

    const [auditoria] = await pool.query(
      `SELECT JSON_UNQUOTE(JSON_EXTRACT(datos_nuevos, '$.resultado_preliberacion')) AS resultado
         FROM auditoria WHERE tabla = 'expedientes_diseno' AND registro_id = ? ORDER BY id`,
      [ids.expediente]
    );
    // requiere acciones → el riesgo aceptable lo borra → aprobada → cambio de riesgo → aprobada
    // → cambio de criterio
    expect(auditoria.map((a) => a.resultado)).toEqual([
      "requiere_acciones",
      "null",
      "aprobada",
      "null",
      "aprobada",
      "null",
    ]);
  });

  test("la liberación como Aprobado exige la gestión de riesgos; con restricciones no", async () => {
    const id = await crearExpediente("C");
    await completarExpediente(pool, id, u.disenador);
    await pool.query(
      "UPDATE expedientes_diseno SET resultado_preliberacion = 'requiere_acciones' WHERE id = ?",
      [id]
    );
    const liberar = (estado) =>
      request(app)
        .patch(`/expedientes-diseno/${id}/estado`)
        .set(como("jefe"))
        .send({ estado, restricciones_liberacion: "Restricción de prueba" });
    const bloqueado = await liberar("aprobado");
    expect(bloqueado.status).toBe(409);
    expect(bloqueado.body.faltantes.map((f) => [f.paso, f.campo])).toEqual([
      ["gestion_riesgos", "resultado_preliberacion"],
    ]);
    await pool.query(
      "UPDATE expedientes_diseno SET resultado_preliberacion = 'aprobada' WHERE id = ?",
      [id]
    );
    expect((await liberar("aprobado")).status).toBe(200);

    // liberado: ya no se edita la gestión de riesgos
    const r = await request(app)
      .put(ruta(id, "/plan"))
      .set(como("disenador"))
      .send({ uso_previsto: "Otro" });
    expect(r.status).toBe(409);
    expect((await request(app).get(ruta(id)).set(como("tecnico"))).body.gestion.editable).toBe(
      false
    );

    const conRestricciones = await crearExpediente("D");
    const r2 = await request(app)
      .patch(`/expedientes-diseno/${conRestricciones}/estado`)
      .set(como("jefe"))
      .send({
        estado: "aprobado_con_restricciones",
        restricciones_liberacion: "Sin gestión de riesgos",
      });
    expect(r2.status).toBe(200);
  });
});
