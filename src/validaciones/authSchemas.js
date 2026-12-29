const { z } = require("zod");

// "usuario" es el correo o el documento de identidad (Fase 8a); "correo" se sigue
// aceptando para los clientes que ya lo envían así.
const loginSchema = z
  .object({
    usuario: z.string().trim().min(1).max(254).optional(),
    correo: z.string().trim().min(1).max(254).optional(),
    password: z.string().min(1),
  })
  .refine((d) => d.usuario || d.correo, {
    message: "Escribe tu correo o tu documento",
    path: ["usuario"],
  });

const solicitarRecuperacionSchema = z.object({
  correo: z.string().email(),
});

const restablecerPasswordSchema = z.object({
  token: z.string().min(1),
  nuevaPassword: z.string().min(8),
});

module.exports = { loginSchema, solicitarRecuperacionSchema, restablecerPasswordSchema };
