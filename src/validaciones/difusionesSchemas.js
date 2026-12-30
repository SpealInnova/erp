const { z } = require("zod");
const { LARGO_TITULO, LARGO_MENSAJE, LARGO_MOTIVO, DESTINOS } = require("../dominio/difusiones");

// Mensajes de difusión (2026-12-30). Las reglas de negocio (cargos del catálogo, al menos uno)
// están en dominio/difusiones.js; aquí solo la forma de los datos.
const crearDifusionSchema = z
  .object({
    titulo: z.string().trim().min(1).max(LARGO_TITULO),
    mensaje: z.string().trim().min(1).max(LARGO_MENSAJE),
    destino: z.enum(Object.keys(DESTINOS)),
    cargos: z.array(z.string().trim().min(1).max(150)).max(100).optional(),
    enviar_correo: z.boolean().optional(),
  })
  .strict();

const retiroDifusionSchema = z
  .object({ motivo: z.string().trim().min(1).max(LARGO_MOTIVO) })
  .strict();

// "Entendido": desde el celular sin señal llega la hora en que lo pulsó.
const entendidoSchema = z
  .object({
    registrado_en: z.string().datetime({ offset: true }).optional(),
    sin_conexion: z.boolean().optional(),
  })
  .strict();

const idDifusionSchema = z.coerce.number().int().positive();

module.exports = {
  crearDifusionSchema,
  retiroDifusionSchema,
  entendidoSchema,
  idDifusionSchema,
};
