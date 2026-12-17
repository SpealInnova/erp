const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, llenarDatosCliente, responderProximoDialogo } = require("./helpers");

// Almacén (Fase 2a): crear ítems con stock inicial, sacar al proyecto (y verlo en su
// costo), la marca "Solicitar" con su requisición de reposición, y prestar y devolver
// una herramienta. El principal es Gerente General: tiene todos los permisos.

async function proyectoActivo(page, sufijo) {
  const nombreCliente = `E2E Almacén Cliente ${sufijo}`;
  const nombreProyecto = `E2E Almacén Proyecto ${sufijo}`;
  await page.goto("/inicio#/clientes/nuevo");
  await page.fill("#nombre_razon_social", nombreCliente);
  await page.selectOption("#tipo_identificacion", "NIT");
  await page.fill("#numero_identificacion", `E2E-ALM-${sufijo}`);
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
  return nombreProyecto;
}

async function crearItem(page, { tipo, codigo, descripcion, unidad, minimo, cantidad, costo }) {
  await page.goto("/inicio#/almacen");
  await page.getByRole("button", { name: "Nuevo ítem" }).click();
  await page.waitForURL("**/inicio#/almacen/items/nuevo");
  await page.selectOption("#tipo", tipo);
  await page.fill("#codigo", codigo);
  await page.fill("#descripcion", descripcion);
  await page.fill("#unidad", unidad);
  await page.selectOption("#area", "ALMACEN 1 PISO");
  await page.selectOption("#bloque", "BLOQUE B2");
  if (minimo !== undefined) await page.fill("#stock_minimo", String(minimo));
  await page.fill("#cantidad_inicial", String(cantidad));
  if (costo !== undefined) await page.fill("#costo_inicial", String(costo));
  const confirmado = responderProximoDialogo(page, true);
  await page.getByRole("button", { name: "Crear ítem" }).click();
  await confirmado;
  await page.waitForURL(/#\/almacen\/items\/\d+$/);
  await expect(page.locator("h1, h2").first()).toContainText(codigo);
}

test("ítem con stock, salida al proyecto, Solicitar y reposición; préstamo y devolución", async ({
  page,
}) => {
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const nombreProyecto = await proyectoActivo(page, sufijo);

  // Material: 6 m a $1.000 con mínimo 5
  const cable = `E2E-CAB-${sufijo}`;
  await crearItem(page, {
    tipo: "material",
    codigo: cable,
    descripcion: "Cable E2E",
    unidad: "m",
    minimo: 5,
    cantidad: 6,
    costo: 1000,
  });
  const kardex = page.locator(".tabla-kardex");
  await expect(kardex).toContainText("Entrada inicial");

  // Salida de 2 m al proyecto: queda en 4, por debajo del mínimo
  await page.selectOption("#mov_tipo", "salida");
  await page.fill("#mov_cantidad", "2");
  const opcion = page.locator("#mov_proyecto option", { hasText: nombreProyecto });
  const proyectoId = await opcion.getAttribute("value");
  await page.selectOption("#mov_proyecto", proyectoId);
  await page.getByRole("button", { name: "Registrar movimiento" }).click();
  await expect(kardex.locator("tbody tr").first()).toContainText("Salida");
  await expect(kardex.locator("tbody tr").first()).toContainText("-2");
  const aviso = page.locator(".alerta", { hasText: "Solicitar material" });
  await expect(aviso).toContainText("hay 4 m y el mínimo es 5");

  // Lista: la marca y el filtro "Por solicitar"
  await page.goto("/inicio#/almacen");
  await page.getByRole("button", { name: "Por solicitar" }).click();
  const fila = page.locator(".pcard", { hasText: cable });
  await expect(fila).toContainText("Solicitar material");
  await expect(fila).toContainText("4 m");

  // Requisición de reposición ya llena desde el ítem
  await fila.getByRole("button", { name: `Abrir ${cable}` }).click();
  await page.getByRole("link", { name: "Crear requisición de reposición" }).click();
  // Fase 7c: tipo "Reposición de almacén" con el centro de costo del almacén.
  await expect(page.locator("#tipo")).toHaveValue("reposicion");
  await expect(page.locator("#proyecto_id")).toBeHidden();
  await expect(page.locator("#centro_costo_id option:checked")).toHaveText(/^ALM/);
  // La línea queda ligada al ítem (Fase 2b): su código, descripción y unidad.
  await expect(page.getByLabel("Ítem del inventario").first()).toHaveValue(cable);
  await expect(page.locator(".tabla-items tbody tr").first()).toContainText("Cable E2E");
  await expect(page.getByLabel("Cantidad").first()).toHaveValue("6");

  // El costo llega al proyecto: 2 m × $1.000
  await page.goto(`/inicio#/proyectos/${proyectoId}`);
  await page.getByRole("tab", { name: "Datos y versiones" }).click();
  await expect(page.getByText("Consumido de almacén", { exact: true })).toBeVisible();
  // Consumido de almacén y costo real (Fase 2b: costo real = consumido + compras directas)
  await expect(page.getByText("$2.000,00")).toHaveCount(2);

  // Movimientos del proyecto
  await page.getByRole("link", { name: "Ver movimientos" }).click();
  await expect(page.locator(".tabla-kardex tbody tr")).toHaveCount(1);
  await expect(page.locator(".tabla-kardex")).toContainText(cable);

  // Herramienta: préstamo y devolución
  const taladro = `E2E-TAL-${sufijo}`;
  await crearItem(page, {
    tipo: "herramienta",
    codigo: taladro,
    descripcion: "Taladro E2E",
    unidad: "und",
    cantidad: 1,
  });
  await page.selectOption("#mov_tipo", "prestamo");
  await page.fill("#mov_cantidad", "1");
  await page.fill("#mov_otra", "Contratista E2E");
  await page.getByRole("button", { name: "Registrar movimiento" }).click();
  await expect(kardex.locator("tbody tr").first()).toContainText("Préstamo");

  await page.goto("/inicio#/almacen/prestamos");
  const prestamo = page.locator("tr", { hasText: taladro });
  await expect(prestamo).toContainText("Contratista E2E");
  await prestamo.getByRole("button", { name: /Registrar devolución/ }).click();
  const dialogo = page.locator("dialog[open]");
  await expect(dialogo.locator("#dev_cantidad")).toHaveValue("1");
  await dialogo.getByRole("button", { name: "Registrar devolución" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("tr", { hasText: taladro })).toHaveCount(0);

  await page.screenshot({ path: "test-results/almacen.png", fullPage: true });
});
