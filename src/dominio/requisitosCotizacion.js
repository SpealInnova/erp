// Requisitos del cliente en la cotización (Fase 7d, decisiones del usuario del 2026-12-17; fila
// 3.1 de la retroalimentación de Calidad). Única fuente de las reglas:
//  - cada requisito es técnico, comercial o contractual, con su descripción (hasta 255
//    caracteres, lo mismo que un requisito de entrada del expediente);
//  - se guardan con la cotización, igual que sus ítems: se editan con ella (en borrador o como
//    nueva versión) y quedan en la foto de cada versión;
//  - la ficha del proyecto muestra los de sus cotizaciones (sin las rechazadas);
//  - "Cargar los de la cotización" crea, en el expediente pendiente del proyecto que lo creó,
//    un requisito de entrada (fuente "cliente") por cada técnico de sus cotizaciones aceptadas
//    que todavía no esté (se compara sin mayúsculas, tildes ni espacios de más).
const TIPOS = { TECNICO: "tecnico", COMERCIAL: "comercial", CONTRACTUAL: "contractual" };
const TIPOS_REQUISITO = Object.values(TIPOS);
const TEXTO_TIPO = { tecnico: "Técnico", comercial: "Comercial", contractual: "Contractual" };
const FUENTE_EXPEDIENTE = "cliente";

function claveRequisito(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// Los técnicos que faltan en el expediente, sin repetir: [{ requisito, fuente }].
function requisitosPorCargar(requisitosCotizacion, requisitosExpediente) {
  const ya = new Set(requisitosExpediente.map((r) => claveRequisito(r.requisito)));
  const nuevos = [];
  for (const r of requisitosCotizacion) {
    const clave = claveRequisito(r.descripcion);
    if (r.tipo !== TIPOS.TECNICO || !clave || ya.has(clave)) continue;
    ya.add(clave);
    nuevos.push({ requisito: r.descripcion.trim(), fuente: FUENTE_EXPEDIENTE });
  }
  return nuevos;
}

module.exports = { TIPOS, TIPOS_REQUISITO, TEXTO_TIPO, claveRequisito, requisitosPorCargar };
