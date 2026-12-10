const fs = require("fs");
const os = require("os");
const path = require("path");
const driveLocal = require("../../src/servicios/driveLocal");
const archivosDrive = require("../../src/servicios/archivosDrive");

// Drive local (solo desarrollo): se activa con DRIVE_LOCAL_DIR y una base local, nunca con una
// base remota como la de los sitios publicados.
describe("Drive local de evidencias", () => {
  const original = { dir: process.env.DRIVE_LOCAL_DIR, host: process.env.DB_HOST };
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "drive-local-"));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    process.env.DRIVE_LOCAL_DIR = original.dir;
    process.env.DB_HOST = original.host;
    if (original.dir === undefined) delete process.env.DRIVE_LOCAL_DIR;
    if (original.host === undefined) delete process.env.DB_HOST;
  });

  test.each([
    [undefined, "127.0.0.1", false],
    ["X", "127.0.0.1", true],
    ["X", "localhost", true],
    ["X", "srv881.hstgr.io", false],
    ["X", "76.13.88.12", false],
    ["X", undefined, false],
  ])("DRIVE_LOCAL_DIR=%s con DB_HOST=%s → activo %s", (valorDir, host, esperado) => {
    if (valorDir) process.env.DRIVE_LOCAL_DIR = dir;
    else delete process.env.DRIVE_LOCAL_DIR;
    if (host) process.env.DB_HOST = host;
    else delete process.env.DB_HOST;
    expect(driveLocal.activo()).toBe(esperado);
  });

  test("crea carpetas, guarda el archivo y devuelve un enlace local", async () => {
    process.env.DRIVE_LOCAL_DIR = dir;
    process.env.DB_HOST = "127.0.0.1";
    const proyecto = await archivosDrive.crearCarpeta({ nombre: "PRY-2026-001" });
    const fase = await archivosDrive.crearCarpeta({ nombre: "instalacion", parentId: proyecto.id });
    expect(fase.id).toMatch(/^local-[0-9a-f]{16}$/);

    const subido = await archivosDrive.subirArchivo({
      nombre: "Solicitud cliente.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 prueba"),
      parentId: fase.id,
    });
    expect(subido.driveFileId).toMatch(/^local-[0-9a-f]{16}$/);
    expect(subido.driveEnlace).toBe(
      `/evidencias-locales/${fase.id}/${encodeURIComponent(`${subido.driveFileId}__Solicitud cliente.pdf`)}`
    );
    const guardado = path.join(dir, fase.id, `${subido.driveFileId}__Solicitud cliente.pdf`);
    expect(fs.readFileSync(guardado, "utf8")).toBe("%PDF-1.4 prueba");

    await archivosDrive.renombrarCarpeta({ carpetaId: proyecto.id, nombre: "PRY-2026-001 B" });
    const datos = JSON.parse(fs.readFileSync(path.join(dir, proyecto.id, ".carpeta.json"), "utf8"));
    expect(datos.nombre).toBe("PRY-2026-001 B");
  });

  test("no sale de la carpeta con un id o un nombre manipulado", async () => {
    process.env.DRIVE_LOCAL_DIR = dir;
    process.env.DB_HOST = "localhost";
    await expect(
      driveLocal.renombrarCarpeta({ carpetaId: "../../etc", nombre: "x" })
    ).rejects.toThrow("Carpeta local no válida");
    const subido = await driveLocal.subirArchivo({
      nombre: "../../fuera.pdf",
      buffer: Buffer.from("x"),
      parentId: "../../etc",
    });
    expect(subido.driveEnlace).toMatch(
      /^\/evidencias-locales\/sin-carpeta\/local-[0-9a-f]{16}__fuera\.pdf$/
    );
    expect(fs.existsSync(path.join(dir, "sin-carpeta"))).toBe(true);
  });
});
