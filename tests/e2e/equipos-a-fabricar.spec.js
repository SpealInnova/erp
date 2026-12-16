const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, responderProximoDialogo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");
const { documentosHasta } = require("../helpers/fase");
const { crearPool } = require("../../src/config/db");

// "Equipos a fabricar" (Fase 3a): el expediente es del modelo y se reutiliza. Desde la
// ficha del proyecto se agrega un modelo ya diseñado en otro proyecto, se registran sus
// equipos con serial y la FAT de cada uno; con todo conforme el proyecto pasa a
// Logística. "Diseñar un modelo nuevo" abre el expediente con el proyecto elegido, y un
// modelo repetido da 409 con el enlace al expediente que ya existe.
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
      nombre_razon_social: `E2E Modelos Cliente ${sufijo}`,
      tipo_identificacion: "NIT",
      numero_identificacion: `E2E-MOD-${sufijo}`,
      ...DATOS_CLIENTE,
    },
    201
  );
  const nuevoProyecto = async (nombre) =>
    (
      await pedir(
        "POST",
        "/proyectos",
        {
          cliente_id: cliente.id,
          responsable_id: perfil.usuario.id,
          nombre_proyecto: `E2E Modelos ${nombre} ${sufijo}`,
        },
        201
      )
    ).proyecto;
  return { errores, sufijo, pedir, perfil, nuevoProyecto };
}

test("agregar un modelo ya diseñado, registrar 2 equipos con su FAT y pasar a Logística", async ({
  page,
}) => {
  const { errores, sufijo, pedir, perfil, nuevoProyecto } = await preparar(page, "A");
  // El modelo se diseñó y liberó en otro proyecto.
  const origen = await nuevoProyecto("Origen");
  const modelo = `E2E-MOD-${sufijo}`;
  const { expediente } = await pedir(
    "POST",
    "/expedientes-diseno",
    {
      proyecto_id: origen.id,
      producto_nombre: "Planta E2E reutilizada",
      modelo,
      responsable_diseno_id: perfil.usuario.id,
    },
    201
  );
  // Fase 7b: el protocolo FAT sale de los requisitos de entrada del expediente.
  await pedir(
    "POST",
    `/expedientes-diseno/${expediente.id}/requisitos-entrada`,
    {
      requisito: "Pureza de O2",
      fuente: "cliente",
      criterio_aceptacion: "93 ± 3 %",
      evidencia: "Registro 1",
      cumple: "si",
    },
    201
  );
  await pedir(
    "PATCH",
    `/expedientes-diseno/${expediente.id}/estado`,
    { estado: "aprobado_con_restricciones", restricciones_liberacion: "Restricción de prueba" },
    200
  );

  // El proyecto que lo reutiliza llega a Compras con los documentos mínimos de cada fase.
  const proyecto = await nuevoProyecto("Reutiliza");
  const pool = crearPool();
  try {
    await documentosHasta(pool, proyecto.id, "produccion");
  } finally {
    await pool.end();
  }
  const cambiarFase = (estado, esperado) =>
    pedir("PATCH", `/proyectos/${proyecto.id}/estado`, { estado }, esperado);
  for (const fase of ["planeacion", "diseno", "compras", "produccion"]) {
    await cambiarFase(fase, 200);
  }

  await page.goto(`/inicio#/proyectos/${proyecto.id}?pestana=datos`);
  const seccion = page.locator('[data-destino="modelos"]');
  await expect(seccion.getByRole("heading", { name: "Equipos a fabricar" })).toBeVisible();
  // El modelo de prueba de las fases (1 equipo) se quita: sin equipos ni compras, se puede.
  const deFases = seccion.locator(".modelo-proyecto").first();
  const quitar = responderProximoDialogo(page, true);
  await deFases.getByRole("button", { name: "Quitar" }).click();
  await quitar;
  await expect(seccion).toContainText("Sin modelos aún");

  // Agregar el modelo ya diseñado, con 2 equipos.
  await seccion.getByRole("button", { name: "Agregar modelo" }).click();
  const agregar = page.getByRole("dialog", { name: "Agregar modelo al proyecto" });
  await agregar.getByLabel("Buscar el modelo o el producto").fill(modelo);
  await agregar.getByRole("button", { name: "Buscar" }).click();
  const opcion = agregar.getByLabel("Expediente del modelo");
  await expect(opcion.locator("option", { hasText: modelo })).toHaveCount(1);
  await opcion.selectOption(String(expediente.id));
  await agregar.getByLabel("Equipos de este modelo").fill("2");
  await agregar.getByRole("button", { name: "Agregar modelo" }).click();
  const bloque = seccion.locator(".modelo-proyecto", { hasText: modelo });
  await expect(bloque).toContainText(`diseñado en ${origen.codigo_pry}`);
  await expect(bloque).toContainText("0 de 2 equipos registrados");

  // Registrar los 2 equipos con su serial; después ya no se ofrece registrar más.
  const series = [`E2E-SN1-${sufijo}`, `E2E-SN2-${sufijo}`];
  for (const serie of series) {
    await bloque.getByRole("button", { name: "Registrar equipo" }).click();
    const dialogo = page.getByRole("dialog", { name: `Registrar equipo de ${modelo}` });
    await dialogo.getByLabel("Número de serie").fill(serie);
    await dialogo.getByRole("button", { name: "Registrar equipo" }).click();
    await expect(bloque.getByRole("link", { name: serie })).toBeVisible();
  }
  await expect(bloque).toContainText("2 de 2 equipos registrados · 0 con FAT conforme");
  await expect(bloque.getByRole("button", { name: "Registrar equipo" })).toHaveCount(0);
  await cambiarFase("calidad_fat", 200);

  // FAT de cada equipo, criterio por criterio (Fase 7b): el resultado lo calcula el ERP. La
  // segunda sale no conforme y no deja pasar a Logística.
  const registrarFat = async (serie, cumple, medido) => {
    await bloque.getByRole("button", { name: `Registrar FAT del equipo ${serie}` }).click();
    const dialogo = page.getByRole("dialog", { name: `Registrar FAT del equipo ${serie}` });
    await expect(dialogo).toContainText(`${modelo} · Rev. 1`);
    await expect(dialogo.getByLabel("Resultado")).toHaveCount(0);
    await dialogo.getByLabel("Responsable").selectOption(String(perfil.usuario.id));
    await dialogo.getByLabel("Valor medido: Pureza de O2").fill(medido);
    await dialogo.getByLabel("¿Cumple? Pureza de O2").selectOption(cumple);
    await expect(dialogo.locator("[data-resultado-fat]")).toContainText(
      cumple === "si" ? "Conforme" : "No conforme"
    );
    await dialogo.getByLabel("Observaciones y hallazgos").fill(`Prueba ${cumple}`);
    await dialogo.getByRole("button", { name: "Registrar FAT" }).click();
    await expect(dialogo).toHaveCount(0);
  };
  await registrarFat(series[0], "si", "94 %");
  await registrarFat(series[1], "no", "85 %");
  const fila = (serie) => bloque.locator("tbody tr", { hasText: serie });
  await expect(fila(series[0])).toContainText("Conforme");
  await expect(fila(series[1])).toContainText("No conforme");
  const sinFat = await cambiarFase("logistica", 409);
  expect(sinFat.faltantes[0].clave).toBe("fat_conforme");

  // Repetir la prueba es otra FAT: cuenta la última.
  await expect(
    fila(series[1]).getByRole("button", { name: `Registrar FAT del equipo ${series[1]}` })
  ).toHaveText("Repetir prueba");
  await registrarFat(series[1], "si", "93 %");
  await expect(fila(series[1])).toContainText("2 pruebas");
  await expect(bloque).toContainText("2 con FAT conforme");
  await page.screenshot({ path: "test-results/equipos-a-fabricar.png" });
  await cambiarFase("logistica", 200);

  // El expediente muestra dónde se usa el modelo y sus equipos fabricados.
  await page.goto(`/inicio#/expedientes-diseno/${expediente.id}`);
  await expect(page.locator("#contenido")).toContainText("Usado en 2 proyectos");
  await expect(page.locator("#contenido")).toContainText(`${proyecto.codigo_pry}: 2 de 2 equipos`);
  await expect(page.locator("#contenido")).toContainText("Equipos fabricados: 2");
  expect(errores).toEqual([]);
});

test("diseñar un modelo nuevo desde la ficha; un modelo repetido enlaza el existente", async ({
  page,
}) => {
  const { errores, sufijo, perfil, nuevoProyecto } = await preparar(page, "B");
  const proyecto = await nuevoProyecto("Nuevo");
  const modelo = `E2E-NUE-${sufijo}`;

  await page.goto(`/inicio#/proyectos/${proyecto.id}?pestana=datos`);
  const seccion = page.locator('[data-destino="modelos"]');
  await expect(seccion).toContainText("Sin modelos aún");
  await seccion.getByRole("link", { name: "Diseñar un modelo nuevo" }).click();
  await expect(page).toHaveURL(/#\/expedientes-diseno\/nuevo\?proyecto=\d+/);
  await expect(page.locator("#proyecto_id")).toHaveValue(String(proyecto.id));
  await page.fill("#producto_nombre", "Planta E2E nueva");
  await page.fill("#modelo", modelo);
  await page.selectOption("#responsable_diseno_id", String(perfil.usuario.id));
  const confirmado = responderProximoDialogo(page, true);
  await page.getByRole("button", { name: "Crear expediente" }).click();
  await confirmado;
  await page.waitForURL("**/inicio#/expedientes-diseno");

  // El proyecto ya lleva el modelo, con 1 equipo.
  await page.goto(`/inicio#/proyectos/${proyecto.id}?pestana=datos`);
  const bloque = seccion.locator(".modelo-proyecto", { hasText: modelo });
  await expect(bloque).toContainText("0 de 1 equipo registrado");
  await expect(bloque).toContainText("los equipos se registran cuando el diseño esté liberado");
  await expect(bloque.getByRole("button", { name: "Registrar equipo" })).toHaveCount(0);

  // Otro expediente del mismo modelo (con otras mayúsculas) no se crea: enlaza el existente.
  await page.goto(`/inicio#/expedientes-diseno/nuevo?proyecto=${proyecto.id}`);
  await page.fill("#producto_nombre", "Planta E2E repetida");
  await page.fill("#modelo", ` ${modelo.toLowerCase()} `);
  await page.selectOption("#responsable_diseno_id", String(perfil.usuario.id));
  const confirmadoOtra = responderProximoDialogo(page, true);
  await page.getByRole("button", { name: "Crear expediente" }).click();
  await confirmadoOtra;
  const aviso = page.locator(".alerta.error");
  await expect(aviso).toContainText("ya tiene el expediente");
  await aviso.getByRole("link", { name: /^Ver EXP-/ }).click();
  await expect(page).toHaveURL(/#\/expedientes-diseno\/\d+$/);
  expect(errores).toEqual([]);
});
