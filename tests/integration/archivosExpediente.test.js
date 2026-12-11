const jwt = require("jsonwebtoken");
const request = require("supertest");
const { sufijoUnico } = require("../helpers/unico");

// Drive simulado: cada carpeta nueva tiene su id; crearla tarda un poco, para que dos archivos a la
// vez se crucen.
let mockCarpetas = 0;
jest.mock("../../src/servicios/archivosDrive", () => ({
  subirArchivo: jest.fn(async ({ nombre }) => ({
    driveFileId: `archivo-${nombre}`,
    driveEnlace: `https://drive.google.com/file/d/${nombre}/view`,
  })),
  crearCarpeta: jest.fn(async () => {
    await new Promise((listo) => setTimeout(listo, 50));
    mockCarpetas += 1;
    return { id: `carpeta-${mockCarpetas}` };
  }),
}));

const archivosDrive = require("../../src/servicios/archivosDrive");
const { crearApp } = require("../../src/app");
const { crearPool } = require("../../src/config/db");

const hayBaseDeDatos = Boolean(process.env.DB_HOST);
const describirSiHayBD = hayBaseDeDatos ? describe : describe.skip;

const MB = 1024 * 1024;
const PDF = "application/pdf";
const DESCONOCIDO = "application/octet-stream";

// Fase 6b: archivos del expediente de diseño (planos, protocolos, CAD, ZIP hasta 25 MB), en su
// carpeta de Drive, solo mientras el registro se puede editar.
describirSiHayBD("Archivos del expediente de diseño (integración)", () => {
  let app;
  let pool;
  const s = sufijoUnico();
  const ids = {};
  let token;

  async function insertar(tabla, fila) {
    const [r] = await pool.query(`INSERT INTO ${tabla} SET ?`, fila);
    return r.insertId;
  }
  const subir = (tabla, registroId, nombre, tipo, tamano = 100) =>
    request(app)
      .post("/archivos-adjuntos")
      .set({ Authorization: `Bearer ${token}` })
      .field("tabla", tabla)
      .field("registro_id", String(registroId))
      .attach("archivo", Buffer.alloc(tamano, 1), { filename: nombre, contentType: tipo });
  const listar = (tabla, registroId) =>
    request(app)
      .get("/archivos-adjuntos")
      .set({ Authorization: `Bearer ${token}` })
      .query({ tabla, registro_id: registroId });

  // Un expediente con una salida, una verificación, una validación y un cambio pendiente.
  async function expedienteCon(clave, estado) {
    const expediente = await insertar("expedientes_diseno", {
      codigo_expediente: `EXP-AE-${clave}-${s}`,
      proyecto_id: ids.proyecto,
      producto_nombre: "Planta PSA",
      modelo: `AE-${clave}-${s}`,
      responsable_diseno_id: ids.usuario,
      estado_liberacion: estado,
    });
    return {
      expediente,
      salida: await insertar("salidas_diseno", {
        expediente_id: expediente,
        salida: "Plano general",
        responsable_id: ids.usuario,
      }),
      verificacion: await insertar("verificaciones", {
        expediente_id: expediente,
        requisito_verificado: "Caudal",
      }),
      validacion: await insertar("validaciones", {
        expediente_id: expediente,
        aspecto_validado: "Uso en clínica",
      }),
      cambio: await insertar("cambios_diseno", {
        expediente_id: expediente,
        numero: 1,
        estado: "pendiente",
      }),
    };
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-pruebas";
    pool = crearPool();
    ids.usuario = await insertar("usuarios", {
      nombre: "Archivos Expediente",
      correo: `archivos-exp-${s}@speal.test`,
      password_hash: "x",
      rol: "tester",
      activo: 1,
    });
    token = jwt.sign({ id: ids.usuario, rol: "tester" }, process.env.JWT_SECRET);
    ids.cliente = await insertar("clientes", {
      nombre_razon_social: `Cliente archivos ${s}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `AE-${s}`,
    });
    ids.proyecto = await insertar("proyectos", {
      codigo_pry: `PRY-AE-${s}`,
      cliente_id: ids.cliente,
      nombre_proyecto: "Proyecto archivos",
      responsable_id: ids.usuario,
    });
    ids.pendiente = await expedienteCon("P", "pendiente");
    ids.liberado = await expedienteCon("L", "aprobado");
    ids.rechazado = await expedienteCon("R", "rechazado");
    ids.cambioAprobado = await insertar("cambios_diseno", {
      expediente_id: ids.liberado.expediente,
      numero: 2,
      estado: "aprobado",
    });
    app = crearApp();
  });

  afterAll(async () => {
    const expedientes = [ids.pendiente, ids.liberado, ids.rechazado].map((e) => e.expediente);
    await pool.query("DELETE FROM archivos_adjuntos WHERE subido_por = ?", [ids.usuario]);
    await pool.query("DELETE FROM auditoria WHERE usuario_id = ?", [ids.usuario]);
    for (const tabla of ["cambios_diseno", "validaciones", "verificaciones", "salidas_diseno"]) {
      await pool.query(`DELETE FROM ${tabla} WHERE expediente_id IN (?)`, [expedientes]);
    }
    await pool.query("DELETE FROM expedientes_diseno WHERE id IN (?)", [expedientes]);
    await pool.query("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
    await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
    await pool.query("DELETE FROM usuarios WHERE id = ?", [ids.usuario]);
    await pool.end();
  });

  test("la primera vez se crea una sola carpeta del expediente, aunque lleguen dos archivos a la vez", async () => {
    const { expediente, salida, validacion } = ids.pendiente;
    const antes = archivosDrive.crearCarpeta.mock.calls.length;
    const [a, b] = await Promise.all([
      subir("salidas_diseno", salida, "plano.dwg", DESCONOCIDO),
      subir("validaciones", validacion, "protocolo.pdf", PDF),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);

    const nuevas = archivosDrive.crearCarpeta.mock.calls.slice(antes);
    expect(nuevas).toHaveLength(1);
    expect(nuevas[0][0]).toEqual({
      nombre: `EXP-AE-P-${s} AE-P-${s}`,
      parentId: process.env.DRIVE_FOLDER_ID,
    });
    const [[fila]] = await pool.query(
      "SELECT drive_folder_id FROM expedientes_diseno WHERE id = ?",
      [expediente]
    );
    const padres = archivosDrive.subirArchivo.mock.calls
      .filter(([x]) => ["plano.dwg", "protocolo.pdf"].includes(x.nombre))
      .map(([x]) => x.parentId);
    expect(padres).toEqual([fila.drive_folder_id, fila.drive_folder_id]);

    // la siguiente ya no crea otra
    const c = await subir("expedientes_diseno", expediente, "plan-firmado.pdf", PDF);
    expect(c.status).toBe(201);
    expect(archivosDrive.crearCarpeta.mock.calls.length).toBe(antes + 1);
  });

  test("acepta planos, CAD, Word, Excel y ZIP en cada registro, con auditoría", async () => {
    const { expediente, salida, verificacion, validacion, cambio } = ids.pendiente;
    const casos = [
      ["salidas_diseno", salida, "corte.dxf", "application/dxf"],
      [
        "verificaciones",
        verificacion,
        "ensayo.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ],
      [
        "validaciones",
        validacion,
        "informe.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ],
      ["cambios_diseno", cambio, "pieza.step", "model/step"],
      ["expedientes_diseno", expediente, "programa.zip", "application/zip"],
    ];
    for (const [tabla, id, nombre, tipo] of casos) {
      const r = await subir(tabla, id, nombre, tipo);
      expect({ nombre, status: r.status }).toEqual({ nombre, status: 201 });
      expect(r.body.archivo).toMatchObject({ tabla, registro_id: id, nombre_archivo: nombre });
      const [aud] = await pool.query(
        "SELECT accion FROM auditoria WHERE tabla = 'archivos_adjuntos' AND registro_id = ?",
        [r.body.archivo.id]
      );
      expect(aud.map((x) => x.accion)).toEqual(["crear"]);
    }
  });

  test("rechaza tipos que no son del expediente o que no coinciden con su extensión (400)", async () => {
    const { salida } = ids.pendiente;
    for (const [nombre, tipo] of [
      ["instalador.exe", DESCONOCIDO],
      ["foto.png", PDF],
      ["plano.pdf", DESCONOCIDO],
    ]) {
      const r = await subir("salidas_diseno", salida, nombre, tipo);
      expect({ nombre, status: r.status }).toEqual({ nombre, status: 400 });
      expect(r.body.error).toContain("DWG, DXF, STEP o ZIP");
    }
  });

  test("hasta 25 MB en el expediente; los demás documentos siguen en 10 MB y sin CAD", async () => {
    const { salida } = ids.pendiente;
    expect((await subir("salidas_diseno", salida, "grande.pdf", PDF, 11 * MB)).status).toBe(201);
    const muyGrande = await subir("salidas_diseno", salida, "enorme.pdf", PDF, 26 * MB);
    expect(muyGrande.status).toBe(400);
    expect(muyGrande.body.error).toContain("25 MB");

    const proyecto = await subir("proyectos", ids.proyecto, "grande.pdf", PDF, 11 * MB);
    expect(proyecto.status).toBe(400);
    expect(proyecto.body.error).toContain("10 MB");
    const cad = await subir("proyectos", ids.proyecto, "plano.dwg", DESCONOCIDO);
    expect(cad.status).toBe(400);
    expect(cad.body.error).toContain("imágenes y PDF");
  });

  test("con el expediente liberado o rechazado no se suben (409); un cambio pendiente sí", async () => {
    const { expediente, salida, verificacion, validacion, cambio } = ids.liberado;
    for (const [tabla, id] of [
      ["expedientes_diseno", expediente],
      ["salidas_diseno", salida],
      ["verificaciones", verificacion],
      ["validaciones", validacion],
    ]) {
      const r = await subir(tabla, id, "plano.pdf", PDF);
      expect({ tabla, status: r.status }).toEqual({ tabla, status: 409 });
      expect(r.body.error).toBe("El expediente ya se decidió: sus archivos no cambian.");
    }
    expect((await subir("cambios_diseno", cambio, "propuesta.pdf", PDF)).status).toBe(201);

    const decidido = await subir("cambios_diseno", ids.cambioAprobado, "tarde.pdf", PDF);
    expect(decidido.status).toBe(409);
    expect(decidido.body.error).toBe("El cambio ya se decidió: sus archivos no cambian.");
    const rechazado = await subir("cambios_diseno", ids.rechazado.cambio, "x.pdf", PDF);
    expect(rechazado.status).toBe(409);
    expect(rechazado.body.error).toBe("El expediente se rechazó: sus archivos no cambian.");
  });

  test("la lista dice si se puede editar y qué acepta; la sección cuenta los archivos", async () => {
    const pendiente = await listar("salidas_diseno", ids.pendiente.salida);
    expect(pendiente.status).toBe(200);
    expect(pendiente.body).toMatchObject({ editable: true, solo_lectura: null, limite_mb: 25 });
    expect(pendiente.body.accept).toContain(".dwg");
    const n = pendiente.body.archivos.length;
    expect(n).toBeGreaterThanOrEqual(3);

    const liberado = await listar("salidas_diseno", ids.liberado.salida);
    expect(liberado.body).toMatchObject({
      editable: false,
      solo_lectura: "El expediente ya se decidió: sus archivos no cambian.",
    });
    const general = await listar("proyectos", ids.proyecto);
    expect(general.body).toMatchObject({ editable: true, limite_mb: 10 });

    const seccion = await request(app)
      .get(`/expedientes-diseno/${ids.pendiente.expediente}/salidas-diseno`)
      .set({ Authorization: `Bearer ${token}` });
    expect(seccion.status).toBe(200);
    expect(seccion.body.salidas.find((x) => x.id === ids.pendiente.salida).archivos).toBe(n);
    const cambios = await request(app)
      .get(`/expedientes-diseno/${ids.liberado.expediente}/cambios-diseno`)
      .set({ Authorization: `Bearer ${token}` });
    expect(cambios.body.cambios.find((x) => x.id === ids.liberado.cambio).archivos).toBe(1);
  });

  test("quitar: mientras se puede editar, con auditoría; liberado ya no (409)", async () => {
    const { salida } = ids.pendiente;
    const subido = (await subir("salidas_diseno", salida, "borrador.pdf", PDF)).body.archivo;
    const quitar = await request(app)
      .delete(`/archivos-adjuntos/${subido.id}`)
      .set({ Authorization: `Bearer ${token}` });
    expect(quitar.status).toBe(204);
    const [aud] = await pool.query(
      "SELECT accion FROM auditoria WHERE tabla = 'archivos_adjuntos' AND registro_id = ? ORDER BY id",
      [subido.id]
    );
    expect(aud.map((x) => x.accion)).toEqual(["crear", "eliminar"]);

    // Un archivo de antes de liberar se queda
    const previo = (await subir("validaciones", ids.pendiente.validacion, "acta.pdf", PDF)).body
      .archivo;
    await pool.query("UPDATE expedientes_diseno SET estado_liberacion = 'aprobado' WHERE id = ?", [
      ids.pendiente.expediente,
    ]);
    try {
      const r = await request(app)
        .delete(`/archivos-adjuntos/${previo.id}`)
        .set({ Authorization: `Bearer ${token}` });
      expect(r.status).toBe(409);
      expect(
        (await listar("validaciones", ids.pendiente.validacion)).body.archivos.map((a) => a.id)
      ).toContain(previo.id);
    } finally {
      await pool.query(
        "UPDATE expedientes_diseno SET estado_liberacion = 'pendiente' WHERE id = ?",
        [ids.pendiente.expediente]
      );
    }
  });

  test("un registro que no existe da 400", async () => {
    const r = await subir("salidas_diseno", 999999999, "plano.pdf", PDF);
    expect(r.status).toBe(400);
  });
});
