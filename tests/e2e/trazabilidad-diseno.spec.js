const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");
const { impactoCompleto } = require("../helpers/impacto");

// Fase 3b: restricciones al liberar, "Confirmar recibido" de una transferencia y la versión del
// diseño que sube al aprobar un cambio, con lo que quedó en la versión anterior.
test("liberar con restricciones, confirmar recibido y aprobar un cambio que sube la versión", async ({
  page,
}) => {
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const headers = { Authorization: `Bearer ${token}` };
  const pedir = async (metodo, ruta, data, esperado) => {
    const r = await page.request.fetch(ruta, { method: metodo, headers, data });
    expect(r.status()).toBe(esperado);
    return r.json();
  };
  const { usuario } = await (await page.request.get("/auth/perfil", { headers })).json();
  const { cliente } = await pedir(
    "POST",
    "/clientes",
    {
      nombre_razon_social: `E2E Trazabilidad Cliente ${sufijo}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `E2E-TRZ-${sufijo}`,
      ...DATOS_CLIENTE,
    },
    201
  );
  const { proyecto } = await pedir(
    "POST",
    "/proyectos",
    {
      cliente_id: cliente.id,
      responsable_id: usuario.id,
      nombre_proyecto: `E2E Trazabilidad Proyecto ${sufijo}`,
    },
    201
  );
  const modelo = `E2E-TRZ-${sufijo}`;
  const { expediente } = await pedir(
    "POST",
    "/expedientes-diseno",
    {
      proyecto_id: proyecto.id,
      producto_nombre: "Planta E2E trazabilidad",
      modelo,
      responsable_diseno_id: usuario.id,
    },
    201
  );
  const base = `/expedientes-diseno/${expediente.id}`;
  const { transferencia } = await pedir(
    "POST",
    `${base}/transferencias`,
    {
      elemento_transferido: "Planos rev A",
      area: "produccion",
      metodo: "entrega_controlada",
      responsable_id: usuario.id,
    },
    201
  );
  const { cambio } = await pedir(
    "POST",
    `${base}/cambios-diseno`,
    { descripcion: "Válvula de mayor caudal", motivo: "Pedido del cliente" },
    201
  );
  // Aprobarlo exige la evaluación de impacto (Fase 6c; su pantalla, en impacto-cambio.spec.js).
  await pedir("PUT", `${base}/cambios-diseno/${cambio.id}/impacto`, impactoCompleto(), 200);

  // Liberación: aprobar con restricciones pide escribirlas.
  await page.goto(`/inicio#/expedientes-diseno/${expediente.id}?paso=liberacion`);
  await page.locator("#nuevo_estado").selectOption("aprobado_con_restricciones");
  const restricciones = page.getByLabel("Restricciones o condiciones de la liberación *");
  await expect(restricciones).toBeVisible();
  await page.getByRole("button", { name: "Actualizar estado" }).click();
  await expect(page.locator(".alerta.error")).toContainText("Escribe las restricciones");
  await restricciones.fill("Solo con aire comprimido seco");
  await page.getByRole("button", { name: "Actualizar estado" }).click();
  await expect(page.locator("#restricciones")).toHaveText("Solo con aire comprimido seco");
  await expect(page.locator("#version")).toHaveText("v1");

  // Un equipo fabricado con la versión 1.
  const { modelos } = await pedir("GET", `/proyectos/${proyecto.id}/modelos`, undefined, 200);
  const serial = `E2E-TRZ-SN-${sufijo}`;
  await pedir(
    "POST",
    `/proyectos/${proyecto.id}/modelos/${modelos[0].id}/equipos`,
    { numero_serie: serial },
    201
  );

  // Transferencias: cualquiera con sesión confirma el recibido; queda quién y cuándo.
  const pasos = page.getByRole("navigation", { name: "Pasos del expediente" });
  await pasos.getByRole("button", { name: /Transferencias/ }).click();
  const centro = page.locator(".exp-centro");
  await centro
    .getByRole("button", { name: `Confirmar recibido: ${transferencia.elemento_transferido}` })
    .click();
  await expect(centro.locator("tbody")).toContainText(`Recibido por ${usuario.nombre} el`);
  await expect(centro.getByRole("button", { name: /Confirmar recibido/ })).toHaveCount(0);

  // Cambios: aprobarlo sube la versión y dice qué quedó con la anterior, con enlace.
  await pasos.getByRole("button", { name: /Cambios/ }).click();
  await centro
    .locator("tbody tr", { hasText: cambio.descripcion })
    .getByRole("button", { name: "Editar" })
    .click();
  const edicion = centro.locator("tbody tr", { has: page.locator("select[name=estado]") });
  await edicion.locator("select[name=estado]").selectOption("aprobado");
  await edicion.getByRole("button", { name: "Guardar", exact: true }).click();
  const aprobada = centro.locator("tbody tr", { hasText: cambio.descripcion });
  await expect(aprobada).toContainText("v2");
  await expect(aprobada.getByRole("link", { name: new RegExp(serial) })).toHaveAttribute(
    "href",
    /#\/equipos\/\d+/
  );
  await expect(page.locator("#version")).toHaveText("v2");

  // En el proyecto: la versión vigente, las restricciones y el equipo de la versión anterior.
  await page.goto(`/inicio#/proyectos/${proyecto.id}?pestana=datos`);
  const bloque = page.locator(".modelo-proyecto", { hasText: modelo });
  await expect(bloque).toContainText("Rev. 2"); // Fase 7b: código · modelo · Rev. N
  await expect(bloque).toContainText(
    "Restricciones de la liberación: Solo con aire comprimido seco"
  );
  await expect(bloque.locator("tbody tr", { hasText: serial })).toContainText("v1 (anterior)");
});
