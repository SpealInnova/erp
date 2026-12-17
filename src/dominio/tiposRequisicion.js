// Tipo de requisición y centro de costo (Fase 7c, fila 5.2 de la retroalimentación de
// Calidad; decisiones del usuario del 2026-12-16). Única fuente de las reglas:
//  - "proyecto" lleva el proyecto, que hace de centro de costo; solo ella usa la BOM;
//  - "reposicion", "mantenimiento" y "administrativa" no llevan proyecto y exigen un centro
//    de costo activo;
//  - la reposición se compra para el stock: no sale del almacén ni se entrega;
//    mantenimiento y administrativa sí se entregan, y la salida guarda su centro de costo.
const TIPOS = {
  PROYECTO: "proyecto",
  REPOSICION: "reposicion",
  MANTENIMIENTO: "mantenimiento",
  ADMINISTRATIVA: "administrativa",
};

const TEXTO_TIPO = {
  proyecto: "De proyecto",
  reposicion: "Reposición de almacén",
  mantenimiento: "Mantenimiento",
  administrativa: "Administrativa",
};

const CATALOGO_TIPOS = Object.values(TIPOS).map((clave) => ({ clave, texto: TEXTO_TIPO[clave] }));

const conProyecto = (tipo) => tipo === TIPOS.PROYECTO;
// La reposición tiene como destino el stock: no se entrega.
const seEntrega = (tipo) => tipo !== TIPOS.REPOSICION;

// Lo que no cuadra en la cabecera: [{ campo, mensaje }] (400). Sirve al crear y al editar.
function problemasCabecera({
  tipo,
  proyecto_id: proyectoId,
  centro_costo_id: centroId,
  procedencia,
}) {
  const problemas = [];
  if (conProyecto(tipo)) {
    if (!proyectoId) {
      problemas.push({
        campo: "proyecto_id",
        mensaje: "Elige el proyecto, o el tipo de requisición si no es de un proyecto.",
      });
    }
    if (centroId) {
      problemas.push({
        campo: "centro_costo_id",
        mensaje: "Una requisición de proyecto no lleva centro de costo: su centro es el proyecto.",
      });
    }
  } else {
    if (proyectoId) {
      problemas.push({
        campo: "proyecto_id",
        mensaje: `Una requisición de tipo "${TEXTO_TIPO[tipo]}" no lleva proyecto.`,
      });
    }
    if (!centroId) {
      problemas.push({ campo: "centro_costo_id", mensaje: "Elige el centro de costo." });
    }
  }
  if (tipo === TIPOS.REPOSICION && procedencia === "almacen") {
    problemas.push({
      campo: "procedencia",
      mensaje: "Una reposición de almacén se compra: no puede salir del almacén.",
    });
  }
  return problemas;
}

module.exports = {
  TIPOS,
  TEXTO_TIPO,
  CATALOGO_TIPOS,
  conProyecto,
  seEntrega,
  problemasCabecera,
};
