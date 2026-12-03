const { z } = require("zod");
const { esquemaListado, FILTRO_FALTANTES } = require("./listados");

// Los seis datos son obligatorios al crear (dominio/datosObligatorios.js). Al
// editar se puede guardar por partes, pero no dejar vacío uno que se envía.
const textoObligatorio = z.string().trim().min(1);

const crearClienteSchema = z.object({
  nombre_razon_social: z.string().min(1),
  tipo_identificacion: z.enum(["CC", "NIT", "CE", "Pasaporte"]),
  numero_identificacion: z.string().min(1),
  pais: textoObligatorio,
  ciudad: textoObligatorio,
  direccion: textoObligatorio,
  contacto_nombre: textoObligatorio,
  contacto_telefono: textoObligatorio,
  contacto_email: textoObligatorio.email(),
});

const actualizarClienteSchema = crearClienteSchema.partial();

const listarClientesQuerySchema = esquemaListado(FILTRO_FALTANTES);

module.exports = { crearClienteSchema, actualizarClienteSchema, listarClientesQuerySchema };
