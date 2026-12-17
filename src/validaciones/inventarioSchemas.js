const { z } = require("zod");
const { esquemaListado } = require("./listados");
const { TIPOS_ITEM, TIPOS_MOVIMIENTO, AREAS, BLOQUES, NIVELES } = require("../dominio/inventario");

// Texto opcional: vacío equivale a no enviarlo (en la edición, a borrarlo).
const texto = (max) => z.string().trim().max(max).optional();
const opcion = (lista) => z.union([z.enum(lista), z.literal("")]).optional();
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha con formato AAAA-MM-DD");
const cantidad = z.coerce.number().finite().max(9999999999);
const costo = z.coerce.number().finite().min(0).max(999999999999);
const id = z.coerce.number().int().positive();

const CAMPOS_ITEM = {
  tipo: z.enum(Object.values(TIPOS_ITEM)),
  codigo: z.string().trim().min(1).max(40),
  categoria: texto(100),
  descripcion: z.string().trim().min(1).max(255),
  marca: texto(100),
  unidad: z.string().trim().min(1).max(30),
  estado: texto(50),
  area: opcion(AREAS),
  bloque: opcion(BLOQUES),
  nivel: opcion(NIVELES),
  stock_minimo: cantidad.min(0).nullable().optional(),
  novedad: texto(255),
  // Fase 7c: lo que se recibe de este ítem queda en cuarentena hasta que Calidad decida.
  requiere_inspeccion: z.boolean().optional(),
};

const crearItemSchema = z.object({
  ...CAMPOS_ITEM,
  cantidad_inicial: cantidad.min(0).optional().default(0),
  costo_inicial: costo.optional(),
});

// La cantidad y el costo no se editan: solo cambian con movimientos.
const actualizarItemSchema = z.object(CAMPOS_ITEM).partial().strict();

const registrarMovimientoSchema = z.object({
  tipo: z.enum(Object.values(TIPOS_MOVIMIENTO)),
  cantidad,
  costo_unitario: costo.optional(),
  fecha: fecha.optional(),
  proyecto_id: id.optional().nullable(),
  entregado_a_id: id.optional().nullable(),
  entregado_a: texto(150),
  prestamo_id: id.optional().nullable(),
  devolucion_prevista: fecha.optional().nullable().or(z.literal("")),
  observaciones: texto(500),
});

const unoOCero = z
  .enum(["0", "1"])
  .optional()
  .transform((v) => v === "1");
const vacioComoAusente = (valor) => (valor === "" ? undefined : valor);

const listarItemsQuerySchema = esquemaListado({
  tipo: z.preprocess(vacioComoAusente, z.enum(Object.values(TIPOS_ITEM)).optional()),
  por_solicitar: unoOCero,
});

const listarMovimientosQuerySchema = esquemaListado({
  item_id: z.preprocess(vacioComoAusente, id.optional()),
  proyecto_id: z.preprocess(vacioComoAusente, id.optional()),
  tipo: z.preprocess(vacioComoAusente, z.enum(Object.values(TIPOS_MOVIMIENTO)).optional()),
  desde: z.preprocess(vacioComoAusente, fecha.optional()),
  hasta: z.preprocess(vacioComoAusente, fecha.optional()),
});

const listarPrestamosQuerySchema = esquemaListado({ vencidos: unoOCero });

// Cuarentena (Fase 7c): por decidir (por omisión), con algo rechazado o ya decididas.
const listarCuarentenaQuerySchema = esquemaListado({
  estado: z.preprocess(
    vacioComoAusente,
    z.enum(["pendiente", "rechazada", "decidida"]).optional().default("pendiente")
  ),
  item_id: z.preprocess(vacioComoAusente, id.optional()),
});

// La decisión de Calidad; las reglas (suma, motivo) son de dominio/cuarentena.js.
const decisionCuarentenaSchema = z.object({
  cantidad_aceptada: cantidad.min(0),
  cantidad_rechazada: cantidad.min(0),
  motivo_rechazo: texto(500),
  observaciones: texto(500),
});

// Carga inicial: el archivo que entrega multer (su contenido lo revisa el servicio).
const MAX_ARCHIVO_CARGA = 5 * 1024 * 1024;
const archivoCargaSchema = z.object({
  originalname: z.string().max(255),
  size: z.number().int().max(MAX_ARCHIVO_CARGA),
  buffer: z.instanceof(Buffer),
});

module.exports = {
  crearItemSchema,
  actualizarItemSchema,
  registrarMovimientoSchema,
  listarItemsQuerySchema,
  listarMovimientosQuerySchema,
  listarPrestamosQuerySchema,
  listarCuarentenaQuerySchema,
  decisionCuarentenaSchema,
  archivoCargaSchema,
};
