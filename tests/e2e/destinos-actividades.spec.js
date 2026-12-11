const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");

// "Ir a…" de cada actividad (plan aprobado el 2026-12-07): Siguiente paso lleva al campo donde
// se hace, lo resalta y deja marcar la actividad como finalizada; las que no tienen registro en
// el ERP muestran Evidencias en el Gantt; el expediente abre el paso pedido y las listas del
// almacén llegan filtradas por el proyecto.
test("Siguiente paso lleva a donde se hace la actividad", async ({ page }) => {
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
      nombre_razon_social: `E2E Destinos Cliente ${sufijo}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `E2E-DEST-${sufijo}`,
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
      nombre_proyecto: `E2E Destinos Proyecto ${sufijo}`,
    },
    201
  );
  await pedir("PATCH", `/proyectos/${proyecto.id}/estado`, { estado: "planeacion" }, 200);

  // Las 3 de creación ya están completadas: lo siguiente es la línea de negocio.
  await page.goto(`/inicio#/proyectos/${proyecto.id}`);
  const siguiente = page.getByRole("region", { name: "Siguiente paso" });
  await expect(siguiente).toContainText("Avanzar: Definir línea de negocio");
  await siguiente.getByRole("button", { name: "Ir a Línea de negocio" }).click();

  // Llega a Datos, con el campo resaltado y enfocado, y el aviso de la actividad.
  await expect(page).toHaveURL(/pestana=datos&resaltar=linea_negocio/);
  await expect(page.getByRole("tab", { name: "Datos y versiones" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  await expect(page.locator("#linea_negocio")).toBeFocused();
  await expect(page.locator(".campo:has(#linea_negocio)")).toHaveClass(/destino-resaltado/);
  const aviso = page.getByRole("region", { name: "Actividad de la que vienes" });
  await expect(aviso).toContainText("«Definir línea de negocio»");
  await expect(aviso).toContainText(proyecto.codigo_pry);
  await page.screenshot({ path: "test-results/destinos-actividades.png" });

  // Marcarla desde aquí y volver: el siguiente paso ya es otro.
  await aviso.getByRole("button", { name: "Marcar como finalizada" }).click();
  await expect(aviso).toContainText("quedó finalizada");
  await aviso.getByRole("button", { name: "Volver al proyecto" }).click();
  await expect(siguiente).toContainText("Avanzar: Definir producto o equipo");

  // El producto son los modelos del proyecto: lleva a "Equipos a fabricar" (Fase 3a).
  await siguiente.getByRole("button", { name: "Ir a Equipos a fabricar" }).click();
  await expect(page).toHaveURL(/pestana=datos&resaltar=modelos/);
  const modelos = page.locator('[data-destino="modelos"]');
  await expect(modelos).toHaveClass(/destino-resaltado/);
  await expect(modelos.getByRole("button", { name: "Agregar modelo" })).toBeVisible();
  await page
    .getByRole("region", { name: "Actividad de la que vienes" })
    .getByRole("button", { name: "Volver al proyecto" })
    .click();

  // Sin registro en el ERP: el Gantt lo dice y muestra Evidencias.
  await page.locator(".gantt-barra", { hasText: "Revisar solicitud del cliente" }).click();
  const popup = page.locator(".gantt-popup");
  await expect(popup).toContainText("Revisar solicitud del cliente");
  await expect(popup).toContainText("Se hace fuera del ERP");
  await page.screenshot({ path: "test-results/destinos-gantt.png" });
  await popup.getByRole("button", { name: "Evidencias" }).click();
  const dialogo = page.locator("dialog[open]");
  await expect(dialogo.getByRole("heading", { name: "Evidencias" })).toBeVisible();
  await dialogo.getByRole("button", { name: "Cerrar" }).click();

  // Con destino, la ventana del Gantt lleva allí (Responsables de la etapa).
  const recursos = page.locator(".gantt-barra", { hasText: "Definir recursos requeridos" });
  await recursos.click();
  await popup.getByRole("button", { name: "Ir a Responsables de la etapa" }).click();
  await expect(page).toHaveURL(/resaltar=responsables-planeacion/);
  await expect(page.locator('[data-destino="responsables-planeacion"]')).toHaveClass(
    /destino-resaltado/
  );

  // El expediente abre el paso pedido y resalta la BOM.
  const { expediente } = await pedir(
    "POST",
    "/expedientes-diseno",
    {
      proyecto_id: proyecto.id,
      producto_nombre: "Planta E2E destinos",
      modelo: `E2E-DES-${sufijo}`,
      responsable_diseno_id: perfil.usuario.id,
    },
    201
  );
  await page.goto(`/inicio#/expedientes-diseno/${expediente.id}?paso=salidas&resaltar=bom`);
  await expect(page.getByRole("button", { name: /Paso 3: Salidas de diseño/ })).toHaveAttribute(
    "aria-current",
    "step"
  );
  await expect(page.locator('[data-destino="bom"]')).toHaveClass(/destino-resaltado/);

  // Las listas del almacén llegan buscando el proyecto.
  await page.goto(`/inicio#/almacen/por-recibir?q=${proyecto.codigo_pry}`);
  await expect(page.getByRole("searchbox", { name: /Buscar/ })).toHaveValue(proyecto.codigo_pry);
});
