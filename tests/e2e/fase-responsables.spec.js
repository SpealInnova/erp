const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL, USUARIO_COLEGA } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");

test("se asignan y se quitan varios responsables de una etapa desde la ficha", async ({ page }) => {
  const errores = [];
  page.on("pageerror", (error) => errores.push(String(error)));
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);

  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const encabezados = { Authorization: `Bearer ${token}` };
  const crear = async (ruta, data) => {
    const respuesta = await page.request.post(ruta, { headers: encabezados, data });
    expect(respuesta.status(), `${ruta}: ${await respuesta.text()}`).toBe(201);
    return respuesta.json();
  };
  const perfil = await (await page.request.get("/auth/perfil", { headers: encabezados })).json();
  const { cliente } = await crear("/clientes", {
    nombre_razon_social: `E2E Etapas Cliente ${sufijo}`,
    tipo_identificacion: "NIT",
    numero_identificacion: `E2E-ET-${sufijo}`,
    ...DATOS_CLIENTE,
  });
  const { proyecto } = await crear("/proyectos", {
    cliente_id: cliente.id,
    responsable_id: perfil.usuario.id,
    nombre_proyecto: `E2E Etapas Proyecto ${sufijo}`,
  });

  await page.goto(`/inicio#/proyectos/${proyecto.id}`);
  const fase = page.locator("details.fase-actividades", {
    has: page.locator("summary", { hasText: "Diseño" }),
  });
  await fase.locator("summary").click();
  const fila = fase.locator(".responsables-etapa");
  await expect(fila).toContainText("sin asignar");

  // dos responsables en Diseño
  const selector = fila.getByLabel("Asignar responsable de Diseño");
  await selector.selectOption({ label: USUARIO_COLEGA.nombre });
  await fila.getByRole("button", { name: "Asignar" }).click();
  await expect(fila.locator(".chip-responsable")).toHaveCount(1);
  await fila.getByLabel("Asignar responsable de Diseño").selectOption({
    label: USUARIO_PRINCIPAL.nombre,
  });
  await fila.getByRole("button", { name: "Asignar" }).click();
  await expect(fila.locator(".chip-responsable")).toHaveCount(2);
  await expect(fase.locator("summary")).toContainText(USUARIO_COLEGA.nombre);
  await expect(fase.locator("summary")).toContainText(USUARIO_PRINCIPAL.nombre);
  await page.screenshot({ path: "test-results/fase-responsables.png", fullPage: true });

  // se quita a uno
  await fila
    .getByRole("button", { name: `Quitar a ${USUARIO_COLEGA.nombre} como responsable de Diseño` })
    .click();
  await expect(fila.locator(".chip-responsable")).toHaveCount(1);
  await expect(fila.locator(".chip-responsable")).toContainText(USUARIO_PRINCIPAL.nombre);

  // y se ve en el resumen por etapa
  await page.getByRole("tab", { name: "Resumen por etapa" }).click();
  await page.locator(".etapa-tarjeta", { hasText: "Diseño" }).click();
  await expect(page.locator(".etapa-responsables")).toHaveText(
    `Responsable: ${USUARIO_PRINCIPAL.nombre}`
  );
  expect(errores).toEqual([]);
});

// Fase 5: la etapa a la que entra el proyecto tiene quién responda.
test("el responsable del proyecto queda en la etapa a la que entra y no se quita si es el último", async ({
  page,
}) => {
  const errores = [];
  page.on("pageerror", (error) => errores.push(String(error)));
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);

  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const encabezados = { Authorization: `Bearer ${token}` };
  const crear = async (ruta, data) => {
    const respuesta = await page.request.post(ruta, { headers: encabezados, data });
    expect(respuesta.status(), `${ruta}: ${await respuesta.text()}`).toBe(201);
    return respuesta.json();
  };
  const perfil = await (await page.request.get("/auth/perfil", { headers: encabezados })).json();
  const { cliente } = await crear("/clientes", {
    nombre_razon_social: `E2E Etapa Omision Cliente ${sufijo}`,
    tipo_identificacion: "NIT",
    numero_identificacion: `E2E-EO-${sufijo}`,
    ...DATOS_CLIENTE,
  });
  const { proyecto } = await crear("/proyectos", {
    cliente_id: cliente.id,
    responsable_id: perfil.usuario.id,
    nombre_proyecto: `E2E Etapa Omision Proyecto ${sufijo}`,
  });

  const etapa = async (texto) => {
    const fase = page.locator("details.fase-actividades", {
      has: page.locator("summary", { hasText: texto }),
    });
    if (!(await fase.evaluate((d) => d.open))) await fase.locator("summary").click();
    return fase.locator(".responsables-etapa");
  };

  await page.goto(`/inicio#/proyectos/${proyecto.id}`);
  const prospecto = await etapa("Prospecto");
  await expect(prospecto.locator(".chip-responsable")).toHaveText([
    new RegExp(USUARIO_PRINCIPAL.nombre),
  ]);

  // el último de la etapa actual no se quita
  await prospecto
    .getByRole("button", {
      name: `Quitar a ${USUARIO_PRINCIPAL.nombre} como responsable de Prospecto`,
    })
    .click();
  await expect(page.getByText(/Asigna otro antes de quitarlo/)).toBeVisible();
  await expect(prospecto.locator(".chip-responsable")).toHaveCount(1);

  // al pasar a Planeación, que no tiene responsables, queda el del proyecto
  await page.selectOption("#nueva_fase", "planeacion");
  await page.click('button:has-text("Actualizar fase")');
  await expect(page.locator("#nueva_fase")).toHaveValue("planeacion");
  const planeacion = await etapa("Planeación");
  await expect(planeacion.locator(".chip-responsable")).toHaveText([
    new RegExp(USUARIO_PRINCIPAL.nombre),
  ]);
  await page.screenshot({ path: "test-results/fase-responsables-omision.png", fullPage: true });
  expect(errores).toEqual([]);
});
