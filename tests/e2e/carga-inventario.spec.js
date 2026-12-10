const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, responderProximoDialogo } = require("./helpers");
const { aBuffer } = require("../../scripts/plantilla-carga-inventario");

// Carga inicial del almacén (2026-12-10): revisar el Excel (con un error no se carga
// nada), corregirlo y cargarlo; los ítems quedan en el inventario con su entrada.
// El principal es Gerente General: tiene el permiso de almacén.

const archivo = async (nombre, filasPorTipo) => ({
  name: nombre,
  mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  buffer: await aBuffer(filasPorTipo),
});

test("carga inicial: revisar con errores, corregir y cargar al inventario", async ({ page }) => {
  const sufijo = Date.now().toString().slice(-8);
  const codigo = (base) => `E2E-CI-${base}-${sufijo}`;
  const material = {
    codigo: codigo("MAT"),
    descripcion: `Racor de prueba ${sufijo}`,
    unidad: "und",
    cantidad: 40,
    costo: 6800,
    stock_minimo: 10,
    area: "ALMACEN 2 PISO",
    bloque: "BLOQUE A1",
    nivel: "NIVEL 1",
  };
  const gas = {
    codigo: codigo("GAS"),
    descripcion: `Oxígeno de prueba ${sufijo}`,
    unidad: "cil",
    cantidad: 5,
  };

  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  await page.goto("/inicio#/almacen");
  await page.getByRole("button", { name: "Carga inicial" }).click();
  await page.waitForURL("**/inicio#/almacen/carga-inicial");
  await expect(page.getByRole("link", { name: /Descargar la plantilla/ })).toHaveAttribute(
    "href",
    "/plantillas/carga-inicial-inventario.xlsx"
  );

  // Con un bloque que no está en la lista: error, sin botón de cargar.
  await page.setInputFiles(
    "#archivo-carga-inicial",
    await archivo("con-error.xlsx", {
      material: [{ ...material, bloque: "BLOQUE Z9" }],
      gas: [gas],
    })
  );
  await page.getByRole("button", { name: "Revisar archivo" }).click();
  await expect(page.getByText("El archivo tiene 1 error.")).toBeVisible();
  await expect(page.getByRole("cell", { name: /"BLOQUE Z9" no está en la lista/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Cargar/ })).toHaveCount(0);

  // Corregido: resumen, advertencia del gas sin costo y el botón de cargar.
  await page.setInputFiles(
    "#archivo-carga-inicial",
    await archivo("inventario.xlsx", { material: [material], gas: [gas] })
  );
  await page.getByRole("button", { name: "Revisar archivo" }).click();
  await expect(page.getByText(/inventario\.xlsx: 2 ítems \(1 material, 1 gas\)/)).toBeVisible();
  await expect(page.getByText("1 advertencia (no impiden la carga):")).toBeVisible();
  const confirmado = responderProximoDialogo(page, true);
  await page.getByRole("button", { name: "Cargar 2 ítems" }).click();
  await confirmado;
  await expect(page.getByText(/Carga inicial lista: 2 ítems/)).toBeVisible();

  // El ítem queda en el inventario con su entrada "Carga inicial".
  await page.getByRole("link", { name: "Ver el inventario" }).click();
  await page.waitForURL("**/inicio#/almacen");
  await page
    .getByPlaceholder("Buscar por código, descripción, marca o categoría")
    .fill(codigo("MAT"));
  await page.getByText(codigo("MAT")).first().click();
  await expect(page.getByText("Carga inicial (inventario.xlsx)").first()).toBeVisible();
});
