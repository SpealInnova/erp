const {
  aplicarMovimiento,
  estadoStock,
  cruzaMinimo,
  cantidadSugerida,
  BLOQUES,
  AREAS,
  NIVELES,
} = require("../../src/dominio/inventario");
const {
  ErrorMovimientoInventario,
  ErrorMovimientoIncompleto,
} = require("../../src/dominio/erroresInventario");

const item = (datos = {}) => ({
  tipo: "material",
  unidad: "und",
  cantidad: "10.00",
  prestada: "0.00",
  costo_promedio: "100.00",
  ...datos,
});

describe("Almacén: reglas del kardex (src/dominio/inventario.js)", () => {
  test("una entrada recalcula el promedio ponderado", () => {
    const r = aplicarMovimiento(item(), { tipo: "entrada", cantidad: 10, costo_unitario: 200 });
    expect(r).toEqual({
      cantidad: 20,
      prestada: 0,
      costo_promedio: 150,
      costo_unitario: 200,
      cantidad_movimiento: 10,
    });
    // 3 a 100 + 1 a 101 = 100,25
    const r2 = aplicarMovimiento(item({ cantidad: 3 }), {
      tipo: "entrada",
      cantidad: 1,
      costo_unitario: 101,
    });
    expect(r2.costo_promedio).toBe(100.25);
  });

  test("una entrada sin costo entra al promedio actual; con stock en cero toma su costo", () => {
    expect(aplicarMovimiento(item(), { tipo: "entrada", cantidad: 5 }).costo_promedio).toBe(100);
    const vacio = item({ cantidad: 0, costo_promedio: 0 });
    expect(
      aplicarMovimiento(vacio, { tipo: "entrada", cantidad: 4, costo_unitario: 30 }).costo_promedio
    ).toBe(30);
  });

  test("una salida resta al costo promedio y no deja el stock en negativo", () => {
    const r = aplicarMovimiento(item(), { tipo: "salida", cantidad: 4 });
    expect(r).toMatchObject({ cantidad: 6, costo_unitario: 100, costo_promedio: 100 });
    expect(() => aplicarMovimiento(item(), { tipo: "salida", cantidad: 10.5 })).toThrow(
      ErrorMovimientoInventario
    );
    expect(() => aplicarMovimiento(item(), { tipo: "salida", cantidad: 10.5 })).toThrow(
      "hay 10 und"
    );
  });

  test("el ajuste suma o resta sin cambiar el promedio y nunca deja negativo", () => {
    expect(aplicarMovimiento(item(), { tipo: "ajuste", cantidad: -3 })).toMatchObject({
      cantidad: 7,
      costo_promedio: 100,
      cantidad_movimiento: -3,
    });
    expect(aplicarMovimiento(item(), { tipo: "ajuste", cantidad: 2.5 }).cantidad).toBe(12.5);
    expect(() => aplicarMovimiento(item(), { tipo: "ajuste", cantidad: -11 })).toThrow(
      ErrorMovimientoInventario
    );
  });

  test("solo el ajuste lleva cantidad negativa y ninguna cantidad es cero", () => {
    expect(() => aplicarMovimiento(item(), { tipo: "salida", cantidad: -1 })).toThrow(
      ErrorMovimientoIncompleto
    );
    expect(() => aplicarMovimiento(item(), { tipo: "ajuste", cantidad: 0 })).toThrow(
      ErrorMovimientoIncompleto
    );
  });

  test("solo las herramientas se prestan; préstamo y devolución parcial", () => {
    expect(() => aplicarMovimiento(item(), { tipo: "prestamo", cantidad: 1 })).toThrow(
      "Solo las herramientas"
    );
    const taladro = item({ tipo: "herramienta", cantidad: 3 });
    const prestado = aplicarMovimiento(taladro, { tipo: "prestamo", cantidad: 2 });
    expect(prestado).toMatchObject({ cantidad: 1, prestada: 2, costo_unitario: 0 });

    const despues = item({ tipo: "herramienta", cantidad: 1, prestada: 2 });
    const prestamo = { cantidad: "2.00", devuelto: "0.00" };
    const parcial = aplicarMovimiento(despues, { tipo: "devolucion", cantidad: 1, prestamo });
    expect(parcial).toMatchObject({ cantidad: 2, prestada: 1 });
    expect(() =>
      aplicarMovimiento(despues, {
        tipo: "devolucion",
        cantidad: 2,
        prestamo: { cantidad: 2, devuelto: 1 },
      })
    ).toThrow("falta devolver 1 und");
    expect(() => aplicarMovimiento(despues, { tipo: "devolucion", cantidad: 1 })).toThrow(
      ErrorMovimientoIncompleto
    );
  });

  test("estado de stock: Solicitar al llegar al mínimo, Sin dato sin mínimo", () => {
    expect(estadoStock(item({ stock_minimo: "10.00" }))).toEqual({
      clave: "solicitar",
      texto: "Solicitar material",
    });
    expect(estadoStock(item({ tipo: "gas", stock_minimo: 12 })).texto).toBe("Solicitar gas");
    expect(estadoStock(item({ stock_minimo: 5 })).clave).toBe("ok");
    expect(estadoStock(item({ stock_minimo: null })).clave).toBe("sin_minimo");
    expect(estadoStock(item({ stock_minimo: 0 })).texto).toBe("Sin dato de stock mínimo");
  });

  test("el aviso de stock mínimo solo se da al cruzarlo", () => {
    expect(cruzaMinimo(6, 5, 5)).toBe(true);
    expect(cruzaMinimo(6, 2, 5)).toBe(true);
    expect(cruzaMinimo(5, 4, 5)).toBe(false); // ya estaba en el mínimo
    expect(cruzaMinimo(6, 5.5, 5)).toBe(false);
    expect(cruzaMinimo(6, 0, null)).toBe(false);
  });

  test("la reposición sugiere hasta el doble del mínimo", () => {
    expect(cantidadSugerida(item({ cantidad: 3, stock_minimo: 5 }))).toBe(7);
    expect(cantidadSugerida(item({ cantidad: 2.5, stock_minimo: 2 }))).toBe(2);
    expect(cantidadSugerida(item({ cantidad: 20, stock_minimo: 5 }))).toBe(1);
  });

  test("las ubicaciones son las de la hoja CONFIGURACION del FO-AM-001", () => {
    expect(AREAS).toHaveLength(5);
    expect(BLOQUES).toHaveLength(21);
    expect(BLOQUES).toContain("BLOQUE E5");
    expect(BLOQUES).not.toContain("BLOQUE A5");
    expect(NIVELES).toEqual(["NIVEL 1", "NIVEL 2", "NIVEL 3", "NIVEL 4", "NIVEL 5"]);
  });
});
