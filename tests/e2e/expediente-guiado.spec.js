const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");

test("el expediente se llena por pasos, con listas, criterio automático y lo que falta para liberar", async ({
  page,
}) => {
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const headers = { Authorization: `Bearer ${token}` };
  const crear = async (ruta, data) => {
    const r = await page.request.post(ruta, { headers, data });
    expect(r.status()).toBe(201);
    return r.json();
  };
  const { usuario } = await (await page.request.get("/auth/perfil", { headers })).json();
  const { cliente } = await crear("/clientes", {
    nombre_razon_social: `E2E Expediente Cliente ${sufijo}`,
    tipo_identificacion: "NIT",
    numero_identificacion: `E2E-EXP-${sufijo}`,
    ...DATOS_CLIENTE,
  });
  const { proyecto } = await crear("/proyectos", {
    cliente_id: cliente.id,
    responsable_id: usuario.id,
    nombre_proyecto: `E2E Expediente Proyecto ${sufijo}`,
  });
  const { expediente } = await crear("/expedientes-diseno", {
    proyecto_id: proyecto.id,
    producto_nombre: "Planta de prueba",
    modelo: `E2E-GUI-${sufijo}`,
    responsable_diseno_id: usuario.id,
  });

  await page.goto(`/inicio#/expedientes-diseno/${expediente.id}`);
  const pasos = page.getByRole("navigation", { name: "Pasos del expediente" });
  await expect(pasos.getByRole("button")).toHaveCount(12);
  const siguiente = page.getByRole("region", { name: "Siguiente paso del expediente" });
  await expect(page.locator(".exp-lateral")).toContainText(`${proyecto.codigo_pry}`);
  const centro = page.locator(".exp-centro");

  // Paso 1 (Fase 6d): la planificación trae los textos del FO-ID-001; faltan responsable y fecha
  await expect(siguiente).toContainText("Responsable de planificación");
  await expect(centro).toContainText("Planificación del diseño");
  await expect(page.locator("#plan-motivo_documentacion")).toHaveValue(
    "Expediente técnico, requisito de cliente y auditoría"
  );
  await page.selectOption("#plan-responsable_planificacion_id", String(usuario.id));
  await page.fill("#plan-fecha_inicio_documentacion", "2026-11-01");
  await page.click('button:has-text("Guardar planificación")');
  await expect(centro).toContainText("Planificación guardada.");
  await expect(pasos.locator(".exp-paso--ok")).toHaveCount(2); // planificación y cambios
  await expect(siguiente).toContainText("Registrar los requisitos de entrada");

  // Paso 2: requisito con fuente de una lista; lo que le falta se marca en la tabla
  await pasos.getByRole("button", { name: /Paso 2: Requisitos de entrada/ }).click();
  await page.fill("#requisitos-entrada__requisito", "Caudal 5 L/s");
  await page.selectOption("#requisitos-entrada__fuente", "cliente");
  await page.fill("#requisitos-entrada__criterio_aceptacion", "Caudal ≥ 5 L/s por 30 min");
  await page.click('button:has-text("Agregar requisito")');
  await expect(centro.locator(".tabla-items")).toContainText("Cliente");
  await expect(centro.locator("td.celda-falta")).toHaveCount(2); // evidencia y cumple
  const faltan = page.getByRole("region", { name: "Falta por completar" });
  await expect(faltan).toContainText("Evidencia (requisito)");

  // Paso de verificación: el requisito se elige de la lista y su criterio se trae solo
  await pasos.getByRole("button", { name: /Paso 7: Verificaciones/ }).click();
  await page.selectOption("#verificaciones__requisito_id", { label: "Caudal 5 L/s" });
  await expect(page.locator("#verificaciones__criterio")).toHaveValue("Caudal ≥ 5 L/s por 30 min");
  await page.selectOption("#verificaciones__metodo", "ensayo");
  await page.selectOption("#verificaciones__resultado", "conforme");
  await page.fill("#verificaciones__evidencia", "Registro de ensayo 1");
  // Fase 6d: responsable y fecha de la verificación (FO-ID-001)
  await page.selectOption("#verificaciones__responsable_id", String(usuario.id));
  await page.fill("#verificaciones__fecha", "2026-11-02");
  await page.click('button:has-text("Agregar verificación")');
  await expect(pasos.locator(".exp-paso--ok")).toHaveCount(3); // y verificaciones

  // "Completar" abre el requisito en edición, en el dato que falta
  await faltan.getByRole("button", { name: "Completar Evidencia (requisito)" }).click();
  const evidencia = centro.locator("tbody input[name=evidencia]");
  await expect(evidencia).toBeFocused();
  await evidencia.fill("Acta del cliente");
  await centro.locator("tbody select[name=cumple]").selectOption("si");
  await centro.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(faltan).not.toContainText("(requisito)");
  await expect(pasos.locator(".exp-paso--ok")).toHaveCount(4); // y requisitos

  // Riesgo con nivel calculado
  await pasos.getByRole("button", { name: /Paso 5: Riesgos/ }).click();
  await page.fill("#riesgos-diseno__peligro", "Sobrepresión");
  await page.selectOption("#riesgos-diseno__severidad", "4");
  await page.selectOption("#riesgos-diseno__probabilidad", "3");
  await page.click('button:has-text("Agregar riesgo")');
  await expect(centro.locator(".tabla-items")).toContainText("12 · Alto");

  // Fase 6d: una sección vacía ofrece cargar las filas típicas del FO-ID-001
  await pasos.getByRole("button", { name: /Paso 3: Salidas de diseño/ }).click();
  await centro.getByRole("button", { name: "Cargar los del FO-ID-001" }).click();
  await expect(centro.locator(".tabla-subrecurso tbody tr")).toHaveCount(12);
  await expect(centro.locator(".tabla-subrecurso")).toContainText("Configuración Siemens LOGO");
  await expect(centro.getByRole("button", { name: "Cargar los del FO-ID-001" })).toBeHidden();

  // Fase 6d: módulo lógico; si no lo lleva, no se piden sus datos
  await pasos.getByRole("button", { name: /Paso 9: Módulo lógico/ }).click();
  await expect(centro).toContainText("Indicar si el equipo lleva módulo lógico");
  await page.selectOption("#mod-aplica", "si");
  await expect(page.locator("#mod-marca_modelo")).toBeVisible();
  await expect(page.locator("#mod-respaldo_ubicacion")).toBeHidden(); // solo con respaldo Sí
  await page.selectOption("#mod-respaldo", "si");
  await expect(page.locator("#mod-respaldo_ubicacion")).toBeVisible();
  await page.selectOption("#mod-aplica", "no");
  await expect(page.locator("#mod-marca_modelo")).toBeHidden();
  await page.click('button:has-text("Guardar módulo lógico")');
  await expect(centro).toContainText("No lleva módulo lógico");
  await expect(pasos.locator(".exp-paso--ok")).toHaveCount(5); // y módulo lógico

  // Fase 6e: si lo lleva, las 6 pruebas de funciones y la aprobación del Director
  await page.selectOption("#mod-aplica", "si");
  const pruebasModulo = centro.locator(".cd-pruebas tbody tr");
  await expect(pruebasModulo).toHaveCount(6);
  await expect(pruebasModulo.first()).toContainText("Secuencia de arranque segura");
  for (const [campo, valor] of [
    ["marca_modelo", "Siemens LOGO 8"],
    ["version_hardware", "0BA8"],
    ["version_software", "LOGO Soft Comfort 8.3"],
    ["archivo_programa", "ciclo-psa.lsc"],
    ["version_programa", "v1"],
    ["fecha_carga", "2026-11-07"],
    ["respaldo_ubicacion", "Archivos del expediente"],
  ]) {
    await page.fill(`#mod-${campo}`, valor);
  }
  await page.selectOption("#mod-responsable_id", String(usuario.id));
  await page.selectOption("#mod-control_acceso", "no");
  await page.selectOption("#mod-prueba_secuencia", "si");
  await page.fill("#mod-prueba_registro", "Registro de secuencia 1");
  await page.selectOption("#mod-resultado", "conforme");
  for (const clave of [
    "arranque",
    "ciclo_psa",
    "parada",
    "falla_alimentacion",
    "alarmas",
    "recuperacion",
  ]) {
    await page.fill(`#mod-prueba-${clave}-obtenido`, "Conforme");
    await page.selectOption(`#mod-prueba-${clave}-cumple`, "si");
  }
  await page.click('button:has-text("Guardar módulo lógico")');
  await expect(centro).toContainText("Falta: 1");
  await expect(centro).toContainText("Aprobación del Director de Operaciones y Producción");
  await centro.getByRole("button", { name: "Aprobar módulo lógico" }).click();
  await expect(centro).toContainText("Módulo lógico aprobado.");
  await expect(centro.locator(".cd-estado")).toContainText("Completo");
  await expect(centro.locator(".cd-aprobacion")).toContainText("Aprobado por");
  await expect(pasos.locator(".exp-paso--ok")).toHaveCount(5);

  // Liberación: con faltantes no se aprueba, pero sí se puede decidir otra cosa
  await pasos.getByRole("button", { name: /Paso 12: Liberación/ }).click();
  await expect(centro).toContainText("no se puede aprobar");
  await expect(page.locator("#nuevo_estado")).toBeVisible();

  await page.screenshot({ path: "test-results/expediente-guiado.png", fullPage: true });
});
