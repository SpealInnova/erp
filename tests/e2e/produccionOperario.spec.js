const bcrypt = require("bcryptjs");
const { test, expect } = require("@playwright/test");
const { crearPool } = require("../../src/config/db");
const { hoyEnColombia } = require("../../src/dominio/fechaColombia");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo } = require("./helpers");

// Fase 8a: el operario, en pantalla de celular, entra con su documento y solo ve su módulo;
// inicia, pausa, toma una foto, reporta una novedad y finaliza. Sin conexión hace lo mismo y,
// al volver la señal, todo sube una sola vez (también si se pierde la respuesta del servidor).
// Producción responde la novedad y al operario le llega el aviso.

// PNG de 1×1 (el navegador lo pasa a JPEG si sale más liviano).
const FOTO = {
  name: "foto.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
    "base64"
  ),
};

function sumarDias(iso, dias) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

test.describe("Producción › tareas del operario (celular)", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  const sufijo = Date.now().toString().slice(-8);
  const codigo = `E2E-OP-${sufijo}`;
  const documento = `9${sufijo}`;
  const documentoConPuntos = `${documento.slice(0, 3)}.${documento.slice(3, 6)}.${documento.slice(6)}`;
  const operario = {
    nombre: `E2E Operario Planta ${sufijo}`,
    correo: `e2e.op.${sufijo}@speal.test`,
  };
  const ids = {};

  test.beforeAll(async () => {
    const pool = crearPool();
    try {
      const hash = await bcrypt.hash(PASSWORD, 10);
      const [u] = await pool.query(
        `INSERT INTO usuarios (nombre, correo, cedula, password_hash, rol, cargo, activo)
         VALUES (?, ?, ?, ?, 'tester', 'Operario de Planta', 1)`,
        [operario.nombre, operario.correo, documento, hash]
      );
      ids.operario = u.insertId;
      const [[principal]] = await pool.query("SELECT id FROM usuarios WHERE correo = ?", [
        USUARIO_PRINCIPAL.correo,
      ]);
      ids.principal = principal.id;
      const [c] = await pool.query(
        `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
         VALUES (?, 'NIT', ?, ?)`,
        [`E2E Cliente Operario ${sufijo}`, codigo, ids.principal]
      );
      ids.cliente = c.insertId;
      const [p] = await pool.query(
        `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
         VALUES (?, ?, ?, 'produccion', ?)`,
        [codigo, ids.cliente, `E2E Proyecto Operario ${sufijo}`, ids.principal]
      );
      ids.proyecto = p.insertId;
      await pool.query(
        "INSERT INTO proyecto_fase_responsables (proyecto_id, fase, usuario_id) VALUES (?, 'produccion', ?)",
        [ids.proyecto, ids.principal]
      );
      const dia = hoyEnColombia();
      const hoy = [dia.getFullYear(), dia.getMonth() + 1, dia.getDate()]
        .map((n) => String(n).padStart(2, "0"))
        .join("-");
      const crearActividad = async (descripcion, orden) => {
        const [r] = await pool.query(
          `INSERT INTO proyecto_actividades
             (proyecto_id, fase, categoria, descripcion, orden, origen, estado, fecha_inicio,
              fecha_fin, responsable_id, instrucciones, tiempo_estimado_min)
           VALUES (?, 'produccion', 'Producción', ?, ?, 'manual', 'pendiente', ?, ?, ?, ?, 90)`,
          [
            ids.proyecto,
            descripcion,
            orden,
            hoy,
            sumarDias(hoy, 3),
            ids.operario,
            `Torque de 12 N·m en los bornes (${descripcion}).`,
          ]
        );
        return r.insertId;
      };
      ids.conSenal = await crearActividad(`Ensamblar gabinete ${sufijo}`, 1);
      ids.sinSenal = await crearActividad(`Cablear tablero ${sufijo}`, 2);
    } finally {
      await pool.end();
    }
  });

  test.afterAll(async () => {
    const pool = crearPool();
    try {
      const actividades = [ids.conSenal, ids.sinSenal].filter(Boolean);
      const usuarios = [ids.operario].filter(Boolean);
      if (actividades.length) {
        const [novedades] = await pool.query(
          "SELECT id FROM actividad_novedades WHERE actividad_id IN (?)",
          [actividades]
        );
        const novedadIds = novedades.map((n) => n.id);
        await pool.query(
          `DELETE FROM archivos_adjuntos
            WHERE (tabla = 'proyecto_actividades' AND registro_id IN (?))
               OR (tabla = 'actividad_novedades' AND registro_id IN (?))`,
          [actividades, novedadIds.length ? novedadIds : [0]]
        );
        await pool.query(
          `DELETE FROM auditoria
            WHERE (tabla = 'actividad_novedades' AND registro_id IN (?))
               OR (tabla = 'proyecto_actividades' AND registro_id IN (?))
               OR (tabla = 'archivos_adjuntos' AND usuario_id IN (?))`,
          [novedadIds.length ? novedadIds : [0], actividades, usuarios.length ? usuarios : [0]]
        );
        await pool.query("DELETE FROM actividad_novedades WHERE actividad_id IN (?)", [
          actividades,
        ]);
        await pool.query("DELETE FROM actividad_periodos_trabajo WHERE actividad_id IN (?)", [
          actividades,
        ]);
      }
      if (ids.proyecto) {
        await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id = ?", [ids.proyecto]);
        await pool.query("DELETE FROM transiciones_estado WHERE proyecto_id = ?", [ids.proyecto]);
        await pool.query("DELETE FROM proyecto_fase_responsables WHERE proyecto_id = ?", [
          ids.proyecto,
        ]);
        await pool.query("DELETE FROM proyecto_drive_carpetas WHERE proyecto_id = ?", [
          ids.proyecto,
        ]);
        await pool.query("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
      }
      if (ids.cliente) await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
      await pool.query("DELETE FROM notificaciones WHERE mensaje LIKE ?", [`%${codigo}%`]);
      if (usuarios.length) {
        await pool.query("DELETE FROM auditoria WHERE usuario_id IN (?)", [usuarios]);
        await pool.query("DELETE FROM notificaciones WHERE usuario_id IN (?)", [usuarios]);
        await pool.query("DELETE FROM usuarios WHERE id IN (?)", [usuarios]);
      }
    } finally {
      await pool.end();
    }
  });

  async function contar(sql, parametros) {
    const pool = crearPool();
    try {
      const [[fila]] = await pool.query(sql, parametros);
      return fila;
    } finally {
      await pool.end();
    }
  }

  test("trabaja con y sin señal; todo sube una vez y Producción responde la novedad", async ({
    page,
    context,
  }) => {
    test.setTimeout(90000);
    const errores = [];
    page.on("pageerror", (error) => errores.push(String(error)));
    const estado = page.locator("#estado-sincronizacion");
    const alDia = () => expect(estado).toHaveAttribute("data-pendientes", "0");

    // Entra con el documento (con puntos) y va a su página.
    await page.goto("/login");
    await page.fill("#correo", documentoConPuntos);
    await page.fill("#password", PASSWORD);
    await page.click("#boton-login");
    await page.waitForURL("**/operario**");
    await expect(page.locator("#nombre-operario")).toHaveText(operario.nombre);
    await expect(page.getByRole("heading", { name: "Mis tareas de producción" })).toBeVisible();

    // Solo su módulo: el ERP lo devuelve a su página y la API le niega lo demás.
    const token = await page.evaluate(() => localStorage.getItem("erp_token_operario"));
    const prohibido = await page.request.get("/clientes", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(prohibido.status()).toBe(403);
    await page.goto("/inicio");
    await page.waitForURL("**/operario**");

    await page.getByRole("button", { name: "Todas" }).click();
    await expect(page.locator("a.tarjeta-tarea")).toHaveCount(2);
    await page.locator(`a.tarjeta-tarea[data-tarea="${ids.conSenal}"]`).click();
    await expect(page.locator(".instrucciones")).toContainText("Torque de 12 N·m");
    await expect(page.getByText("Trabajado: 0 min de 1 h 30 min estimados")).toBeVisible();
    // 8a-2: las acciones van en una barra fija abajo, al alcance del pulgar (botones de 48 px o
    // más); la barra de navegación se oculta en la tarea.
    const barraAcciones = page.locator('[data-destino="acciones-tarea"]');
    const caja = await barraAcciones.boundingBox();
    expect(caja.y + caja.height).toBeGreaterThan(840);
    const iniciarCaja = await page.locator('[data-accion="iniciar"]').boundingBox();
    expect(iniciarCaja.height).toBeGreaterThanOrEqual(48);
    await expect(page.locator("#nav-operario")).toBeHidden();

    // Iniciar: se pierde la respuesta del servidor (el registro sí llegó). Queda por subir y,
    // al sincronizar, el servidor devuelve el mismo periodo: no se duplica.
    let perdidas = 0;
    await page.route(
      `**/produccion/mis-tareas/${ids.conSenal}/iniciar`,
      async (route) => {
        await route.fetch();
        perdidas += 1;
        await route.abort("failed");
      },
      { times: 1 }
    );
    await page.locator('[data-accion="iniciar"]').click();
    await expect(estado).toHaveAttribute("data-pendientes", "1");
    expect(perdidas).toBe(1);
    await estado.getByRole("button", { name: "Sincronizar" }).click();
    await alDia();
    await expect(page.locator(".pill", { hasText: "En curso" })).toBeVisible();
    expect(
      await contar("SELECT COUNT(*) AS n FROM actividad_periodos_trabajo WHERE actividad_id = ?", [
        ids.conSenal,
      ])
    ).toEqual({ n: 1 });

    await page.locator('[data-accion="pausar"]').click();
    await alDia();
    await expect(page.locator(".pill", { hasText: "En pausa" })).toBeVisible();

    // Foto desde la cámara del celular.
    await page.locator('input[type="file"][capture]').first().setInputFiles(FOTO);
    await alDia();
    await expect(page.getByRole("heading", { name: "Mis fotos (1)" })).toBeVisible();

    // Vuelve a trabajar y reporta una novedad que detiene la tarea: cierra el periodo.
    await page.locator('[data-accion="iniciar"]').click();
    await alDia();
    await page.locator('[data-accion="novedad"]').click();
    const dialogoNovedad = page.getByRole("dialog", { name: "Reportar novedad" });
    await dialogoNovedad.locator("#novedad-tipo").selectOption("falta_material");
    await dialogoNovedad.locator("#novedad-descripcion").fill(`Faltan bornes ${sufijo}`);
    await dialogoNovedad.locator("#novedad-detiene").check();
    await dialogoNovedad.locator('[data-accion="guardar-novedad"]').click();
    await alDia();
    await expect(page.locator("li.novedad[data-novedad]")).toContainText(`Faltan bornes ${sufijo}`);
    await expect(page.locator(".pill", { hasText: "En pausa" })).toBeVisible();

    await page.locator('[data-accion="finalizar"]').click();
    await page
      .getByRole("dialog", { name: "Finalizar tarea" })
      .locator('[data-accion="confirmar-finalizar"]')
      .click();
    await alDia();
    await expect(page.locator(".pill", { hasText: "Finalizada" })).toBeVisible();
    await expect(page.locator('[data-accion="iniciar"]')).toHaveCount(0);
    expect(
      await contar(
        `SELECT COUNT(*) AS n, SUM(fin IS NULL) AS abiertos
           FROM actividad_periodos_trabajo WHERE actividad_id = ?`,
        [ids.conSenal]
      )
    ).toEqual({ n: 2, abiertos: "0" });

    // --- Sin señal: la otra tarea, desde lo guardado en el celular ---
    await context.setOffline(true);
    await page.getByRole("link", { name: "← Mis tareas" }).click();
    await expect(page.getByText(/Sin conexión: mostrando lo guardado/)).toBeVisible();
    await page.locator(`a.tarjeta-tarea[data-tarea="${ids.sinSenal}"]`).click();
    await page.locator('[data-accion="iniciar"]').click();
    await expect(estado).toHaveAttribute("data-pendientes", "1");
    await expect(estado).toContainText("Sin conexión: 1 registro(s) por subir");
    await expect(page.locator(".pill", { hasText: "En curso" })).toBeVisible();
    await page.locator('input[type="file"][capture]').first().setInputFiles(FOTO);
    await expect(estado).toHaveAttribute("data-pendientes", "2");
    await expect(page.locator("figure.por-subir")).toHaveCount(1);
    await page.locator('[data-accion="novedad"]').click();
    const otraNovedad = page.getByRole("dialog", { name: "Reportar novedad" });
    await otraNovedad.locator("#novedad-tipo").selectOption("herramienta");
    await otraNovedad.locator("#novedad-descripcion").fill(`Sin pelacables ${sufijo}`);
    await otraNovedad.locator('[data-accion="guardar-novedad"]').click();
    await expect(estado).toHaveAttribute("data-pendientes", "3");
    await page.locator('[data-accion="finalizar"]').click();
    await page
      .getByRole("dialog", { name: "Finalizar tarea" })
      .locator('[data-accion="confirmar-finalizar"]')
      .click();
    await expect(estado).toHaveAttribute("data-pendientes", "4");
    await expect(page.locator(".pill", { hasText: "Finalizada" })).toBeVisible();
    expect(
      await contar("SELECT estado FROM proyecto_actividades WHERE id = ?", [ids.sinSenal])
    ).toEqual({ estado: "pendiente" });

    // Vuelve la señal: sube todo, en orden y una sola vez.
    await context.setOffline(false);
    await expect(estado).toHaveAttribute("data-pendientes", "0", { timeout: 15000 });
    await expect(estado).toContainText("Todo al día");
    expect(
      await contar(
        `SELECT a.estado,
                (SELECT COUNT(*) FROM actividad_periodos_trabajo p
                  WHERE p.actividad_id = a.id AND p.fin IS NOT NULL AND p.sin_conexion = 1) AS periodos,
                (SELECT COUNT(*) FROM actividad_novedades n WHERE n.actividad_id = a.id) AS novedades,
                (SELECT COUNT(*) FROM archivos_adjuntos f
                  WHERE f.tabla = 'proyecto_actividades' AND f.registro_id = a.id
                    AND f.deleted_at IS NULL) AS fotos
           FROM proyecto_actividades a WHERE a.id = ?`,
        [ids.sinSenal]
      )
    ).toEqual({ estado: "completada", periodos: 1, novedades: 1, fotos: 1 });

    // El enlace del correo (raíz del ERP + #/produccion/tarea/:id) lo lleva a su tarea sin
    // entrar de nuevo; sin ese enlace, el login se sigue mostrando (otra persona en el equipo).
    await page.goto("/login");
    await expect(page.locator("#boton-login")).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto(`/#/produccion/tarea/${ids.conSenal}`);
    await page.waitForURL(`**/operario#/produccion/tarea/${ids.conSenal}`);
    await expect(page.locator(".instrucciones")).toContainText("Torque de 12 N·m");

    // --- 8a-2: barra de abajo (Hoy, Todas, Mi semana) ---
    await page.getByRole("link", { name: "← Mis tareas" }).click();
    const navegacion = page.locator("#nav-operario");
    await navegacion.getByRole("button", { name: "Hoy" }).click();
    await expect(page.locator('[data-destino="hoy-llevas"]')).toHaveText(
      /Hoy (llevas .+ de 8 h|no es día laborable)/
    );
    await navegacion.getByRole("button", { name: "Mi semana" }).click();
    await expect(page.getByRole("heading", { name: "Mi semana" })).toBeVisible();
    await expect(page.locator("li.dia-semana")).toHaveCount(7);
    await expect(page.locator("main")).toContainText("Finalizaste 2 tarea(s)");
    await expect(navegacion.getByRole("button", { name: "Mi semana" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    // Sin señal se ve lo guardado en el celular.
    await context.setOffline(true);
    await navegacion.getByRole("button", { name: "Todas" }).click();
    await navegacion.getByRole("button", { name: "Mi semana" }).click();
    await expect(page.getByText(/Sin conexión: mostrando lo guardado/)).toBeVisible();
    await expect(page.locator("li.dia-semana")).toHaveCount(7);
    await context.setOffline(false);
    await alDia();

    // --- Producción responde la novedad (otra pestaña, con su propia sesión) ---
    const produccion = await context.newPage();
    await produccion.setViewportSize({ width: 1280, height: 900 });
    await iniciarSesionComo(produccion, USUARIO_PRINCIPAL, PASSWORD);
    // 8a-2: una tarea que no alcanza a terminarse hoy sale "en riesgo" en el panel.
    const hoy = hoyEnColombia();
    const diaHoy = [hoy.getFullYear(), hoy.getMonth() + 1, hoy.getDate()]
      .map((n) => String(n).padStart(2, "0"))
      .join("-");
    const descripcionRiesgo = `Soldar bastidor ${sufijo}`;
    const conexion = crearPool();
    try {
      const [r] = await conexion.query(
        `INSERT INTO proyecto_actividades
           (proyecto_id, fase, categoria, descripcion, orden, origen, estado, fecha_inicio,
            fecha_fin, responsable_id, tiempo_estimado_min)
         VALUES (?, 'produccion', 'Producción', ?, 3, 'manual', 'pendiente', ?, ?, ?, 9000)`,
        [ids.proyecto, descripcionRiesgo, diaHoy, diaHoy, ids.operario]
      );
      ids.riesgo = r.insertId;
    } finally {
      await conexion.end();
    }
    await produccion.goto("/inicio#/produccion");
    await expect(produccion.locator("main")).toContainText(operario.nombre);
    const tarjetaOperario = produccion.locator(`article[data-operario="${ids.operario}"]`);
    await expect(tarjetaOperario.locator('[data-destino="disponibilidad"] .pill')).toHaveCount(1);
    await expect(tarjetaOperario.locator('[data-destino="ocupado_hasta"]')).toContainText(
      "Ocupado hasta"
    );
    await expect(tarjetaOperario.locator('[data-destino="indicadores"]')).toContainText("Plazo");
    const alertaRiesgo = produccion.locator('[data-destino="alertas"] li', {
      hasText: descripcionRiesgo,
    });
    await expect(alertaRiesgo).toContainText("En riesgo");
    // Desde la alerta se llega a la tarjeta del operario con la tarea resaltada.
    await alertaRiesgo.getByRole("link", { name: "Ver operario" }).click();
    const tareaRiesgo = produccion.locator(`li[data-tarea="${ids.riesgo}"]`);
    await expect(tareaRiesgo).toHaveClass(/destino-resaltado/);
    // Aplazar: la nueva fecha de fin, desde hoy.
    await tareaRiesgo.getByRole("button", { name: `Aplazar ${descripcionRiesgo}` }).click();
    const dialogoAplazar = produccion.getByRole("dialog", { name: /Aplazar/ });
    await expect(dialogoAplazar.locator('[name="fecha_fin"]')).toHaveAttribute("min", diaHoy);
    await dialogoAplazar.locator('[name="fecha_fin"]').fill(sumarDias(diaHoy, 60));
    await dialogoAplazar.getByRole("button", { name: "Aplazar" }).click();
    await expect(produccion.locator(".alerta.ok", { hasText: "Tarea aplazada" })).toBeVisible();
    await expect(
      produccion.locator('[data-destino="alertas"] li', { hasText: descripcionRiesgo })
    ).toHaveCount(0);
    await produccion.goto("/inicio#/produccion/novedades");
    const tarjeta = produccion.locator("article[data-novedad]", {
      hasText: `Faltan bornes ${sufijo}`,
    });
    await expect(tarjeta).toContainText("Detuvo la tarea");
    await tarjeta.getByLabel("Respuesta al operario").fill("Los bornes llegan mañana a las 8.");
    await tarjeta.getByRole("button", { name: "Responder y marcar atendida" }).click();
    await expect(produccion.locator(".alerta.ok")).toContainText("Novedad atendida");

    // En la ventana de la actividad: tiempo trabajado y la novedad atendida.
    await produccion.goto(`/inicio#/proyectos/${ids.proyecto}/actividades/${ids.conSenal}`);
    await produccion.getByRole("button", { name: "Gestionar actividad" }).click();
    const paraOperario = produccion.locator('details[data-destino="para_el_operario"]');
    await paraOperario.locator("summary").click();
    await expect(paraOperario.locator('[data-destino="tiempo_trabajado"]')).toContainText(
      "de 1 h 30 min estimados"
    );
    await expect(paraOperario.locator("li[data-novedad]")).toContainText("Atendida");
    await expect(paraOperario.locator('textarea[name="instrucciones"]')).toHaveValue(
      /Torque de 12 N·m/
    );
    await produccion.close();

    // Al operario le llega el aviso con la respuesta.
    await page.locator("#btn-avisos").click();
    await expect(page.locator("#panel-avisos")).toContainText("Respondieron tu novedad");

    // Si el servidor ya no acepta la sesión, se olvida: el enlace pide entrar y, al entrar,
    // vuelve a la tarea.
    await page.evaluate(() => {
      // Al entrar Producción en este navegador se borró la sesión guardada; se usa la de la
      // pestaña, alterada para que el servidor la rechace.
      const [cabecera, , firma] = sessionStorage.getItem("erp_token").split(".");
      const datos = btoa(JSON.stringify({ id: 0, exp: Math.floor(Date.now() / 1000) + 3600 }));
      localStorage.setItem("erp_token_operario", `${cabecera}.${datos}.${firma}`);
      sessionStorage.removeItem("erp_token");
    });
    // Cambiar solo el # no recarga la página: se recarga para que lea la sesión.
    await page.goto(`/operario#/produccion/tarea/${ids.sinSenal}`);
    await page.reload();
    await expect(page.locator("#estado-sincronizacion")).toContainText("Tu sesión venció");
    expect(await page.evaluate(() => localStorage.getItem("erp_token_operario"))).toBeNull();
    await page.locator("#estado-sincronizacion").getByRole("link", { name: "Entrar" }).click();
    await page.waitForURL(`**/login#/produccion/tarea/${ids.sinSenal}`);
    await page.fill("#correo", documentoConPuntos);
    await page.fill("#password", PASSWORD);
    await page.click("#boton-login");
    await page.waitForURL(`**/operario#/produccion/tarea/${ids.sinSenal}`);
    await expect(page.locator("#nombre-operario")).toHaveText(operario.nombre);
    expect(errores).toEqual([]);
  });
});
