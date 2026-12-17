const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, responderProximoDialogo } = require("./helpers");

// Fase 7c (retroalimentación de Calidad): requisición de mantenimiento con su centro de costo,
// OC aprobada por su nivel e inspección al recibir: lo recibido de un ítem con inspección queda
// en cuarentena y Calidad acepta una parte y rechaza el resto (por devolver al proveedor). El
// principal es Gerente General: tiene todos los permisos y aprueba cualquier nivel.
test("mantenimiento con centro de costo, recepción en cuarentena y decisión de Calidad", async ({
  page,
}) => {
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const encabezados = { Authorization: `Bearer ${token}` };
  const llamar = async (metodo, ruta, data, esperado) => {
    const r = await page.request[metodo](ruta, { headers: encabezados, data });
    expect(r.status(), `${ruta}: ${await r.text()}`).toBe(esperado);
    return r.json();
  };
  const proveedorNombre = `E2E Calidad Proveedor ${sufijo}`;
  const { proveedor } = await llamar(
    "post",
    "/proveedores",
    {
      nit_cc: `E2E-7C-${sufijo}`,
      razon_social: proveedorNombre,
      tipo_persona: "juridica",
      origen: "nacional",
      clasificacion: "productos",
    },
    201
  );
  const codigo = `E2E-FIL-${sufijo}`;
  const { item } = await llamar(
    "post",
    "/inventario/items",
    { tipo: "material", codigo, descripcion: "Filtro E2E", unidad: "und" },
    201
  );

  // La ficha del ítem: "Requiere inspección al recibir"
  await page.goto(`/inicio#/almacen/items/${item.id}`);
  const inspeccion = page.locator('[data-destino="inspeccion"]');
  await inspeccion.getByLabel(/Requiere inspección al recibir/).check();
  await expect(inspeccion.getByText("Guardado.")).toBeVisible();

  // Requisición de mantenimiento: sin proyecto, con su centro de costo
  const numeroRequisicion = `E2E-7C-${sufijo}`;
  await page.goto("/inicio#/requisiciones/nuevo");
  await page.fill("#numero_requisicion", numeroRequisicion);
  await page.selectOption("#tipo", "mantenimiento");
  await expect(page.locator("#proyecto_id")).toBeHidden();
  const centro = page.locator("#centro_costo_id");
  await expect(centro).toBeVisible();
  const mto = await centro.locator("option", { hasText: /^MTO/ }).getAttribute("value");
  await centro.selectOption(mto);
  await page.selectOption("#procedencia", "nacional");
  const linea = page.locator(".tabla-items tbody tr").first();
  await linea.getByLabel("Ítem del inventario").fill(codigo);
  await expect(linea).toContainText("Filtro E2E");
  await linea.getByLabel("Cantidad").fill("4");
  const confirmado = responderProximoDialogo(page, true);
  await page.getByRole("button", { name: "Crear requisición" }).click();
  await confirmado;
  await page.waitForURL("**/inicio#/requisiciones");
  await expect(page.locator("tr", { hasText: numeroRequisicion })).toContainText(
    "Mantenimiento (MTO"
  );

  // OC por API; la aprobación muestra su nivel
  const { requisiciones } = await (
    await page.request.get(`/requisiciones?q=${numeroRequisicion}`, { headers: encabezados })
  ).json();
  const { requisicion } = await llamar(
    "get",
    `/requisiciones/${requisiciones[0].id}`,
    undefined,
    200
  );
  const { orden } = await llamar(
    "post",
    "/ordenes-compra",
    {
      requisicion_id: requisicion.id,
      proveedor_id: proveedor.id,
      items: [
        {
          requisicion_item_id: requisicion.items[0].id,
          cantidad: 4,
          precio_unitario: 1000,
          iva_pct: 19,
        },
      ],
    },
    201
  );
  await page.goto(`/inicio#/ordenes-compra/${orden.id}`);
  await expect(page.locator('[data-destino="nivel_aprobacion"]')).toContainText(
    "La aprueba Director Administrativo y Financiero (nivel desde $0,00 con IVA)"
  );
  await page.selectOption("#nuevo_estado", "aprobada_pte_pago");
  await page.getByRole("button", { name: "Actualizar estado" }).click();

  // Recepción: la línea con inspección queda en cuarentena
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  const dialogo = page.locator("dialog[open]");
  await expect(dialogo.getByText("Requiere inspección")).toBeVisible();
  await expect(dialogo.locator(".alerta")).toContainText("quedan en cuarentena");
  await dialogo.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.getByText(`${codigo}: 4 und (en cuarentena)`)).toBeVisible();

  // Calidad decide: acepta 3 y rechaza 1 (con motivo)
  await page.goto("/inicio#/almacen/cuarentena");
  const fila = page.locator("tr", { hasText: codigo });
  await expect(fila).toContainText("En cuarentena");
  await fila.getByRole("button", { name: `Decidir la cuarentena de ${codigo}` }).click();
  const decision = page.locator("dialog[open]");
  await decision.locator("#cua_aceptada").fill("3");
  await expect(decision.locator("#cua_rechazada")).toHaveValue("1");
  await decision.locator("#cua_motivo").fill("Empaque roto E2E");
  await decision.getByRole("button", { name: "Registrar decisión" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("tr", { hasText: codigo })).toHaveCount(0);

  // Lo rechazado: por devolver al proveedor
  await page.getByLabel("Qué mostrar").selectOption("rechazada");
  const rechazada = page.locator("tr", { hasText: codigo });
  await expect(rechazada).toContainText("Aceptada en parte");
  await expect(rechazada).toContainText("Empaque roto E2E");

  // Lo aceptado está en el almacén y la OC vuelve a tener 1 por recibir
  const { item: despues } = await llamar("get", `/inventario/items/${item.id}`, undefined, 200);
  expect(Number(despues.cantidad)).toBe(3);
  await page.goto("/inicio#/almacen/por-recibir");
  await expect(page.locator("tr", { hasText: orden.numero_oc })).toBeVisible();

  await page.screenshot({ path: "test-results/compras-calidad.png", fullPage: true });
});
