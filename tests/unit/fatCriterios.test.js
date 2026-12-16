const {
  protocoloFat,
  exigirProtocolo,
  armarCriterios,
  resultadoFat,
} = require("../../src/dominio/fatCriterios");

// Fase 7b (fila 6.3): la FAT se registra criterio por criterio y el ERP calcula el resultado.
describe("FAT por criterios", () => {
  const protocolo = protocoloFat({
    requisitos: [
      { id: 1, requisito: "Pureza", valor: "93 %", criterio_aceptacion: "90 a 96 %" },
      { id: 2, requisito: "Presión", valor: " ", criterio_aceptacion: null },
    ],
    validaciones: [
      { id: 7, aspecto_validado: "Operación 24 h", criterio_aceptacion: "Sin fallas" },
    ],
  });
  const respuestas = (cambios = {}) =>
    protocolo.map((c, i) => ({
      origen: c.origen,
      origen_id: c.origen_id,
      valor_medido: "Medido",
      cumple: "si",
      ...(cambios[i] || {}),
    }));
  const problemas = (fn) => {
    try {
      fn();
    } catch (e) {
      return e.problemas;
    }
    return [];
  };

  test("el protocolo copia requisitos y validaciones; lo vacío queda en null", () => {
    expect(protocolo).toEqual([
      {
        origen: "requisito",
        origen_id: 1,
        criterio: "Pureza",
        valor_esperado: "93 %",
        criterio_aceptacion: "90 a 96 %",
      },
      {
        origen: "requisito",
        origen_id: 2,
        criterio: "Presión",
        valor_esperado: null,
        criterio_aceptacion: null,
      },
      {
        origen: "validacion",
        origen_id: 7,
        criterio: "Operación 24 h",
        valor_esperado: null,
        criterio_aceptacion: "Sin fallas",
      },
    ]);
  });

  test("sin criterios no hay protocolo", () => {
    expect(() => exigirProtocolo([], "EXP-1")).toThrow(/EXP-1.*sin criterios/);
    expect(() => exigirProtocolo(protocolo, "EXP-1")).not.toThrow();
  });

  test("todo cumple: conforme; uno no cumple: no conforme", () => {
    expect(resultadoFat(armarCriterios(protocolo, respuestas()))).toBe("conforme");
    expect(resultadoFat(armarCriterios(protocolo, respuestas({ 1: { cumple: "no" } })))).toBe(
      "no_conforme"
    );
  });

  test("no aplica con su porqué no cuenta; todo no aplica no demuestra nada", () => {
    const na = { cumple: "no_aplica", valor_medido: null, observaciones: "Se prueba en sitio" };
    expect(resultadoFat(armarCriterios(protocolo, respuestas({ 2: na })))).toBe("conforme");
    const todos = armarCriterios(protocolo, respuestas({ 0: na, 1: na, 2: na }));
    expect(() => resultadoFat(todos)).toThrow(/no demuestra nada/);
  });

  test("falta, sobra, se repite o viene sin dato: dice cuál", () => {
    expect(problemas(() => armarCriterios(protocolo, respuestas().slice(1)))).toEqual([
      "Falta decir si cumple: Pureza",
    ]);
    expect(
      problemas(() =>
        armarCriterios(protocolo, [
          ...respuestas(),
          { origen: "validacion", origen_id: 99, cumple: "si", valor_medido: "x" },
        ])
      )
    ).toEqual(["El criterio validacion:99 no es del protocolo de este equipo"]);
    expect(problemas(() => armarCriterios(protocolo, [...respuestas(), respuestas()[0]]))).toEqual([
      "El criterio requisito:1 viene repetido",
    ]);
    expect(
      problemas(() =>
        armarCriterios(
          protocolo,
          respuestas({ 0: { valor_medido: " " }, 2: { cumple: "no_aplica", observaciones: "" } })
        )
      )
    ).toEqual(["Falta el valor medido: Pureza", '"No aplica" pide decir por qué: Operación 24 h']);
  });
});
