const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, responderProximoDialogo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");

// Fase 4 (decisiones del 2026-12-10): cada cotización es de un solo proyecto y el
// presupuesto es la suma, antes de IVA, de las aceptadas; el acta de entrega elige
// equipos del registro o marca un ítem como no serializado; una falla en campo que
// afecta el diseño crea un cambio propuesto en el expediente del modelo.
async function preparar(page, etiqueta) {
  const errores = [];
  page.on("pageerror", (error) => errores.push(String(error)));
  const sufijo = `${etiqueta}${Date.now().toString().slice(-8)}`;
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const headers = { Authorization: `Bearer ${token}` };
  const pedir = async (metodo, ruta, data, esperado) => {
    const r = await page.request.fetch(ruta, { method: metodo, headers, data });
    expect(r.status(), `${ruta}: ${await r.text()}`).toBe(esperado);
    return r.json();
  };
  const perfil = await (await page.request.get("/auth/perfil", { headers })).json();
  const { cliente } = await pedir(
    "POST",
    "/clientes",
    {
      nombre_razon_social: `E2E Comercial Cliente ${sufijo}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `E2E-COM-${sufijo}`,
      ...DATOS_CLIENTE,
    },
    201
  );
  // Cotización por todo su flujo hasta aceptada.
  const cotizacionAceptada = async (items, extra = {}) => {
    const { cotizacion } = await pedir(
      "POST",
      "/cotizaciones",
      {
        cliente_id: cliente.id,
        asesor_comercial_id: perfil.usuario.id,
        fecha_validez: "2027-12-31",
        items,
        ...extra,
      },
      201
    );
    for (const estado of ["revision", "aprobacion", "enviada", "aceptada"]) {
      await pedir("PATCH", `/cotizaciones/${cotizacion.id}/estado`, { estado }, 200);
    }
    return cotizacion;
  };
  const nuevoProyecto = async (nombre, extra = {}) =>
    (
      await pedir(
        "POST",
        "/proyectos",
        {
          cliente_id: cliente.id,
          responsable_id: perfil.usuario.id,
          nombre_proyecto: `E2E Comercial ${nombre} ${sufijo}`,
          ...extra,
        },
        201
      )
    ).proyecto;
  return { errores, sufijo, pedir, perfil, cliente, cotizacionAceptada, nuevoProyecto };
}

const linea = (descripcion, cantidad, valor, descuento = 0) => ({
  descripcion,
  cantidad,
  valor_unitario: valor,
  costo_unitario: Math.round(valor * 0.6),
  descuento_porcentaje: descuento,
  iva_porcentaje: 19,
});

test("cotización aceptada sin proyecto: Crear proyecto con sus datos y el presupuesto de ella", async ({
  page,
}) => {
  const { errores, sufijo, pedir, perfil, cliente, cotizacionAceptada } = await preparar(page, "A");
  // 2 × 1.000.000 con 10 % de descuento = 1.800.000 antes de IVA
  const cotizacion = await cotizacionAceptada([
    linea(`Planta de oxígeno E2E ${sufijo}`, 2, 1000000, 10),
  ]);

  await page.goto(`/inicio#/cotizaciones/${cotizacion.id}`);
  await expect(page.getByText("Esta cotización no tiene proyecto.")).toBeVisible();
  await page.getByRole("button", { name: "Crear proyecto" }).click();
  await expect(page).toHaveURL(new RegExp(`#/proyectos/nuevo\\?cotizacion=${cotizacion.id}$`));
  await expect(page.locator("#cotizacion_id")).toHaveValue(String(cotizacion.id));
  await expect(page.locator("#cliente_id")).toHaveValue(String(cliente.id));
  await expect(page.locator("#cliente_id")).toBeDisabled();
  await expect(page.locator("#presupuesto_estimado")).toHaveValue("1800000");
  await expect(page.locator("#presupuesto_estimado")).toBeDisabled();
  await expect(page.locator("#nombre_proyecto")).toHaveValue(`Planta de oxígeno E2E ${sufijo}`);

  await page.selectOption("#responsable_id", String(perfil.usuario.id));
  const confirmado = responderProximoDialogo(page, true);
  await page.getByRole("button", { name: "Crear proyecto" }).click();
  await confirmado;
  await expect(page).toHaveURL(/#\/proyectos$/);

  const { cotizacion: ligada } = await pedir(
    "GET",
    `/cotizaciones/${cotizacion.id}`,
    undefined,
    200
  );
  expect(ligada.proyectos).toHaveLength(1);
  const { proyecto } = await pedir("GET", `/proyectos/${ligada.proyectos[0].id}`, undefined, 200);
  expect(Number(proyecto.presupuesto_estimado)).toBe(1800000);
  expect(proyecto.presupuesto_automatico).toBe(true);
  expect(proyecto.cliente_id).toBe(cliente.id);
  expect(errores).toEqual([]);
});

test("cotizaciones del proyecto: la adicional suma al presupuesto, Quitar la resta y Ligar la vuelve a sumar", async ({
  page,
}) => {
  const { errores, cliente, cotizacionAceptada, nuevoProyecto } = await preparar(page, "B");
  const origen = await cotizacionAceptada([linea("Planta E2E", 1, 1000000)]);
  const proyecto = await nuevoProyecto("Adicional", { cotizacion_id: origen.id });

  await page.goto(`/inicio#/proyectos/${proyecto.id}?pestana=datos`);
  const seccion = page.locator(".seccion-cotizaciones");
  await expect(seccion.getByText("Presupuesto (de las cotizaciones): $1.000.000,00")).toBeVisible();
  await expect(page.locator("#presupuesto_estimado")).toHaveText("$1.000.000,00 antes de IVA");
  await expect(seccion.getByText("Origen", { exact: true })).toBeVisible();

  // "Nueva cotización adicional" abre la cotización con el proyecto y su cliente puestos
  await seccion.getByRole("link", { name: "Nueva cotización adicional" }).click();
  await expect(page).toHaveURL(new RegExp(`#/cotizaciones/nuevo\\?proyecto=${proyecto.id}$`));
  await expect(page.locator("#proyecto_id")).toHaveValue(String(proyecto.id));
  await expect(page.locator("#cliente_id")).toHaveValue(String(cliente.id));
  await expect(page.locator("#cliente_id")).toBeDisabled();

  const adicional = await cotizacionAceptada([linea("Repuestos E2E", 5, 100000)], {
    proyecto_id: proyecto.id,
  });
  await page.goto(`/inicio#/proyectos/${proyecto.id}?pestana=datos`);
  await expect(seccion.getByText("Presupuesto (de las cotizaciones): $1.500.000,00")).toBeVisible();
  await expect(seccion.locator("tbody tr")).toHaveCount(2);

  const confirmado = responderProximoDialogo(page, true);
  await seccion.getByRole("button", { name: `Quitar ${adicional.numero_cotizacion}` }).click();
  await confirmado;
  await expect(seccion.getByText("Cotización quitada")).toBeVisible();
  await expect(seccion.getByText("Presupuesto (de las cotizaciones): $1.000.000,00")).toBeVisible();
  await expect(page.locator("#presupuesto_estimado")).toHaveText("$1.000.000,00 antes de IVA");

  await seccion.getByRole("button", { name: "Ligar cotización" }).click();
  const dialogo = page.getByRole("dialog", { name: "Ligar cotización al proyecto" });
  await dialogo.locator("#ligar_cotizacion").selectOption(String(adicional.id));
  await dialogo.getByRole("button", { name: "Ligar cotización" }).click();
  await expect(dialogo).toBeHidden();
  await expect(seccion.getByText("Presupuesto (de las cotizaciones): $1.500.000,00")).toBeVisible();
  await expect(page.locator("#presupuesto_estimado")).toHaveText("$1.500.000,00 antes de IVA");
  expect(errores).toEqual([]);
});

test("acta de entrega: un equipo del registro y un ítem no serializado", async ({ page }) => {
  const { errores, sufijo, pedir, cliente, nuevoProyecto } = await preparar(page, "C");
  const proyecto = await nuevoProyecto("Acta");
  const serial = `E2E-SER-${sufijo}`;
  const { equipo } = await pedir(
    "POST",
    "/equipos",
    {
      numero_serie: serial,
      cliente_id: cliente.id,
      proyecto_id: proyecto.id,
      descripcion: "Planta generadora E2E",
      marca: "SPEAL",
      modelo: `MOD-${sufijo}`,
    },
    201
  );

  await page.goto(`/inicio#/actas-entrega/nuevo?proyecto=${proyecto.id}`);
  await expect(page.locator("#proyecto_id")).toHaveValue(String(proyecto.id));
  await page.selectOption("#cliente_id", String(cliente.id));
  await page.fill("#objeto", "Entrega E2E");
  await page.fill("#receptor_nombre", "Receptor E2E");

  const filas = page.locator(".tabla-items tbody tr");
  await filas.nth(0).locator('select[name="equipo_item"]').selectOption(String(equipo.id));
  await expect(filas.nth(0).locator('input[name="numero_serie"]')).toHaveValue(serial);
  await expect(filas.nth(0).locator('input[name="descripcion_equipo"]')).toHaveJSProperty(
    "readOnly",
    true
  );
  await page.getByRole("button", { name: "Agregar equipo" }).click();
  await filas.nth(1).locator('select[name="equipo_item"]').selectOption("ns");
  await filas.nth(1).locator('input[name="descripcion_equipo"]').fill("Kit de accesorios E2E");

  const confirmado = responderProximoDialogo(page, true);
  await page.getByRole("button", { name: "Crear acta" }).click();
  await confirmado;
  await expect(page).toHaveURL(/#\/actas-entrega$/);

  const { actas } = await pedir("GET", "/actas-entrega-equipos?tamanoPagina=100", undefined, 200);
  const creada = actas.find((a) => a.proyecto_id === proyecto.id);
  const { acta } = await pedir("GET", `/actas-entrega-equipos/${creada.id}`, undefined, 200);
  expect(acta.items.map((i) => [i.equipo_id, i.no_serializado, i.numero_serie])).toEqual([
    [equipo.id, 0, serial],
    [null, 1, null],
  ]);

  // El acta de cierre exige el acta de entrega: con una sola en el proyecto, se elige sola.
  await page.goto(`/inicio#/actas-cierre/nuevo?proyecto=${proyecto.id}`);
  await expect(page.locator("#proyecto_id")).toHaveValue(String(proyecto.id));
  await expect(page.locator("#acta_entrega_id")).toHaveValue(String(creada.id));
  expect(errores).toEqual([]);
});

test("reporte con falla de diseño: crea el cambio propuesto en el expediente del modelo", async ({
  page,
}) => {
  const { errores, sufijo, pedir, perfil, nuevoProyecto } = await preparar(page, "D");
  const proyecto = await nuevoProyecto("Falla");
  const { expediente } = await pedir(
    "POST",
    "/expedientes-diseno",
    {
      proyecto_id: proyecto.id,
      producto_nombre: "Planta E2E con falla",
      modelo: `E2E-FALLA-${sufijo}`,
      responsable_diseno_id: perfil.usuario.id,
    },
    201
  );
  await pedir(
    "PATCH",
    `/expedientes-diseno/${expediente.id}/estado`,
    { estado: "aprobado_con_restricciones", restricciones_liberacion: "Restricción de prueba" },
    200
  );
  const { modelos } = await pedir("GET", `/proyectos/${proyecto.id}/modelos`, undefined, 200);
  const serial = `E2E-FAL-${sufijo}`;
  await pedir(
    "POST",
    `/proyectos/${proyecto.id}/modelos/${modelos[0].id}/equipos`,
    { numero_serie: serial },
    201
  );

  await page.goto("/inicio#/reportes-servicio/nuevo");
  await page.fill("#equipo_numero_serie", serial);
  await page.locator("#equipo_numero_serie").press("Tab");
  await expect(page.locator(".info-equipo")).toContainText(proyecto.codigo_pry);
  // Fase 7b: ya no se marca a mano que la falla afecta el diseño; se evalúa con el reporte guardado.
  await expect(page.locator("#afecta_diseno")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Evaluación de la falla" })).toHaveCount(0);
  await expect(page.locator("#proyecto_id")).toHaveValue(String(proyecto.id));
  await page.selectOption("#tipo_servicio", "mantenimiento_correctivo");
  await page.fill("#motivo", "Alarma de baja pureza");
  await page.fill("#hallazgos", "El sensor de oxígeno se satura con humedad");
  const confirmado = responderProximoDialogo(page, true);
  await page.getByRole("button", { name: "Crear reporte" }).click();
  await confirmado;
  await expect(page).toHaveURL(/#\/reportes-servicio$/);

  const { reportes } = await pedir(
    "GET",
    `/reportes-servicio-tecnico?q=${encodeURIComponent(serial)}`,
    undefined,
    200
  );
  const { reporte } = await pedir(
    "GET",
    `/reportes-servicio-tecnico/${reportes[0].id}`,
    undefined,
    200
  );
  expect(reporte.cambio_diseno).toBeNull();
  expect(reporte.evaluacion).toBeNull();

  // La evaluación técnica: la causa "Diseño" crea el cambio propuesto en el expediente.
  await page.goto(`/inicio#/reportes-servicio/${reporte.id}`);
  const evaluacion = page.locator('[data-destino="evaluacion_falla"]');
  await expect(evaluacion.getByRole("heading", { name: "Evaluación de la falla" })).toBeVisible();
  await expect(evaluacion).toContainText("Sin evaluar");
  await expect(evaluacion).toContainText(
    `Con la causa "Diseño" se crea un cambio propuesto en ${expediente.codigo_expediente}`
  );
  await evaluacion.getByLabel("Causa de la falla").selectOption("diseno");
  await evaluacion.getByLabel("Análisis técnico").fill("La cámara del sensor no tiene drenaje");
  const aceptado = responderProximoDialogo(page, true);
  await evaluacion.getByRole("button", { name: "Evaluar falla" }).click();
  await aceptado;
  const cambio = evaluacion.getByRole("link", { name: /^Cambio de diseño N° \d+/ });
  await expect(cambio).toBeVisible();
  await expect(evaluacion).toContainText("Causa: Diseño");
  await expect(evaluacion).toContainText("Análisis técnico: La cámara del sensor no tiene drenaje");
  // Con el cambio creado ya no se corrige aquí: se decide en el expediente.
  await expect(evaluacion.getByLabel("Causa de la falla")).toHaveCount(0);
  await cambio.click();
  await expect(page).toHaveURL(new RegExp(`#/expedientes-diseno/${expediente.id}\\?paso=cambios$`));
  // En el expediente, el cambio dice de qué reporte viene
  await expect(
    page.getByRole("link", { name: `Falla en campo ${reporte.numero_reporte}` })
  ).toBeVisible();
  expect(errores).toEqual([]);
});
