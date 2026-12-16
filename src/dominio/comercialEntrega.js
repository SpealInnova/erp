// Comercial, entrega y servicio (Fase 4, decisiones del usuario del 2026-12-10). Única fuente de:
//  - las cotizaciones del proyecto: cada cotización es de un solo proyecto, del mismo cliente;
//    un proyecto puede tener varias. La de origen (proyectos.cotizacion_id) no se quita;
//  - el presupuesto automático: la suma, antes de IVA, de las cotizaciones aceptadas del
//    proyecto (como el costo de la Fase 2b). Sin cotizaciones aceptadas sigue siendo manual;
//  - los ítems del acta de entrega: un equipo del registro (del proyecto) o un ítem no
//    serializado (accesorio, repuesto o equipo de terceros);
//  - la falla en campo que afecta el diseño: crea un cambio propuesto en el expediente del modelo.
const { ESTADOS: ESTADOS_COTIZACION } = require("./estadoCotizacion");
const { ESTADOS: ESTADOS_EXPEDIENTE } = require("./estadoExpedienteDiseno");
const { hoyEnColombia } = require("./fechaColombia");
const {
  ErrorCotizacionNoLigable,
  ErrorCotizacionOrigen,
  ErrorSerialDesconocido,
  ErrorEquipoRepetidoEnActa,
  ErrorFallaSinDatos,
  ErrorFallaExpedienteRechazado,
} = require("./erroresComercialEntrega");

const redondear = (valor) => Math.round(valor * 100) / 100;

// Valor de una línea de cotización antes de IVA (con su descuento).
function valorAntesDeIva(item) {
  return (
    Number(item.cantidad) *
    Number(item.valor_unitario) *
    (1 - Number(item.descuento_porcentaje || 0) / 100)
  );
}

// cotizaciones: [{ estado, items }]. Devuelve la suma antes de IVA de las aceptadas, o null si
// no hay ninguna aceptada (el presupuesto sigue siendo manual).
function presupuestoDeCotizaciones(cotizaciones) {
  const aceptadas = cotizaciones.filter((c) => c.estado === ESTADOS_COTIZACION.ACEPTADA);
  if (aceptadas.length === 0) return null;
  return redondear(
    aceptadas.reduce(
      (suma, c) => suma + (c.items || []).reduce((s, item) => s + valorAntesDeIva(item), 0),
      0
    )
  );
}

// La cotización se puede ligar al proyecto: es del mismo cliente y no es de otro proyecto.
// codigoOtro: el código del proyecto que ya la tiene (para el mensaje).
function exigirCotizacionLigable(cotizacion, proyecto, codigoOtro = null) {
  if (Number(cotizacion.cliente_id) !== Number(proyecto.cliente_id)) {
    throw new ErrorCotizacionNoLigable(
      `La cotización ${cotizacion.numero_cotizacion} es de otro cliente: no se liga al ${proyecto.codigo_pry}.`
    );
  }
  if (cotizacion.proyecto_id && Number(cotizacion.proyecto_id) !== Number(proyecto.id)) {
    throw new ErrorCotizacionNoLigable(
      `La cotización ${cotizacion.numero_cotizacion} ya es del proyecto ${codigoOtro || cotizacion.proyecto_id}: cada cotización es de un solo proyecto.`
    );
  }
}

// La de origen no se quita del proyecto.
function exigirCotizacionQuitable(cotizacion, proyecto) {
  if (Number(proyecto.cotizacion_id) === Number(cotizacion.id)) {
    throw new ErrorCotizacionOrigen(cotizacion);
  }
}

const textoSerial = (valor) => (typeof valor === "string" ? valor.trim() : "");

// Ítem del acta de entrega. "equipo": la fila del registro que corresponde al ítem (por
// equipo_id o por serial), o null. Devuelve el ítem como se guarda: el equipo da la
// descripción, la marca, el modelo y el serial; el no serializado se guarda como viene, sin
// enlace. El equipo de otro proyecto lo rechaza coherenciaProyecto.exigirEquipoDelProyecto.
function itemDeActa(item, equipo) {
  if (item.no_serializado) {
    return {
      ...item,
      numero_serie: textoSerial(item.numero_serie) || null,
      equipo_id: null,
      expediente_id: null,
      no_serializado: 1,
    };
  }
  if (!equipo) {
    throw new ErrorSerialDesconocido(textoSerial(item.numero_serie) || "indicado");
  }
  return {
    ...item,
    descripcion_equipo: equipo.descripcion || item.descripcion_equipo,
    marca: equipo.marca || item.marca || null,
    modelo: equipo.modelo || item.modelo || null,
    numero_serie: equipo.numero_serie,
    equipo_id: equipo.id,
    expediente_id: equipo.expediente_id || null,
    no_serializado: 0,
  };
}

// El mismo equipo no se repite en el acta.
function exigirEquiposSinRepetir(items) {
  const vistos = new Set();
  items
    .filter((i) => i.equipo_id)
    .forEach((i) => {
      if (vistos.has(Number(i.equipo_id))) throw new ErrorEquipoRepetidoEnActa(i.numero_serie);
      vistos.add(Number(i.equipo_id));
    });
}

// La falla en campo llega al expediente del modelo del equipo, si lo tiene y admite cambios.
function exigirFallaLlevable({ equipo, expediente, hallazgos }) {
  if (!equipo || !equipo.expediente_id || !expediente) {
    const cual = equipo ? `El equipo ${equipo.numero_serie}` : "El equipo";
    throw new ErrorFallaSinDatos(
      `${cual} no tiene expediente de diseño: la falla no tiene un modelo al que llegar.`
    );
  }
  if (!textoSerial(hallazgos)) {
    throw new ErrorFallaSinDatos(
      "Escribe los hallazgos: son la descripción del cambio propuesto en el expediente."
    );
  }
  if (expediente.estado_liberacion === ESTADOS_EXPEDIENTE.RECHAZADO) {
    throw new ErrorFallaExpedienteRechazado(expediente);
  }
}

// Datos del cambio propuesto que nace del reporte (cambios_diseno).
function cambioPorFalla(reporte) {
  const motivo = textoSerial(reporte.motivo);
  return {
    fecha: reporte.fecha_servicio || hoyEnColombia(),
    descripcion: reporte.hallazgos,
    motivo: `Falla en campo ${reporte.numero_reporte}${motivo ? `: ${motivo}` : ""}${
      textoSerial(reporte.analisis_falla)
        ? `. Análisis técnico: ${textoSerial(reporte.analisis_falla)}`
        : ""
    }`,
    estado: "pendiente",
    reporte_servicio_id: reporte.id,
  };
}

module.exports = {
  valorAntesDeIva,
  presupuestoDeCotizaciones,
  exigirCotizacionLigable,
  exigirCotizacionQuitable,
  itemDeActa,
  exigirEquiposSinRepetir,
  exigirFallaLlevable,
  cambioPorFalla,
};
