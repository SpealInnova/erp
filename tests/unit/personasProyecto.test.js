const {
  necesitaResponsableDeEtapa,
  exigirQuitable,
} = require("../../src/dominio/personasProyecto");
const { ErrorUltimoResponsableEtapa } = require("../../src/dominio/erroresFaseResponsables");

// Fase 5: la etapa a la que entra un proyecto tiene quién responda.
describe("personasProyecto", () => {
  describe("necesitaResponsableDeEtapa", () => {
    test("una fase activa sin responsables lo necesita", () => {
      expect(necesitaResponsableDeEtapa("diseno", [])).toBe(true);
      expect(necesitaResponsableDeEtapa("prospecto", [])).toBe(true);
    });

    test("con al menos un responsable, no", () => {
      expect(necesitaResponsableDeEtapa("diseno", [{ usuario_id: 1 }])).toBe(false);
    });

    test("cerrado y cancelado no tienen responsables de etapa", () => {
      expect(necesitaResponsableDeEtapa("cerrado", [])).toBe(false);
      expect(necesitaResponsableDeEtapa("cancelado", [])).toBe(false);
    });
  });

  describe("exigirQuitable", () => {
    const proyecto = { estado: "compras" };
    const uno = [{ id: 1 }];
    const dos = [{ id: 1 }, { id: 2 }];

    test("el último de la fase actual no se quita", () => {
      expect(() => exigirQuitable({ fase: "compras" }, proyecto, uno)).toThrow(
        ErrorUltimoResponsableEtapa
      );
      expect(() => exigirQuitable({ fase: "compras" }, proyecto, uno)).toThrow(
        /Asigna otro antes de quitarlo/
      );
    });

    test("con otro en la fase actual, sí", () => {
      expect(() => exigirQuitable({ fase: "compras" }, proyecto, dos)).not.toThrow();
    });

    test("el de otra fase, sí, aunque sea el único", () => {
      expect(() => exigirQuitable({ fase: "diseno" }, proyecto, uno)).not.toThrow();
    });

    test("en un proyecto cerrado o cancelado, sí", () => {
      expect(() => exigirQuitable({ fase: "cerrado" }, { estado: "cerrado" }, uno)).not.toThrow();
      expect(() =>
        exigirQuitable({ fase: "cancelado" }, { estado: "cancelado" }, uno)
      ).not.toThrow();
    });
  });
});
