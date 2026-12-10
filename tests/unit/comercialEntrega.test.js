const c = require("../../src/dominio/comercialEntrega");
const {
  ErrorCotizacionNoLigable,
  ErrorCotizacionOrigen,
  ErrorSerialDesconocido,
  ErrorEquipoRepetidoEnActa,
  ErrorFallaSinDatos,
  ErrorFallaExpedienteRechazado,
} = require("../../src/dominio/erroresComercialEntrega");

describe("comercialEntrega (Fase 4)", () => {
  describe("presupuestoDeCotizaciones", () => {
    const item = (cantidad, valor, descuento = 0, iva = 19) => ({
      cantidad,
      valor_unitario: valor,
      descuento_porcentaje: descuento,
      iva_porcentaje: iva,
    });

    test("suma antes de IVA las aceptadas, con su descuento", () => {
      expect(
        c.presupuestoDeCotizaciones([
          { estado: "aceptada", items: [item(1, 150000000), item(1, 12000000)] },
          { estado: "aceptada", items: [item(2, 5000000, 20)] },
        ])
      ).toBe(170000000);
    });

    test("las que no están aceptadas no cuentan; sin aceptadas es manual (null)", () => {
      expect(
        c.presupuestoDeCotizaciones([
          { estado: "aceptada", items: [item(1, 1000)] },
          { estado: "enviada", items: [item(1, 999999)] },
          { estado: "rechazada", items: [item(1, 999999)] },
        ])
      ).toBe(1000);
      expect(c.presupuestoDeCotizaciones([{ estado: "borrador", items: [item(1, 5)] }])).toBeNull();
      expect(c.presupuestoDeCotizaciones([])).toBeNull();
    });

    test("redondea a centavos", () => {
      expect(c.presupuestoDeCotizaciones([{ estado: "aceptada", items: [item(3, 0.335)] }])).toBe(
        1.01
      );
    });
  });

  describe("cotizaciones del proyecto", () => {
    const proyecto = { id: 7, cliente_id: 1, codigo_pry: "PRY-2026-007", cotizacion_id: 10 };

    test("se liga una del mismo cliente sin proyecto o del mismo proyecto", () => {
      expect(() =>
        c.exigirCotizacionLigable({ numero_cotizacion: "COT-1", cliente_id: 1 }, proyecto)
      ).not.toThrow();
      expect(() =>
        c.exigirCotizacionLigable(
          { numero_cotizacion: "COT-1", cliente_id: 1, proyecto_id: 7 },
          proyecto
        )
      ).not.toThrow();
    });

    test("no se liga una de otro cliente ni una de otro proyecto", () => {
      expect(() =>
        c.exigirCotizacionLigable({ numero_cotizacion: "COT-1", cliente_id: 2 }, proyecto)
      ).toThrow(ErrorCotizacionNoLigable);
      expect(() =>
        c.exigirCotizacionLigable(
          { numero_cotizacion: "COT-1", cliente_id: 1, proyecto_id: 8 },
          proyecto,
          "PRY-2026-008"
        )
      ).toThrow(/PRY-2026-008/);
    });

    test("la de origen no se quita; las adicionales sí", () => {
      expect(() =>
        c.exigirCotizacionQuitable({ id: 10, numero_cotizacion: "COT-10" }, proyecto)
      ).toThrow(ErrorCotizacionOrigen);
      expect(() =>
        c.exigirCotizacionQuitable({ id: 11, numero_cotizacion: "COT-11" }, proyecto)
      ).not.toThrow();
    });
  });

  describe("ítems del acta de entrega", () => {
    const equipo = {
      id: 5,
      numero_serie: "SN-1",
      descripcion: "Planta PSA",
      marca: "SPEAL",
      modelo: "PSA-30",
      expediente_id: 3,
    };

    test("el equipo del registro da sus datos y el enlace", () => {
      expect(
        c.itemDeActa({ numero_serie: "sn-1", descripcion_equipo: "otra", cantidad: 1 }, equipo)
      ).toMatchObject({
        descripcion_equipo: "Planta PSA",
        marca: "SPEAL",
        modelo: "PSA-30",
        numero_serie: "SN-1",
        equipo_id: 5,
        expediente_id: 3,
        no_serializado: 0,
      });
    });

    test("un serial desconocido sin la marca se rechaza", () => {
      expect(() => c.itemDeActa({ numero_serie: "SN-X", cantidad: 1 }, null)).toThrow(
        ErrorSerialDesconocido
      );
      expect(() => c.itemDeActa({ numero_serie: "SN-X", cantidad: 1 }, null)).toThrow(/SN-X/);
    });

    test("el no serializado se guarda como viene, sin enlace", () => {
      expect(
        c.itemDeActa(
          {
            no_serializado: true,
            descripcion_equipo: "Kit",
            numero_serie: "  ",
            equipo_id: 9,
            cantidad: 2,
          },
          null
        )
      ).toMatchObject({
        descripcion_equipo: "Kit",
        numero_serie: null,
        equipo_id: null,
        expediente_id: null,
        no_serializado: 1,
      });
    });

    test("el mismo equipo no se repite", () => {
      expect(() =>
        c.exigirEquiposSinRepetir([
          { equipo_id: 5, numero_serie: "SN-1" },
          { equipo_id: null },
          { equipo_id: null },
        ])
      ).not.toThrow();
      expect(() =>
        c.exigirEquiposSinRepetir([
          { equipo_id: 5, numero_serie: "SN-1" },
          { equipo_id: "5", numero_serie: "SN-1" },
        ])
      ).toThrow(ErrorEquipoRepetidoEnActa);
    });
  });

  describe("falla en campo", () => {
    const equipo = { numero_serie: "SN-1", expediente_id: 3 };
    const expediente = { codigo_expediente: "EXP-1", estado_liberacion: "aprobado" };

    test("exige equipo con expediente, hallazgos y un expediente no rechazado", () => {
      expect(() =>
        c.exigirFallaLlevable({ equipo, expediente, hallazgos: "Válvula V-3" })
      ).not.toThrow();
      expect(() =>
        c.exigirFallaLlevable({
          equipo: { numero_serie: "SN-2", expediente_id: null },
          expediente: null,
          hallazgos: "x",
        })
      ).toThrow(/SN-2 no tiene expediente/);
      expect(() => c.exigirFallaLlevable({ equipo: null, expediente: null, hallazgos: "x" })).toThrow(
        ErrorFallaSinDatos
      );
      expect(() => c.exigirFallaLlevable({ equipo, expediente, hallazgos: "  " })).toThrow(
        /hallazgos/
      );
      expect(() =>
        c.exigirFallaLlevable({
          equipo,
          expediente: { ...expediente, estado_liberacion: "rechazado" },
          hallazgos: "x",
        })
      ).toThrow(ErrorFallaExpedienteRechazado);
    });

    test("el cambio propuesto lleva los hallazgos y el reporte de origen", () => {
      expect(
        c.cambioPorFalla({
          id: 4,
          numero_reporte: "RST-2026-004",
          motivo: "Baja pureza",
          hallazgos: "La válvula V-3 no conmuta",
          fecha_servicio: "2026-12-10",
        })
      ).toEqual({
        fecha: "2026-12-10",
        descripcion: "La válvula V-3 no conmuta",
        motivo: "Falla en campo RST-2026-004: Baja pureza",
        estado: "pendiente",
        reporte_servicio_id: 4,
      });
      expect(c.cambioPorFalla({ id: 1, numero_reporte: "RST-1", hallazgos: "x" }).motivo).toBe(
        "Falla en campo RST-1"
      );
    });
  });
});
