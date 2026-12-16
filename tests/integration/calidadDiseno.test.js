const jwt = require("jsonwebtoken");
const request = require("supertest");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");
const { sufijoUnico } = require("../helpers/unico");
const { completarExpediente, borrarSecciones } = require("../helpers/expediente");
const { borrarUsuariosConAvisos } = require("../helpers/usuarios");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

// Fase 7b (retroalimentación de Calidad, decisiones del 2026-12-16): código del diseño (fila
// 4.2), liberación con incumplimientos críticos (4.7) y FAT por criterios (6.3). La falla
// evaluada (6.5) se prueba con el reporte de servicio en comercialEntrega.test.js.
describirSiHayBD("Identificación, liberación y FAT del diseño (Fase 7b, integración)", () => {
  let app;
  let pool;
  const s = sufijoUnico();
  const u = {};
  const ids = { expedientes: [], equipos: [] };

  const como = (perfil = "gerente") => ({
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

  async function expediente(estado = "pendiente", datos = {}) {
    const id = (
      await q("INSERT INTO expedientes_diseno SET ?", {
        codigo_expediente: `EXP-7B-${ids.expedientes.length}-${s}`.slice(0, 20),
        proyecto_id: ids.proyecto,
        producto_nombre: "Planta 7b",
        modelo: `M7B-${ids.expedientes.length}-${s}`,
        responsable_diseno_id: u.gerente,
        estado_liberacion: estado,
        ...datos,
      })
    ).insertId;
    ids.expedientes.push(id);
    return id;
  }
  const crearPorApi = async (datos) => {
    const r = await api.post("/expedientes-diseno", {
      proyecto_id: ids.proyecto,
      producto_nombre: "Planta 7b por API",
      responsable_diseno_id: u.gerente,
      ...datos,
    });
    if (r.status === 201) ids.expedientes.push(r.body.expediente.id);
    return r;
  };
  const cambiarEstado = (id, estado, extra = {}) =>
    api.patch(`/expedientes-diseno/${id}/estado`, { estado, ...extra });

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    for (const [clave, cargo] of Object.entries({
      gerente: "Gerente General",
      proyectos: "Jefe de Proyectos",
    })) {
      u[clave] = (
        await q(
          "INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo) VALUES (?, ?, 'x', 'tester', ?, 1)",
          [`7b ${clave} ${s}`, `7b-${clave}-${s}@speal.test`, cargo]
        )
      ).insertId;
    }
    ids.cliente = (
      await q(
        `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
         VALUES (?, 'NIT', ?, ?)`,
        [`Cliente 7b ${s}`, `7B-${s}`, u.gerente]
      )
    ).insertId;
    ids.proyecto = (
      await q(
        `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
         VALUES (?, ?, ?, 'produccion', ?)`,
        [`PRY-7B-${s}`.slice(0, 20), ids.cliente, `Proyecto 7b ${s}`, u.gerente]
      )
    ).insertId;
    app = crearApp();
  });

  afterAll(async () => {
    const usuarios = Object.values(u);
    if (ids.equipos.length) {
      await q(
        `DELETE c FROM pruebas_fat_criterios c JOIN pruebas_fat f ON f.id = c.prueba_fat_id
          WHERE f.equipo_id IN (?)`,
        [ids.equipos]
      );
      await q("DELETE FROM pruebas_fat WHERE equipo_id IN (?)", [ids.equipos]);
      await q("DELETE FROM equipos WHERE id IN (?)", [ids.equipos]);
    }
    await q("DELETE FROM proyecto_actividades WHERE proyecto_id = ?", [ids.proyecto]);
    await q("DELETE FROM transiciones_estado WHERE proyecto_id = ?", [ids.proyecto]);
    await q("DELETE FROM proyecto_modelos WHERE proyecto_id = ?", [ids.proyecto]);
    for (const id of ids.expedientes) await borrarSecciones(pool, id);
    if (ids.expedientes.length) {
      await q("DELETE FROM expedientes_diseno WHERE id IN (?)", [ids.expedientes]);
    }
    await q("DELETE FROM auditoria WHERE usuario_id IN (?)", [usuarios]);
    await q("DELETE FROM proyecto_fase_responsables WHERE proyecto_id = ?", [ids.proyecto]);
    await q("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
    await q("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await borrarUsuariosConAvisos(pool, usuarios);
    await pool.end();
  });

  describe("código del diseño (fila 4.2)", () => {
    test("se guarda al crear, no se repite (sin mayúsculas ni espacios) y valida los caracteres", async () => {
      const creado = await crearPorApi({ modelo: `MA-${s}`, codigo_diseno: `SP-A-${s}` });
      expect(creado.status).toBe(201);
      expect(creado.body.expediente.codigo_diseno).toBe(`SP-A-${s}`);
      ids.conCodigo = creado.body.expediente.id;

      const repetido = await crearPorApi({
        modelo: `MB-${s}`,
        codigo_diseno: `  sp-a-${s.toLowerCase()} `,
      });
      expect(repetido.status).toBe(409);
      expect(repetido.body.error).toContain(creado.body.expediente.codigo_expediente);
      expect((await crearPorApi({ modelo: `MC-${s}`, codigo_diseno: "#malo" })).status).toBe(400);

      const otro = await expediente();
      const cambiar = await api.put(`/expedientes-diseno/${otro}`, {
        codigo_diseno: `SP-A-${s}`,
      });
      expect(cambiar.status).toBe(409);
      // guardar el mismo código en su propio expediente no choca consigo mismo
      const mismo = await api.put(`/expedientes-diseno/${ids.conCodigo}`, {
        codigo_diseno: `SP-A-${s}`,
      });
      expect(mismo.status).toBe(200);
    });

    test("un expediente liberado sin código lo recibe una vez; nada más se edita", async () => {
      const liberado = await expediente("aprobado");
      const ruta = `/expedientes-diseno/${liberado}`;
      const poner = await api.put(ruta, { codigo_diseno: `LIB-${s}` });
      expect(poner.status).toBe(200);
      expect(poner.body.expediente.codigo_diseno).toBe(`LIB-${s}`);
      expect((await api.put(ruta, { codigo_diseno: `LIB2-${s}` })).status).toBe(409);
      expect((await api.put(ruta, { producto_nombre: "Otro nombre" })).status).toBe(409);
      const rechazado = await expediente("rechazado");
      expect(
        (await api.put(`/expedientes-diseno/${rechazado}`, { codigo_diseno: `REC-${s}` })).status
      ).toBe(409);
    });

    test("eliminar un expediente libera su código (queda en la auditoría)", async () => {
      const creado = await crearPorApi({ modelo: `MD-${s}`, codigo_diseno: `DEL-${s}` });
      expect(creado.status).toBe(201);
      const id = creado.body.expediente.id;
      expect((await api.del(`/expedientes-diseno/${id}`)).status).toBe(204);
      const [[auditada]] = await pool.query(
        `SELECT datos_anteriores FROM auditoria
          WHERE tabla = 'expedientes_diseno' AND registro_id = ? AND accion = 'eliminar'`,
        [id]
      );
      expect(JSON.stringify(auditada.datos_anteriores)).toContain(`DEL-${s}`);
      const otraVez = await crearPorApi({ modelo: `ME-${s}`, codigo_diseno: `DEL-${s}` });
      expect(otraVez.status).toBe(201);
    });
  });

  describe("liberación con incumplimientos críticos (fila 4.7)", () => {
    beforeAll(async () => {
      ids.completo = await expediente();
      await completarExpediente(pool, ids.completo, u.gerente);
    });
    const riesgoAceptable = (valor) =>
      q("UPDATE riesgos_diseno SET aceptable = ? WHERE expediente_id = ?", [valor, ids.completo]);

    test("un riesgo no aceptable impide aprobar y aprobar con restricciones (409)", async () => {
      await riesgoAceptable("no");
      const detalle = (await api.get(`/expedientes-diseno/${ids.completo}`)).body.expediente;
      expect(detalle.incumplimientos_criticos.map((i) => i.clave)).toEqual(["riesgo_no_aceptable"]);
      const conRestricciones = await cambiarEstado(ids.completo, "aprobado_con_restricciones", {
        restricciones_liberacion: "Solo pruebas internas",
      });
      expect(conRestricciones.status).toBe(409);
      expect(conRestricciones.body.incumplimientos[0].clave).toBe("riesgo_no_aceptable");
      expect(conRestricciones.body.error).toMatch(/ni con restricciones/);
      expect((await cambiarEstado(ids.completo, "aprobado")).status).toBe(409);
    });

    test("una validación no conforme o la pre-liberación no aprobada también lo impiden", async () => {
      await riesgoAceptable("si");
      await q("UPDATE validaciones SET resultado = 'no_conforme' WHERE expediente_id = ?", [
        ids.completo,
      ]);
      expect((await cambiarEstado(ids.completo, "aprobado")).body.incumplimientos).toEqual([
        expect.objectContaining({ clave: "validacion_no_conforme" }),
      ]);
      await q("UPDATE validaciones SET resultado = 'Conforme' WHERE expediente_id = ?", [
        ids.completo,
      ]);
      await q(
        "UPDATE expedientes_diseno SET resultado_preliberacion = 'no_aprobada' WHERE id = ?",
        [ids.completo]
      );
      expect(
        (
          await cambiarEstado(ids.completo, "aprobado_con_restricciones", {
            restricciones_liberacion: "Solo pruebas internas",
          })
        ).body.incumplimientos.map((i) => i.clave)
      ).toEqual(["preliberacion_no_aprobada"]);
      expect(
        (
          await q("SELECT estado_liberacion FROM expedientes_diseno WHERE id = ?", [ids.completo])
        )[0].estado_liberacion
      ).toBe("pendiente");
    });

    test("rechazar sí se puede con incumplimientos; sin ellos se libera", async () => {
      const rechazar = await expediente();
      await completarExpediente(pool, rechazar, u.gerente);
      await q("UPDATE riesgos_diseno SET aceptable = 'no' WHERE expediente_id = ?", [rechazar]);
      expect((await cambiarEstado(rechazar, "rechazado")).status).toBe(200);

      await q("UPDATE expedientes_diseno SET resultado_preliberacion = 'aprobada' WHERE id = ?", [
        ids.completo,
      ]);
      expect((await cambiarEstado(ids.completo, "aprobado")).status).toBe(200);
    });
  });

  describe("FAT por criterios (fila 6.3)", () => {
    const equipo = async (expedienteId, serie) => {
      const id = (
        await q(
          `INSERT INTO equipos (numero_serie, cliente_id, proyecto_id, expediente_id, descripcion, origen)
           VALUES (?, ?, ?, ?, 'Planta 7b', 'expediente')`,
          [serie, ids.cliente, ids.proyecto, expedienteId]
        )
      ).insertId;
      ids.equipos.push(id);
      return id;
    };
    const responder = (criterios, cambios = {}) =>
      criterios.map((c, i) => ({
        origen: c.origen,
        origen_id: c.origen_id,
        valor_medido: "Medido",
        cumple: "si",
        ...(cambios[i] || {}),
      }));
    const registrar = (equipoId, criterios, extra = {}) =>
      api.post(`/equipos/${equipoId}/fat`, {
        fecha: "2026-12-16",
        responsable_id: u.proyectos,
        criterios,
        ...extra,
      });

    beforeAll(async () => {
      ids.fatExp = await expediente("aprobado", { codigo_diseno: `FAT-${s}`, version_diseno: 2 });
      await q(
        `INSERT INTO requisitos_entrada (expediente_id, requisito, valor, criterio_aceptacion)
         VALUES (?, 'Pureza de oxígeno', '93 %', 'Entre 90 y 96 %'),
                (?, 'Presión de salida', '4 bar', '± 0,2 bar')`,
        [ids.fatExp, ids.fatExp]
      );
      await q(
        `INSERT INTO validaciones (expediente_id, aspecto_validado, criterio_aceptacion)
         VALUES (?, 'Operación continua 24 h', 'Sin fallas críticas')`,
        [ids.fatExp]
      );
      ids.equipoFat = await equipo(ids.fatExp, `SN-7B-${s}`);
      ids.sinCriterios = await equipo(await expediente("aprobado"), `SN-7B0-${s}`);
    });

    test("el protocolo sale de los requisitos y las validaciones del expediente", async () => {
      const r = await api.get(`/equipos/${ids.equipoFat}/fat/protocolo`);
      expect(r.status).toBe(200);
      expect(r.body.expediente.identificacion).toBe(
        `FAT-${s} · M7B-${ids.expedientes.indexOf(ids.fatExp)}-${s} · Rev. 2`
      );
      expect(r.body.criterios.map((c) => [c.origen, c.criterio, c.valor_esperado])).toEqual([
        ["requisito", "Pureza de oxígeno", "93 %"],
        ["requisito", "Presión de salida", "4 bar"],
        ["validacion", "Operación continua 24 h", null],
      ]);
      ids.protocolo = r.body.criterios;
    });

    test("el resultado lo calcula el ERP: el que se envía a mano no cuenta", async () => {
      const conforme = await registrar(ids.equipoFat, responder(ids.protocolo), {
        resultado: "no_conforme",
      });
      expect(conforme.status).toBe(201);
      expect(conforme.body.fat.resultado).toBe("conforme");
      expect(conforme.body.fat.criterios).toHaveLength(3);

      const falla = await registrar(
        ids.equipoFat,
        responder(ids.protocolo, { 1: { cumple: "no", valor_medido: "3,5 bar" } })
      );
      expect(falla.status).toBe(201);
      expect(falla.body.fat.resultado).toBe("no_conforme");

      const lista = await api.get(`/equipos/${ids.equipoFat}/fat`);
      expect(lista.body.pruebas.map((p) => p.resultado)).toEqual(["no_conforme", "conforme"]);
      expect(lista.body.pruebas[0].criterios[1]).toMatchObject({
        criterio: "Presión de salida",
        valor_esperado: "4 bar",
        criterio_aceptacion: "± 0,2 bar",
        valor_medido: "3,5 bar",
        cumple: "no",
      });
      const [[auditada]] = await pool.query(
        `SELECT datos_nuevos FROM auditoria WHERE tabla = 'pruebas_fat' AND registro_id = ?`,
        [falla.body.fat.id]
      );
      expect(JSON.stringify(auditada.datos_nuevos)).toContain("3,5 bar");
    });

    test("cada criterio se responde una vez, con valor medido o con el porqué del no aplica (400)", async () => {
      const p = ids.protocolo;
      const casos = [
        responder(p).slice(0, 2), // falta uno
        [
          ...responder(p),
          { origen: "requisito", origen_id: 999999999, cumple: "si", valor_medido: "x" },
        ],
        responder(p, { 0: { valor_medido: "" } }), // "si" sin valor medido
        responder(p, { 2: { cumple: "no_aplica", valor_medido: null } }), // sin observaciones
        responder(p, {
          0: { cumple: "no_aplica", observaciones: "No se midió" },
          1: { cumple: "no_aplica", observaciones: "No se midió" },
          2: { cumple: "no_aplica", observaciones: "No se midió" },
        }), // todo "no aplica" no demuestra nada
      ];
      for (const criterios of casos) {
        const r = await registrar(ids.equipoFat, criterios);
        expect(r.status).toBe(400);
        expect(r.body.problemas.length).toBeGreaterThan(0);
      }
      const [[n]] = await pool.query("SELECT COUNT(*) AS n FROM pruebas_fat WHERE equipo_id = ?", [
        ids.equipoFat,
      ]);
      expect(n.n).toBe(2);
    });

    test("con no aplica justificado y el resto conforme, la FAT es conforme", async () => {
      const r = await registrar(
        ids.equipoFat,
        responder(ids.protocolo, {
          2: { cumple: "no_aplica", observaciones: "Se valida en sitio" },
        })
      );
      expect(r.status).toBe(201);
      expect(r.body.fat.resultado).toBe("conforme");
    });

    test("sin requisitos ni validaciones en el expediente no hay protocolo (409)", async () => {
      const p = await api.get(`/equipos/${ids.sinCriterios}/fat/protocolo`);
      expect(p.body.criterios).toEqual([]);
      const r = await registrar(ids.sinCriterios, [
        { origen: "requisito", origen_id: 1, valor_medido: "x", cumple: "si" },
      ]);
      expect(r.status).toBe(409);
      expect(r.body.error).toMatch(/sin criterios no hay protocolo FAT/);
    });
  });
});
