const { test, expect } = require("@playwright/test");
const { crearPool } = require("../../src/config/db");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, llenarDatosCliente } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");

// Clientes y Cotizaciones en filas que se expanden, con los datos obligatorios
// que faltan (qué, cómo afecta y a quién) y el bloqueo al enviar.
async function preparar(page, etiqueta) {
  const errores = [];
  page.on("pageerror", (error) => errores.push(String(error)));
  const sufijo = `${etiqueta}${Date.now().toString().slice(-8)}`;
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const headers = { Authorization: `Bearer ${token}` };
  const perfil = await (await page.request.get("/auth/perfil", { headers })).json();
  const crear = async (ruta, data) => {
    const r = await page.request.post(ruta, { headers, data });
    expect(r.status(), `${ruta}: ${await r.text()}`).toBe(201);
    return r.json();
  };

  // Como los que ya existían antes de la regla: el API no deja crearlos así.
  async function clienteViejo(nombre, datos = {}) {
    const pool = crearPool();
    try {
      const fila = {
        nombre_razon_social: `E2E Comercial ${nombre} ${sufijo}`,
        tipo_identificacion: "NIT",
        numero_identificacion: `E2E-CO-${nombre.slice(0, 6)}-${sufijo}`,
        ...datos,
      };
      const [r] = await pool.query("INSERT INTO clientes SET ?", fila);
      return { id: r.insertId, ...fila };
    } finally {
      await pool.end();
    }
  }
  const nuevaCotizacion = async (cliente, datos = {}) =>
    (
      await crear("/cotizaciones", {
        cliente_id: cliente.id,
        asesor_comercial_id: perfil.usuario.id,
        items: [
          { descripcion: "Planta", cantidad: 1, valor_unitario: 10000000, costo_unitario: 6000000 },
        ],
        ...datos,
      })
    ).cotizacion;
  const fila = (texto) => page.locator(".pcard", { hasText: texto });
  const desplegar = (texto) =>
    page.getByRole("button", { name: `Ver detalle de ${texto}`, exact: true });
  return { errores, sufijo, clienteViejo, nuevaCotizacion, fila, desplegar };
}

test("cliente: dice qué falta, cómo afecta y a quién, y se completa en la misma fila", async ({
  page,
}) => {
  const { errores, clienteViejo, nuevaCotizacion, fila, desplegar } = await preparar(page, "A");
  const cliente = await clienteViejo("Viejo", { ...DATOS_CLIENTE, ciudad: null, direccion: "" });
  const otro = await clienteViejo("Completo", DATOS_CLIENTE);
  await nuevaCotizacion(cliente);

  await page.goto("/inicio#/clientes");
  const suFila = fila(cliente.numero_identificacion);
  await expect(suFila.locator(".pcard-estado")).toContainText("Faltan 2 datos");
  await expect(suFila.locator(".pcard-cotizaciones")).toContainText("1");
  await expect(fila(otro.numero_identificacion).locator(".pcard-estado")).toHaveText("Completo");

  // el filtro lo aplica el servidor: solo quedan los que tienen algo por completar
  const filtro = page.getByRole("button", { name: "Con datos por completar" });
  await filtro.click();
  await expect(filtro).toHaveAttribute("aria-pressed", "true");
  await expect(fila(otro.numero_identificacion)).toHaveCount(0);
  await expect(suFila).toBeVisible();
  await filtro.click();

  await desplegar(cliente.nombre_razon_social).click();
  const panel = suFila.locator(".pcard-det");
  const faltan = panel.getByRole("region", { name: "Falta por completar" });
  await expect(faltan).toContainText("1 cotización de este cliente sin enviar");
  const direccion = faltan.getByRole("row", { name: /^Dirección/ });
  await expect(direccion).toContainText("FO-CL-014");
  await expect(direccion).toContainText(`Asesor comercial (${USUARIO_PRINCIPAL.nombre})`);
  await expect(panel.locator(".campo-falta")).toHaveCount(2);
  await expect(panel.getByRole("heading", { name: "Cotizaciones (1)" })).toBeVisible();

  // "Completar" lleva al campo; se puede guardar por partes
  await faltan.getByRole("button", { name: "Completar Ciudad" }).click();
  await expect(page.locator("#ciudad")).toBeFocused();
  await page.fill("#ciudad", "Cali");
  await panel.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(panel.locator(".alerta.ok")).toContainText("Cambios guardados");
  await expect(suFila.locator(".pcard-estado")).toContainText("Falta 1 dato");
  await expect(panel.locator(".campo-falta")).toHaveCount(1);

  // un dato que ya está no se deja vacío
  await page.fill("#ciudad", "");
  await panel.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(panel.locator(".alerta.error")).toContainText("No se puede dejar vacío");

  await page.fill("#ciudad", "Cali");
  await page.fill("#direccion", "Calle 5 # 6-7");
  await panel.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(suFila.locator(".pcard-estado")).toHaveText("Completo");
  await expect(faltan).toBeHidden();
  await expect(panel).toBeVisible();

  // solo una abierta a la vez
  await desplegar(otro.nombre_razon_social).click();
  await expect(fila(otro.numero_identificacion).locator(".pcard-det")).toBeVisible();
  await expect(panel).toBeHidden();
  expect(errores).toEqual([]);
});

test("cliente nuevo: los seis datos son obligatorios", async ({ page }) => {
  const { errores, sufijo, fila } = await preparar(page, "B");
  await page.goto("/inicio#/clientes/nuevo");
  await page.fill("#nombre_razon_social", `E2E Comercial Nuevo ${sufijo}`);
  await page.fill("#numero_identificacion", `E2E-CO-N-${sufijo}`);
  await page.click('button:has-text("Crear cliente")');
  await expect(page.locator(".alerta.error")).toContainText("Completa los campos obligatorios");
  await expect(page).toHaveURL(/#\/clientes\/nuevo$/);

  await llenarDatosCliente(page);
  page.once("dialog", (d) => d.accept());
  await page.click('button:has-text("Crear cliente")');
  await expect(page).toHaveURL(/#\/clientes$/);
  await expect(fila(`E2E-CO-N-${sufijo}`).locator(".pcard-estado")).toHaveText("Completo");
  expect(errores).toEqual([]);
});

test("cotización: no se envía hasta completar la validez, los ítems y el cliente", async ({
  page,
}) => {
  const { errores, clienteViejo, nuevaCotizacion, fila, desplegar } = await preparar(page, "C");
  const cliente = await clienteViejo("Cot", { ...DATOS_CLIENTE, contacto_email: null });
  const cotizacion = await nuevaCotizacion(cliente, {
    items: [
      { descripcion: "Planta", cantidad: 1, valor_unitario: 10000000, costo_unitario: 6000000 },
      { descripcion: "Visita", cantidad: 1, valor_unitario: 0, costo_unitario: 0 },
    ],
  });
  const numero = cotizacion.numero_cotizacion;

  await page.goto("/inicio#/cotizaciones");
  const suFila = fila(numero);
  await expect(suFila.locator(".pcard-estado")).toContainText("Faltan 3 datos");
  await expect(suFila.locator(".pcard-valor")).toContainText("2 ítems · 1 en $0");
  await expect(suFila.locator(".pcard-validez")).toHaveText("Sin validez");
  await expect(suFila.locator(".pcard-flujo")).toContainText("Borrador 1/5");

  await desplegar(numero).click();
  const panel = suFila.locator(".pcard-det");
  const faltan = panel.getByRole("region", { name: "Falta por completar" });
  await expect(faltan).toContainText("No se puede enviar al cliente hasta completarlo.");
  await expect(faltan.getByRole("row", { name: /^Fecha de validez/ })).toContainText(
    "Gerente Comercial"
  );
  await expect(faltan.getByRole("row", { name: /^Correo de contacto/ })).toContainText(
    `Cliente (${cliente.nombre_razon_social})`
  );

  const pasarA = async (estado) => {
    await panel.locator("#nuevo_estado").selectOption(estado);
    await panel.getByRole("button", { name: "Actualizar estado" }).click();
  };
  for (const [estado, texto] of [
    ["revision", "Revisión 2/5"],
    ["aprobacion", "Aprobación 3/5"],
  ]) {
    await pasarA(estado);
    await expect(suFila.locator(".pcard-flujo")).toContainText(texto);
    await expect(panel.getByText("Estado actualizado.")).toBeVisible();
  }
  // el servidor bloquea el envío y dice qué falta
  await pasarA("enviada");
  await expect(panel.locator(".pdet-estado .alerta.error")).toContainText(
    "No se puede enviar la cotización. Falta: Fecha de validez, 1 ítem en $0; del cliente: Correo de contacto."
  );
  await expect(suFila.locator(".pcard-flujo")).toContainText("Aprobación");
  await expect(faltan).toContainText("devuélvela a Borrador");

  // los datos del cliente, en su ficha
  await faltan.getByRole("button", { name: "Completar cliente" }).click();
  await expect(page).toHaveURL(new RegExp(`#/clientes/${cliente.id}$`));
  await page.fill("#contacto_email", "compras@cliente.test");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.locator(".alerta.ok")).toContainText("Cambios guardados");
  await page.goto("/inicio#/cotizaciones");

  // la fila sigue abierta; validez e ítems, en borrador
  await expect(panel.locator("#nuevo_estado")).toBeVisible();
  await expect(faltan).not.toContainText("Correo de contacto");
  await pasarA("borrador");
  await expect(panel.getByText("Estado actualizado.")).toBeVisible();
  await faltan.getByRole("button", { name: "Completar 1 ítem en $0" }).click();
  const valorVisita = panel.getByLabel("Valor unitario").nth(1);
  await expect(valorVisita).toBeFocused();
  await valorVisita.fill("500000");
  await page.fill("#fecha_validez", "2099-12-31");
  await panel.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(panel.locator(".alerta.ok").first()).toContainText("Cambios guardados");
  await expect(suFila.locator(".pcard-estado")).toHaveText("Completa");
  await expect(faltan).toBeHidden();

  for (const [estado, texto] of [
    ["revision", "Revisión 2/5"],
    ["aprobacion", "Aprobación 3/5"],
    ["enviada", "Enviada 4/5"],
  ]) {
    await pasarA(estado);
    await expect(suFila.locator(".pcard-flujo")).toContainText(texto);
    await expect(panel.getByText("Estado actualizado.")).toBeVisible();
  }
  // enviada ya no se edita en la fila
  await expect(panel.getByRole("button", { name: "Guardar cambios" })).toHaveCount(0);
  expect(errores).toEqual([]);
});

test("con datos sin guardar pregunta antes de cerrar o filtrar, y la ficha también avisa", async ({
  page,
}) => {
  const { errores, clienteViejo, nuevaCotizacion, fila, desplegar } = await preparar(page, "D");
  const cliente = await clienteViejo("Sucio", { ...DATOS_CLIENTE, pais: null });
  const { id, numero_cotizacion: numero } = await nuevaCotizacion(cliente);
  await page.goto("/inicio#/cotizaciones");
  await desplegar(numero).click();
  // agregar un ítem también cuenta como cambio
  await fila(numero).getByRole("button", { name: "Agregar ítem" }).click();

  const preguntas = [];
  let respuesta = false;
  page.on("dialog", async (dialogo) => {
    preguntas.push(dialogo.message());
    await (respuesta ? dialogo.accept() : dialogo.dismiss());
  });
  await desplegar(numero).click();
  await expect.poll(() => preguntas.length).toBe(1);
  await page.getByRole("button", { name: "Con datos por completar" }).click();
  await expect.poll(() => preguntas.length).toBe(2);
  await expect(fila(numero).getByLabel("Descripción")).toHaveCount(2);

  respuesta = true;
  await desplegar(numero).click();
  await expect(fila(numero).locator(".pcard-det")).toBeHidden();
  expect(preguntas.every((p) => p.includes("cambios sin guardar"))).toBe(true);

  // la ficha muestra lo mismo que el panel
  await page.goto(`/inicio#/cotizaciones/${id}`);
  const faltan = page.getByRole("region", { name: "Falta por completar" });
  await expect(faltan).toContainText("Fecha de validez");
  await expect(faltan).toContainText("País");
  await expect(page.locator(".campo-falta #fecha_validez")).toBeVisible();
  expect(errores).toEqual([]);
});

test("en un celular las listas y los paneles caben a lo ancho", async ({ page }) => {
  const { errores, clienteViejo, nuevaCotizacion, fila, desplegar } = await preparar(page, "E");
  const cliente = await clienteViejo("Movil con un nombre bastante largo");
  const { numero_cotizacion: numero } = await nuevaCotizacion(cliente);
  await page.setViewportSize({ width: 390, height: 844 });
  const desborde = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );

  await page.goto("/inicio#/clientes");
  await desplegar(cliente.nombre_razon_social).click();
  await expect(fila(cliente.numero_identificacion).locator(".pdet-datos")).toBeVisible();
  expect(await desborde()).toBeLessThanOrEqual(0);

  await page.goto("/inicio#/cotizaciones");
  await desplegar(numero).click();
  await expect(fila(numero).locator(".pdet-datos")).toBeVisible();
  expect(await desborde()).toBeLessThanOrEqual(0);
  expect(errores).toEqual([]);
});
