const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, responderProximoDialogo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");

// Compras conectadas (Fase 2b): requisición con un ítem del inventario y un
// servicio → OC con descuento, IVA y un flete → aprobación → recepción parcial
// (en la OC) y el resto (pestaña Por recibir) → entrega al proyecto (pestaña Por
// entregar) → costo real en la ficha. El principal es Gerente General: tiene
// todos los permisos.
test("requisición con código, OC con IVA, recepción, entrega y costo del proyecto", async ({
  page,
}) => {
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const encabezados = { Authorization: `Bearer ${token}` };
  const crear = async (ruta, data) => {
    const r = await page.request.post(ruta, { headers: encabezados, data });
    expect(r.status(), `${ruta}: ${await r.text()}`).toBe(201);
    return r.json();
  };
  const perfil = await (await page.request.get("/auth/perfil", { headers: encabezados })).json();
  const { cliente } = await crear("/clientes", {
    nombre_razon_social: `E2E Compras Cliente ${sufijo}`,
    tipo_identificacion: "NIT",
    numero_identificacion: `E2E-CC-${sufijo}`,
    ...DATOS_CLIENTE,
  });
  const { proyecto } = await crear("/proyectos", {
    cliente_id: cliente.id,
    responsable_id: perfil.usuario.id,
    nombre_proyecto: `E2E Compras Proyecto ${sufijo}`,
  });
  const proveedorNombre = `E2E Compras Proveedor ${sufijo}`;
  await crear("/proveedores", {
    nit_cc: `E2E-CC-${sufijo}`,
    razon_social: proveedorNombre,
    tipo_persona: "juridica",
    origen: "nacional",
    clasificacion: "productos",
  });
  const codigo = `E2E-VAL-${sufijo}`;
  await crear("/inventario/items", {
    tipo: "material",
    codigo,
    descripcion: "Válvula E2E",
    unidad: "und",
  });

  // Requisición: 10 válvulas del inventario y un servicio de instalación
  const numeroRequisicion = `E2E-CC-${sufijo}`;
  await page.goto("/inicio#/requisiciones/nuevo");
  await page.fill("#numero_requisicion", numeroRequisicion);
  await page.selectOption("#proyecto_id", String(proyecto.id));
  await page.selectOption("#procedencia", "nacional");
  const lineas = page.locator(".tabla-items tbody tr");
  await lineas.nth(0).getByLabel("Ítem del inventario").fill(codigo);
  await expect(lineas.nth(0)).toContainText("Válvula E2E");
  await lineas.nth(0).getByLabel("Cantidad").fill("10");
  await page.getByRole("button", { name: "Agregar ítem" }).click();
  await lineas.nth(1).getByLabel("Tipo de línea").selectOption("servicio");
  await lineas.nth(1).getByLabel("Descripción").fill("Instalación E2E");
  await lineas.nth(1).getByLabel("Cantidad").fill("1");
  await lineas.nth(1).getByLabel("Unidad").fill("servicio");
  let confirmado = responderProximoDialogo(page, true);
  await page.getByRole("button", { name: "Crear requisición" }).click();
  await confirmado;
  await page.waitForURL("**/inicio#/requisiciones");

  // OC: las líneas se llenan con lo que falta por comprar
  await page.goto("/inicio#/ordenes-compra/nuevo");
  await page.selectOption("#requisicion_id", {
    label: `${numeroRequisicion} · ${proyecto.codigo_pry}`,
  });
  await page.selectOption("#proveedor_id", { label: proveedorNombre });
  const lineasOC = page.locator(".tabla-items tbody tr");
  await expect(lineasOC).toHaveCount(2);
  await expect(lineasOC.nth(0).getByLabel("Cantidad")).toHaveValue("10");
  await lineasOC.nth(0).getByLabel("Precio unitario").fill("100000");
  await lineasOC.nth(0).getByLabel("Descuento %").fill("10");
  await lineasOC.nth(1).getByLabel("Precio unitario").fill("50000");
  await page.getByRole("button", { name: "Agregar cargo adicional" }).click();
  await lineasOC.nth(2).getByLabel("Descripción del cargo adicional").fill("Flete E2E");
  await lineasOC.nth(2).getByLabel("Precio unitario").fill("20000");
  await lineasOC.nth(2).getByLabel("IVA %").selectOption("0");
  // 900.000 + 50.000 + 20.000 antes de IVA; IVA 171.000 + 9.500
  await expect(
    page.getByText(/Subtotal \$970\.000,00 · IVA \$180\.500,00 · Total \$1\.150\.500,00/)
  ).toBeVisible();
  confirmado = responderProximoDialogo(page, true);
  await page.getByRole("button", { name: "Crear orden de compra" }).click();
  await confirmado;
  await page.waitForURL("**/inicio#/ordenes-compra");

  // Aprobación y recepción parcial desde la OC
  const filaOC = page.locator("tr", { hasText: proveedorNombre });
  const numeroOC = (await filaOC.locator("td").first().textContent()).trim();
  await filaOC.getByRole("button", { name: `Ver orden de compra ${numeroOC}` }).click();
  await page.selectOption("#nuevo_estado", "aprobada_pte_pago");
  await page.getByRole("button", { name: "Actualizar estado" }).click();
  await page.getByRole("button", { name: "Registrar recepción" }).click();
  let dialogo = page.locator("dialog[open]");
  await expect(dialogo.getByLabel(`Cantidad recibida de ${codigo}`)).toHaveValue("10");
  await dialogo.getByLabel(`Cantidad recibida de ${codigo}`).fill("4");
  await dialogo.locator("#rec_documento").fill("REM-E2E-1");
  await dialogo.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.getByText("Recibida en parte")).toBeVisible();
  await expect(page.getByText(`${codigo}: 4 und`)).toBeVisible();

  // El resto desde Almacén → Por recibir
  await page.goto("/inicio#/almacen/por-recibir");
  const porRecibir = page.locator("tr", { hasText: numeroOC });
  await porRecibir.getByRole("button", { name: `Registrar recepción de ${numeroOC}` }).click();
  dialogo = page.locator("dialog[open]");
  await expect(dialogo.getByLabel(`Cantidad recibida de ${codigo}`)).toHaveValue("6");
  await dialogo.getByRole("button", { name: "Registrar recepción" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("tr", { hasText: numeroOC })).toHaveCount(0);

  // Entrega al proyecto desde Almacén → Por entregar
  await page.goto("/inicio#/almacen/por-entregar");
  const porEntregar = page.locator("tr", { hasText: numeroRequisicion });
  await porEntregar
    .getByRole("button", { name: `Entregar la requisición ${numeroRequisicion}` })
    .click();
  dialogo = page.locator("dialog[open]");
  await expect(dialogo.getByLabel(`Cantidad a entregar de ${codigo}`)).toHaveValue("10");
  await dialogo.getByRole("button", { name: "Registrar entrega" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("tr", { hasText: numeroRequisicion })).toHaveCount(0);

  // La requisición muestra lo comprado, recibido y entregado de cada línea
  const requisiciones = await (
    await page.request.get(`/requisiciones?q=${numeroRequisicion}`, { headers: encabezados })
  ).json();
  await page.goto(`/inicio#/requisiciones/${requisiciones.requisiciones[0].id}`);
  const lineaValvula = page.locator(".tabla-items tbody tr", { hasText: codigo });
  await expect(lineaValvula.locator("td")).toHaveText([
    codigo,
    "Válvula E2E",
    "Inventario",
    "10",
    "und",
    "10",
    "10",
    "10",
  ]);

  // Costo del proyecto antes de IVA: consumido 10 × 90.000 + directas (servicio y flete)
  await page.goto(`/inicio#/proyectos/${proyecto.id}`);
  await page.getByRole("tab", { name: "Datos y versiones" }).click();
  const presupuesto = page
    .locator(".tarjeta-ancha", { has: page.getByRole("heading", { name: "Presupuesto" }) })
    .last();
  await expect(presupuesto).toContainText("Comprometido (OC aprobadas)$970.000,00");
  await expect(presupuesto).toContainText("Consumido de almacén$900.000,00");
  await expect(presupuesto).toContainText("Compras directas$70.000,00");
  await expect(presupuesto).toContainText("Costo real$970.000,00");

  await page.screenshot({ path: "test-results/compras-conectadas.png", fullPage: true });
});
