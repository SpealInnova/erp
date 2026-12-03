const {
  CAMPOS_CLIENTE,
  faltantesCliente,
  faltantesCotizacion,
  resumirFaltantes,
} = require("../../src/dominio/datosObligatorios");
const { DATOS_CLIENTE } = require("../helpers/cliente");

const campos = (faltantes) => faltantes.map((f) => f.campo);

describe("Datos obligatorios del cliente", () => {
  test("un cliente completo no tiene faltantes", () => {
    expect(faltantesCliente(DATOS_CLIENTE)).toEqual([]);
  });

  test.each(CAMPOS_CLIENTE)("sin %s lo reporta, con su efecto y a quién afecta", (campo) => {
    for (const valor of [null, undefined, "", "   "]) {
      const faltantes = faltantesCliente({ ...DATOS_CLIENTE, [campo]: valor });
      expect(campos(faltantes)).toEqual([campo]);
      expect(faltantes[0]).toMatchObject({
        de: "cliente",
        etiqueta: expect.any(String),
        efecto: expect.any(String),
      });
      expect(faltantes[0].afecta.length).toBeGreaterThan(0);
    }
  });
});

describe("Datos obligatorios de la cotización", () => {
  const completa = {
    estado: "borrador",
    fechaValidez: "2026-12-31",
    itemsEnCero: 0,
    cliente: DATOS_CLIENTE,
  };
  const incompleta = {
    ...completa,
    fechaValidez: null,
    itemsEnCero: 2,
    cliente: { ...DATOS_CLIENTE, ciudad: null },
  };

  test("completa no tiene faltantes", () => {
    expect(faltantesCotizacion(completa)).toEqual([]);
  });

  test.each(["borrador", "revision", "aprobacion", "enviada"])("en %s se exige todo", (estado) => {
    expect(campos(faltantesCotizacion({ ...incompleta, estado }))).toEqual([
      "fecha_validez",
      "items",
      "ciudad",
    ]);
  });

  test("aceptada ya no exige la validez; rechazada no exige nada", () => {
    expect(campos(faltantesCotizacion({ ...incompleta, estado: "aceptada" }))).toEqual([
      "items",
      "ciudad",
    ]);
    expect(faltantesCotizacion({ ...incompleta, estado: "rechazada" })).toEqual([]);
  });

  test("el resumen separa lo de la cotización y lo del cliente", () => {
    expect(resumirFaltantes(faltantesCotizacion(incompleta))).toBe(
      "Fecha de validez, 2 ítems en $0; del cliente: Ciudad"
    );
    expect(resumirFaltantes(faltantesCotizacion({ ...completa, itemsEnCero: 1 }))).toBe(
      "1 ítem en $0"
    );
    expect(resumirFaltantes(faltantesCliente({ ...DATOS_CLIENTE, pais: "" }))).toBe(
      "del cliente: País"
    );
  });
});
