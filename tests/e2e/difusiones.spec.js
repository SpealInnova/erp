const bcrypt = require("bcryptjs");
const { test, expect } = require("@playwright/test");
const { crearPool } = require("../../src/config/db");
const { PASSWORD } = require("./fixtures");
const { iniciarSesionComo, responderProximoDialogo } = require("./helpers");

// Mensajes de difusión (2026-12-30): un Director envía a un cargo; a quien lo recibe le sale
// una ventana que no se quita con Esc y solo se cierra con "Entendido"; la constancia lo
// muestra. El operario, en el celular y sin señal, da "Entendido" y sube al volver la señal.
// Solo se envía a cargos que ninguna otra prueba usa: nunca "Todos" (taparía las demás).
const CARGO_DESTINO = "Asistente Gerencial General";

test.describe("Mensajes de difusión", () => {
  const sufijo = Date.now().toString().slice(-8);
  const usuarios = {
    director: {
      nombre: `E2E Director Difusiones ${sufijo}`,
      correo: `e2e.dif.director.${sufijo}@speal.test`,
      cargo: "Director Administrativo y Financiero",
    },
    asistente: {
      nombre: `E2E Asistente Difusiones ${sufijo}`,
      correo: `e2e.dif.asistente.${sufijo}@speal.test`,
      cargo: CARGO_DESTINO,
    },
    operario: {
      nombre: `E2E Operario Difusiones ${sufijo}`,
      correo: `e2e.dif.operario.${sufijo}@speal.test`,
      cargo: "Operario de Planta",
    },
  };
  const ids = {};

  async function conPool(fn) {
    const pool = crearPool();
    try {
      return await fn(pool);
    } finally {
      await pool.end();
    }
  }

  test.beforeAll(async () => {
    await conPool(async (pool) => {
      const hash = await bcrypt.hash(PASSWORD, 10);
      for (const [clave, u] of Object.entries(usuarios)) {
        const [r] = await pool.query(
          `INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo)
           VALUES (?, ?, ?, 'tester', ?, 1)`,
          [u.nombre, u.correo, hash, u.cargo]
        );
        ids[clave] = r.insertId;
      }
    });
  });

  test.afterAll(async () => {
    await conPool(async (pool) => {
      const lista = Object.values(ids);
      if (!lista.length) return;
      const [difusiones] = await pool.query("SELECT id FROM difusiones WHERE created_by IN (?)", [
        lista,
      ]);
      const difusionIds = difusiones.length ? difusiones.map((d) => d.id) : [0];
      const [dest] = await pool.query(
        "SELECT id FROM difusion_destinatarios WHERE difusion_id IN (?)",
        [difusionIds]
      );
      await pool.query(
        `DELETE FROM auditoria WHERE usuario_id IN (?)
            OR (tabla = 'difusiones' AND registro_id IN (?))
            OR (tabla = 'difusion_destinatarios' AND registro_id IN (?))`,
        [lista, difusionIds, dest.length ? dest.map((d) => d.id) : [0]]
      );
      await pool.query("DELETE FROM difusion_destinatarios WHERE difusion_id IN (?)", [
        difusionIds,
      ]);
      await pool.query("DELETE FROM difusiones WHERE id IN (?)", [difusionIds]);
      await pool.query("DELETE FROM notificaciones WHERE usuario_id IN (?)", [lista]);
      await pool.query("DELETE FROM usuarios WHERE id IN (?)", [lista]);
    });
  });

  test("el Director envía a un cargo; la ventana solo se cierra con Entendido", async ({
    page,
    browser,
  }) => {
    test.setTimeout(60000);
    const titulo = `Simulacro de evacuación ${sufijo}`;

    // --- Enviar ---
    await iniciarSesionComo(page, usuarios.director, PASSWORD);
    await page.goto("/inicio#/usuarios");
    await page.locator("#subtabs a", { hasText: "Difusiones" }).click();
    await expect(page.getByRole("heading", { name: "Mensajes de difusión" })).toBeVisible();
    await page.getByRole("button", { name: "Nuevo mensaje" }).click();
    await page.locator("#difusion_titulo").fill(titulo);
    await page
      .locator("#difusion_mensaje")
      .fill("Mañana a las 10:00 hay simulacro.\nSalgan por la escalera norte.");
    await page.getByLabel("A algunos cargos").check();
    await expect(page.locator(".difusion-alcance")).toHaveText("Elige al menos un cargo.");
    await page.getByLabel(`${CARGO_DESTINO} (1)`).check();
    await expect(page.locator(".difusion-alcance")).toHaveText("Le llegará a 1 persona.");
    const confirmado = responderProximoDialogo(page, true);
    await page.getByRole("button", { name: "Enviar mensaje" }).click();
    await confirmado;
    await page.waitForURL(/#\/difusiones\/\d+$/);
    await expect(page.locator('[data-destino="constancia"]')).toHaveText("Entendido: 0 de 1");
    await expect(page.locator(".pill", { hasText: "Pendiente" })).toBeVisible();

    // --- Quien lo recibe lo ve al entrar ---
    const contexto = await browser.newContext();
    const otra = await contexto.newPage();
    await iniciarSesionComo(otra, usuarios.asistente, PASSWORD);
    const ventana = otra.locator("dialog.difusion-ventana");
    await expect(ventana).toBeVisible();
    await expect(ventana.getByRole("heading", { name: titulo })).toBeVisible();
    await expect(ventana).toContainText(`De: ${usuarios.director.nombre}`);
    await expect(ventana).toContainText("Salgan por la escalera norte.");
    // Esc no la cierra.
    await otra.keyboard.press("Escape");
    await otra.keyboard.press("Escape");
    await expect(ventana).toBeVisible();
    // Sin el permiso, no ve la pestaña Difusiones.
    await ventana.getByRole("button", { name: "Entendido" }).click();
    await expect(ventana).toHaveCount(0);
    await otra.goto("/inicio#/usuarios");
    await expect(otra.locator("#subtabs a", { hasText: "Difusiones" })).toHaveCount(0);
    // Al volver a entrar ya no sale.
    await otra.reload();
    await otra.locator("#topbar-nombre", { hasText: usuarios.asistente.nombre }).waitFor();
    await otra.waitForTimeout(1500);
    await expect(otra.locator("dialog.difusion-ventana")).toHaveCount(0);
    await contexto.close();

    // --- La constancia ---
    await page.reload();
    await expect(page.locator('[data-destino="constancia"]')).toHaveText("Entendido: 1 de 1");

    // --- Retirar ---
    await page.getByRole("button", { name: "Retirar mensaje" }).click();
    const retiro = page.getByRole("dialog", { name: "Retirar mensaje" });
    await retiro.getByRole("button", { name: "Retirar" }).click();
    await expect(retiro).toContainText("Escribe por qué se retira el mensaje.");
    await retiro.locator("#motivo_retiro").fill("Ya se hizo el simulacro.");
    await retiro.getByRole("button", { name: "Retirar" }).click();
    await expect(page.locator('[data-destino="difusion"]')).toContainText(
      "Ya se hizo el simulacro."
    );
    await expect(page.getByRole("button", { name: "Retirar mensaje" })).toHaveCount(0);
  });

  test.describe("en el celular del operario", () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test("da Entendido sin señal y sube al volver la señal", async ({ page, context }) => {
      test.setTimeout(60000);
      const titulo = `Uso de guantes ${sufijo}`;
      await conPool(async (pool) => {
        const [d] = await pool.query(
          `INSERT INTO difusiones (titulo, mensaje, destino, cargos, created_by)
           VALUES (?, 'Desde hoy, guantes en la línea de ensamble.', 'cargos', ?, ?)`,
          [titulo, JSON.stringify(["Operario de Planta"]), ids.director]
        );
        ids.difusionOperario = d.insertId;
        await pool.query(
          "INSERT INTO difusion_destinatarios (difusion_id, usuario_id) VALUES (?, ?)",
          [d.insertId, ids.operario]
        );
      });

      const errores = [];
      page.on("pageerror", (error) => errores.push(String(error)));
      await page.goto("/login");
      await page.fill("#correo", usuarios.operario.correo);
      await page.fill("#password", PASSWORD);
      await page.click("#boton-login");
      await page.waitForURL("**/operario**");
      const ventana = page.locator("dialog.difusion-ventana");
      await expect(ventana.getByRole("heading", { name: titulo })).toBeVisible();
      const estado = page.locator("#estado-sincronizacion");
      await expect(estado).toHaveAttribute("data-pendientes", "0");

      await context.setOffline(true);
      await ventana.getByRole("button", { name: "Entendido" }).click();
      await expect(ventana).toHaveCount(0);
      await expect(estado).toHaveAttribute("data-pendientes", "1");

      await context.setOffline(false);
      await expect(estado).toHaveAttribute("data-pendientes", "0", { timeout: 15000 });
      const fila = await conPool(async (pool) => {
        const [[f]] = await pool.query(
          "SELECT entendido_en FROM difusion_destinatarios WHERE difusion_id = ? AND usuario_id = ?",
          [ids.difusionOperario, ids.operario]
        );
        return f;
      });
      expect(fila.entendido_en).not.toBeNull();

      await page.reload();
      await expect(estado).toHaveAttribute("data-pendientes", "0");
      await page.waitForTimeout(1500);
      await expect(page.locator("dialog.difusion-ventana")).toHaveCount(0);
      expect(errores).toEqual([]);
    });
  });
});
