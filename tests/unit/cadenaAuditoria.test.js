const fs = require("fs");
const path = require("path");
const { INICIO, hashDe, encadenar, verificarCadena } = require("../../src/dominio/cadenaAuditoria");
const { HUELLA_SQL } = require("../../src/repositorios/cadenaAuditoriaRepositorio");
const { MODULOS } = require("../../src/servicios/auditoriaConsulta");
const { leerArgumentos } = require("../../scripts/verificar-auditoria");

const RAIZ = path.join(__dirname, "..", "..");
const ID_INICIO = 3;
const base = (id) => ({ id, creado_en: "2026-12-18 10:00:00", huella: `huella-${id}` });

// Dos registros anteriores (1 y 2), el de inicio (3) y dos nuevos (4 y 5), todos sellados.
function cadena() {
  const orden = [3, 1, 2, 4, 5].map(base);
  const sellos = new Map(encadenar(null, orden).map((e) => [e.id, e]));
  return [1, 2, 3, 4, 5].map((id) => ({ ...base(id), ...sellos.get(id) }));
}
const problemas = (filas, inicio = ID_INICIO) =>
  verificarCadena(filas, inicio).problemas.map((p) => [p.tipo, p.registro]);

describe("encadenar", () => {
  test("cada sello parte del anterior y el primero, del inicio", () => {
    const [a, b] = encadenar(null, [base(1), base(2)]);
    expect(a).toEqual({ id: 1, hash_anterior: INICIO, hash: hashDe(INICIO, base(1)) });
    expect(b.hash_anterior).toBe(a.hash);
    expect(encadenar(b.hash, [base(3)])[0].hash_anterior).toBe(b.hash);
  });

  test("el sello depende del anterior, del id, de la fecha y del contenido", () => {
    const original = hashDe("x", base(1));
    expect(hashDe("y", base(1))).not.toBe(original);
    expect(hashDe("x", { ...base(1), id: 9 })).not.toBe(original);
    expect(hashDe("x", { ...base(1), creado_en: "2026-12-17 10:00:00" })).not.toBe(original);
    expect(hashDe("x", { ...base(1), huella: "otra" })).not.toBe(original);
  });
});

describe("verificarCadena", () => {
  test("una cadena completa está íntegra, aunque el orden de sellado no sea el de los ids", () => {
    const filas = cadena();
    expect(verificarCadena(filas, ID_INICIO)).toEqual({
      estado: "integra",
      desde: "2026-12-18 10:00:00",
      sellados: 5,
      pendientes: 0,
      ultimo: { registro: 5, hash: filas[4].hash },
      problemas: [],
    });
  });

  test("lo que está por sellar no es un problema", () => {
    const nuevo = { ...base(6), hash_anterior: null, hash: "huella-6" };
    const r = verificarCadena([...cadena(), nuevo], ID_INICIO);
    expect(r).toMatchObject({ estado: "integra", pendientes: 1 });
    // antes del primer sellado, los registros anteriores al inicio aún no tienen nada
    const anterior = { ...base(1), hash_anterior: null, hash: null };
    const inicio = { ...base(3), hash_anterior: null, hash: "huella-3" };
    expect(verificarCadena([anterior, inicio], ID_INICIO)).toMatchObject({
      estado: "integra",
      sellados: 0,
      pendientes: 2,
    });
  });

  test("un registro cambiado", () => {
    const filas = cadena();
    filas[3].huella = "otro contenido";
    expect(problemas(filas)).toEqual([["alterado", 4]]);
    // aunque rehaga su sello, el siguiente queda sin anterior
    filas[3].hash = hashDe(filas[3].hash_anterior, filas[3]);
    expect(problemas(filas)).toEqual([["eslabon", 5]]);
  });

  test("un registro borrado", () => {
    expect(problemas(cadena().filter((f) => f.id !== 4))).toEqual([["eslabon", 5]]);
  });

  test("un registro agregado a mano, o cambiado antes de sellarse", () => {
    const sinHuella = { ...base(6), hash_anterior: null, hash: null };
    expect(problemas([...cadena(), sinHuella])).toEqual([["ajeno", 6]]);
    const cambiado = { ...base(6), hash_anterior: null, hash: "huella de antes" };
    expect(problemas([...cadena(), cambiado])).toEqual([["ajeno", 6]]);
  });

  test("sin el registro de inicio (borrado, o la tabla vacía)", () => {
    expect(problemas([], null)).toEqual([["sin_inicio", null]]);
    expect(
      problemas(
        cadena().filter((f) => f.id !== ID_INICIO),
        null
      )
    ).toEqual([
      ["sin_inicio", null],
      ["eslabon", 1],
    ]);
  });

  test("otro registro no puede hacerse pasar por el inicio", () => {
    const falso = { ...base(6), hash_anterior: INICIO };
    falso.hash = hashDe(INICIO, falso);
    expect(problemas([...cadena(), falso])).toEqual([["eslabon", 6]]);
  });
});

describe("lo que tiene que ir a la par", () => {
  const compacto = (sql) => sql.replace(/\s+/g, "");

  test("la migración del inicio usa la misma huella que el ERP", () => {
    const sql = fs.readFileSync(path.join(RAIZ, "migrations", "138_auditoria_sello.sql"), "utf8");
    expect(compacto(sql)).toContain(compacto(HUELLA_SQL));
  });

  test("toda tabla que se audita tiene su nombre en la pantalla", () => {
    const carpeta = path.join(RAIZ, "src", "servicios");
    const tablas = new Set(["auditoria"]);
    fs.readdirSync(carpeta).forEach((archivo) => {
      const codigo = fs.readFileSync(path.join(carpeta, archivo), "utf8");
      if (!codigo.includes("auditoria.registrar(")) return;
      for (const [, tabla] of codigo.matchAll(/TABLA[A-Z_]* = "([a-z_]+)"/g)) tablas.add(tabla);
      for (const [, tabla] of codigo.matchAll(/\btabla: "([a-z_]+)"/g)) tablas.add(tabla);
    });
    expect(tablas.size).toBeGreaterThan(35);
    expect([...tablas].filter((t) => !MODULOS[t])).toEqual([]);
  });
});

describe("argumentos de verificar-auditoria", () => {
  const sello = "a".repeat(64);
  test("entorno y, si se quiere, un sello anotado", () => {
    expect(leerArgumentos([])).toEqual({ entorno: "local", sello: null });
    expect(leerArgumentos(["staging"])).toEqual({ entorno: "staging", sello: null });
    expect(leerArgumentos(["produccion", "--sello", sello.toUpperCase()])).toEqual({
      entorno: "produccion",
      sello,
    });
  });
  test("rechaza lo demás", () => {
    expect(leerArgumentos(["otro"])).toBeNull();
    expect(leerArgumentos(["local", "--sello"])).toBeNull();
    expect(leerArgumentos(["local", "--sello", "corto"])).toBeNull();
    expect(leerArgumentos(["local", "--otra", sello])).toBeNull();
  });
});
