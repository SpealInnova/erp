const { clasificar, TABLAS } = require("../../scripts/inventariar-datos");
const { esSoloLectura } = require("../../scripts/desconexiones/lectura");

// Inventario de datos (Fase 5): ficticio, de prueba o posible real.
describe("clasificar", () => {
  test.each([
    [{ nombre: "[Ficticio] Hospital de pruebas BOM" }, "ficticio"],
    [{ codigo: "FIC-VALV-001", nombre: "Válvula" }, "ficticio"],
    [{ nombre: "Planta PSA 30", marcas: "[Ficticio] IPS domiciliaria FIC-1-2" }, "ficticio"],
    [{ nombre: "Cliente", marcas: "FIC-1733-1" }, "ficticio"],
    [{ nombre: "Clínica de Prueba" }, "prueba"],
    [{ nombre: "Cliente QA" }, "prueba"],
    [{ nombre: "Usuario", marcas: "e2e-admin@speal.test" }, "prueba"],
    [{ codigo: "SN-EVAL-1234-01", nombre: "Planta" }, "prueba"],
    [{ nombre: "Clínica Ficticia 1234 S.A.S." }, "prueba"],
    [{ nombre: "Demo comercial" }, "prueba"],
    [{ nombre: "Hospital San Rafael", marcas: "900123456" }, "posible_real"],
    [{ codigo: "PRY-2026-001", nombre: "Planta de oxígeno Pruebarama" }, "posible_real"],
    [{ codigo: "OFIC-12", nombre: "Atestado" }, "posible_real"],
  ])("%o → %s", (registro, clase) => {
    expect(clasificar(registro)).toBe(clase);
  });
});

describe("consultas del inventario", () => {
  test.each(TABLAS.map((t) => [t.tabla, t.sql]))("%s es de solo lectura", (_tabla, sql) => {
    expect(esSoloLectura(sql)).toBe(true);
  });
});
