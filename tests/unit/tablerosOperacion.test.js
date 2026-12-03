const { cierreDeEntrega } = require("../../src/servicios/tablerosOperacion");

describe("cierreDeEntrega", () => {
  const entrega = { id: 7, proyecto_id: 3, fecha: "2026-01-10" };

  test("usa el cierre que referencia el acta de entrega", () => {
    const cierres = [{ id: 1, acta_entrega_id: 7, proyecto_id: 3, fecha: "2026-01-20" }];
    expect(cierreDeEntrega(entrega, cierres).id).toBe(1);
  });

  test("sin referencia, toma un cierre posterior del mismo proyecto", () => {
    const cierres = [
      { id: 1, acta_entrega_id: null, proyecto_id: 3, fecha: "2026-01-05" },
      { id: 2, acta_entrega_id: null, proyecto_id: 3, fecha: "2026-01-15" },
    ];
    expect(cierreDeEntrega(entrega, cierres).id).toBe(2);
  });

  test("un cierre de otra entrega u otro proyecto no cuenta", () => {
    const cierres = [
      { id: 1, acta_entrega_id: 99, proyecto_id: 3, fecha: "2026-01-20" },
      { id: 2, acta_entrega_id: null, proyecto_id: 4, fecha: "2026-01-20" },
    ];
    expect(cierreDeEntrega(entrega, cierres)).toBeNull();
  });
});
