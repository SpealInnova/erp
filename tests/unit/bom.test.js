const bom = require("../../src/dominio/bom");
const { ErrorCompraIncompleta, ErrorCompraNoCabe } = require("../../src/dominio/erroresCompras");

// Reglas de la lista de materiales (Fase 2c, src/dominio/bom.js).
describe("BOM del expediente", () => {
  const expediente = (estado) => ({ id: 7, codigo_expediente: "EXP-1", estado_liberacion: estado });
  const linea = (extra = {}) => ({
    id: 1,
    descripcion: "Tamiz 13X",
    codigo: "TAM-1",
    unidad: "kg",
    inventario_item_id: 3,
    cantidad: 200,
    pedido: 0,
    ...extra,
  });

  test("tipo de línea: con código es del inventario; sin código, material nuevo", () => {
    expect(bom.tipoLineaBom({ inventario_item_id: 3 })).toBe("inventario");
    expect(bom.tipoLineaBom({ inventario_item_id: null })).toBe("nuevo");
  });

  test("saldo: lo pedido y lo que falta por pedir, nunca negativo", () => {
    expect(bom.saldoBom({ cantidad: "2.5", pedido: "1.25" })).toEqual({
      pedido: 1.25,
      por_pedir: 1.25,
    });
    expect(bom.saldoBom({ cantidad: 2, pedido: 3 })).toEqual({ pedido: 3, por_pedir: 0 });
  });

  describe("quién cambia la BOM", () => {
    test("pendiente: sin cambio de diseño", () => {
      expect(bom.cambioParaEditar(expediente("pendiente"), null)).toBeNull();
    });

    test("liberado: exige un cambio aprobado del mismo expediente", () => {
      const liberado = expediente("aprobado_con_restricciones");
      expect(() => bom.cambioParaEditar(liberado, null)).toThrow(ErrorCompraNoCabe);
      expect(() =>
        bom.cambioParaEditar(liberado, { id: 1, expediente_id: 8, estado: "aprobado" })
      ).toThrow(/otro expediente/);
      expect(() =>
        bom.cambioParaEditar(liberado, { id: 1, expediente_id: 7, numero: 3, estado: "pendiente" })
      ).toThrow(/N.º 3 aún no está aprobado/);
      expect(bom.cambioParaEditar(liberado, { id: 9, expediente_id: 7, estado: "aprobado" })).toBe(
        9
      );
    });

    test("rechazado: no cambia", () => {
      expect(() =>
        bom.cambioParaEditar(expediente("rechazado"), {
          id: 9,
          expediente_id: 7,
          estado: "aprobado",
        })
      ).toThrow(/rechazado/);
    });
  });

  test("no baja de lo pedido, no quita lo pedido, no cambia el código pedido", () => {
    const pedida = linea({ pedido: 120 });
    expect(() => bom.exigirNoBajarDePedido(pedida, 100)).toThrow(/ya se pidieron 120 kg/);
    expect(() => bom.exigirNoBajarDePedido(pedida, 120)).not.toThrow();
    expect(() => bom.exigirSinPedido(pedida)).toThrow(ErrorCompraNoCabe);
    expect(() => bom.exigirSinPedido(linea())).not.toThrow();
    expect(() => bom.exigirMismoCodigoSiPedido(pedida, 4)).toThrow(/su código no se cambia/);
    expect(() => bom.exigirMismoCodigoSiPedido(pedida, 3)).not.toThrow();
    expect(() => bom.exigirMismoCodigoSiPedido(linea(), 4)).not.toThrow();
  });

  describe("requisición desde la BOM", () => {
    const desdeBom = (extra, cantidad) =>
      bom.validarLineaDesdeBom(
        linea({
          proyecto_id: 5,
          estado_liberacion: "aprobado",
          codigo_expediente: "EXP-1",
          ...extra,
        }),
        { proyectoId: 5, cantidad, indice: 0 }
      );

    test("cabe en lo que falta por pedir", () => {
      expect(() => desdeBom({ pedido: 150 }, 50)).not.toThrow();
      expect(() => desdeBom({ pedido: 150 }, 50.01)).toThrow(/falta por pedir 50 kg/);
    });

    test("del mismo proyecto y de un expediente liberado", () => {
      expect(() => desdeBom({ proyecto_id: 6 }, 1)).toThrow(ErrorCompraIncompleta);
      expect(() => desdeBom({ estado_liberacion: "pendiente" }, 1)).toThrow(/no está liberado/);
      expect(() =>
        bom.validarLineaDesdeBom(undefined, { proyectoId: 5, cantidad: 1, indice: 2 })
      ).toThrow(/Línea 3/);
    });

    test("un material fuera de la BOM lleva motivo; un servicio no", () => {
      const conBom = { proyectoConBom: true, indice: 0 };
      expect(() =>
        bom.exigirMotivoFueraBom({ descripcion: "Cinta", inventario_item_id: null }, conBom)
      ).toThrow(/fuera de la BOM/);
      expect(() =>
        bom.exigirMotivoFueraBom({ inventario_item_id: 3, motivo_fuera_bom: "  " }, conBom)
      ).toThrow(ErrorCompraIncompleta);
      expect(() =>
        bom.exigirMotivoFueraBom({ inventario_item_id: 3, motivo_fuera_bom: "Repuesto" }, conBom)
      ).not.toThrow();
      expect(() => bom.exigirMotivoFueraBom({ no_inventariable: 1 }, conBom)).not.toThrow();
      expect(() => bom.exigirMotivoFueraBom({ bom_item_id: 1 }, conBom)).not.toThrow();
      expect(() =>
        bom.exigirMotivoFueraBom({ descripcion: "Cinta" }, { proyectoConBom: false, indice: 0 })
      ).not.toThrow();
    });
  });
});
