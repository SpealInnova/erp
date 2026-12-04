class ErrorActividadNoEncontrada extends Error {
  constructor() {
    super("Actividad de proyecto no encontrada");
  }
}

// Las actividades ligadas a un documento (dominio/requisitosDeFase.js) se marcan
// solas: a mano no se completan sin el documento ni se reabren mientras exista.
class ErrorActividadConDocumento extends Error {}

module.exports = { ErrorActividadNoEncontrada, ErrorActividadConDocumento };
