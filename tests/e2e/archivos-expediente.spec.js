const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");

// Archivos del expediente (Fase 6b): planos en cada salida y documentos del expediente, hasta que
// se libera. Las pruebas suben al Drive local del servidor de pruebas.
test("planos de una salida y archivos del expediente; liberado quedan de solo lectura", async ({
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
  const { usuario } = await pedir("get", "/auth/perfil", undefined, 200);
  const { cliente } = await pedir(
    "post",
    "/clientes",
    {
      nombre_razon_social: `E2E Archivos Cliente ${sufijo}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `E2E-AE-${sufijo}`,
      ...DATOS_CLIENTE,
    },
    201
  );
  const { proyecto } = await pedir(
    "post",
    "/proyectos",
    {
      cliente_id: cliente.id,
      responsable_id: usuario.id,
      nombre_proyecto: `E2E Archivos Proyecto ${sufijo}`,
    },
    201
  );
  const { expediente } = await pedir(
    "post",
    "/expedientes-diseno",
    {
      proyecto_id: proyecto.id,
      producto_nombre: "Planta de prueba",
      modelo: `E2E-AE-${sufijo}`,
      responsable_diseno_id: usuario.id,
    },
    201
  );
  const base = `/expedientes-diseno/${expediente.id}`;
  await pedir(
    "post",
    `${base}/salidas-diseno`,
    { salida: "Plano general", responsable_id: usuario.id },
    201
  );

  // Planos de la salida
  await page.goto(`/inicio#${base}?paso=salidas`);
  const botonArchivos = page.getByRole("button", { name: "Archivos de Salida: Plano general" });
  await expect(botonArchivos).toHaveText("Archivos (0)");
  await botonArchivos.click();
  const dialogo = page.getByRole("dialog", { name: "Archivos: Salida: Plano general" });
  await expect(dialogo).toContainText("Aún no hay archivos.");
  await expect(dialogo).toContainText("Hasta 25 MB por archivo.");
  const selector = dialogo.getByLabel("Archivo", { exact: true });
  await expect(selector).toHaveAttribute("accept", /\.dwg/);

  await selector.setInputFiles({
    name: "instalador.exe",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("no"),
  });
  await dialogo.getByRole("button", { name: "Subir archivo" }).click();
  await expect(dialogo.locator(".alerta.error")).toContainText("DWG, DXF, STEP o ZIP");

  await selector.setInputFiles({
    name: "plano-general.dxf",
    mimeType: "application/dxf",
    buffer: Buffer.from("0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n"),
  });
  await dialogo.getByRole("button", { name: "Subir archivo" }).click();
  const enlace = dialogo.getByRole("link", { name: "plano-general.dxf" });
  await expect(enlace).toBeVisible();
  // el enlace abre el archivo (Drive local de las pruebas)
  const descarga = await page.request.get(await enlace.getAttribute("href"));
  expect(descarga.status()).toBe(200);
  await dialogo.getByRole("button", { name: "Cerrar" }).click();
  await expect(botonArchivos).toHaveText("Archivos (1)");

  // Archivos del expediente, en Liberación
  await page
    .getByRole("navigation", { name: "Pasos del expediente" })
    .getByRole("button", { name: /Paso 10: Liberación/ })
    .click();
  const bloque = page.getByRole("region", { name: "Archivos del expediente" });
  await bloque.getByLabel("Archivo", { exact: true }).setInputFiles({
    name: "plan-gestion-riesgos-firmado.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
  });
  await bloque.getByRole("button", { name: "Subir archivo" }).click();
  await expect(
    bloque.getByRole("link", { name: "plan-gestion-riesgos-firmado.pdf" })
  ).toBeVisible();

  // Liberado: se ven, pero no se suben ni se quitan
  await pedir(
    "patch",
    `${base}/estado`,
    { estado: "aprobado_con_restricciones", restricciones_liberacion: "Restricción de prueba" },
    200
  );
  await page.goto(`/inicio#${base}?paso=liberacion`);
  const bloqueLiberado = page.getByRole("region", { name: "Archivos del expediente" });
  await expect(bloqueLiberado).toContainText(
    "El expediente ya se decidió: sus archivos no cambian."
  );
  await expect(
    bloqueLiberado.getByRole("link", { name: "plan-gestion-riesgos-firmado.pdf" })
  ).toBeVisible();
  await expect(bloqueLiberado.getByRole("button", { name: "Subir archivo" })).toBeHidden();
  await expect(bloqueLiberado.getByRole("button", { name: /^Quitar/ })).toHaveCount(0);

  await page.goto(`/inicio#${base}?paso=salidas`);
  await page.getByRole("button", { name: "Archivos de Salida: Plano general" }).click();
  const dialogoLiberado = page.getByRole("dialog", { name: "Archivos: Salida: Plano general" });
  await expect(dialogoLiberado.getByRole("link", { name: "plano-general.dxf" })).toBeVisible();
  await expect(dialogoLiberado).toContainText("sus archivos no cambian");
  await expect(dialogoLiberado.getByRole("button", { name: "Subir archivo" })).toBeHidden();
  expect(errores).toEqual([]);
});
