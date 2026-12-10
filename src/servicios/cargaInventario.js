const leerExcel = require("read-excel-file/node").default;
const itemsRepositorio = require("../repositorios/inventarioItemsRepositorio");
const movimientosRepositorio = require("../repositorios/inventarioMovimientosRepositorio");
const usuariosRepositorio = require("../repositorios/usuariosRepositorio");
const auditoria = require("./auditoria");
const { enTransaccion } = require("./transaccion");
const { exigirAlgunPermiso } = require("./autorizacion");
const { moverEnConexion } = require("./inventario");
const { tienePermiso } = require("../dominio/permisos");
const { hoyEnColombia } = require("../dominio/fechaColombia");
const { TIPOS_ITEM, TIPOS_MOVIMIENTO, TEXTO_TIPO_ITEM } = require("../dominio/inventario");
const { leerLibro, claveCodigo, resumir } = require("../dominio/cargaInventario");
const {
  ErrorArchivoCarga,
  ErrorCargaConErrores,
  ErrorCodigoInventarioDuplicado,
} = require("../dominio/erroresInventario");
const { crearItemSchema } = require("../validaciones/inventarioSchemas");

/* Carga inicial del almacén desde el Excel FO-AM-001 (decisiones del usuario, 2026-12-10).
   Las reglas de lectura están en src/dominio/cargaInventario.js; aquí, permisos, códigos ya
   usados, transacción y auditoría.

   - La hace almacén (registrar_inventario); los gases, también el Coordinador de Inventarios
     de gases (registrar_inventario_gases).
   - Todo o nada: con un error no se carga ninguna fila. Cada ítem queda con su auditoría y,
     si trae cantidad, con una entrada en el kardex ("Carga inicial") a su costo.
   - Sin avisos de stock mínimo: es el estado inicial y la lista "Por solicitar" ya lo muestra. */

const TABLA_ITEMS = "inventario_items";
const TABLA_MOVIMIENTOS = "inventario_movimientos";
const PERMISOS_CARGA = ["registrar_inventario", "registrar_inventario_gases"];

const CAMPOS_ITEM = [
  "tipo",
  "codigo",
  "categoria",
  "descripcion",
  "marca",
  "unidad",
  "estado",
  "area",
  "bloque",
  "nivel",
  "stock_minimo",
];

function exigirArchivo(archivo) {
  if (!archivo || !archivo.buffer || archivo.buffer.length === 0) {
    throw new ErrorArchivoCarga("Adjunta el archivo de Excel del inventario (.xlsx).");
  }
  if (!/\.xlsx$/i.test(archivo.originalname || "")) {
    throw new ErrorArchivoCarga(
      "El archivo debe ser un Excel .xlsx (el FO-AM-001 o la plantilla de carga)."
    );
  }
}

async function leerArchivo(archivo) {
  try {
    return await leerExcel(archivo.buffer);
  } catch {
    throw new ErrorArchivoCarga(
      "No se pudo leer el archivo: ábrelo en Excel y guárdalo como .xlsx."
    );
  }
}

// Los datos del ítem como los recibe crearItem, para validarlos con el mismo esquema.
function datosDeItem(fila) {
  return Object.fromEntries(
    CAMPOS_ITEM.map((campo) => [campo, fila[campo]]).filter(
      ([, valor]) => valor !== "" && valor !== null && valor !== undefined
    )
  );
}

/**
 * Lee y revisa el archivo sin guardar nada. Devuelve { archivo, hojas, filas, errores,
 * advertencias, resumen }. Los errores bloquean la carga; las advertencias, no.
 */
async function revisar(pool, archivo, usuarioId) {
  await exigirAlgunPermiso(pool, usuarioId, PERMISOS_CARGA);
  exigirArchivo(archivo);
  const libro = leerLibro(await leerArchivo(archivo));
  const errores = [...libro.errores];
  const referencia = (fila) => ({ hoja: fila.hoja, fila: fila.fila, codigo: fila.codigo || null });

  // Permiso por tipo: almacén carga todo; el de gases, solo gases.
  const usuario = await usuariosRepositorio.buscarPorId(pool, usuarioId);
  const cargaTodo = tienePermiso(usuario, "registrar_inventario");
  const sinPermiso = new Set();
  for (const fila of libro.filas) {
    if (!cargaTodo && fila.tipo !== TIPOS_ITEM.GAS) sinPermiso.add(fila.hoja);
  }
  sinPermiso.forEach((hoja) =>
    errores.push({
      hoja,
      fila: null,
      codigo: null,
      mensaje: "Solo puedes cargar gases: quita esta hoja o pide a almacén que haga la carga",
    })
  );

  // Códigos que ya están en el almacén (la clave única incluye los eliminados).
  const codigos = [...new Set(libro.filas.map((f) => f.codigo).filter(Boolean))];
  const usados = new Map(
    (await itemsRepositorio.buscarCodigos(pool, codigos)).map((i) => [claveCodigo(i.codigo), i])
  );
  for (const fila of libro.filas) {
    const usado = fila.codigo && usados.get(claveCodigo(fila.codigo));
    if (usado) {
      errores.push({
        ...referencia(fila),
        mensaje: usado.deleted_at
          ? "El código fue de un ítem eliminado: usa otro código"
          : "El código ya existe en el almacén",
      });
    }
  }

  // El mismo esquema que crear un ítem a mano (Zod), como última revisión (solo en las filas
  // que no tienen ya un error).
  const conError = new Set(errores.map((e) => `${e.hoja}|${e.fila}`));
  for (const fila of libro.filas) {
    const revisado = crearItemSchema.safeParse(datosDeItem(fila));
    if (!revisado.success && !conError.has(`${fila.hoja}|${fila.fila}`)) {
      errores.push({
        ...referencia(fila),
        mensaje: `Dato inválido: ${revisado.error.issues.map((i) => i.path.join(".")).join(", ")}`,
      });
    }
  }

  errores.sort((a, b) => (a.fila === null ? -1 : 0) - (b.fila === null ? -1 : 0));
  return {
    archivo: archivo.originalname,
    hojas: libro.hojas.map((h) => ({ ...h, texto_tipo: TEXTO_TIPO_ITEM[h.tipo] })),
    filas: libro.filas,
    errores,
    advertencias: libro.advertencias,
    resumen: libro.resumen,
  };
}

/**
 * Carga el archivo: todo en una transacción. Con errores no guarda nada (400 con la lista).
 * Devuelve { archivo, resumen, items: [{ id, codigo }] }.
 */
async function cargar(pool, archivo, usuarioId) {
  const revision = await revisar(pool, archivo, usuarioId);
  if (revision.errores.length > 0) throw new ErrorCargaConErrores(revision.errores);

  const hoy = hoyEnColombia();
  const dos = (n) => String(n).padStart(2, "0");
  const fecha = `${hoy.getFullYear()}-${dos(hoy.getMonth() + 1)}-${dos(hoy.getDate())}`;
  const observaciones = `Carga inicial (${revision.archivo})`.slice(0, 500);
  let creados;
  try {
    creados = await enTransaccion(pool, async (conexion) => {
      const lista = [];
      for (const fila of revision.filas) {
        const id = await itemsRepositorio.crear(conexion, {
          ...datosDeItem(fila),
          created_by: usuarioId,
        });
        const item = await itemsRepositorio.obtenerPorId(conexion, id);
        await auditoria.registrar(conexion, {
          tabla: TABLA_ITEMS,
          registroId: id,
          accion: "crear",
          usuarioId,
          datosAnteriores: null,
          datosNuevos: { ...item, carga_inicial: revision.archivo },
        });
        if (fila.cantidad > 0) {
          const base = { item_id: id, tipo: TIPOS_MOVIMIENTO.ENTRADA, fecha, observaciones };
          const { movimientoId } = await moverEnConexion(
            conexion,
            id,
            base,
            { cantidad: fila.cantidad, costo_unitario: fila.costo },
            usuarioId
          );
          await auditoria.registrar(conexion, {
            tabla: TABLA_MOVIMIENTOS,
            registroId: movimientoId,
            accion: "crear",
            usuarioId,
            datosAnteriores: null,
            datosNuevos: await movimientosRepositorio.obtenerPorId(conexion, movimientoId),
          });
        }
        lista.push({ id, codigo: fila.codigo });
      }
      return lista;
    });
  } catch (error) {
    // Otra carga tomó el mismo código entre la revisión y la transacción.
    if (error.code === "ER_DUP_ENTRY") {
      throw new ErrorCodigoInventarioDuplicado("del archivo (otra carga lo acaba de usar)");
    }
    throw error;
  }
  return { archivo: revision.archivo, resumen: resumir(revision.filas), items: creados };
}

module.exports = { revisar, cargar };
