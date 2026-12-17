// Costo, margen y rentabilidad (Fase 7d, decisiones del usuario del 2026-12-17; filas 2.5, 2.6 y
// 7.2 de la retroalimentación de Calidad). Única fuente de las reglas; la usan la cotización, sus
// niveles de aprobación, la ficha del proyecto, los tableros y el auditor:
//  - cada ítem de la cotización lleva su costo unitario estimado, sin IVA (costo_unitario; NULL =
//    sin costo). Pasar a aprobación exige el costo en todos los ítems;
//  - venta neta = Σ cantidad × valor unitario × (1 − descuento %), antes de IVA (la misma regla
//    del presupuesto del proyecto); costo = Σ cantidad × costo unitario; margen = (venta neta −
//    costo) / venta neta, en %. Sin venta, o con algún ítem sin costo, el margen no se conoce
//    (null);
//  - descuento máximo = el mayor descuento % de sus ítems; total = venta neta + IVA;
//  - rentabilidad del proyecto, antes de IVA: venta = sus cotizaciones aceptadas (las del
//    presupuesto automático); presupuesto de costos = el costo estimado de esas cotizaciones;
//    rentabilidad real = venta − costo real (src/repositorios/costoProyecto.js); margen real =
//    rentabilidad real / venta.
const { ESTADOS } = require("./estadoCotizacion");

const redondear = (valor) => Math.round(Number(valor) * 100) / 100;
const porcentaje = (parte, todo) => (todo > 0 ? redondear((parte / todo) * 100) : null);

function sinCosto(item) {
  return (
    item.costo_unitario === null ||
    item.costo_unitario === undefined ||
    String(item.costo_unitario).trim() === ""
  );
}

// Completa el resumen a partir de las sumas (las calcula este módulo o el SQL de la lista):
// { venta_neta, costo_estimado, total, descuento_max, items_sin_costo }.
function completarResumen({ venta_neta, costo_estimado, total, descuento_max, items_sin_costo }) {
  const venta = redondear(venta_neta || 0);
  const faltan = Number(items_sin_costo) || 0;
  const costo = faltan ? null : redondear(costo_estimado || 0);
  return {
    venta_neta: venta,
    costo,
    margen: costo === null ? null : porcentaje(venta - costo, venta),
    descuento_max: redondear(descuento_max || 0),
    total: redondear(total || 0),
    items_sin_costo: faltan,
  };
}

// Resumen de una cotización con sus ítems.
function resumenCotizacion(items = []) {
  const sumas = {
    venta_neta: 0,
    costo_estimado: 0,
    total: 0,
    descuento_max: 0,
    items_sin_costo: 0,
  };
  for (const item of items) {
    const cantidad = Number(item.cantidad) || 0;
    const descuento = Number(item.descuento_porcentaje) || 0;
    const neto = cantidad * (Number(item.valor_unitario) || 0) * (1 - descuento / 100);
    sumas.venta_neta += neto;
    sumas.total += neto * (1 + (Number(item.iva_porcentaje) || 0) / 100);
    sumas.descuento_max = Math.max(sumas.descuento_max, descuento);
    if (sinCosto(item)) sumas.items_sin_costo += 1;
    else sumas.costo_estimado += cantidad * Number(item.costo_unitario);
  }
  return completarResumen(sumas);
}

// Rentabilidad del proyecto: cotizaciones = [{ estado, items }] (las ligadas al proyecto);
// costoReal = su costo real antes de IVA. Sin cotizaciones aceptadas, null.
function rentabilidadProyecto(cotizaciones, costoReal) {
  const aceptadas = cotizaciones.filter((c) => c.estado === ESTADOS.ACEPTADA);
  if (aceptadas.length === 0) return null;
  return rentabilidadDeResumen(resumenCotizacion(aceptadas.flatMap((c) => c.items)), costoReal);
}

// La misma cuenta con el resumen de las aceptadas (o sus sumas del SQL, ya completadas).
function rentabilidadDeResumen(resumen, costoReal) {
  const costo = redondear(costoReal || 0);
  const rentabilidad = redondear(resumen.venta_neta - costo);
  return {
    venta: resumen.venta_neta,
    presupuesto_costos: resumen.costo,
    items_sin_costo: resumen.items_sin_costo,
    margen_estimado: resumen.margen,
    costo_real: costo,
    rentabilidad_real: rentabilidad,
    margen_real: porcentaje(rentabilidad, resumen.venta_neta),
  };
}

module.exports = {
  sinCosto,
  completarResumen,
  resumenCotizacion,
  rentabilidadProyecto,
  rentabilidadDeResumen,
};
