const bcrypt = require("bcryptjs");
const { test, expect } = require("@playwright/test");
const { crearPool } = require("../../src/config/db");
const { hoyEnColombia } = require("../../src/dominio/fechaColombia");
const { PASSWORD, USUARIO_PRINCIPAL } = require("./fixtures");
const { iniciarSesionComo, responderProximoDialogo } = require("./helpers");

// Fase 8a-3: el operario, en pantalla de celular y sin señal, reporta un atraso y avisa que no
// estará; al volver la señal, cada uno sube una sola vez. El supervisor suspende la tarea hasta
// una fecha y aprueba la ausencia desde las alertas del panel; el operario ve la tarea
// suspendida (sin botones de trabajo) y sus solicitudes en Mi semana; luego se reanuda.

function sumarDias(iso, dias) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function hoyClave() {
  const dia = hoyEnColombia();
  return [dia.getFullYear(), dia.getMonth() + 1, dia.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
}

test.describe("Producción › atrasos y no disponible (celular)", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  const sufijo = Date.now().toString().slice(-8);
  const codigo = `E2E-SOL-${sufijo}`;
  const operario = {
    nombre: `E2E Operario Solicitudes ${sufijo}`,
    correo: `e2e.sol.${sufijo}@speal.test`,
  };
  const descripcion = `Pintar gabinete ${sufijo}`;
  const ids = {};

  test.beforeAll(async () => {
    const pool = crearPool();
    try {
      const hash = await bcrypt.hash(PASSWORD, 10);
      const [u] = await pool.query(
        `INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo)
         VALUES (?, ?, ?, 'tester', 'Operario de Planta', 1)`,
        [operario.nombre, operario.correo, hash]
      );
      ids.operario = u.insertId;
      const [[principal]] = await pool.query("SELECT id FROM usuarios WHERE correo = ?", [
        USUARIO_PRINCIPAL.correo,
      ]);
      ids.principal = principal.id;
      const [c] = await pool.query(
        `INSERT INTO clientes (nombre_razon_social, tipo_identificacion, numero_identificacion, created_by)
         VALUES (?, 'NIT', ?, ?)`,
        [`E2E Cliente Solicitudes ${sufijo}`, codigo, ids.principal]
      );
      ids.cliente = c.insertId;
      const [p] = await pool.query(
        `INSERT INTO proyectos (codigo_pry, cliente_id, nombre_proyecto, estado, responsable_id)
         VALUES (?, ?, ?, 'produccion', ?)`,
        [codigo, ids.cliente, `E2E Proyecto Solicitudes ${sufijo}`, ids.principal]
      );
      ids.proyecto = p.insertId;
      const hoy = hoyClave();
      const [a] = await pool.query(
        `INSERT INTO proyecto_actividades
           (proyecto_id, fase, categoria, descripcion, orden, origen, estado, fecha_inicio,
            fecha_fin, responsable_id, tiempo_estimado_min)
         VALUES (?, 'produccion', 'Producción', ?, 1, 'manual', 'pendiente', ?, ?, ?, 120)`,
        [ids.proyecto, descripcion, hoy, sumarDias(hoy, 3), ids.operario]
      );
      ids.tarea = a.insertId;
    } finally {
      await pool.end();
    }
  });

  test.afterAll(async () => {
    const pool = crearPool();
    try {
      const usuarios = [ids.operario].filter(Boolean);
      if (usuarios.length) {
        const [atrasos] = await pool.query(
          "SELECT id FROM actividad_atrasos WHERE usuario_id IN (?)",
          [usuarios]
        );
        const [ausencias] = await pool.query("SELECT id FROM ausencias WHERE usuario_id IN (?)", [
          usuarios,
        ]);
        const lista = (filas) => (filas.length ? filas.map((f) => f.id) : [0]);
        await pool.query(
          `DELETE FROM auditoria
            WHERE usuario_id IN (?)
               OR (tabla = 'actividad_atrasos' AND registro_id IN (?))
               OR (tabla = 'ausencias' AND registro_id IN (?))
               OR (tabla = 'proyecto_actividades' AND registro_id = ?)`,
          [usuarios, lista(atrasos), lista(ausencias), ids.tarea || 0]
        );
        await pool.query("DELETE FROM actividad_atrasos WHERE usuario_id IN (?)", [usuarios]);
        await pool.query("DELETE FROM ausencias WHERE usuario_id IN (?)", [usuarios]);
      }
      if (ids.proyecto) {
        await pool.query("DELETE FROM actividad_periodos_trabajo WHERE actividad_id = ?", [
          ids.tarea || 0,
        ]);
        await pool.query("DELETE FROM proyecto_actividades WHERE proyecto_id = ?", [ids.proyecto]);
        await pool.query("DELETE FROM proyectos WHERE id = ?", [ids.proyecto]);
      }
      if (ids.cliente) await pool.query("DELETE FROM clientes WHERE id = ?", [ids.cliente]);
      await pool.query("DELETE FROM notificaciones WHERE mensaje LIKE ?", [`%${codigo}%`]);
      await pool.query("DELETE FROM notificaciones WHERE mensaje LIKE ?", [`%${sufijo}%`]);
      if (usuarios.length) {
        await pool.query("DELETE FROM notificaciones WHERE usuario_id IN (?)", [usuarios]);
        await pool.query("DELETE FROM usuarios WHERE id IN (?)", [usuarios]);
      }
    } finally {
      await pool.end();
    }
  });

  async function consultar(sql, parametros) {
    const pool = crearPool();
    try {
      const [[fila]] = await pool.query(sql, parametros);
      return fila;
    } finally {
      await pool.end();
    }
  }

  test("reporta sin señal; el supervisor suspende y aprueba; el operario lo ve", async ({
    page,
    context,
  }) => {
    test.setTimeout(90000);
    const errores = [];
    page.on("pageerror", (error) => errores.push(String(error)));
    const estado = page.locator("#estado-sincronizacion");
    const hoy = hoyClave();

    await page.goto("/login");
    await page.fill("#correo", operario.correo);
    await page.fill("#password", PASSWORD);
    await page.click("#boton-login");
    await page.waitForURL("**/operario**");
    // Abre la tarea con señal: queda guardada en el celular.
    await page.getByRole("button", { name: "Todas" }).click();
    await page.locator(`a.tarjeta-tarea[data-tarea="${ids.tarea}"]`).click();
    await expect(page.getByRole("heading", { name: descripcion })).toBeVisible();
    await page.getByRole("link", { name: "← Mis tareas" }).click();
    await expect(estado).toHaveAttribute("data-pendientes", "0");

    // --- Sin señal: 🚫 No disponible mañana y ⏰ atraso en la tarea ---
    await context.setOffline(true);
    await page.locator('[data-accion="no-disponible"]').click();
    const noDisponible = page.getByRole("dialog", { name: "No disponible" });
    await expect(noDisponible).toContainText("No escribas diagnósticos");
    await noDisponible.getByRole("button", { name: "Mañana" }).click();
    await noDisponible.getByRole("button", { name: "Cita médica" }).click();
    await noDisponible.locator("#ausencia-justificacion").fill(`Cita de control ${sufijo}`);
    await noDisponible.locator('[data-accion="enviar-ausencia"]').click();
    await expect(estado).toHaveAttribute("data-pendientes", "1");

    await page.locator(`a.tarjeta-tarea[data-tarea="${ids.tarea}"]`).click();
    await page.locator("summary", { hasText: "Más" }).click();
    await page.locator('[data-accion="reportar-atraso"]').click();
    const dialogoAtraso = page.getByRole("dialog", { name: "Reportar atraso" });
    await expect(dialogoAtraso.locator("#atraso-fecha")).toHaveAttribute("min", sumarDias(hoy, 4));
    await dialogoAtraso.getByRole("button", { name: "Proveedor" }).click();
    // Menos de 20 caracteres: no se envía.
    await dialogoAtraso.locator("#atraso-justificacion").fill("Sin pintura");
    await dialogoAtraso.locator('[data-accion="enviar-atraso"]').click();
    await expect(dialogoAtraso.locator(".alerta.error")).toContainText("al menos 20");
    await dialogoAtraso
      .locator("#atraso-justificacion")
      .fill(`El proveedor no entregó la pintura ${sufijo}`);
    await dialogoAtraso.locator('[data-accion="enviar-atraso"]').click();
    await expect(estado).toHaveAttribute("data-pendientes", "2");
    await expect(page.locator(".pill", { hasText: "Atraso por decidir" })).toBeVisible();

    // Vuelve la señal: cada uno sube una sola vez.
    await context.setOffline(false);
    await expect(estado).toHaveAttribute("data-pendientes", "0", { timeout: 15000 });
    expect(
      await consultar(
        `SELECT (SELECT COUNT(*) FROM actividad_atrasos WHERE usuario_id = ? AND sin_conexion = 1) AS atrasos,
                (SELECT COUNT(*) FROM ausencias WHERE usuario_id = ? AND estado = 'solicitada') AS ausencias`,
        [ids.operario, ids.operario]
      )
    ).toEqual({ atrasos: 1, ausencias: 1 });

    // --- El supervisor decide desde las alertas del panel ---
    const panel = await context.newPage();
    await panel.setViewportSize({ width: 1280, height: 900 });
    await iniciarSesionComo(panel, USUARIO_PRINCIPAL, PASSWORD);
    await panel.goto("/inicio#/produccion");
    const alertaAtraso = panel.locator('[data-destino="alertas"] li[data-alerta="atraso"]', {
      hasText: descripcion,
    });
    await expect(alertaAtraso).toContainText(`El proveedor no entregó la pintura ${sufijo}`);
    await alertaAtraso.getByRole("button", { name: /Decidir/ }).click();
    const decidir = panel.getByRole("dialog", { name: /Decidir el atraso/ });
    await decidir.locator('[name="accion"]').selectOption("suspender");
    await expect(decidir.locator('[name="suspendida_hasta"]')).toHaveAttribute(
      "min",
      sumarDias(hoy, 1)
    );
    await decidir.locator('[name="suspendida_hasta"]').fill(sumarDias(hoy, 2));
    await decidir.locator('[name="fecha_fin"]').fill(sumarDias(hoy, 5));
    await decidir.locator('[name="respuesta"]').fill("Esperamos la pintura del proveedor");
    await decidir.getByRole("button", { name: "Guardar decisión" }).click();
    await expect(panel.locator(".alerta.ok", { hasText: "Tarea suspendida" })).toBeVisible();

    const alertaAusencia = panel.locator('[data-destino="alertas"] li[data-alerta="ausencia"]', {
      hasText: operario.nombre,
    });
    await alertaAusencia.getByRole("button", { name: /Decidir/ }).click();
    await panel
      .getByRole("dialog", { name: /Ausencia de/ })
      .getByRole("button", { name: "Aprobar" })
      .click();
    await expect(panel.locator(".alerta.ok", { hasText: "Solicitud aprobada" })).toBeVisible();

    // La pestaña Ausencias la muestra aprobada.
    await panel.goto("/inicio#/produccion/ausencias");
    await expect(panel.locator("#subtabs")).toContainText("Ausencias");
    const filaAusencia = panel.locator("tr", { hasText: operario.nombre }).filter({
      hasText: "Cita médica",
    });
    await expect(filaAusencia).toContainText("Aprobada");
    await expect(filaAusencia).toContainText("Cita médica");
    await expect(panel.locator('[data-destino="fuera-de-jornada"]')).toContainText(
      "Horas fuera de la jornada"
    );

    // --- El operario ve la tarea suspendida y sus solicitudes ---
    await page.goto(`/operario#/produccion/tarea/${ids.tarea}`);
    await page.reload();
    await expect(page.locator('[data-destino="suspension"]')).toContainText(
      "Esperamos la pintura del proveedor"
    );
    await expect(page.locator('[data-accion="iniciar"]')).toHaveCount(0);
    await page.getByRole("link", { name: "← Mis tareas" }).click();
    await page.locator("#nav-operario").getByRole("button", { name: "Mi semana" }).click();
    const solicitudes = page.locator('[data-destino="mis-solicitudes"]');
    await expect(solicitudes.locator("li", { hasText: "Cita médica" })).toContainText("Aprobada");
    await expect(solicitudes.locator("li", { hasText: descripcion })).toContainText("Suspendida");

    // --- El supervisor la reanuda y el operario puede iniciarla ---
    await panel.goto(`/inicio#/produccion?operario=${ids.operario}&tarea=${ids.tarea}`);
    const tareaPanel = panel.locator(`li[data-tarea="${ids.tarea}"]`);
    await expect(tareaPanel.locator('[data-destino="suspension"]')).toBeVisible();
    const confirmado = responderProximoDialogo(panel, true);
    await tareaPanel.getByRole("button", { name: `Reanudar ${descripcion}` }).click();
    await confirmado;
    await expect(panel.locator(".alerta.ok", { hasText: "Tarea reanudada" })).toBeVisible();
    await panel.close();

    await page.goto(`/operario#/produccion/tarea/${ids.tarea}`);
    await page.reload();
    await expect(page.locator('[data-destino="suspension"]')).toHaveCount(0);
    await expect(page.locator('[data-accion="iniciar"]')).toBeVisible();
    expect(errores).toEqual([]);
  });
});
