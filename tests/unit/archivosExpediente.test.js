const {
  LIMITE_GENERAL,
  LIMITE_EXPEDIENTE,
  TABLAS_EXPEDIENTE,
  problemaDelArchivo,
  acceptDe,
  motivoSoloLectura,
} = require("../../src/dominio/archivosExpediente");

// Fase 6b: qué archivos acepta el expediente de diseño, de qué tamaño y cuándo.
const MB = 1024 * 1024;
const archivo = (nombre, mimetype, tamano = 1000) => ({ nombre, mimetype, tamano });

test("el expediente y sus salidas, verificaciones, validaciones y cambios son del expediente", () => {
  expect(TABLAS_EXPEDIENTE).toEqual([
    "expedientes_diseno",
    "salidas_diseno",
    "verificaciones",
    "validaciones",
    "cambios_diseno",
  ]);
});

test.each([
  ["plano.pdf", "application/pdf"],
  ["foto.JPG", "image/jpeg"],
  ["manual.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ["bom.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ["plano.dwg", "application/octet-stream"],
  ["plano.dwg", "image/vnd.dwg"],
  ["corte.dxf", "application/dxf"],
  ["pieza.step", "model/step"],
  ["pieza.stp", "application/octet-stream"],
  ["programa.zip", "application/x-zip-compressed"],
])("el expediente acepta %s (%s)", (nombre, tipo) => {
  for (const tabla of TABLAS_EXPEDIENTE) {
    expect(problemaDelArchivo(tabla, archivo(nombre, tipo))).toBeNull();
  }
});

test.each([
  ["instalador.exe", "application/octet-stream"],
  ["foto.png", "application/pdf"], // la extensión y el tipo no coinciden
  ["sin-extension", "application/pdf"],
  ["macro.docm", "application/vnd.ms-word.document.macroEnabled.12"],
  ["plano.pdf", "application/octet-stream"],
])("el expediente rechaza %s (%s)", (nombre, tipo) => {
  const problema = problemaDelArchivo("salidas_diseno", archivo(nombre, tipo));
  expect(problema.motivo).toBe("tipo");
  expect(problema.mensaje).toContain("DWG, DXF, STEP o ZIP");
});

test("los demás documentos siguen con PDF e imágenes", () => {
  expect(problemaDelArchivo("proyectos", archivo("acta.pdf", "application/pdf"))).toBeNull();
  expect(problemaDelArchivo("proyectos", archivo("plano.dwg", "application/octet-stream"))).toEqual(
    {
      motivo: "tipo",
      mensaje: "Tipo de archivo no permitido. Solo se aceptan imágenes y PDF.",
    }
  );
});

test("25 MB en el expediente y 10 MB en los demás", () => {
  expect(LIMITE_EXPEDIENTE).toBe(25 * MB);
  expect(LIMITE_GENERAL).toBe(10 * MB);
  const pdf = (tamano) => archivo("a.pdf", "application/pdf", tamano);
  expect(problemaDelArchivo("validaciones", pdf(25 * MB))).toBeNull();
  expect(problemaDelArchivo("validaciones", pdf(25 * MB + 1)).motivo).toBe("tamano");
  expect(problemaDelArchivo("proyectos", pdf(10 * MB))).toBeNull();
  expect(problemaDelArchivo("proyectos", pdf(10 * MB + 1)).mensaje).toContain("10 MB");
});

test("el selector de archivos ofrece las extensiones de cada documento", () => {
  expect(acceptDe("salidas_diseno")).toContain(".dwg");
  expect(acceptDe("salidas_diseno")).toContain(".stp");
  expect(acceptDe("proyectos")).toBe(".pdf,.png,.jpg,.jpeg,.webp,.gif");
});

describe("cuándo se suben o se quitan", () => {
  const expediente = (estado) => ({ estado_liberacion: estado });

  test("salidas, verificaciones, validaciones y el expediente: solo pendiente", () => {
    for (const tabla of TABLAS_EXPEDIENTE.filter((t) => t !== "cambios_diseno")) {
      const registro = {};
      expect(
        motivoSoloLectura(tabla, { registro, expediente: expediente("pendiente") })
      ).toBeNull();
      for (const estado of ["aprobado", "aprobado_con_restricciones", "rechazado"]) {
        expect(motivoSoloLectura(tabla, { registro, expediente: expediente(estado) })).toBe(
          "El expediente ya se decidió: sus archivos no cambian."
        );
      }
    }
  });

  test("un cambio pendiente, también en un expediente liberado; decidido o rechazado, no", () => {
    const cambio = (estado) => ({ estado });
    for (const estado of ["pendiente", "aprobado", "aprobado_con_restricciones"]) {
      expect(
        motivoSoloLectura("cambios_diseno", {
          registro: cambio("pendiente"),
          expediente: expediente(estado),
        })
      ).toBeNull();
    }
    expect(
      motivoSoloLectura("cambios_diseno", {
        registro: cambio("aprobado"),
        expediente: expediente("aprobado"),
      })
    ).toBe("El cambio ya se decidió: sus archivos no cambian.");
    expect(
      motivoSoloLectura("cambios_diseno", {
        registro: cambio("pendiente"),
        expediente: expediente("rechazado"),
      })
    ).toBe("El expediente se rechazó: sus archivos no cambian.");
  });
});
