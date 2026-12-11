const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, responderProximoDialogo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");
const { impactoCompleto } = require("../helpers/impacto");
const { crearPool } = require("../../src/config/db");

// Lista de materiales (Fase 2c): BOM con un ítem del inventario y un material
// nuevo → expediente liberado (API) → requisición desde la BOM con un extra
// fuera de ella (con motivo) → el detalle muestra el origen de cada línea y la
// BOM lo pedido y lo que falta → con un cambio de diseño aprobado se agrega una
// línea. El principal es Gerente General: tiene todos los permisos.
test("BOM del expediente, requisición desde la BOM y cambio de diseño", async ({ page }) => {
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const encabezados = { Authorization: `Bearer ${token}` };
  const pedir = async (metodo, ruta, data, esperado) => {
    const r = await page.request.fetch(ruta, { method: metodo, headers: encabezados, data });
    expect(r.status(), `${ruta}: ${await r.text()}`).toBe(esperado);
    return r.json();
  };
  const perfil = await (await page.request.get("/auth/perfil", { headers: encabezados })).json();
  const { cliente } = await pedir(
    "POST",
    "/clientes",
    {
      nombre_razon_social: `E2E BOM Cliente ${sufijo}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `E2E-BOM-${sufijo}`,
      ...DATOS_CLIENTE,
    },
    201
  );
  const { proyecto } = await pedir(
    "POST",
    "/proyectos",
    {
      cliente_id: cliente.id,
      responsable_id: perfil.usuario.id,
      nombre_proyecto: `E2E BOM Proyecto ${sufijo}`,
    },
    201
  );
  const codigo = `E2E-TAM-${sufijo}`;
  await pedir(
    "POST",
    "/inventario/items",
    { tipo: "material", codigo, descripcion: "Tamiz E2E", unidad: "kg" },
    201
  );
  const { expediente } = await pedir(
    "POST",
    "/expedientes-diseno",
    {
      proyecto_id: proyecto.id,
      producto_nombre: "Planta E2E",
      modelo: `E2E-BOM-${sufijo}`,
      responsable_diseno_id: perfil.usuario.id,
    },
    201
  );

  // La BOM se arma en el paso Salidas del expediente
  const abrirBom = async () => {
    await page.goto(`/inicio#/expedientes-diseno/${expediente.id}`);
    await page.locator(".exp-paso", { hasText: "Salidas" }).first().locator("button").click();
    return page.locator(".seccion-bom");
  };
  let bom = await abrirBom();
  await bom.getByLabel("Ítem del inventario").fill(codigo);
  await expect(bom.locator("div.muted", { hasText: "Tamiz E2E (kg)" })).toBeVisible();
  await bom.getByLabel("Cantidad por equipo").fill("200");
  await bom.getByLabel("Observaciones (posición en el plano)").fill("Columnas A y B");
  await bom.getByRole("button", { name: "Agregar a la BOM" }).click();
  await expect(bom.getByText("Material agregado.")).toBeVisible();
  await bom.getByLabel("Tipo de material").selectOption("nuevo");
  await bom.getByLabel("Descripción del material").fill("Manómetro E2E");
  await bom.getByLabel("Unidad").fill("und");
  await bom.getByLabel("Cantidad por equipo").fill("2");
  await bom.getByRole("button", { name: "Agregar a la BOM" }).click();
  await expect(bom.locator("tbody tr")).toHaveCount(2);
  await expect(bom.getByText("2 líneas · 2 por pedir")).toBeVisible();
  await expect(bom.locator("tbody tr", { hasText: "Manómetro E2E" })).toContainText(
    "Material nuevo, sin código"
  );

  // Liberado, la BOM no cambia sin un cambio de diseño aprobado
  await pedir(
    "PATCH",
    `/expedientes-diseno/${expediente.id}/estado`,
    { estado: "aprobado_con_restricciones", restricciones_liberacion: "Restricción de prueba" },
    200
  );
  bom = await abrirBom();
  await expect(bom.getByText(/registra y aprueba un cambio de diseño/)).toBeVisible();
  await expect(bom.getByRole("button", { name: /^Editar / })).toHaveCount(0);

  // Requisición desde la BOM: 150 de 200 kg, el manómetro y un extra con motivo
  // Una por cada proyecto que usa el modelo y aún tiene algo por pedir (Fase 3a).
  await bom.getByRole("link", { name: `Crear requisición para ${proyecto.codigo_pry}` }).click();
  const lineas = page.locator(".tabla-items tbody tr");
  await expect(lineas).toHaveCount(2);
  await expect(page.locator("#proyecto_id")).toHaveValue(String(proyecto.id));
  const numeroRequisicion = `E2E-BOM-${sufijo}`;
  await page.fill("#numero_requisicion", numeroRequisicion);
  await page.selectOption("#procedencia", "nacional");
  await expect(lineas.nth(0)).toContainText("hasta 200 kg");
  await lineas.nth(0).getByLabel(`Cantidad de ${codigo}`).fill("150");
  await page.getByRole("button", { name: "Agregar ítem" }).click();
  const extra = lineas.nth(2);
  await extra.getByLabel("Tipo de línea").selectOption("nuevo");
  await extra.getByLabel("Descripción").fill("Cinta E2E");
  await extra.getByLabel("Cantidad").fill("5");
  await extra.getByLabel("Unidad").fill("und");
  // Sin motivo no se envía
  await page.getByRole("button", { name: "Crear requisición" }).click();
  await expect(page.getByText(/Escribe el motivo \(fuera de la BOM\)/)).toBeVisible();
  await extra.getByLabel("Motivo fuera de la BOM").fill("Consumible de montaje");
  const confirmado = responderProximoDialogo(page, true);
  await page.getByRole("button", { name: "Crear requisición" }).click();
  await confirmado;
  await page.waitForURL("**/inicio#/requisiciones");

  // Al abrirla (sigue editable) cada línea muestra de dónde sale
  const { requisiciones } = await pedir(
    "GET",
    `/requisiciones?q=${numeroRequisicion}`,
    undefined,
    200
  );
  await page.goto(`/inicio#/requisiciones/${requisiciones[0].id}`);
  const filaBom = page.locator(".tabla-items tbody tr", { hasText: codigo });
  await expect(filaBom).toContainText("De la BOM");
  // Al editar, el tope es lo que falta sin contar esta requisición
  await expect(filaBom).toContainText(`${expediente.codigo_expediente} · hasta 200 kg`);
  await expect(filaBom.getByLabel(`Cantidad de ${codigo}`)).toHaveValue("150");
  const filaExtra = page.locator(".tabla-items tbody tr").nth(2);
  await expect(filaExtra.getByLabel("Descripción")).toHaveValue("Cinta E2E");
  await expect(filaExtra.getByLabel("Motivo fuera de la BOM")).toHaveValue("Consumible de montaje");

  // La BOM muestra lo pedido y lo que falta; con un cambio aprobado se agrega una línea. Aprobar
  // el cambio exige su evaluación de impacto (Fase 6c).
  const rutaCambios = `/expedientes-diseno/${expediente.id}/cambios-diseno`;
  const { cambio } = await pedir("POST", rutaCambios, { descripcion: "Agregar sensor E2E" }, 201);
  await pedir("PUT", `${rutaCambios}/${cambio.id}/impacto`, impactoCompleto(), 200);
  await pedir("PUT", `${rutaCambios}/${cambio.id}`, { estado: "aprobado" }, 200);
  bom = await abrirBom();
  const filaTamiz = bom.locator("tbody tr", { hasText: codigo });
  await expect(filaTamiz.locator("td").nth(2)).toHaveText(/^150/);
  await expect(filaTamiz.locator("td").nth(2)).toContainText(
    `${proyecto.codigo_pry}: 150 de 200 (1 equipo)`
  );
  await expect(filaTamiz.locator("td").nth(3)).toHaveText(/50/);
  await expect(bom.getByText("2 líneas · 1 por pedir")).toBeVisible();
  await expect(bom.getByLabel("Cambio de diseño aprobado")).not.toHaveValue("");
  await bom.getByLabel("Tipo de material").selectOption("nuevo");
  await bom.getByLabel("Descripción del material").fill("Sensor E2E");
  await bom.getByLabel("Unidad").fill("und");
  await bom.getByLabel("Cantidad por equipo").fill("1");
  await bom.getByRole("button", { name: "Agregar a la BOM" }).click();
  await expect(bom.locator("tbody tr", { hasText: "Sensor E2E" })).toContainText(
    "Cambio de diseño N.º 1"
  );
  // Lo ya pedido no se quita
  const quitarConfirmado = responderProximoDialogo(page, true);
  await bom.getByRole("button", { name: `Quitar ${codigo} Tamiz E2E` }).click();
  await quitarConfirmado;
  await expect(bom.getByText(/ya se pidieron 150 kg en requisiciones/)).toBeVisible();
});

// Datos de antes de la 2b: una requisición cuyo proyecto quedó eliminado (hoy no
// se puede eliminar un proyecto con documentos). Se abre sin consultar su BOM (404).
test("requisición de un proyecto eliminado se abre sin pedir su BOM", async ({ page }) => {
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
    nombre_razon_social: `E2E BOM Eliminado ${sufijo}`,
    tipo_identificacion: "NIT",
    numero_identificacion: `E2E-BOMX-${sufijo}`,
    ...DATOS_CLIENTE,
  });
  const { proyecto } = await crear("/proyectos", {
    cliente_id: cliente.id,
    responsable_id: perfil.usuario.id,
    nombre_proyecto: `E2E BOM Eliminado ${sufijo}`,
  });
  const { requisicion } = await crear("/requisiciones", {
    numero_requisicion: `E2E-BOMX-${sufijo}`,
    proyecto_id: proyecto.id,
    procedencia: "nacional",
    items: [{ descripcion: "Material E2E", cantidad: 1, unidad: "und" }],
  });
  const pool = crearPool();
  try {
    await pool.query("UPDATE proyectos SET deleted_at = NOW() WHERE id = ?", [proyecto.id]);
  } finally {
    await pool.end();
  }

  const fallas = [];
  page.on("response", (r) => {
    if (r.status() >= 400) fallas.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  await page.goto(`/inicio#/requisiciones/${requisicion.id}`);
  await expect(
    page.getByRole("heading", { name: `Requisición ${requisicion.numero_requisicion}` })
  ).toBeVisible();
  await expect(page.locator(".tabla-items tbody tr")).toHaveCount(1);
  expect(fallas).toEqual([]);
});
