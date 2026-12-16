const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");

// Gestión de riesgos (Fase 6a): el plan FO-ID-009, la lista pre-liberación FO-ID-010 y su
// resultado, en el paso del expediente guiado, hasta liberar como Aprobado.
test("plan, criterios y resultado de la gestión de riesgos, y luego se libera", async ({
  page,
}) => {
  const errores = [];
  page.on("pageerror", (error) => errores.push(String(error)));
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const headers = { Authorization: `Bearer ${token}` };
  const pedir = async (metodo, ruta, data, esperado) => {
    const r = await page.request[metodo](ruta, { headers, data });
    expect(r.status(), `${ruta}: ${await r.text()}`).toBe(esperado);
    return r.json();
  };
  const crear = (ruta, data) => pedir("post", ruta, data, 201);
  const { usuario } = await pedir("get", "/auth/perfil", undefined, 200);

  const { cliente } = await crear("/clientes", {
    nombre_razon_social: `E2E Riesgos Cliente ${sufijo}`,
    tipo_identificacion: "NIT",
    numero_identificacion: `E2E-GR-${sufijo}`,
    ...DATOS_CLIENTE,
  });
  const { proyecto } = await crear("/proyectos", {
    cliente_id: cliente.id,
    responsable_id: usuario.id,
    nombre_proyecto: `E2E Riesgos Proyecto ${sufijo}`,
  });
  const { expediente } = await crear("/expedientes-diseno", {
    proyecto_id: proyecto.id,
    producto_nombre: "Planta de prueba",
    modelo: `E2E-GR-${sufijo}`,
    codigo_diseno: `SP-GR-${sufijo}`, // Fase 7b: se exige para liberar
    responsable_diseno_id: usuario.id,
  });

  // Los demás pasos completos por la API; el riesgo, con verificación y "aceptable".
  const base = `/expedientes-diseno/${expediente.id}`;
  // Fase 6d: la planificación (los textos ya vienen del FO-ID-001) y sin módulo lógico.
  await pedir(
    "put",
    base,
    { responsable_planificacion_id: usuario.id, fecha_inicio_documentacion: "2026-11-01" },
    200
  );
  await pedir("put", `${base}/modulo-logico`, { aplica: "no" }, 200);
  const { requisito } = await crear(`${base}/requisitos-entrada`, {
    requisito: "Caudal 5 L/s",
    fuente: "cliente",
    criterio_aceptacion: "≥ 5 L/s",
    evidencia: "Registro 1",
    cumple: "si",
  });
  await crear(`${base}/salidas-diseno`, {
    salida: "Plano general",
    codigo_version: "PL-01 v1",
    responsable_id: usuario.id,
    fecha: "2026-11-01",
    estado: "aprobada",
  });
  await crear(`${base}/revisiones-diseno`, {
    fecha: "2026-11-02",
    hallazgos: "Ninguno",
    acciones: "Ninguna",
    responsable_id: usuario.id,
    cierre: "si",
  });
  await crear(`${base}/riesgos-diseno`, {
    peligro: "Sobrepresión",
    situacion_peligrosa: "Falla del regulador",
    severidad: "4",
    probabilidad: "2",
    control: "Válvula de alivio",
    verificacion_control: "Prueba de disparo",
    aceptable: "si",
    responsable_id: usuario.id,
  });
  await crear(`${base}/verificaciones`, {
    requisito_id: requisito.id,
    metodo: "ensayo",
    criterio: "≥ 5 L/s",
    resultado: "conforme",
    evidencia: "Registro 2",
    responsable_id: usuario.id,
    fecha: "2026-11-02",
  });
  await crear(`${base}/validaciones`, {
    aspecto_validado: "Uso en clínica",
    metodo: "fat",
    condicion_prueba: "Nominal",
    criterio_aceptacion: "Pureza 93 ± 3 %",
    resultado: "conforme",
    evidencia: "Protocolo 1",
    responsable_id: usuario.id,
    fecha: "2026-11-02",
  });
  await crear(`${base}/transferencias`, {
    elemento_transferido: "Planos",
    area: "produccion",
    metodo: "entrega_controlada",
    responsable_id: usuario.id,
    fecha: "2026-11-03",
    cumple: "si",
  });

  await page.goto(`/inicio#/expedientes-diseno/${expediente.id}`);
  const pasos = page.getByRole("navigation", { name: "Pasos del expediente" });
  // Solo falta la gestión de riesgos: el expediente guiado abre ese paso.
  const faltan = page.getByRole("region", { name: "Falta por completar" });
  await expect(faltan).toContainText("plan de gestión de riesgos");
  const seccion = page.locator(".seccion-gestion-riesgos");
  await expect(seccion).toBeVisible();
  await expect(seccion.locator(".exp-centro-cab")).toContainText("Paso 6 de 12");

  // Plan FO-ID-009
  const plan = seccion.locator("[data-bloque=plan]");
  await expect(plan).toContainText("Sin plan");
  await plan.locator("#gr-uso_previsto").fill("Oxígeno medicinal para clínica");
  await plan.locator("#gr-mal_uso_previsible").fill("Operar sin mantenimiento");
  await plan.locator("#gr-responsable_id").selectOption(String(usuario.id));
  await plan.locator("#gr-fecha_elaboracion").fill("2026-11-04");
  await plan.locator("#gr-equipo_participante").fill("Diseño y Calidad");
  await plan.getByLabel("Diseño", { exact: true }).check();
  await plan.getByLabel("Uso", { exact: true }).check();
  await plan.locator("#gr-metodo_analisis").selectOption("otro");
  await expect(plan.locator("#gr-metodo_otro")).toBeVisible();
  await plan.locator("#gr-metodo_analisis").selectOption("matriz");
  await expect(plan.locator("#gr-metodo_otro")).toBeHidden();
  await plan.locator("#gr-criterios_aceptabilidad").fill("Zona baja o media con control");
  await plan.locator("#gr-criterio_residual_global").fill("Ninguno en zona alta");
  await plan.locator("#gr-fuentes_posproduccion").fill("Reportes de servicio");
  await plan.locator("#gr-registros_requeridos").fill("FO-ID-009 y FO-ID-010");
  await plan.getByRole("button", { name: "Guardar plan" }).click();
  await expect(seccion.locator(".gr-mensaje")).toContainText("Plan guardado.");
  await seccion.getByRole("button", { name: "Aprobar plan" }).click();
  await expect(seccion.locator(".gr-mensaje")).toContainText("Plan aprobado.");
  await expect(seccion.locator("[data-bloque=plan]")).toContainText(
    `Aprobado por ${usuario.nombre}`
  );
  // La cabecera del paso sigue después de volver a pintar
  await expect(seccion.locator(".exp-centro-cab")).toContainText("Paso 6 de 12");

  // "Aprobada" con criterios sin cumplir no se guarda
  const resultado = seccion.locator("[data-bloque=resultado_preliberacion]");
  await resultado.getByLabel("Resultado de la lista pre-liberación").selectOption("aprobada");
  await resultado.getByRole("button", { name: "Guardar resultado" }).click();
  await expect(seccion.locator(".gr-mensaje .alerta.error")).toBeVisible();

  // Los 8 calculados ya cumplen; los 5 manuales se marcan con evidencia
  const criterios = seccion.locator("[data-bloque=criterios]");
  await expect(criterios).toContainText("8 de 13 criterios");
  for (const clave of [
    "caracteristicas_seguridad",
    "riesgos_por_controles",
    "residual_global",
    "beneficio_riesgo",
    "archivo_completo",
  ]) {
    const fila = seccion.locator(`tr[data-criterio=${clave}]`);
    await fila.locator("select").selectOption("si");
    await fila.locator("input").fill("Archivo de riesgos v1");
    await fila.getByRole("button", { name: "Guardar" }).click();
    await expect(seccion.locator(".gr-mensaje")).toContainText("Criterio guardado.");
  }
  await expect(seccion.locator("[data-bloque=criterios]")).toContainText("13 de 13 criterios");

  await seccion
    .locator("[data-bloque=resultado_preliberacion]")
    .getByLabel("Resultado de la lista pre-liberación")
    .selectOption("aprobada");
  await seccion.getByRole("button", { name: "Guardar resultado" }).click();
  await expect(seccion.locator("[data-bloque=resultado_preliberacion]")).toContainText(
    "Gestión de riesgos aprobada"
  );
  await expect(faltan).toHaveCount(0);

  // Ya se puede liberar como Aprobado
  await pasos.getByRole("button", { name: /Paso 12: Liberación/ }).click();
  await page.locator("#nuevo_estado").selectOption("aprobado");
  await page.getByRole("button", { name: "Actualizar estado" }).click();
  await expect
    .poll(async () => (await pedir("get", base, undefined, 200)).expediente.estado_liberacion)
    .toBe("aprobado");

  // Liberado: la gestión de riesgos queda de solo lectura
  await page.goto(`/inicio#/expedientes-diseno/${expediente.id}?paso=gestion_riesgos`);
  await expect(page.locator(".seccion-gestion-riesgos")).toContainText(
    "la gestión de riesgos es de solo lectura"
  );
  await expect(page.getByRole("button", { name: "Guardar plan" })).toHaveCount(0);
  expect(errores).toEqual([]);
});
