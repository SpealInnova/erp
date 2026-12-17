const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, responderProximoDialogo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");

// Fase 7d (retroalimentación de Calidad): la cotización lleva el costo de cada ítem (margen y
// nivel de aprobación) y los requisitos del cliente; aceptada y ligada, la ficha del proyecto
// muestra la rentabilidad y los requisitos, el expediente carga los técnicos y el tablero
// gerencial suma la rentabilidad. El principal es Gerente General: decide cualquier nivel.
test("costo, margen y requisitos de la cotización llegan al proyecto, al expediente y al tablero", async ({
  page,
}) => {
  const errores = [];
  page.on("pageerror", (error) => errores.push(String(error)));
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const headers = { Authorization: `Bearer ${token}` };
  const pedir = async (metodo, ruta, data, esperado) => {
    const r = await page.request.fetch(ruta, { method: metodo, headers, data });
    expect(r.status(), `${ruta}: ${await r.text()}`).toBe(esperado);
    return r.status() === 204 ? null : r.json();
  };
  const { usuario } = await (await page.request.get("/auth/perfil", { headers })).json();
  const { cliente } = await pedir(
    "POST",
    "/clientes",
    {
      nombre_razon_social: `E2E Costos Cliente ${sufijo}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `E2E-7D-${sufijo}`,
      ...DATOS_CLIENTE,
    },
    201
  );
  const { cotizacion } = await pedir(
    "POST",
    "/cotizaciones",
    {
      cliente_id: cliente.id,
      asesor_comercial_id: usuario.id,
      fecha_validez: "2099-12-31",
      items: [
        {
          descripcion: "Planta PSA",
          cantidad: 1,
          valor_unitario: 20000000,
          costo_unitario: 12000000,
        },
        {
          descripcion: "Instalación",
          cantidad: 1,
          valor_unitario: 2000000,
          descuento_porcentaje: 5,
        },
      ],
      requisitos: [
        { tipo: "tecnico", descripcion: "Pureza mínima 93 %" },
        { tipo: "tecnico", descripcion: "Presión de salida 4 bar" },
        { tipo: "comercial", descripcion: "Pago a 30 días" },
      ],
    },
    201
  );

  // La cotización: sin el costo de un ítem no hay margen y no pasa a aprobación
  await page.goto(`/inicio#/cotizaciones/${cotizacion.id}`);
  const margen = page.locator('[data-destino="margen"]');
  await expect(margen).toContainText("Margen: falta el costo de 1 ítem");
  await expect(page.getByRole("region", { name: "Falta por completar" })).toContainText(
    "1 ítem sin costo"
  );
  await expect(page.locator('[data-destino="nivel_aprobacion"]')).toHaveText(
    "La aprobará Gerente Comercial o el Gerente General."
  );
  await page.getByLabel("Costo unitario").nth(1).fill("1000000");
  // venta 21.900.000 y costo 13.000.000
  await expect(margen).toContainText("Costo estimado: $13.000.000,00 · Margen: 40,64 %");
  await expect(margen).toContainText("Descuento máximo: 5 %");
  const requisitos = page.locator('[data-destino="requisitos_cliente"]');
  await expect(requisitos.getByLabel("Requisito", { exact: true })).toHaveCount(3);
  await requisitos.getByRole("button", { name: "Agregar requisito" }).click();
  await requisitos.getByLabel("Tipo de requisito").last().selectOption("contractual");
  await requisitos.getByLabel("Requisito", { exact: true }).last().fill("Póliza de cumplimiento");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByRole("region", { name: "Falta por completar" })).toBeHidden();
  await expect(requisitos.getByLabel("Requisito", { exact: true })).toHaveCount(4);

  // En aprobación la decide su nivel; el principal la envía
  for (const estado of ["revision", "aprobacion"]) {
    await pedir("PATCH", `/cotizaciones/${cotizacion.id}/estado`, { estado }, 200);
  }
  await page.reload();
  await expect(page.locator('[data-destino="nivel_aprobacion"]')).toHaveText(
    "La decide Gerente Comercial o el Gerente General."
  );
  await page.selectOption("#nuevo_estado", "enviada");
  await page.getByRole("button", { name: "Actualizar estado" }).click();
  await expect(page.locator('[data-destino="nivel_aprobacion"]')).toHaveCount(0);
  await pedir("PATCH", `/cotizaciones/${cotizacion.id}/estado`, { estado: "aceptada" }, 200);

  // El proyecto: requisitos del cliente y rentabilidad (sin costo real todavía)
  const { proyecto } = await pedir(
    "POST",
    "/proyectos",
    {
      cliente_id: cliente.id,
      responsable_id: usuario.id,
      nombre_proyecto: `E2E Costos Proyecto ${sufijo}`,
    },
    201
  );
  await pedir(
    "POST",
    `/proyectos/${proyecto.id}/cotizaciones`,
    { cotizacion_id: cotizacion.id },
    200
  );
  await page.goto(`/inicio#/proyectos/${proyecto.id}?pestana=datos`);
  const delCliente = page.locator('[data-destino="requisitos_cliente"]');
  await expect(delCliente.locator("tbody tr")).toHaveCount(4);
  await expect(delCliente).toContainText("Póliza de cumplimiento");
  await expect(delCliente).toContainText(cotizacion.numero_cotizacion);
  const rentabilidad = page.locator('[data-destino="rentabilidad"]');
  await expect(rentabilidad).toContainText("21.900.000");
  await expect(rentabilidad).toContainText("13.000.000");
  await expect(rentabilidad).toContainText("40,64 %");

  // El expediente del modelo carga los dos técnicos con un botón
  const { expediente } = await pedir(
    "POST",
    "/expedientes-diseno",
    {
      proyecto_id: proyecto.id,
      producto_nombre: "Planta PSA",
      modelo: `E2E-7D-${sufijo}`,
      responsable_diseno_id: usuario.id,
    },
    201
  );
  await page.goto(`/inicio#/expedientes-diseno/${expediente.id}`);
  await page
    .getByRole("navigation", { name: "Pasos del expediente" })
    .getByRole("button", { name: /Paso 2: Requisitos de entrada/ })
    .click();
  const porCargar = page.locator('[data-destino="requisitos_cotizacion"]');
  await expect(porCargar).toContainText("El cliente pidió 2 requisitos técnicos");
  await porCargar.getByRole("button", { name: "Cargar los de la cotización" }).click();
  await expect(porCargar).toBeHidden();
  const centro = page.locator(".exp-centro");
  await expect(centro).toContainText("Pureza mínima 93 %");
  await expect(centro).toContainText("Presión de salida 4 bar");

  // El tablero gerencial suma la rentabilidad por proyecto
  await page.goto("/inicio#/tablero");
  await expect(page.locator("#tb-rentabilidad")).toContainText(proyecto.codigo_pry);

  // Niveles de cotización en Comercial: el de $0 aplica siempre; otro con margen se agrega y
  // se quita (no queda configurado para las demás pruebas)
  await page.goto("/inicio#/comercial/niveles-aprobacion");
  await expect(
    page.getByRole("heading", { name: "Niveles de aprobación de cotizaciones" })
  ).toBeVisible();
  await expect(page.locator("tr", { hasText: "Gerente Comercial" })).toContainText(
    "Aplica siempre"
  );
  await page.fill("#monto_desde", "987654321");
  await page.fill("#margen_hasta", "-90");
  await page.selectOption("#cargo", "Gerente General");
  await page.getByRole("button", { name: "Agregar nivel" }).click();
  const alto = page.locator("tr", { hasText: "987.654.321" });
  await expect(alto).toContainText("-90 %");
  const quitado = responderProximoDialogo(page, true);
  await alto.getByRole("button", { name: /^Quitar el nivel desde/ }).click();
  await quitado;
  await expect(page.locator("tr", { hasText: "987.654.321" })).toHaveCount(0);
  expect(errores).toEqual([]);
});
