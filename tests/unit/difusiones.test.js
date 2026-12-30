const dominio = require("../../src/dominio/difusiones");
const { rutaPermitidaAOperario } = require("../../src/dominio/operarios");
const { CARGOS } = require("../../src/dominio/catalogoCargos");

const usuario = (cargo, extra = {}) => ({ id: 7, rol: "usuario", cargo, activo: 1, ...extra });

describe("Mensajes de difusión: quién envía y quién ve la constancia", () => {
  test.each([
    ["Jefe Sistema Integrado De Gestion", true],
    ["Gerente General", true],
    ["Director Administrativo y Financiero", true],
    ["Director de Operaciones y Producción", true],
    ["Gestor Comercial", false],
    ["Operario de Planta", false],
    ["Jefe de Proyectos", false],
  ])("%s envía: %s", (cargo, esperado) => {
    expect(dominio.puedeEnviar(usuario(cargo))).toBe(esperado);
  });

  test("el rol admin envía aunque su cargo no esté en la lista", () => {
    expect(dominio.puedeEnviar(usuario("Gestor Comercial", { rol: "admin" }))).toBe(true);
  });

  test("Calidad y Gerencia ven todos; los Directores, solo los suyos", () => {
    expect(dominio.veTodas(usuario("Jefe Sistema Integrado De Gestion"))).toBe(true);
    expect(dominio.veTodas(usuario("Gerente General"))).toBe(true);
    expect(dominio.veTodas(usuario("Director Administrativo y Financiero"))).toBe(false);

    const director = usuario("Director de Operaciones y Producción");
    expect(dominio.puedeVerConstancia(director, { created_by: 7 })).toBe(true);
    expect(dominio.puedeVerConstancia(director, { created_by: 8 })).toBe(false);
    const calidad = usuario("Jefe Sistema Integrado De Gestion");
    expect(dominio.puedeVerConstancia(calidad, { created_by: 8 })).toBe(true);
    // Quien recibe el mensaje no ve la constancia.
    expect(dominio.puedeVerConstancia(usuario("Gestor Comercial"), { created_by: 7 })).toBe(false);
  });
});

describe("Mensajes de difusión: datos del mensaje", () => {
  const base = { titulo: "Simulacro", mensaje: "Mañana a las 10 hay simulacro.", destino: "todos" };

  test("un mensaje completo para todos no tiene problemas", () => {
    expect(dominio.problemasDifusion(base)).toEqual([]);
  });

  test("pide título, mensaje y a quién le llega", () => {
    expect(dominio.problemasDifusion({ titulo: " ", mensaje: "", destino: "nadie" })).toEqual([
      "Escribe el título del mensaje.",
      "Escribe el mensaje.",
      "Elige a quién le llega: todos o algunos cargos.",
    ]);
  });

  test("por cargos pide al menos uno y que todos estén en el catálogo", () => {
    expect(dominio.problemasDifusion({ ...base, destino: "cargos", cargos: [] })).toEqual([
      "Elige al menos un cargo.",
    ]);
    expect(
      dominio.problemasDifusion({ ...base, destino: "cargos", cargos: ["Astronauta"] })
    ).toEqual(["Uno de los cargos elegidos no está en el catálogo."]);
    expect(
      dominio.problemasDifusion({ ...base, destino: "cargos", cargos: ["operario de planta"] })
    ).toEqual([]);
  });

  test("los largos máximos", () => {
    const largo = { ...base, titulo: "x".repeat(151), mensaje: "y".repeat(4001) };
    expect(dominio.problemasDifusion(largo)).toEqual([
      "El título no puede pasar de 150 caracteres.",
      "El mensaje no puede pasar de 4000 caracteres.",
    ]);
  });

  test("los cargos se guardan con el nombre del catálogo y sin repetir", () => {
    expect(
      dominio.cargosDelCatalogo(["OPERARIO DE PLANTA", "Operario de Planta", "gerente general"])
    ).toEqual(["Operario de Planta", "Gerente General"]);
    expect(CARGOS).toContain(dominio.CARGO_CALIDAD);
  });
});

describe("Mensajes de difusión: a quién le llega", () => {
  const remitente = 1;
  const op = { id: 2, cargo: "Operario de Planta", activo: 1 };

  test("a todos: activos y sin quien envía", () => {
    expect(dominio.esDestinatario(op, { destino: "todos" }, remitente)).toBe(true);
    expect(dominio.esDestinatario({ ...op, id: 1 }, { destino: "todos" }, remitente)).toBe(false);
    expect(dominio.esDestinatario({ ...op, activo: 0 }, { destino: "todos" }, remitente)).toBe(
      false
    );
  });

  test("por cargos: solo esos cargos (sin mayúsculas ni tildes)", () => {
    const destino = { destino: "cargos", cargos: ["operario de planta"] };
    expect(dominio.esDestinatario(op, destino, remitente)).toBe(true);
    expect(
      dominio.esDestinatario({ id: 3, cargo: "Gestor Comercial", activo: 1 }, destino, remitente)
    ).toBe(false);
  });
});

describe("Mensajes de difusión: hora del Entendido", () => {
  const enviadoEn = new Date("2026-12-30T14:00:00Z");
  const ahora = new Date("2026-12-30T16:00:00Z");

  test("sin hora del celular, ahora", () => {
    expect(dominio.horaEntendido(undefined, { enviadoEn, ahora })).toEqual(ahora);
  });

  test("la del celular, si cae entre el envío y ahora", () => {
    const hora = "2026-12-30T15:10:00Z";
    expect(dominio.horaEntendido(hora, { enviadoEn, ahora })).toEqual(new Date(hora));
  });

  test("ni en el futuro ni antes del envío", () => {
    expect(dominio.horaEntendido("2026-12-31T00:00:00Z", { enviadoEn, ahora })).toEqual(ahora);
    expect(dominio.horaEntendido("2026-12-29T00:00:00Z", { enviadoEn, ahora })).toEqual(enviadoEn);
    expect(dominio.horaEntendido("no es fecha", { enviadoEn, ahora })).toEqual(ahora);
  });
});

describe("Mensajes de difusión: rutas del operario", () => {
  test("ve sus mensajes y da Entendido", () => {
    expect(rutaPermitidaAOperario("GET", "/difusiones/pendientes")).toBe(true);
    expect(rutaPermitidaAOperario("POST", "/difusiones/12/entendido")).toBe(true);
    expect(rutaPermitidaAOperario("POST", "/difusiones/12/entendido/")).toBe(true);
  });

  test("no envía, no lista y no ve constancias", () => {
    expect(rutaPermitidaAOperario("GET", "/difusiones")).toBe(false);
    expect(rutaPermitidaAOperario("POST", "/difusiones")).toBe(false);
    expect(rutaPermitidaAOperario("GET", "/difusiones/12")).toBe(false);
    expect(rutaPermitidaAOperario("GET", "/difusiones/cargos")).toBe(false);
    expect(rutaPermitidaAOperario("POST", "/difusiones/12/retiro")).toBe(false);
    expect(rutaPermitidaAOperario("GET", "/difusiones/12/entendido")).toBe(false);
    expect(rutaPermitidaAOperario("POST", "/difusiones/abc/entendido")).toBe(false);
    expect(rutaPermitidaAOperario("POST", "/difusiones/12/entendido/otra")).toBe(false);
  });
});
