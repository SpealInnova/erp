const { TIPOS_ITEM, AREAS, BLOQUES, NIVELES, redondear } = require("./inventario");

/* Carga inicial del almacén desde el Excel FO-AM-001 (decisiones del usuario, 2026-12-10):
   reglas puras, sin base de datos. Las usan el servicio (src/servicios/cargaInventario.js),
   las pruebas y el script de la plantilla.

   - Hojas MATERIALES, EQUIPOS y HERRAMIENTA del formato, más GASES. Las demás (REGISTRO,
     CONFIGURACION) no se leen.
   - Las columnas se buscan por su título, no por su posición: sirve el formato oficial
     (con UBICACIÓN en dos filas: AREA, BLOQUE y ESTANTE Y POSICION) y la plantilla del ERP,
     que agrega COSTO UNITARIO (SIN IVA).
   - Una fila sin código, descripción, unidad, cantidad, costo, categoría ni marca es una
     fila vacía del formato (trae el número de ITEM, el mínimo y las fórmulas): no se lee.
   - Todo o nada: con un solo error no se carga ninguna fila. Las advertencias no bloquean. */

const MAX_FILAS = 5000;

// Hoja → tipo de ítem (nombres sin tildes y en mayúsculas).
const HOJAS = {
  MATERIALES: TIPOS_ITEM.MATERIAL,
  MATERIAL: TIPOS_ITEM.MATERIAL,
  EQUIPOS: TIPOS_ITEM.EQUIPO,
  EQUIPO: TIPOS_ITEM.EQUIPO,
  HERRAMIENTA: TIPOS_ITEM.HERRAMIENTA,
  HERRAMIENTAS: TIPOS_ITEM.HERRAMIENTA,
  GASES: TIPOS_ITEM.GAS,
  GAS: TIPOS_ITEM.GAS,
};

// Título de la columna → campo. ITEM, "." y NOVEDAD no se leen: el ERP los calcula.
const TITULOS = {
  CATEGORIA: "categoria",
  CODIGO: "codigo",
  "CANTIDAD INVENTARIO": "cantidad",
  CANTIDAD: "cantidad",
  UDM: "unidad",
  UNIDAD: "unidad",
  "UNIDAD DE MEDIDA": "unidad",
  DESCRIPCION: "descripcion",
  MARCA: "marca",
  ESTADO: "estado",
  AREA: "area",
  BLOQUE: "bloque",
  "ESTANTE Y POSICION": "nivel",
  NIVEL: "nivel",
  "STOCK MINIMO": "stock_minimo",
  "COSTO UNITARIO SIN IVA": "costo",
  "COSTO UNITARIO": "costo",
  COSTO: "costo",
};
const OBLIGATORIAS = { codigo: "CÓDIGO", descripcion: "DESCRIPCIÓN", unidad: "UdM" };
// Una fila con alguno de estos datos no es una fila vacía del formato.
const CAMPOS_DE_FILA = [
  "codigo",
  "descripcion",
  "unidad",
  "cantidad",
  "costo",
  "categoria",
  "marca",
];
const LARGOS = {
  codigo: 40,
  descripcion: 255,
  unidad: 30,
  categoria: 100,
  marca: 100,
  estado: 50,
};
const NOMBRE_CAMPO = {
  codigo: "el código",
  descripcion: "la descripción",
  unidad: "la unidad (UdM)",
  categoria: "la categoría",
  marca: "la marca",
  estado: "el estado",
};

// Sin tildes, en mayúsculas y con un solo espacio: "Código " → "CODIGO".
function normalizar(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

// Clave para comparar códigos como la base (sin distinguir mayúsculas ni tildes), sin
// tocar guiones ni puntos: "VS-12" y "VS 12" son códigos distintos.
function claveCodigo(codigo) {
  return String(codigo ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .trim();
}

function tipoDeHoja(nombre) {
  return HOJAS[normalizar(nombre)] || null;
}

// El texto de una celda: los números (un código 1001) pasan a texto sin ".0".
function texto(valor) {
  if (valor === null || valor === undefined) return "";
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  if (typeof valor === "boolean") return valor ? "SI" : "NO";
  return String(valor).replace(/\s+/g, " ").trim();
}

// Un número de una celda: vacío → null; texto con coma o punto decimal (sin separador de
// miles) → número; cualquier otra cosa → NaN.
function numero(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : NaN;
  const limpio = String(valor)
    .trim()
    .replace(/^\$\s*/, "");
  if (limpio === "") return null;
  if (!/^-?\d+([.,]\d+)?$/.test(limpio)) return NaN;
  return Number(limpio.replace(",", "."));
}

// La ubicación de las listas de CONFIGURACION; acepta "a1" por "BLOQUE A1" y "2" por "NIVEL 2".
function deLista(valor, lista, prefijo) {
  const buscado = normalizar(valor);
  return (
    lista.find(
      (opcion) =>
        normalizar(opcion) === buscado ||
        (prefijo && normalizar(opcion) === `${prefijo} ${buscado}`)
    ) || null
  );
}

/**
 * Busca la fila de títulos (la primera, entre las 10 primeras, que tenga CÓDIGO y
 * DESCRIPCIÓN) y la de subtítulos (AREA, BLOQUE, ESTANTE Y POSICION), si la hay.
 * Devuelve { columnas: { campo: índice }, inicio: índice de la primera fila de datos,
 * faltan: [títulos obligatorios que no están] } o null si no hay títulos.
 */
function detectarColumnas(filas) {
  for (let i = 0; i < Math.min(filas.length, 10); i += 1) {
    const titulos = (filas[i] || []).map(normalizar);
    if (!titulos.includes("CODIGO") || !titulos.includes("DESCRIPCION")) continue;
    const columnas = {};
    const tomar = (fila) =>
      (fila || []).forEach((celda, indice) => {
        const campo = TITULOS[normalizar(celda)];
        if (campo && columnas[campo] === undefined) columnas[campo] = indice;
      });
    tomar(filas[i]);
    let inicio = i + 1;
    const siguiente = (filas[i + 1] || []).map(normalizar);
    if (["AREA", "BLOQUE", "ESTANTE Y POSICION"].some((t) => siguiente.includes(t))) {
      tomar(filas[i + 1]);
      inicio = i + 2;
    }
    const faltan = Object.entries(OBLIGATORIAS)
      .filter(([campo]) => columnas[campo] === undefined)
      .map(([, titulo]) => titulo);
    if (columnas.cantidad === undefined) faltan.push("CANTIDAD INVENTARIO");
    return { columnas, inicio, faltan };
  }
  return null;
}

// Lee una fila de datos. Devuelve { fila, errores: [mensajes], advertencias: [mensajes] }.
function leerFila(celdas, columnas, tipo) {
  const valor = (campo) => (columnas[campo] === undefined ? null : celdas[columnas[campo]]);
  const errores = [];
  const advertencias = [];
  const fila = { tipo };

  for (const campo of ["codigo", "descripcion", "unidad", "categoria", "marca", "estado"]) {
    fila[campo] = texto(valor(campo));
    if (fila[campo].length > LARGOS[campo]) {
      errores.push(`${NOMBRE_CAMPO[campo]} pasa de ${LARGOS[campo]} caracteres`);
    }
  }
  for (const campo of Object.keys(OBLIGATORIAS)) {
    if (!fila[campo]) errores.push(`Falta ${NOMBRE_CAMPO[campo]}`);
  }

  const cantidad = numero(valor("cantidad"));
  if (Number.isNaN(cantidad)) errores.push("La cantidad no es un número");
  else if (cantidad !== null && cantidad < 0) errores.push("La cantidad no puede ser negativa");
  fila.cantidad = cantidad === null || Number.isNaN(cantidad) ? 0 : redondear(cantidad);
  if (cantidad === null) advertencias.push("Sin cantidad: queda en 0");

  const costo = numero(valor("costo"));
  if (Number.isNaN(costo)) errores.push("El costo unitario no es un número");
  else if (costo !== null && costo < 0) errores.push("El costo unitario no puede ser negativo");
  fila.costo = costo === null || Number.isNaN(costo) ? 0 : redondear(costo);
  if (costo === null && fila.cantidad > 0) {
    advertencias.push(
      "Sin costo unitario: entra a $0 y lo que salga a un proyecto no le suma costo"
    );
  }

  const minimo = numero(valor("stock_minimo"));
  if (Number.isNaN(minimo)) errores.push("El stock mínimo no es un número");
  else if (minimo !== null && minimo < 0) errores.push("El stock mínimo no puede ser negativo");
  fila.stock_minimo = minimo === null || Number.isNaN(minimo) ? null : redondear(minimo);

  const ubicaciones = [
    ["area", AREAS, null, "El área"],
    ["bloque", BLOQUES, "BLOQUE", "El bloque"],
    ["nivel", NIVELES, "NIVEL", "El estante y posición"],
  ];
  for (const [campo, lista, prefijo, nombre] of ubicaciones) {
    const leido = texto(valor(campo));
    fila[campo] = leido ? deLista(leido, lista, prefijo) : "";
    if (leido && !fila[campo]) {
      errores.push(`${nombre} "${leido}" no está en la lista de CONFIGURACION`);
    }
  }
  return { fila, errores, advertencias };
}

/**
 * Lee el libro completo. hojas: [{ sheet: nombre, data: [[celdas]] }] (read-excel-file).
 * Devuelve { filas, errores, advertencias, hojas, resumen }. Cada error y advertencia:
 * { hoja, fila (número de fila del Excel), codigo, mensaje }; los del archivo van sin fila.
 */
function leerLibro(hojas) {
  const filas = [];
  const errores = [];
  const advertencias = [];
  const leidas = [];
  const vistos = new Map(); // código normalizado → { hoja, fila }

  for (const { sheet: hoja, data } of hojas) {
    const tipo = tipoDeHoja(hoja);
    if (!tipo) continue;
    const titulos = detectarColumnas(data || []);
    if (!titulos) {
      errores.push({
        hoja,
        fila: null,
        codigo: null,
        mensaje: "No tiene la fila de títulos (CÓDIGO y DESCRIPCIÓN)",
      });
      continue;
    }
    if (titulos.faltan.length > 0) {
      errores.push({
        hoja,
        fila: null,
        codigo: null,
        mensaje: `Faltan las columnas ${titulos.faltan.join(", ")}`,
      });
      continue;
    }
    let deLaHoja = 0;
    for (let i = titulos.inicio; i < data.length; i += 1) {
      const celdas = data[i] || [];
      const vacia = CAMPOS_DE_FILA.every((campo) => {
        const indice = titulos.columnas[campo];
        return indice === undefined || texto(celdas[indice]) === "";
      });
      if (vacia) continue;
      const numeroFila = i + 1;
      const {
        fila,
        errores: malas,
        advertencias: avisos,
      } = leerFila(celdas, titulos.columnas, tipo);
      const ref = { hoja, fila: numeroFila, codigo: fila.codigo || null };
      malas.forEach((mensaje) => errores.push({ ...ref, mensaje }));
      avisos.forEach((mensaje) => advertencias.push({ ...ref, mensaje }));
      if (fila.codigo) {
        const clave = claveCodigo(fila.codigo);
        const previo = vistos.get(clave);
        if (previo) {
          errores.push({
            ...ref,
            mensaje: `El código está repetido (también en ${previo.hoja}, fila ${previo.fila})`,
          });
        } else {
          vistos.set(clave, { hoja, fila: numeroFila });
        }
      }
      filas.push({ hoja, fila: numeroFila, ...fila });
      deLaHoja += 1;
    }
    leidas.push({ hoja, tipo, filas: deLaHoja });
  }

  if (leidas.length === 0 && errores.length === 0) {
    errores.push({
      hoja: null,
      fila: null,
      codigo: null,
      mensaje:
        "El archivo no tiene las hojas del FO-AM-001 (MATERIALES, EQUIPOS, HERRAMIENTA o GASES)",
    });
  } else if (filas.length === 0 && errores.length === 0) {
    errores.push({ hoja: null, fila: null, codigo: null, mensaje: "El archivo no trae ítems" });
  }
  if (filas.length > MAX_FILAS) {
    errores.push({
      hoja: null,
      fila: null,
      codigo: null,
      mensaje: `El archivo trae ${filas.length} ítems; el máximo por carga es ${MAX_FILAS}`,
    });
  }
  return { filas, errores, advertencias, hojas: leidas, resumen: resumir(filas) };
}

// Cuántos ítems por tipo, cuántos con existencias y su valor (sin IVA).
function resumir(filas) {
  const porTipo = Object.fromEntries(Object.values(TIPOS_ITEM).map((tipo) => [tipo, 0]));
  let conExistencias = 0;
  let valor = 0;
  for (const fila of filas) {
    porTipo[fila.tipo] += 1;
    if (fila.cantidad > 0) {
      conExistencias += 1;
      valor += fila.cantidad * fila.costo;
    }
  }
  return {
    items: filas.length,
    por_tipo: porTipo,
    con_existencias: conExistencias,
    valor_total: redondear(valor),
  };
}

module.exports = {
  MAX_FILAS,
  normalizar,
  claveCodigo,
  tipoDeHoja,
  numero,
  detectarColumnas,
  leerFila,
  leerLibro,
  resumir,
};
