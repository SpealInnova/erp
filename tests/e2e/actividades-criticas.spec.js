const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, llenarDatosCliente } = require("./helpers");

// Fase 7a: una actividad crítica se finaliza con evidencia, pide la causa si va tarde, queda
// "Por aprobar" y la aprueba quien tiene el permiso (el principal es Gerente General).
async function proyectoEnPlaneacion(page) {
  const sufijo = Date.now().toString().slice(-8);
  const nombreCliente = `E2E Criticas Cliente ${sufijo}`;
  const nombreProyecto = `E2E Criticas Proyecto ${sufijo}`;

  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  await page.goto("/inicio#/clientes/nuevo");
  await page.fill("#nombre_razon_social", nombreCliente);
  await page.selectOption("#tipo_identificacion", "NIT");
  await page.fill("#numero_identificacion", `E2E-CRIT-${sufijo}`);
  await llenarDatosCliente(page);
  page.once("dialog", (dialog) => dialog.accept());
  await page.click('button:has-text("Crear cliente")');
  await page.waitForURL("**/inicio#/clientes");

  await page.goto("/inicio#/proyectos/nuevo");
  await page.selectOption("#cliente_id", { label: nombreCliente });
  await page.selectOption("#responsable_id", { label: USUARIO_PRINCIPAL.nombre });
  await page.fill("#nombre_proyecto", nombreProyecto);
  page.once("dialog", (dialog) => dialog.accept());
  await page.click('button:has-text("Crear proyecto")');
  await page.waitForURL("**/inicio#/proyectos");

  const fila = page.locator(".pcard", { hasText: nombreProyecto });
  await fila.getByRole("button", { name: /Ver proyecto/ }).click();
  await page.selectOption("#nueva_fase", "planeacion");
  await page.click('button:has-text("Actualizar fase")');
  const gantt = page.locator("details[open] .gantt").first();
  await expect(gantt).toBeVisible();
  const proyectoId = page.url().match(/#\/proyectos\/(\d+)/)[1];
  return { gantt, proyectoId };
}

async function encabezadosApi(page) {
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  return { Authorization: `Bearer ${token}` };
}

function fechaLocal(page, dias) {
  return page.evaluate((n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${mm}-${dd}`;
  }, dias);
}

test.describe("Actividades críticas", () => {
  test("se finaliza con evidencia y causa de retraso, queda por aprobar y se aprueba", async ({
    page,
  }) => {
    const { gantt, proyectoId } = await proyectoEnPlaneacion(page);
    const headers = await encabezadosApi(page);
    const leer = async () =>
      (
        await (await page.request.get(`/proyectos/${proyectoId}/actividades`, { headers })).json()
      ).actividades.find((a) => a.descripcion === "Validar información inicial del proyecto");
    const critica = await leer();
    expect(critica.es_critica).toBe(1);

    // Va tarde: sus fechas quedaron en el pasado.
    const r = await page.request.put(`/proyectos/${proyectoId}/actividades/${critica.id}`, {
      headers,
      data: { fecha_inicio: await fechaLocal(page, -10), fecha_fin: await fechaLocal(page, -5) },
    });
    expect(r.status()).toBe(200);
    await page.reload();
    const barra = page
      .locator("details[open] .gantt")
      .first()
      .locator(`.gantt-barra[data-actividad-id="${critica.id}"]`);

    // Sin evidencia no se finaliza.
    await barra.click();
    const popup = page.locator(".gantt-popup");
    await expect(popup).toContainText("Crítica");
    await popup.getByRole("button", { name: "✓ Finalizar" }).click();
    const causa = page.getByRole("dialog", { name: "Causa del retraso" });
    await expect(causa).toBeVisible();
    await causa.getByLabel("Causa del retraso").selectOption("proveedor");
    await causa.getByRole("button", { name: "Guardar y finalizar" }).click();
    await expect(page.locator(".alerta.error").last()).toContainText(
      "para finalizarla sube al menos una evidencia"
    );

    // Con evidencia queda por aprobar.
    const subida = await page.request.post("/archivos-adjuntos", {
      headers,
      multipart: {
        tabla: "proyecto_actividades",
        registro_id: String(critica.id),
        archivo: {
          name: "evidencia.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("%PDF-1.4"),
        },
      },
    });
    expect(subida.status()).toBe(201);
    await page.reload();
    await barra.click();
    await popup.getByRole("button", { name: "✓ Finalizar" }).click();
    await causa.getByLabel("Causa del retraso").selectOption("otra");
    await causa.getByRole("button", { name: "Guardar y finalizar" }).click();
    await expect(causa).toContainText("Con la causa Otra, escribe el detalle.");
    await causa.getByLabel(/Detalle/).fill("El proveedor del manómetro no despachó");
    await causa.getByRole("button", { name: "Guardar y finalizar" }).click();
    await expect(barra).toHaveClass(/gantt-barra--por-aprobar/);
    let guardada = await leer();
    expect(guardada.estado).toBe("por_aprobar");
    expect(guardada.causa_retraso).toBe("otra");

    // Aprobar (el Gerente General también puede aprobar lo suyo).
    await barra.click();
    await expect(popup).toContainText("Por aprobar");
    await expect(popup).toContainText("Causa del retraso");
    await popup.getByRole("button", { name: "✓ Aprobar" }).click();
    await expect(barra).toHaveClass(/gantt-barra--completada/);
    guardada = await leer();
    expect(guardada.estado).toBe("completada");
    expect(guardada.aprobada_por).not.toBeNull();
    await expect(gantt).toBeVisible();
  });
});
