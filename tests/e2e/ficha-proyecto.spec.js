const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, llenarDatosCliente } = require("./helpers");

// Proyecto nuevo en Planeación (sus actividades vienen de la plantilla).
async function proyectoEnPlaneacion(page) {
  const sufijo = Date.now().toString().slice(-8);
  const nombreCliente = `E2E Ficha Cliente ${sufijo}`;
  const nombreProyecto = `E2E Ficha Proyecto ${sufijo}`;
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  await page.goto("/inicio#/clientes/nuevo");
  await page.fill("#nombre_razon_social", nombreCliente);
  await page.selectOption("#tipo_identificacion", "NIT");
  await page.fill("#numero_identificacion", `E2E-FICHA-${sufijo}`);
  await llenarDatosCliente(page);
  page.once("dialog", (d) => d.accept());
  await page.click('button:has-text("Crear cliente")');
  await page.waitForURL("**/inicio#/clientes");
  await page.goto("/inicio#/proyectos/nuevo");
  await page.selectOption("#cliente_id", { label: nombreCliente });
  await page.selectOption("#responsable_id", { label: USUARIO_PRINCIPAL.nombre });
  await page.fill("#nombre_proyecto", nombreProyecto);
  page.once("dialog", (d) => d.accept());
  await page.click('button:has-text("Crear proyecto")');
  await page.waitForURL("**/inicio#/proyectos");
  return { nombreProyecto };
}

test("tarjetas, estados y prioridad desde el Gantt, siguiente paso, etapas y línea de tiempo", async ({
  page,
}) => {
  const { nombreProyecto } = await proyectoEnPlaneacion(page);

  // Lista: semáforo, fase y panel desplegable
  const tarjeta = page.locator(".pcard", { hasText: nombreProyecto });
  await expect(tarjeta).toBeVisible();
  await expect(tarjeta).toContainText("Prospecto");
  await expect(page.getByRole("group", { name: "Filtrar por plazo" })).toBeVisible();
  const codigo = (await tarjeta.locator(".pcard-cod").textContent()).trim();
  await tarjeta.getByRole("button", { name: `Ver detalle de ${codigo}` }).click();
  await expect(tarjeta.locator(".pcard-det")).toContainText("Actividades pendientes");

  // A Planeación: se crean las actividades
  await tarjeta.getByRole("button", { name: `Ver proyecto ${codigo}` }).click();
  await page.selectOption("#nueva_fase", "planeacion");
  await page.click('button:has-text("Actualizar fase")');
  const gantt = page.locator("details[open] .gantt");
  await expect(gantt).toBeVisible();
  const proyectoId = page.url().match(/#\/proyectos\/(\d+)/)[1];

  // Siguiente paso: la primera actividad de la fase
  const siguiente = page.getByRole("region", { name: "Siguiente paso" });
  await expect(siguiente).toContainText("Siguiente paso: Avanzar:");
  await expect(siguiente).toContainText("Planeación");

  // Las 3 de creación del proyecto se marcan solas: se trabaja con las pendientes.
  const pendientes = gantt.locator(".gantt-barra:not(.gantt-barra--completada)");
  await expect(gantt.locator(".gantt-barra--completada")).toHaveCount(3);

  // Iniciar y luego finalizar desde el resumen de la barra
  const primera = pendientes.first();
  const id = await primera.getAttribute("data-actividad-id");
  const barra = () => gantt.locator(`.gantt-barra[data-actividad-id="${id}"]`);
  await primera.click();
  await page.locator(".gantt-popup").getByRole("button", { name: "▶ Iniciar" }).click();
  await expect(barra()).toHaveClass(/gantt-barra--en-curso/);
  await expect(siguiente).toContainText("Siguiente paso: Terminar:");
  await barra().click();
  await expect(page.locator(".gantt-popup")).toContainText("En curso");
  await page.locator(".gantt-popup").getByRole("button", { name: "✓ Finalizar" }).click();
  await expect(barra()).toHaveClass(/gantt-barra--completada/);

  // Prioridad Urgente desde el engranaje de otra actividad
  const otra = pendientes.first();
  const idOtra = await otra.getAttribute("data-actividad-id");
  await otra.click();
  await page.getByRole("button", { name: "Gestionar actividad" }).click();
  const dialogo = page.locator("dialog[open]");
  await dialogo.getByLabel("Prioridad").selectOption("urgente");
  await dialogo.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(gantt.locator(`.gantt-barra[data-actividad-id="${idOtra}"]`)).toHaveClass(
    /gantt-barra--prioridad-urgente/
  );

  // Resumen por etapa: Planeación en curso con su urgente y su avance
  await page.getByRole("tab", { name: "Resumen por etapa" }).click();
  const etapa = page.locator(".etapa-tarjeta", { hasText: "Planeación" });
  await expect(etapa).toHaveAttribute("aria-pressed", "true");
  await expect(etapa).toContainText("1 urgente");
  await expect(page.locator(".etapa-detalle")).toContainText("Avisos de la etapa");
  await expect(page.locator(".etapa-detalle")).toContainText("Urgente");

  // Línea de tiempo agrupada por fase, con los pasos de la actividad
  await page.getByRole("tab", { name: "Línea de tiempo" }).click();
  const linea = page.getByRole("tabpanel", { name: "Línea de tiempo" });
  await expect(linea.locator(".vtl-fase-nom")).toHaveText(["Prospecto", "Planeación"]);
  await expect(linea).toContainText("Proyecto creado");
  await expect(linea).toContainText("Actividad iniciada");
  await expect(linea).toContainText("Actividad finalizada");
  await expect(linea).toContainText("Prioridad Urgente");
  await linea.getByRole("button", { name: "Fases" }).click();
  await expect(linea.locator(".vtl-ev:visible")).toHaveCount(2); // creación y cambio de fase

  // Un documento nuevo abre ya enlazado al proyecto
  await page.goto(`/inicio#/requisiciones/nuevo?proyecto=${proyectoId}`);
  await expect(page.locator("#proyecto_id")).toHaveValue(proyectoId);

  await page.screenshot({ path: "test-results/ficha-proyecto.png", fullPage: true });
});

// Cada fase exige su documento (src/dominio/requisitosDeFase.js) y devolver exige motivo.
test("pasar a Diseño exige la cotización aceptada; devolver exige motivo", async ({ page }) => {
  const { nombreProyecto } = await proyectoEnPlaneacion(page);
  const tarjeta = page.locator(".pcard", { hasText: nombreProyecto });
  const codigo = (await tarjeta.locator(".pcard-cod").textContent()).trim();
  await tarjeta.getByRole("button", { name: `Ver proyecto ${codigo}` }).click();
  const bloque = page.locator(".ficha-fase");
  const actualizar = bloque.getByRole("button", { name: "Actualizar fase" });

  // Planeación no exige documento
  await page.selectOption("#nueva_fase", "planeacion");
  await actualizar.click();
  await expect(page.locator("details[open] .gantt")).toBeVisible();

  // Diseño sin cotización aceptada: lo avisa antes y el servidor no lo deja
  await expect(page.locator('#nueva_fase option[value="diseno"]')).toHaveText(
    "Diseño (falta su documento)"
  );
  const faltan = bloque.locator('[aria-label="Falta por completar"]');
  await expect(faltan).toContainText("Para pasar a Diseño");
  await expect(faltan.locator("a.btn-mini")).toHaveAttribute("href", /#\/proyectos\/\d+/);
  await page.selectOption("#nueva_fase", "diseno");
  await actualizar.click();
  await expect(bloque.locator(".alerta")).toContainText(`No se puede pasar ${codigo} a Diseño`);

  // Devolver a Prospecto: sin motivo no se deja; con motivo sí, y queda en la línea de tiempo
  const motivo = "El cliente pidió replantear el alcance";
  await page.selectOption("#nueva_fase", "prospecto");
  await actualizar.click();
  await expect(bloque.locator(".alerta")).toContainText("escribe el motivo");
  await page.fill("#observacion_fase", motivo);
  await actualizar.click();
  // Solo en la ficha ya repintada "prospecto" es la fase actual (antes era "Devolver a…");
  // sin esperarlo, el clic de abajo puede caer en la ficha vieja.
  await expect(page.locator('#nueva_fase option[value="prospecto"]')).toHaveText("Prospecto");
  await expect(page.locator("#observacion_fase")).toHaveValue("");
  await page.getByRole("tab", { name: "Línea de tiempo" }).click();
  await expect(page.getByRole("tabpanel", { name: "Línea de tiempo" })).toContainText(motivo);
});
