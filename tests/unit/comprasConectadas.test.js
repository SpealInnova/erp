const {
  netoUnitario,
  valorLinea,
  totalesOrden,
  ESTADOS_APROBADA,
} = require("../../src/dominio/valorOrdenCompra");
const {
  TIPOS_LINEA,
  tipoLinea,
  saldosLinea,
  exigirQueQuepa,
  estadoRecepcion,
} = require("../../src/dominio/lineasCompra");
const { ErrorCompraNoCabe } = require("../../src/dominio/erroresCompras");
const { puedeTransicionar, ESTADOS } = require("../../src/dominio/estadoRequisicion");

describe("valor de la orden de compra (Fase 2b)", () => {
  test("neto = precio con descuento, al centavo; es el costo de la entrada", () => {
    expect(netoUnitario({ precio_unitario: 1000, descuento_pct: 10 })).toBe(900);
    expect(netoUnitario({ precio_unitario: 333.33, descuento_pct: 7.5 })).toBe(308.33);
    expect(netoUnitario({ precio_unitario: 500 })).toBe(500);
  });

  test("subtotal antes de IVA, IVA y total de una línea", () => {
    expect(
      valorLinea({ cantidad: 3, precio_unitario: 1000, descuento_pct: 10, iva_pct: 19 })
    ).toEqual({ bruto: 3000, descuento: 300, subtotal: 2700, iva: 513, total: 3213 });
  });

  test("una OC anterior a la 2b (sin descuento ni IVA) vale cantidad × precio", () => {
    expect(valorLinea({ cantidad: 2, precio_unitario: 1500 }).total).toBe(3000);
    expect(valorLinea({ cantidad: 2, precio_unitario: 1500 }).iva).toBe(0);
  });

  test("totales de la orden suman línea por línea", () => {
    expect(
      totalesOrden([
        { cantidad: 2, precio_unitario: 1500, iva_pct: 19 },
        { cantidad: 1, precio_unitario: 500 },
      ])
    ).toEqual({ bruto: 3500, descuento: 0, subtotal: 3500, iva: 570, total: 4070 });
  });

  test("cuenta en el costo desde que se aprueba, no antes", () => {
    expect(ESTADOS_APROBADA).not.toContain("pte_aprobar");
    expect(ESTADOS_APROBADA).toEqual(["aprobada_pte_pago", "paga", "contabilizada"]);
  });
});

describe("líneas de compra (Fase 2b)", () => {
  test("una línea es del inventario, servicio o material nuevo", () => {
    expect(tipoLinea({ inventario_item_id: 5 })).toBe(TIPOS_LINEA.INVENTARIO);
    expect(tipoLinea({ no_inventariable: 1 })).toBe(TIPOS_LINEA.SERVICIO);
    expect(tipoLinea({})).toBe(TIPOS_LINEA.NUEVO);
  });

  test("saldos por comprar y por entregar, nunca negativos", () => {
    expect(saldosLinea({ cantidad: 10, comprado: 4, recibido: 4, entregado: 3 })).toEqual({
      comprado: 4,
      recibido: 4,
      entregado: 3,
      por_comprar: 6,
      por_entregar: 7,
    });
    expect(saldosLinea({ cantidad: 2, comprado: 3 }).por_comprar).toBe(0);
  });

  test("no deja pasar el saldo y dice cuánto queda", () => {
    expect(() =>
      exigirQueQuepa(5, 5, { que: "Cable", accion: "se compran", unidad: "m" })
    ).not.toThrow();
    expect(() =>
      exigirQueQuepa(5.5, 5, { que: "Cable", accion: "se compran", unidad: "m" })
    ).toThrow(new ErrorCompraNoCabe("Cable: se compran 5.50 m, pero el saldo es 5 m."));
  });

  test("estado de la recepción por las líneas con código", () => {
    expect(estadoRecepcion([{ cantidad: 1 }]).clave).toBe("no_aplica");
    const linea = (recibido) => ({ inventario_item_id: 1, cantidad: 4, recibido });
    expect(estadoRecepcion([linea(0)]).clave).toBe("pendiente");
    expect(estadoRecepcion([linea(2), { cantidad: 1 }]).clave).toBe("parcial");
    expect(estadoRecepcion([linea(4)]).clave).toBe("completa");
  });
});

describe("estado de la requisición desde almacén", () => {
  test("solo la de almacén pasa de solicitada a cerrada", () => {
    expect(puedeTransicionar(ESTADOS.SOLICITADA, ESTADOS.CERRADA, { procedencia: "almacen" })).toBe(
      true
    );
    expect(
      puedeTransicionar(ESTADOS.SOLICITADA, ESTADOS.CERRADA, { procedencia: "nacional" })
    ).toBe(false);
    expect(puedeTransicionar(ESTADOS.SOLICITADA, ESTADOS.CERRADA)).toBe(false);
  });
});
