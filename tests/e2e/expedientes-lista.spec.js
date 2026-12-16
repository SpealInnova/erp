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
  // El expediente es de un modelo (Fase 3a): el modelo se pide al crear y no se repite.
  let n = 0;
  const nuevoExpediente = async () => {
    n += 1;
    return (
      await crear("/expedientes-diseno", {
        proyecto_id: proyecto.id,
        producto_nombre: `Planta E2E ${sufijo}-${n}`,
        modelo: `PSA-E2E-${sufijo}-${n}`,
        responsable_diseno_id: usuario.id,
      })
    ).expediente;
  };

  // Un registro completo y conforme en cada paso.
  async function completarPorApi(expediente) {
    const base = `/expedientes-diseno/${expediente.id}`;
    // Fase 6d: la planificación (los textos ya vienen del FO-ID-001) y sin módulo lógico.
    await enviar(
      "put",
      base,
      {
        responsable_planificacion_id: usuario.id,
        fecha_inicio_documentacion: "2026-11-01",
        codigo_diseno: `SP-${expediente.modelo}`, // Fase 7b: se exige para liberar
      },
      200
    );
    await enviar("put", `${base}/modulo-logico`, { aplica: "no" }, 200);
    const { requisito } = await crear(`${base}/requisitos-entrada`, {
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
      situacion_peligrosa: "Falla del regulador",
      severidad: "4",
      probabilidad: "3",
      control: "Válvula de alivio",
      verificacion_control: "Prueba de disparo",
      aceptable: "si",
      responsable_id: usuario.id,
    });
    // Gestión de riesgos (Fase 6a): el Gerente General aprueba su propio plan.
    const gr = `${base}/gestion-riesgos`;
    await enviar(
      "put",
      `${gr}/plan`,
      {
        uso_previsto: "Oxígeno para clínica",
        mal_uso_previsible: "Operar sin mantenimiento",
        responsable_id: usuario.id,
        fecha_elaboracion: "2026-11-01",
        equipo_participante: "Diseño y Calidad",
        etapas_cubiertas: ["diseno", "uso"],
        metodo_analisis: "matriz",
        criterios_aceptabilidad: "Zona baja o media con control",
        criterio_residual_global: "Ninguno en zona alta",
        fuentes_posproduccion: "Reportes de servicio",
        registros_requeridos: "FO-ID-009 y FO-ID-010",
      },
      200
    );
    await enviar("post", `${gr}/plan/aprobacion`, undefined, 200);
    for (const criterio of [
      "caracteristicas_seguridad",
      "riesgos_por_controles",
      "residual_global",
      "beneficio_riesgo",
      "archivo_completo",
    ]) {
      await enviar(
        "put",
        `${gr}/criterios/${criterio}`,
        { cumple: "si", evidencia: "Archivo" },
        200
      );
    }
    await enviar("put", `${gr}/resultado`, { resultado: "aprobada" }, 200);
    await crear(`${base}/verificaciones`, {
      requisito_id: requisito.id,
      metodo: "ensayo",
      criterio: "≥ 5 L/s",
      resultado: "conforme",
      evidencia: "Registro 2",
      responsable_id: usuario.id,
      fecha: "2026-11-02",
    });
    await crear(`${base}/validaciones`, {
      aspecto_validado: "Uso en clínica",
      metodo: "fat",
      condicion_prueba: "Nominal",
      criterio_aceptacion: "Pureza 93 ± 3 %",
      resultado: "conforme",
      evidencia: "Protocolo 1",
      responsable_id: usuario.id,
      fecha: "2026-11-02",
    });
    await crear(`${base}/transferencias`, {
      elemento_transferido: "Planos",
      area: "produccion",
      metodo: "entrega_controlada",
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

test("fila y panel: qué falta, qué cambia al completarlo y a quién; dónde se usa el modelo", async ({
  page,
}) => {
  const { errores, usuario, nuevoExpediente, completarPorApi, fila, desplegar } = await preparar(
    page,
    "A"
  );
  const vacio = await nuevoExpediente();
  const listo = await nuevoExpediente();
  await completarPorApi(listo);

  await page.goto("/inicio#/expedientes-diseno");
  const suFila = fila(vacio.codigo_expediente);
  // 10 del control de diseño, 2 de la planificación, el módulo lógico (Fase 6d) y el código del
  // diseño (Fase 7b, en "Datos del modelo")
  await expect(suFila.locator(".pcard-estado")).toContainText("Faltan 14 datos");
  await expect(suFila.locator(".pcard-flujo")).toContainText("1 de 12");
  await expect(suFila.locator(".pcard-equipo")).toContainText("0 equipos");
  await expect(suFila.locator(".pcard-equipo")).toContainText("en 1 proyecto");
  const filaLista = fila(listo.codigo_expediente);
  await expect(filaLista.locator(".pcard-estado")).toContainText("Listo para liberar");
  await expect(filaLista.locator(".pcard-flujo")).toContainText("12 de 12");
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
  // el primer paso abierto (la planificación, Fase 6d), con a quién afecta
  const planificacion = faltan.getByRole("row", { name: /^Responsable de planificación/ });
  await expect(planificacion).toContainText(`Responsable de diseño (${usuario.nombre})`);
  // otro paso: lo que cambia al completarlo y a quién afecta
  await faltan.locator("summary", { hasText: "Requisitos de entrada" }).click();
  const requisitos = faltan.getByRole("row", { name: /^Registrar los requisitos de entrada/ });
  await expect(requisitos).toContainText("Cada requisito aparece en la lista de Verificaciones");
  await expect(requisitos).toContainText(`Responsable de diseño (${usuario.nombre})`);
  // El modelo se pide al crear; de "Datos del modelo" solo falta el código del diseño (Fase 7b),
  // y el serial ya no está en el expediente.
  await expect(faltan).toContainText("Código del diseño");
  await expect(panel.locator("#numero_serie")).toHaveCount(0);
  await expect(panel).toContainText("Usado en 1 proyecto");
  await expect(panel).toContainText("Equipos fabricados: 0");

  // un dato que ya está no se deja vacío
  await panel.locator("#modelo").fill("");
  await panel.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(panel.locator(".alerta.error")).toContainText("No se puede dejar vacío");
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
    await pasos.getByRole("button", { name: /Paso 12: Liberación/ }).click();
    await panel.locator("#nuevo_estado").selectOption(estado);
    await panel.getByRole("button", { name: "Actualizar estado" }).click();
  };

  await page.goto("/inicio#/expedientes-diseno");
  await desplegar(codigo).click();
  await liberar("aprobado");
  await expect(panel.locator(".alerta.error")).toContainText("No se puede aprobar el expediente");
  await expect(suFila.locator(".pcard-estado")).toContainText("Faltan 14 datos");

  await completarPorApi(expediente);
  await page.reload();
  await expect(suFila.locator(".pcard-estado")).toContainText("Listo para liberar");
  await desplegar(codigo).click();
  await expect(panel.getByRole("region", { name: "Falta por completar" })).toHaveCount(0);
  await liberar("aprobado");
  await expect(suFila.locator(".pcard-estado")).toContainText("Liberado");

  // liberado: los datos quedan de solo lectura, pero se registran cambios
  await pasos.getByRole("button", { name: /Paso 10: Cambios/ }).click();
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
  // abre en la planificación (Fase 6d), el primer paso que falta
  const pasos = panel.getByRole("navigation", { name: "Pasos del expediente" });
  await pasos.getByRole("button", { name: /Paso 2: Requisitos de entrada/ }).click();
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
