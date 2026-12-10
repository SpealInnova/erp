const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");
const { documentosHasta } = require("../helpers/fase");
const { crearPool } = require("../../src/config/db");

async function prepararApi(page, etiqueta) {
  const errores = [];
  page.on("pageerror", (error) => errores.push(String(error)));
  const sufijo = Date.now().toString().slice(-8);
  await iniciarSesionComo(page, USUARIO_PRINCIPAL, PASSWORD);
  const token = await page.evaluate(() => sessionStorage.getItem("erp_token"));
  const headers = { Authorization: `Bearer ${token}` };
  const perfil = await (await page.request.get("/auth/perfil", { headers })).json();
  const crear = async (ruta, data) => {
    const r = await page.request.post(ruta, { headers, data });
    expect(r.status(), `${ruta}: ${await r.text()}`).toBe(201);
    return r.json();
  };
  const { cliente } = await crear("/clientes", {
    nombre_razon_social: `E2E Lista ${etiqueta} Cliente ${sufijo}`,
    tipo_identificacion: "NIT",
    numero_identificacion: `E2E-LP-${etiqueta}-${sufijo}`,
    ...DATOS_CLIENTE,
  });
  const nuevoProyecto = async (nombre, estado) => {
    const { proyecto } = await crear("/proyectos", {
      cliente_id: cliente.id,
      responsable_id: perfil.usuario.id,
      nombre_proyecto: `E2E Lista ${etiqueta} ${nombre} ${sufijo}`,
      presupuesto_estimado: 50000000,
    });
    if (estado) {
      const r = await page.request.patch(`/proyectos/${proyecto.id}/estado`, {
        headers,
        data: { estado },
      });
      expect(r.status()).toBe(200);
    }
    return proyecto;
  };
  const fila = (proyecto) => page.locator(".pcard", { hasText: proyecto.codigo_pry });
  const desplegar = (proyecto) =>
    page.getByRole("button", { name: `Ver detalle de ${proyecto.codigo_pry}` });
  return { errores, headers, sufijo, nuevoProyecto, fila, desplegar };
}

test("la fila muestra las cifras y al expandirla está todo; solo una abierta a la vez", async ({
  page,
}) => {
  const { errores, nuevoProyecto, fila, desplegar } = await prepararApi(page, "Filas");
  const uno = await nuevoProyecto("Uno", "planeacion");
  const dos = await nuevoProyecto("Dos");

  await page.goto("/inicio#/proyectos");
  await expect(fila(uno)).toContainText("Planeación");
  await expect(fila(uno)).toContainText("0% de $50 M");
  await expect(fila(uno).locator(".pcard-det")).toBeHidden();
  // ya no hay selector Tarjetas/Tabla
  await expect(page.getByRole("button", { name: "Tabla" })).toHaveCount(0);

  await desplegar(uno).click();
  await expect(desplegar(uno)).toHaveAttribute("aria-expanded", "true");
  const panel = fila(uno).locator(".pcard-det");
  for (const titulo of [
    "Evolución",
    "Datos del proyecto",
    "Fase del proyecto",
    "Presupuesto",
    "Actividades pendientes",
    "Documentos",
  ]) {
    await expect(panel.getByRole("heading", { name: new RegExp(`^${titulo}`) })).toBeVisible();
  }
  await expect(panel.getByRole("region", { name: "Siguiente paso" })).toBeVisible();

  // clic en la fila (no en un botón) también la abre, y cierra la otra
  await fila(dos).locator(".pcard-nom").click();
  await expect(fila(dos).locator(".pcard-det")).toBeVisible();
  await expect(fila(uno).locator(".pcard-det")).toBeHidden();
  await expect(page.locator("#nombre_proyecto")).toHaveCount(1);

  // al volver de la ficha sigue abierta la misma
  await fila(dos)
    .getByRole("button", { name: `Ver proyecto ${dos.codigo_pry}` })
    .click();
  await page.getByRole("button", { name: "Volver a proyectos" }).click();
  await expect(fila(dos).locator(".pcard-det")).toBeVisible();
  expect(errores).toEqual([]);
});

test("datos, actividades y fase se editan en la fila y sus cifras se actualizan", async ({
  page,
}) => {
  const { errores, headers, sufijo, nuevoProyecto, fila, desplegar } = await prepararApi(
    page,
    "Editar"
  );
  const proyecto = await nuevoProyecto("Original", "planeacion");
  await page.goto("/inicio#/proyectos");
  await desplegar(proyecto).click();
  const panel = fila(proyecto).locator(".pcard-det");

  // datos: se guardan con su botón, sin cerrar el panel
  await page.fill("#nombre_proyecto", `E2E Lista Corregido ${sufijo}`);
  await page.fill("#presupuesto_estimado", "80000000");
  await panel.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(panel.locator(".alerta.ok")).toContainText("Cambios guardados");
  await expect(fila(proyecto).locator(".pcard-nom")).toHaveText(`E2E Lista Corregido ${sufijo}`);
  await expect(fila(proyecto).locator(".pcard-presupuesto")).toContainText("de $80 M");
  await expect(panel).toBeVisible();

  // actividad: cada campo se guarda al cambiarlo
  const actividad = panel.locator(".pdet-act").first();
  const nombre = await actividad.locator(".pdet-act-cab a").textContent();
  await actividad.getByLabel(`Prioridad de ${nombre}`).selectOption("urgente");
  await expect(actividad.locator(".pdet-act-msj")).toHaveText("Guardado");
  await expect(fila(proyecto).locator(".pcard-estado")).toContainText("1 urgente");
  await actividad.getByLabel(`Responsable de ${nombre}`).selectOption({ index: 1 });
  await expect(actividad.locator(".pdet-act-msj")).toHaveText("Guardado");
  // fin antes del inicio: no se guarda y lo dice
  await actividad.getByLabel(`Inicio de ${nombre}`).fill("2027-05-10");
  await actividad.getByLabel(`Fin de ${nombre}`).fill("2027-05-01");
  await expect(actividad.locator(".pdet-act-msj")).toContainText("no puede ser anterior");
  await actividad.getByLabel(`Fin de ${nombre}`).fill("2027-05-20");
  await expect(actividad.locator(".pdet-act-msj")).toHaveText("Guardado");
  await actividad.getByLabel(`Estado de ${nombre}`).selectOption("completada");
  // 3 de creación del proyecto (se marcan solas) + la que se acaba de finalizar.
  await expect(fila(proyecto).locator(".pcard-avance")).toContainText(/4\/\d+ actividades/);
  await expect(actividad).toHaveClass(/finalizada/);
  const r = await page.request.get(`/proyectos/${proyecto.id}/actividades`, { headers });
  const guardada = (await r.json()).actividades.find((a) => a.descripcion === nombre);
  expect(guardada.estado).toBe("completada");
  expect(String(guardada.fecha_inicio).slice(0, 10)).toBe("2027-05-10");
  expect(String(guardada.fecha_fin).slice(0, 10)).toBe("2027-05-20");
  expect(guardada.responsable_id).not.toBeNull();

  // fase: con su botón; la fila y las actividades quedan al día
  // Diseño exige la cotización aceptada (src/dominio/requisitosDeFase.js)
  const pool = crearPool();
  try {
    await documentosHasta(pool, proyecto.id, "diseno");
  } finally {
    await pool.end();
  }
  await page.selectOption("#nueva_fase", "diseno");
  await panel.getByRole("button", { name: "Actualizar fase" }).click();
  await expect(panel.getByText("Fase actualizada.")).toBeVisible();
  await expect(fila(proyecto).locator(".pcard-fase")).toContainText("Diseño");
  await page.screenshot({ path: "test-results/proyectos-lista.png", fullPage: true });
  expect(errores).toEqual([]);
});

test("con datos sin guardar pregunta antes de cerrar o buscar", async ({ page }) => {
  const { errores, nuevoProyecto, fila, desplegar } = await prepararApi(page, "Sucio");
  const proyecto = await nuevoProyecto("Sin guardar");
  await page.goto("/inicio#/proyectos");
  await desplegar(proyecto).click();
  await page.fill("#linea_negocio", "Cambio sin guardar");

  const preguntas = [];
  let respuesta = false;
  page.on("dialog", async (dialogo) => {
    preguntas.push(dialogo.message());
    await (respuesta ? dialogo.accept() : dialogo.dismiss());
  });
  await desplegar(proyecto).click();
  await expect.poll(() => preguntas.length).toBe(1);
  await expect(fila(proyecto).locator(".pcard-det")).toBeVisible();

  const buscador = page.getByRole("searchbox", { name: "Buscar proyectos" });
  await buscador.fill(proyecto.codigo_pry);
  await expect.poll(() => preguntas.length).toBe(2);
  await expect(buscador).toHaveValue("");
  await expect(page.locator("#linea_negocio")).toHaveValue("Cambio sin guardar");

  respuesta = true;
  await desplegar(proyecto).click();
  await expect(fila(proyecto).locator(".pcard-det")).toBeHidden();
  expect(preguntas.every((p) => p.includes("cambios sin guardar"))).toBe(true);
  expect(errores).toEqual([]);
});

test("en un celular la lista y el panel caben a lo ancho", async ({ page }) => {
  const { errores, nuevoProyecto, desplegar, fila } = await prepararApi(page, "Movil");
  const proyecto = await nuevoProyecto("Con un nombre bastante largo para la fila", "planeacion");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/inicio#/proyectos");
  await desplegar(proyecto).click();
  await expect(fila(proyecto).locator(".pdet-acts")).toBeVisible();
  const desborde = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(desborde).toBeLessThanOrEqual(0);
  expect(errores).toEqual([]);
});
