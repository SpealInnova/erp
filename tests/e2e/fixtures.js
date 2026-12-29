const PASSWORD = "ClaveSegura123";

// El principal aprueba y versiona (Gerente General: todos los permisos); el
// colega es Gestor Comercial, sin permisos restringidos (dominio/permisos.js). No es
// técnico: desde la Fase 8a los operarios solo entran a su módulo.
const USUARIO_PRINCIPAL = {
  nombre: "QA Principal E2E",
  correo: "e2e.principal@speal.test",
  cargo: "Gerente General",
};

const USUARIO_COLEGA = {
  nombre: "QA Colega E2E",
  correo: "e2e.colega@speal.test",
  cargo: "Gestor Comercial",
};

const PREFIJO_DATOS_E2E = "E2E";

module.exports = { PASSWORD, USUARIO_PRINCIPAL, USUARIO_COLEGA, PREFIJO_DATOS_E2E };
