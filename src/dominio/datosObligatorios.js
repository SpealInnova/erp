// Datos obligatorios de un cliente y de una cotización: qué falta, cómo afecta
// y a quién. Es la única fuente de la regla: la usan el bloqueo al enviar, las
// listas y los paneles (el front solo pinta lo que llega en "faltantes").
//
// Los efectos citan los formatos del SIG que piden el dato. El ERP todavía no
// imprime la cotización: no se afirma que la use en un documento propio.
const { ESTADOS } = require("./estadoCotizacion");

const DATOS_CLIENTE = [
  {
    campo: "pais",
    etiqueta: "País",
    efecto: "El cliente queda sin ubicación completa.",
    afecta: ["Asesor comercial", "Servicio técnico"],
  },
  {
    campo: "ciudad",
    etiqueta: "Ciudad",
    efecto:
      "La piden la cotización (FO-CL-014), el reporte de servicio (FO-ST-005) y el listado maestro (FO-ST-006).",
    afecta: ["Asesor comercial", "Servicio técnico"],
  },
  {
    campo: "direccion",
    etiqueta: "Dirección",
    efecto:
      "La piden la cotización (FO-CL-014) y las actas (FO-CL-005 y FO-CL-008): sin ella no hay lugar de entrega ni de instalación.",
    afecta: ["Asesor comercial", "Proyectos", "Logística"],
  },
  {
    campo: "contacto_nombre",
    etiqueta: "Nombre de contacto",
    efecto: "La cotización (FO-CL-014) va sin destinatario.",
    afecta: ["Asesor comercial", "Cliente"],
  },
  {
    campo: "contacto_telefono",
    etiqueta: "Teléfono de contacto",
    efecto:
      "Lo piden la cotización (FO-CL-014) y el reporte de servicio (FO-ST-005): sin él no se puede coordinar la visita.",
    afecta: ["Asesor comercial", "Servicio técnico"],
  },
  {
    campo: "contacto_email",
    etiqueta: "Correo de contacto",
    efecto: "Lo pide la cotización (FO-CL-014): sin él no hay a dónde enviarla.",
    afecta: ["Asesor comercial", "Cliente"],
  },
];

const VALIDEZ = {
  campo: "fecha_validez",
  etiqueta: "Fecha de validez",
  efecto:
    "La pide el formato FO-CL-014. Sin ella la cotización no avisa su vencimiento ni entra en los indicadores de vigencia.",
  afecta: ["Asesor comercial", "Gerente Comercial", "Cliente"],
};

const ITEMS_EN_CERO = {
  campo: "items",
  efecto:
    "Baja el total, el embudo, el valor aceptado, el ticket promedio y el valor cotizado del proyecto.",
  afecta: ["Asesor comercial", "Gerente Comercial", "Proyectos"],
};

// Fase 7d (filas 2.5 y 2.6): el costo estimado de cada ítem (dominio/margenCotizacion.js).
const ITEMS_SIN_COSTO = {
  campo: "costo_unitario",
  efecto:
    "Sin el costo no se calcula el margen ni se sabe qué nivel aprueba la cotización: no pasa a aprobación. Tampoco entra al presupuesto de costos del proyecto.",
  afecta: ["Asesor comercial", "Gerente Comercial", "Proyectos"],
};

const CAMPOS_CLIENTE = DATOS_CLIENTE.map((d) => d.campo);

// En qué estados de la cotización se exige cada cosa. Aceptada: la validez ya
// no aplica. Rechazada: nada.
const ABIERTOS = [ESTADOS.BORRADOR, ESTADOS.REVISION, ESTADOS.APROBACION, ESTADOS.ENVIADA];
const ESTADOS_CON_VALIDEZ = ABIERTOS;
const ESTADOS_CON_DATOS = [...ABIERTOS, ESTADOS.ACEPTADA];
// El costo se pide hasta la aprobación; pasar a "aprobacion" sin él da 409. Las enviadas y
// aceptadas de antes de la 7d no lo piden: el auditor las muestra en D22.a.
const ESTADOS_CON_COSTO = [ESTADOS.BORRADOR, ESTADOS.REVISION, ESTADOS.APROBACION];

function vacio(valor) {
  return valor === null || valor === undefined || String(valor).trim() === "";
}

function faltantesCliente(cliente) {
  return DATOS_CLIENTE.filter((d) => vacio(cliente[d.campo])).map((d) => ({ ...d, de: "cliente" }));
}

// itemsEnCero: cuántos ítems tienen valor unitario 0 (uno con 100 % de
// descuento no cuenta: es la forma de dar algo sin cobro). itemsSinCosto: cuántos no
// tienen costo estimado (Fase 7d).
function faltantesCotizacion({ estado, fechaValidez, itemsEnCero, itemsSinCosto = 0, cliente }) {
  const faltantes = [];
  if (ESTADOS_CON_VALIDEZ.includes(estado) && vacio(fechaValidez)) {
    faltantes.push({ ...VALIDEZ, de: "cotizacion" });
  }
  if (ESTADOS_CON_COSTO.includes(estado) && itemsSinCosto > 0) {
    faltantes.push({
      ...ITEMS_SIN_COSTO,
      etiqueta: itemsSinCosto === 1 ? "1 ítem sin costo" : `${itemsSinCosto} ítems sin costo`,
      de: "cotizacion",
    });
  }
  if (ESTADOS_CON_DATOS.includes(estado)) {
    if (itemsEnCero > 0) {
      faltantes.push({
        ...ITEMS_EN_CERO,
        etiqueta: itemsEnCero === 1 ? "1 ítem en $0" : `${itemsEnCero} ítems en $0`,
        de: "cotizacion",
      });
    }
    faltantes.push(...faltantesCliente(cliente));
  }
  return faltantes;
}

// "Fecha de validez, 1 ítem en $0; del cliente: País, Ciudad"
function resumirFaltantes(faltantes) {
  const de = (origen) =>
    faltantes
      .filter((f) => f.de === origen)
      .map((f) => f.etiqueta)
      .join(", ");
  return [de("cotizacion"), de("cliente") && `del cliente: ${de("cliente")}`]
    .filter(Boolean)
    .join("; ");
}

module.exports = {
  CAMPOS_CLIENTE,
  ESTADOS_CON_VALIDEZ,
  ESTADOS_CON_DATOS,
  ESTADOS_CON_COSTO,
  faltantesCliente,
  faltantesCotizacion,
  resumirFaltantes,
};
