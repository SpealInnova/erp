const { test, expect } = require("@playwright/test");
const { crearPool } = require("../../src/config/db");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");

// Fase 8a: Producción › Operarios. Se crea un operario sin contraseña (le llega un
// enlace por correo; aquí el correo no sale y la pantalla lo avisa) y se desactiva.
test.describe("Producción › Operarios", () => {
  const sufijo = Date.now().toString().slice(-8);
  const correoOperario = `e2e.operario.${sufijo}@speal.test`;

  test.afterAll(async () => {
    const pool = crearPool();
    try {
      const [filas] = await pool.query("SELECT id FROM usuarios WHERE correo = ?", [
        correoOperario,
      ]);
      const ids = filas.map((f) => f.id);
      if (ids.length) {
        await pool.query("DELETE FROM auditoria WHERE tabla = 'usuarios' AND registro_id IN (?)", [
          ids,
        ]);
        await pool.query("DELETE FROM usuarios WHERE id IN (?)", [ids]);
      }
    } finally {
      await pool.end();
    }
  });

  test("crea, lista y desactiva un operario", async ({ page }) => {
    const errores = [];
    page.on("pageerror", (error) => errores.push(String(error)));
    await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
    await page.click('.menu a[data-modulo="produccion"]');
    await expect(page.locator(".encabezado h2", { hasText: "Producción" })).toBeVisible();
    await page.locator("#subtabs").getByRole("link", { name: "Operarios" }).click();
    await expect(page.locator(".encabezado h2", { hasText: "Operarios" })).toBeVisible();

    await page.fill("#nombre", `E2E Operario ${sufijo}`);
    await page.fill("#correo", correoOperario);
    await page.fill("#cedula", `77.${sufijo.slice(0, 3)}.${sufijo.slice(3)}`);
    await page.selectOption("#cargo", "Técnico Mantenimiento y Ensamble");
    await page.click("button:has-text('Crear operario')");

    // Sin Gmail en las pruebas el correo no sale: queda creado y se ofrece reenviar.
    await expect(page.locator(".alerta").first()).toContainText("Operario creado");
    const fila = page.locator("tr", { hasText: correoOperario });
    await expect(fila).toContainText("Técnico Mantenimiento y Ensamble");
    await expect(fila).toContainText(`•••${sufijo.slice(-4)}`);
    await expect(fila).not.toContainText(`77${sufijo}`);
    await expect(fila.locator("button", { hasText: "Reenviar enlace" })).toBeVisible();

    await fila.locator("button", { hasText: "Editar" }).click();
    await page.selectOption("#activo", "0");
    await page.click("button:has-text('Guardar cambios')");
    await expect(page.locator(".alerta.ok")).toContainText("Cambios guardados");
    const desactivado = page.locator("tr", { hasText: correoOperario });
    await expect(desactivado).toContainText("Desactivado");
    await expect(desactivado.locator("button", { hasText: "Reenviar enlace" })).toHaveCount(0);
    expect(errores).toEqual([]);
  });
});
