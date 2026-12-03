const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");

// Expedientes en filas que se expanden: qué falta para liberar (cómo afecta,
// qué cambia al completarlo y a quién), el bloqueo de "Aprobado" y los cambios
// de diseño en un expediente ya liberado.
async function preparar(page, etiqueta) {
  const errores = [];
  page.on("pageerror", (error) => errores.push(String(error)));
  const sufijo = `${etiqueta}${Date.now().toString().slice(-8)}`;
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const headers = { Authorization: `Bearer ${token}` };
  const { usuario } = await (await page.request.get("/auth/perfil", { headers })).json();
  const enviar = async (metodo, ruta, data, esperado) => {
    const r = await page.request[metodo](ruta, { headers, data });
    expect(r.status(), `${ruta}: ${await r.text()}`).toBe(esperado);
    return r.json();
  };
  const crear = (ruta, data) => enviar("post", ruta, data, 201);

  const { cliente } = await crear("/clientes", {
    nombre_razon_social: `E2E Expedientes Cliente ${sufijo}`,
    tipo_identificacion: "NIT",
    numero_identificacion: `E2E-EXL-${sufijo}`,
    ...DATOS_CLIENTE,
  });
  const { proyecto } = await crear("/proyectos", {
    cliente_id: cliente.id,
    responsable_id: usuario.id,
    nombre_proyecto: `E2E Expedientes Proyecto ${sufijo}`,
  });
  let n = 0;
  const nuevoExpediente = async () =>
    (
      await crear("/expedientes-diseno", {
        proyecto_id: proyecto.id,
        producto_nombre: `Planta E2E ${sufijo}-${++n}`,
        responsable_diseno_id: usuario.id,
      })
    ).expediente;

  // Un registro completo y conforme en cada paso, y los datos del equipo.
  async function completarPorApi(expediente) {
    const base = `/expedientes-diseno/${expediente.id}`;
    await enviar(
      "put",
      base,
      { modelo: "PSA-E2E", numero_serie: `SN-E2E-${sufijo}-${expediente.id}` },
      200
    );
    await crear(`${base}/requisitos-entrada`, {
      requisito: "Caudal 5 L/s",
      fuente: "cliente",
      criterio_aceptacion: "≥ 5 L/s",
      evidencia: "Registro 1",
      cumple: "si",
    });
    await crear(`${base}/salidas-diseno`, {
      salida: "Plano general",
      codigo_version: "PL-01 v1",
      responsable_id: usuario.id,
      fecha: "2026-11-01",
      estado: "aprobada",
    });
    await crear(`${base}/revisiones-diseno`, {
      fecha: "2026-11-02",
      hallazgos: "Ninguno",
      acciones: "Ninguna",
      responsable_id: usuario.id,
      cierre: "si",
    });
    await crear(`${base}/riesgos-diseno`, {
      peligro: "Sobrepresión",
      severidad: "4",
      probabilidad: "3",
      control: "Válvula de alivio",
      responsable_id: usuario.id,
    });
    await crear(`${base}/verificaciones`, {
      requisito_verificado: "Caudal 5 L/s",
      metodo: "ensayo",
      criterio: "≥ 5 L/s",
      resultado: "conforme",
      evidencia: "Registro 2",
    });
    await crear(`${base}/validaciones`, {
      aspecto_validado: "Uso en clínica",
      metodo: "fat",
      condicion_prueba: "Nominal",
      resultado: "conforme",
    });
    await crear(`${base}/transferencias`, {
      elemento_transferido: "Planos",
      area_receptora: "Producción",
      responsable_id: usuario.id,
      fecha: "2026-11-03",
      cumple: "si",
    });
  }

  const fila = (texto) => page.locator(".pcard", { hasText: texto });
  const desplegar = (texto) =>
    page.getByRole("button", { name: `Ver detalle de ${texto}`, exact: true });
  return { errores, sufijo, usuario, nuevoExpediente, completarPorApi, fila, desplegar };
}

test("fila y panel: qué falta, qué cambia al completarlo y a quién; el serial lleva al equipo", async ({
  page,
}) => {
  const { errores, sufijo, usuario, nuevoExpediente, completarPorApi, fila, desplegar } =
    await preparar(page, "A");
  const vacio = await nuevoExpediente();
  const listo = await nuevoExpediente();
  await completarPorApi(listo);

  await page.goto("/inicio#/expedientes-diseno");
  const suFila = fila(vacio.codigo_expediente);
  await expect(suFila.locator(".pcard-estado")).toContainText("Faltan 9 datos");
  await expect(suFila.locator(".pcard-flujo")).toContainText("1 de 9");
  await expect(suFila.locator(".pcard-equipo")).toContainText("Sin serial");
  const filaLista = fila(listo.codigo_expediente);
  await expect(filaLista.locator(".pcard-estado")).toContainText("Listo para liberar");
  await expect(filaLista.locator(".pcard-flujo")).toContainText("9 de 9");
  await expect(filaLista.locator(".pcard-equipo")).toContainText("1 riesgo alto"); // 4 × 3

  // el filtro lo aplica el servidor
  const filtro = page.getByRole("button", { name: "Con datos por completar" });
  await filtro.click();
  await expect(filtro).toHaveAttribute("aria-pressed", "true");
  await expect(filaLista).toHaveCount(0);
  await expect(suFila).toBeVisible();
  await filtro.click();
  await expect(filaLista).toBeVisible();

  await desplegar(vacio.codigo_expediente).click();
  const panel = suFila.locator(".pcard-det");
  const faltan = panel.getByRole("region", { name: "Falta por completar" });
  await expect(faltan).toContainText("No se puede aprobar hasta completarlo");
  // el primer paso abierto, con lo que cambia al completarlo y a quién afecta
  const requisitos = faltan.getByRole("row", { name: /^Registrar los requisitos de entrada/ });
  await expect(requisitos).toContainText("Cada requisito aparece en la lista de Verificaciones");
  await expect(requisitos).toContainText(`Responsable de diseño (${usuario.nombre})`);
  const serial = faltan.getByRole("row", { name: /^Número de serie/ });
  await expect(serial).toBeHidden(); // su grupo está plegado
  await faltan.locator("summary", { hasText: "Datos del equipo" }).click();
  await expect(serial).toContainText("no admite reportes de servicio");
  await expect(serial).toContainText("el equipo entra al registro");
  await expect(panel.locator(".campo-efecto", { hasText: "entra al registro" })).toBeVisible();

  // "Completar" lleva al campo; al guardar el serial, el equipo queda registrado
  await serial.getByRole("button", { name: "Completar Número de serie" }).click();
  await expect(panel.locator("#numero_serie")).toBeFocused();
  const sn = `SN-E2E-${sufijo}`;
  await panel.locator("#numero_serie").fill(sn);
  await panel.locator("#modelo").fill("PSA-E2E");
  await panel.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(panel.locator(".alerta.ok")).toContainText("Cambios guardados");
  await expect(suFila.locator(".pcard-equipo")).toContainText(sn);
  await expect(suFila.locator(".pcard-estado")).toContainText("Faltan 7 datos");
  await expect(faltan).not.toContainText("Datos del equipo");

  // un dato que ya está no se deja vacío
  await panel.locator("#modelo").fill("");
  await panel.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(panel.locator(".alerta.error")).toContainText("No se puede dejar vacío");

  await panel.getByRole("link", { name: `Equipo ${sn}` }).click();
  await expect(page).toHaveURL(/#\/equipos\/\d+$/);
  await expect(page.locator("#contenido")).toContainText(sn);
  expect(errores).toEqual([]);
});

test("con faltantes no se aprueba; completo se libera y sigue aceptando cambios de diseño", async ({
  page,
}) => {
  const { errores, nuevoExpediente, completarPorApi, fila, desplegar } = await preparar(page, "B");
  const expediente = await nuevoExpediente();
  const codigo = expediente.codigo_expediente;
  const suFila = fila(codigo);
  const panel = suFila.locator(".pcard-det");
  const pasos = panel.getByRole("navigation", { name: "Pasos del expediente" });
  const liberar = async (estado) => {
    await pasos.getByRole("button", { name: /Paso 9: Liberación/ }).click();
    await panel.locator("#nuevo_estado").selectOption(estado);
    await panel.getByRole("button", { name: "Actualizar estado" }).click();
  };

  await page.goto("/inicio#/expedientes-diseno");
  await desplegar(codigo).click();
  await liberar("aprobado");
  await expect(panel.locator(".alerta.error")).toContainText("No se puede aprobar el expediente");
  await expect(suFila.locator(".pcard-estado")).toContainText("Faltan 9 datos");

  await completarPorApi(expediente);
  await page.reload();
  await expect(suFila.locator(".pcard-estado")).toContainText("Listo para liberar");
  await desplegar(codigo).click();
  await expect(panel.getByRole("region", { name: "Falta por completar" })).toHaveCount(0);
  await liberar("aprobado");
  await expect(suFila.locator(".pcard-estado")).toContainText("Liberado");

  // liberado: los datos quedan de solo lectura, pero se registran cambios
  await pasos.getByRole("button", { name: /Paso 7: Cambios/ }).click();
  await panel.locator("#cambios-diseno__descripcion").fill("Cambiar la válvula de alivio");
  await panel.locator("#cambios-diseno__motivo").fill("Proveedor descontinuado");
  await panel.getByRole("button", { name: "Agregar cambio" }).click();
  const centro = panel.locator(".exp-centro");
  await expect(centro.locator(".tabla-items")).toContainText("Cambiar la válvula de alivio");
  await expect(centro.getByRole("button", { name: "Editar" })).toBeVisible();
  await expect(centro.getByRole("button", { name: "Eliminar" })).toHaveCount(0);
  await expect(suFila.locator(".pcard-equipo")).toContainText("1 cambio por decidir");
  await expect(panel.getByRole("button", { name: "Guardar cambios" })).toHaveCount(0);
  expect(errores).toEqual([]);
});

test("con un registro a medio editar pregunta antes de cerrar, y en un celular cabe a lo ancho", async ({
  page,
}) => {
  const { errores, nuevoExpediente, fila, desplegar } = await preparar(page, "C");
  const expediente = await nuevoExpediente();
  const codigo = expediente.codigo_expediente;
  await page.goto("/inicio#/expedientes-diseno");
  await desplegar(codigo).click();
  const panel = fila(codigo).locator(".pcard-det");
  await panel.locator("#requisitos-entrada__requisito").fill("Caudal 5 L/s");
  await panel.getByRole("button", { name: "Agregar requisito" }).click();
  await panel.getByRole("button", { name: "Editar" }).click();
  await panel.locator("tbody input[name=evidencia]").fill("Acta a medias");

  const preguntas = [];
  let respuesta = false;
  page.on("dialog", async (dialogo) => {
    preguntas.push(dialogo.message());
    await (respuesta ? dialogo.accept() : dialogo.dismiss());
  });
  await desplegar(codigo).click();
  await expect.poll(() => preguntas.length).toBe(1);
  await expect(panel.locator("tbody input[name=evidencia]")).toHaveValue("Acta a medias");
  respuesta = true;
  await desplegar(codigo).click();
  await expect(panel).toBeHidden();
  expect(preguntas.every((p) => p.includes("cambios sin guardar"))).toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  const desborde = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
  await desplegar(codigo).click();
  await expect(panel.getByRole("region", { name: "Falta por completar" })).toBeVisible();
  expect(await desborde()).toBeLessThanOrEqual(0);
  expect(errores).toEqual([]);
});
