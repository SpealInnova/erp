const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");
const { PREGUNTAS } = require("../../src/dominio/impactoCambio");

// Fase 6c: aprobar un cambio de diseño exige su evaluación de impacto (FO-ID-001, hoja Cambios).
test("un cambio se evalúa en su diálogo antes de aprobarlo; decidido, se ve de solo lectura", async ({
  page,
}) => {
  const errores = [];
  page.on("pageerror", (e) => errores.push(e.message));
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const headers = { Authorization: `Bearer ${token}` };
  const pedir = async (metodo, ruta, data, esperado) => {
    const r = await page.request.fetch(ruta, { method: metodo, headers, data });
    expect(r.status()).toBe(esperado);
    return r.json();
  };
  const { usuario } = await (await page.request.get("/auth/perfil", { headers })).json();
  const { cliente } = await pedir(
    "POST",
    "/clientes",
    {
      nombre_razon_social: `E2E Impacto Cliente ${sufijo}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `E2E-IMP-${sufijo}`,
      ...DATOS_CLIENTE,
    },
    201
  );
  const { proyecto } = await pedir(
    "POST",
    "/proyectos",
    {
      cliente_id: cliente.id,
      responsable_id: usuario.id,
      nombre_proyecto: `E2E Impacto Proyecto ${sufijo}`,
    },
    201
  );
  const { expediente } = await pedir(
    "POST",
    "/expedientes-diseno",
    {
      proyecto_id: proyecto.id,
      producto_nombre: "Planta E2E impacto",
      modelo: `E2E-IMP-${sufijo}`,
      responsable_diseno_id: usuario.id,
    },
    201
  );
  const base = `/expedientes-diseno/${expediente.id}`;
  await pedir(
    "POST",
    `${base}/riesgos-diseno`,
    { peligro: "Sobrepresión E2E", responsable_id: usuario.id },
    201
  );
  const { cambio } = await pedir(
    "POST",
    `${base}/cambios-diseno`,
    { descripcion: "Tamiz de mayor capacidad", motivo: "Pureza baja en sitio" },
    201
  );
  const nombre = `Cambio N.° ${cambio.numero}`;

  await page.goto(`/inicio#/expedientes-diseno/${expediente.id}?paso=cambios`);
  const centro = page.locator(".exp-centro");
  const fila = centro.locator("tbody tr", { hasText: cambio.descripcion });
  await expect(fila).toContainText("Falta");

  // Sin evaluación no se aprueba: el servidor dice lo que falta.
  await fila.getByRole("button", { name: "Editar" }).click();
  const edicion = centro.locator("tbody tr", { has: page.locator("select[name=estado]") });
  await edicion.locator("select[name=estado]").selectOption("aprobado");
  await edicion.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(centro.locator(".alerta.error")).toContainText(
    "no se puede aprobar sin la evaluación de impacto"
  );
  await edicion.getByRole("button", { name: "Cancelar" }).click();

  // Se guarda por partes: lo respondido queda.
  await fila.getByRole("button", { name: `Evaluar impacto: ${nombre}` }).click();
  let dialogo = page.getByRole("dialog", { name: `Evaluación de impacto: ${nombre}` });
  await expect(dialogo.locator("tbody tr")).toHaveCount(PREGUNTAS.length);
  await expect(dialogo).toContainText("Falta: responder 11 preguntas");
  await dialogo.getByLabel(PREGUNTAS[0].texto, { exact: true }).selectOption("si");
  await dialogo.getByLabel(`Observaciones: ${PREGUNTAS[0].texto}`).fill("Cambia la pureza");
  await dialogo.getByLabel("Documentos afectados").fill("Plano P&ID rev. B");
  await dialogo
    .getByLabel("Riesgo afectado (opcional)")
    .selectOption({ label: "Sobrepresión E2E" });
  await dialogo.getByRole("button", { name: "Guardar evaluación" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(fila).toContainText("Falta");

  await fila.getByRole("button", { name: `Evaluar impacto: ${nombre}` }).click();
  dialogo = page.getByRole("dialog", { name: `Evaluación de impacto: ${nombre}` });
  await expect(dialogo.getByLabel(PREGUNTAS[0].texto, { exact: true })).toHaveValue("si");
  await expect(dialogo.getByLabel("Documentos afectados")).toHaveValue("Plano P&ID rev. B");
  for (const p of PREGUNTAS.slice(1)) {
    await dialogo.getByLabel(p.texto, { exact: true }).selectOption("no");
  }
  await dialogo.getByLabel("Requiere verificación").selectOption("si");
  await dialogo.getByLabel(/Requiere validación/).selectOption("no");
  // Fase 6e: la justificación técnica es obligatoria; las observaciones, no.
  await dialogo.getByLabel("Justificación técnica").fill("Mejora la pureza sin cambiar la presión");
  await dialogo.getByLabel(/Registro \/ observaciones/).fill("Revisado con Calidad");
  await dialogo.getByRole("button", { name: "Guardar evaluación" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(fila).toContainText("Completo");

  // Completa, se aprueba y sube la versión.
  await fila.getByRole("button", { name: "Editar" }).click();
  await edicion.locator("select[name=estado]").selectOption("aprobado");
  await edicion.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(fila).toContainText("v2");

  // Decidido: la evaluación se ve, no se edita.
  await fila.getByRole("button", { name: `Ver impacto: ${nombre}` }).click();
  dialogo = page.getByRole("dialog", { name: `Evaluación de impacto: ${nombre}` });
  await expect(dialogo).toContainText(
    "El cambio ya se decidió: su evaluación de impacto no cambia."
  );
  await expect(dialogo).toContainText("Cambia la pureza");
  await expect(dialogo).toContainText("Sobrepresión E2E");
  await expect(dialogo).toContainText("Mejora la pureza sin cambiar la presión");
  await expect(dialogo.locator("select")).toHaveCount(0);
  await expect(dialogo.getByRole("button", { name: "Guardar evaluación" })).toHaveCount(0);
  await dialogo.getByRole("button", { name: "Cerrar" }).click();
  expect(errores).toEqual([]);
});
