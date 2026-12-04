const { test, expect } = require("@playwright/test");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");
const { DATOS_CLIENTE } = require("../helpers/cliente");
const { documentosHasta } = require("../helpers/fase");
const { crearPool } = require("../../src/config/db");

// Fases por las que pasa un proyecto hasta Seguimiento (la anterior a Cerrado).
const HASTA_SEGUIMIENTO = [
  "planeacion",
  "diseno",
  "compras",
  "produccion",
  "calidad_fat",
  "logistica",
  "instalacion",
  "sat",
  "seguimiento",
];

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
  const cambiarFase = async (id, estado) => {
    const r = await page.request.patch(`/proyectos/${id}/estado`, { headers, data: { estado } });
    expect(r.status(), `${estado}: ${await r.text()}`).toBe(200);
  };
  const { cliente } = await crear("/clientes", {
    nombre_razon_social: `E2E Activos ${etiqueta} Cliente ${sufijo}`,
    tipo_identificacion: "NIT",
    numero_identificacion: `E2E-PA-${etiqueta}-${sufijo}`,
    ...DATOS_CLIENTE,
  });
  const nuevoProyecto = async (nombre) =>
    (
      await crear("/proyectos", {
        cliente_id: cliente.id,
        responsable_id: perfil.usuario.id,
        nombre_proyecto: `E2E Activos ${nombre} ${sufijo}`,
      })
    ).proyecto;
  return { errores, cliente, nuevoProyecto, cambiarFase };
}

test("los formularios no ofrecen proyectos cancelados", async ({ page }) => {
  const { errores, cliente, nuevoProyecto, cambiarFase } = await prepararApi(page, "Sel");
  const vigente = await nuevoProyecto("Vigente");
  const cancelado = await nuevoProyecto("Cancelado");
  await cambiarFase(cancelado.id, "cancelado");

  await page.goto("/inicio#/reportes-servicio/nuevo");
  await page.selectOption("#cliente_id", String(cliente.id));
  const opciones = page.locator("#proyecto_id option");
  await expect(opciones.filter({ hasText: vigente.codigo_pry })).toHaveCount(1);
  await expect(opciones.filter({ hasText: cancelado.codigo_pry })).toHaveCount(0);
  expect(errores).toEqual([]);
});

test("un proyecto con actividades sin completar no se puede cerrar", async ({ page }) => {
  const { errores, nuevoProyecto, cambiarFase } = await prepararApi(page, "Cierre");
  const proyecto = await nuevoProyecto("Cierre");
  // Cada fase exige su documento (src/dominio/requisitosDeFase.js): se crean los mínimos.
  const pool = crearPool();
  try {
    await documentosHasta(pool, proyecto.id, "seguimiento");
  } finally {
    await pool.end();
  }
  // cada fase siembra sus actividades de plantilla; solo las ligadas a un documento se marcan solas
  for (const fase of HASTA_SEGUIMIENTO) await cambiarFase(proyecto.id, fase);

  await page.goto(`/inicio#/proyectos/${proyecto.id}`);
  await page.selectOption("#nueva_fase", "cerrado");
  await page.getByRole("button", { name: "Actualizar fase" }).click();
  const aviso = page.locator(".ficha-fase .alerta");
  await expect(aviso).toContainText(`No se puede cerrar ${proyecto.codigo_pry}`);
  await expect(aviso).toContainText("Complétalas o quita las que no apliquen.");
  await page.screenshot({ path: "test-results/proyecto-no-cierra.png", fullPage: true });
  expect(errores).toEqual([]);
});
