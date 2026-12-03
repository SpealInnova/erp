// Las 15 desconexiones entre los datos de los proyectos (evaluación del 2026-12-03), cada una con
// las consultas que la miden. Solo lectura: cada consulta pasa por leer() (ver lectura.js).
//
// Cada desconexión devuelve indicadores { texto, casos, total?, estructural? }:
//  - casos: códigos de los registros afectados (PRY-, COT-, REQ-...), sin datos personales;
//  - total: sobre cuántos registros se midió, cuando aplica;
//  - estructural: el ERP no tiene dónde registrar el enlace, así que todo registro cuenta.
// Donde ya hay una regla en el código, se reutiliza (no se repite en SQL).

const { ESTADOS: FASES, TEXTO_ESTADO } = require("../../src/dominio/estadoProyecto");
const { normal, esConforme } = require("../../src/dominio/liberacionExpediente");
const { gastoRealDe } = require("../../src/repositorios/proyectosRepositorio");

const LIBERADOS = ["aprobado", "aprobado_con_restricciones"];
const OC_APROBADAS = ["aprobada_pte_pago", "paga", "contabilizada"];

// Fases en orden; cancelado no avanza.
const ORDEN_FASES = [
  FASES.PROSPECTO,
  FASES.PLANEACION,
  FASES.DISENO,
  FASES.COMPRAS,
  FASES.PRODUCCION,
  FASES.CALIDAD_FAT,
  FASES.LOGISTICA,
  FASES.INSTALACION,
  FASES.SAT,
  FASES.SEGUIMIENTO,
  FASES.CERRADO,
];
const desde = (fase) => ORDEN_FASES.slice(ORDEN_FASES.indexOf(fase));
const enFaseDesde = (estado, fase) => desde(fase).includes(estado);

const codigos = (filas) => filas.map((f) => f.codigo);
const cerca = (a, b) => Math.abs(Number(a) - Number(b)) <= Math.max(1, Math.abs(Number(b)) * 0.01);
const contiene = (texto, parte) => normal(texto).includes(normal(parte));

// Lo que tiene cada proyecto (lo usan D12 y D13; se consulta una vez).
async function hechosDeProyectos(leer, contexto) {
  if (contexto.hechos) return contexto.hechos;
  const filas = await leer(
    `SELECT p.id, p.codigo_pry AS codigo, p.estado,
       (SELECT c.estado FROM cotizaciones c
         WHERE c.id = p.cotizacion_id AND c.deleted_at IS NULL) AS cotizacion,
       EXISTS(SELECT 1 FROM expedientes_diseno e
         WHERE e.proyecto_id = p.id AND e.deleted_at IS NULL
           AND e.estado_liberacion IN (?)) AS liberado,
       (SELECT COUNT(*) FROM requisiciones r
         WHERE r.proyecto_id = p.id AND r.deleted_at IS NULL) AS requisiciones,
       (SELECT COUNT(*) FROM ordenes_compra oc JOIN requisiciones r ON r.id = oc.requisicion_id
         WHERE r.proyecto_id = p.id AND oc.deleted_at IS NULL AND r.deleted_at IS NULL) AS ordenes,
       EXISTS(SELECT 1 FROM ordenes_compra oc JOIN requisiciones r ON r.id = oc.requisicion_id
         WHERE r.proyecto_id = p.id AND oc.deleted_at IS NULL AND r.deleted_at IS NULL
           AND oc.estado IN (?)) AS oc_aprobada,
       EXISTS(SELECT 1 FROM equipos q
         WHERE q.proyecto_id = p.id AND q.deleted_at IS NULL) AS equipo,
       EXISTS(SELECT 1 FROM actas_entrega_equipos a
         WHERE a.proyecto_id = p.id AND a.deleted_at IS NULL) AS acta_entrega,
       EXISTS(SELECT 1 FROM actas_cierre_satisfaccion a
         WHERE a.proyecto_id = p.id AND a.deleted_at IS NULL) AS acta_cierre
     FROM proyectos p
     WHERE p.deleted_at IS NULL AND p.estado <> ?`,
    [LIBERADOS, OC_APROBADAS, FASES.CANCELADO]
  );
  const validaciones = await leer(
    `SELECT e.proyecto_id, v.resultado
     FROM validaciones v JOIN expedientes_diseno e ON e.id = v.expediente_id
     WHERE v.deleted_at IS NULL AND e.deleted_at IS NULL`
  );
  const conValidacion = new Set(
    validaciones.filter((v) => esConforme(v.resultado)).map((v) => v.proyecto_id)
  );
  contexto.hechos = filas.map((f) => ({
    ...f,
    liberado: Boolean(f.liberado),
    oc_aprobada: Boolean(f.oc_aprobada),
    equipo: Boolean(f.equipo),
    acta_entrega: Boolean(f.acta_entrega),
    acta_cierre: Boolean(f.acta_cierre),
    requisiciones: Number(f.requisiciones),
    ordenes: Number(f.ordenes),
    validacion: conValidacion.has(f.id),
  }));
  return contexto.hechos;
}

// Lo que exige cada fase (propuesta de la Fase 1): fase mínima y documento.
const DOCUMENTO_POR_FASE = [
  {
    fase: FASES.DISENO,
    documento: "cotización aceptada",
    tiene: (p) => p.cotizacion === "aceptada",
  },
  { fase: FASES.COMPRAS, documento: "expediente liberado", tiene: (p) => p.liberado },
  { fase: FASES.PRODUCCION, documento: "orden de compra aprobada", tiene: (p) => p.oc_aprobada },
  { fase: FASES.CALIDAD_FAT, documento: "equipo con serial", tiene: (p) => p.equipo },
  { fase: FASES.LOGISTICA, documento: "validación conforme", tiene: (p) => p.validacion },
  { fase: FASES.INSTALACION, documento: "acta de entrega", tiene: (p) => p.acta_entrega },
  { fase: FASES.SEGUIMIENTO, documento: "acta de cierre", tiene: (p) => p.acta_cierre },
];

// Actividades de la plantilla que corresponden a un documento.
const ACTIVIDAD_DOCUMENTO = [
  {
    actividad: "Revisar cotización / OC / contrato",
    documento: "cotización aceptada",
    tiene: (p) => p.cotizacion === "aceptada",
  },
  {
    actividad: "Liberar información para compras",
    documento: "expediente liberado",
    tiene: (p) => p.liberado,
  },
  {
    actividad: "Crear requisición de materiales",
    documento: "requisición",
    tiene: (p) => p.requisiciones > 0,
  },
  {
    actividad: "Generar orden de compra",
    documento: "orden de compra",
    tiene: (p) => p.ordenes > 0,
  },
  { actividad: "Aprobar prueba FAT", documento: "validación conforme", tiene: (p) => p.validacion },
  {
    actividad: "Firmar acta de instalación",
    documento: "acta de entrega",
    tiene: (p) => p.acta_entrega,
  },
  {
    actividad: "Aplicar encuesta de satisfacción",
    documento: "acta de cierre",
    tiene: (p) => p.acta_cierre,
  },
];

const DESCONEXIONES = [
  {
    clave: "D1",
    titulo: "Cotización y proyecto",
    async medir(leer) {
      const sinProyecto = await leer(
        `SELECT c.numero_cotizacion AS codigo FROM cotizaciones c
         WHERE c.deleted_at IS NULL AND c.estado = 'aceptada'
           AND NOT EXISTS (SELECT 1 FROM proyectos p
                           WHERE p.cotizacion_id = c.id AND p.deleted_at IS NULL)`
      );
      const enMarcha = await leer(
        `SELECT codigo_pry AS codigo, cotizacion_id, presupuesto_estimado
         FROM proyectos WHERE deleted_at IS NULL AND estado IN (?)`,
        [desde(FASES.PLANEACION)]
      );
      const comparados = await leer(
        `SELECT p.codigo_pry AS codigo, p.presupuesto_estimado AS presupuesto,
           SUM(i.cantidad * i.valor_unitario * (1 - i.descuento_porcentaje / 100)) AS subtotal,
           SUM(i.cantidad * i.valor_unitario * (1 - i.descuento_porcentaje / 100)
               * (1 + i.iva_porcentaje / 100)) AS total
         FROM proyectos p
         JOIN cotizaciones c ON c.id = p.cotizacion_id AND c.deleted_at IS NULL
         JOIN cotizacion_items i ON i.cotizacion_id = c.id
         WHERE p.deleted_at IS NULL AND p.presupuesto_estimado > 0
         GROUP BY p.id, p.codigo_pry, p.presupuesto_estimado`
      );
      return [
        { texto: "Cotizaciones aceptadas sin proyecto", casos: codigos(sinProyecto) },
        {
          texto: "Proyectos en marcha sin cotización ligada",
          casos: codigos(enMarcha.filter((p) => !p.cotizacion_id)),
          total: enMarcha.length,
        },
        {
          texto: "Proyectos en marcha sin presupuesto",
          casos: codigos(enMarcha.filter((p) => !(Number(p.presupuesto_estimado) > 0))),
          total: enMarcha.length,
        },
        {
          texto: "Presupuesto distinto del valor cotizado (con y sin IVA)",
          casos: codigos(
            comparados.filter(
              (f) => !cerca(f.presupuesto, f.subtotal) && !cerca(f.presupuesto, f.total)
            )
          ),
          total: comparados.length,
        },
      ];
    },
  },
  {
    clave: "D2",
    titulo: "Producto en texto libre (vendido, diseñado, comprado, entregado)",
    async medir(leer) {
      const expedientes = await leer(
        `SELECT e.codigo_expediente AS codigo, e.producto_nombre,
           GROUP_CONCAT(i.descripcion SEPARATOR ' | ') AS cotizado
         FROM expedientes_diseno e
         JOIN proyectos p ON p.id = e.proyecto_id AND p.deleted_at IS NULL
         JOIN cotizaciones c ON c.id = p.cotizacion_id AND c.deleted_at IS NULL
         JOIN cotizacion_items i ON i.cotizacion_id = c.id
         WHERE e.deleted_at IS NULL
         GROUP BY e.id, e.codigo_expediente, e.producto_nombre`
      );
      const entregados = await leer(
        `SELECT a.numero_acta AS codigo, ai.descripcion_equipo, e.producto_nombre
         FROM acta_entrega_items ai
         JOIN actas_entrega_equipos a ON a.id = ai.acta_id AND a.deleted_at IS NULL
         JOIN expedientes_diseno e ON e.id = ai.expediente_id`
      );
      const comprados = await leer(
        `SELECT r.numero_requisicion AS codigo FROM requisicion_items ri
         JOIN requisiciones r ON r.id = ri.requisicion_id AND r.deleted_at IS NULL
         UNION ALL
         SELECT oc.numero_oc AS codigo FROM orden_compra_items oci
         JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id AND oc.deleted_at IS NULL`
      );
      return [
        {
          texto: "Expedientes cuyo producto no aparece en la cotización del proyecto",
          casos: codigos(expedientes.filter((e) => !contiene(e.cotizado, e.producto_nombre))),
          total: expedientes.length,
        },
        {
          texto: "Equipos entregados cuya descripción no nombra el producto del expediente",
          casos: codigos(
            entregados.filter((f) => !contiene(f.descripcion_equipo, f.producto_nombre))
          ),
          total: entregados.length,
        },
        {
          texto: "Ítems de requisición y de orden de compra sin código de producto",
          casos: codigos(comprados),
          total: comprados.length,
          estructural: true,
        },
      ];
    },
  },
  {
    clave: "D3",
    titulo: "Diseño (BOM) y requisiciones",
    async medir(leer) {
      const filas = await leer(
        `SELECT r.numero_requisicion AS codigo, r.created_at AS creada,
           EXISTS(SELECT 1 FROM expedientes_diseno e
                  WHERE e.proyecto_id = r.proyecto_id AND e.deleted_at IS NULL
                    AND e.estado_liberacion IN (?)) AS liberado,
           (SELECT MIN(au.creado_en) FROM auditoria au
              JOIN expedientes_diseno e ON e.id = au.registro_id
             WHERE au.tabla = 'expedientes_diseno' AND e.proyecto_id = r.proyecto_id
               AND e.deleted_at IS NULL
               AND JSON_UNQUOTE(JSON_EXTRACT(au.datos_nuevos, '$.estado_liberacion')) IN (?)
           ) AS liberado_en
         FROM requisiciones r WHERE r.deleted_at IS NULL`,
        [LIBERADOS, LIBERADOS]
      );
      return [
        {
          texto: "Requisiciones de proyectos sin expediente liberado",
          casos: codigos(filas.filter((f) => !f.liberado)),
          total: filas.length,
        },
        {
          texto: "Requisiciones creadas antes de liberar el diseño",
          casos: codigos(
            filas.filter(
              (f) => f.liberado && f.liberado_en && new Date(f.creada) < new Date(f.liberado_en)
            )
          ),
          total: filas.length,
        },
        {
          texto: "Requisiciones sin enlace a la salida de diseño (BOM)",
          casos: codigos(filas),
          total: filas.length,
          estructural: true,
        },
      ];
    },
  },
  {
    clave: "D4",
    titulo: "Requisición, orden de compra y recepción",
    async medir(leer) {
      const items = await leer(
        `SELECT oc.numero_oc AS codigo, oci.descripcion,
           (SELECT GROUP_CONCAT(ri.descripcion SEPARATOR '\n') FROM requisicion_items ri
             WHERE ri.requisicion_id = oc.requisicion_id) AS pedido
         FROM orden_compra_items oci
         JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id AND oc.deleted_at IS NULL`
      );
      const requisiciones = await leer(
        `SELECT r.numero_requisicion AS codigo, r.estado,
           (SELECT COUNT(*) FROM ordenes_compra oc
             WHERE oc.requisicion_id = r.id AND oc.deleted_at IS NULL) AS ordenes
         FROM requisiciones r WHERE r.deleted_at IS NULL`
      );
      const pedido = (f) =>
        new Set(
          String(f.pedido || "")
            .split("\n")
            .map(normal)
        );
      return [
        {
          texto: "Ítems de orden de compra que no coinciden con ningún ítem de su requisición",
          casos: codigos(items.filter((f) => !pedido(f).has(normal(f.descripcion)))),
          total: items.length,
        },
        {
          texto: "Requisiciones convertidas o cerradas sin orden de compra",
          casos: codigos(
            requisiciones.filter(
              (r) => ["convertida_oc", "cerrada"].includes(r.estado) && Number(r.ordenes) === 0
            )
          ),
          total: requisiciones.length,
        },
        {
          texto: "Requisiciones con más de una orden de compra (parcial o doble)",
          casos: codigos(requisiciones.filter((r) => Number(r.ordenes) > 1)),
          total: requisiciones.length,
        },
        {
          texto: "Órdenes de compra sin registro de recepción en almacén",
          casos: [...new Set(codigos(items))],
          estructural: true,
        },
      ];
    },
  },
  {
    clave: "D5",
    titulo: "Costos del proyecto",
    async medir(leer) {
      const conPendientes = await leer(
        `SELECT DISTINCT p.codigo_pry AS codigo FROM proyectos p
         JOIN requisiciones r ON r.proyecto_id = p.id AND r.deleted_at IS NULL
         JOIN ordenes_compra oc ON oc.requisicion_id = r.id AND oc.deleted_at IS NULL
                               AND oc.estado = 'pte_aprobar'
         JOIN orden_compra_items oci ON oci.orden_compra_id = oc.id
         WHERE p.deleted_at IS NULL`
      );
      const gastos = await leer(
        `SELECT p.codigo_pry AS codigo, p.presupuesto_estimado AS presupuesto,
           (${gastoRealDe("p.id")}) AS gasto
         FROM proyectos p WHERE p.deleted_at IS NULL`
      );
      const conGasto = gastos.filter((g) => Number(g.gasto) > 0);
      return [
        {
          texto: "Proyectos cuyo gasto incluye órdenes de compra sin aprobar",
          casos: codigos(conPendientes),
          total: conGasto.length,
        },
        {
          texto: "Proyectos con gasto mayor al presupuesto",
          casos: codigos(
            conGasto.filter(
              (g) => Number(g.presupuesto) > 0 && Number(g.gasto) > Number(g.presupuesto)
            )
          ),
          total: conGasto.length,
        },
        {
          texto: "Proyectos con gasto pero sin presupuesto",
          casos: codigos(conGasto.filter((g) => !(Number(g.presupuesto) > 0))),
          total: conGasto.length,
        },
      ];
    },
  },
  {
    clave: "D6",
    titulo: "Diseño (modelo) y equipo (unidad)",
    async medir(leer) {
      const expedientes = await leer(
        `SELECT codigo_expediente AS codigo, producto_nombre, modelo, numero_serie,
                estado_liberacion
         FROM expedientes_diseno WHERE deleted_at IS NULL ORDER BY id`
      );
      const porModelo = new Map();
      expedientes
        .filter((e) => normal(e.modelo))
        .forEach((e) => {
          const clave = `${normal(e.producto_nombre)}|${normal(e.modelo)}`;
          porModelo.set(clave, [...(porModelo.get(clave) || []), e.codigo]);
        });
      const repetidos = [...porModelo.values()]
        .filter((l) => l.length > 1)
        .flatMap((l) => l.slice(1));
      const sinExpediente = await leer(
        `SELECT numero_serie AS codigo FROM equipos
         WHERE deleted_at IS NULL AND expediente_id IS NULL`
      );
      return [
        {
          texto: "Expedientes que repiten el diseño de un modelo que ya tiene expediente",
          casos: repetidos,
          total: expedientes.length,
        },
        { texto: "Equipos sin expediente de diseño", casos: codigos(sinExpediente) },
        {
          texto: "Expedientes liberados sin número de serie",
          casos: codigos(
            expedientes.filter(
              (e) => LIBERADOS.includes(e.estado_liberacion) && !normal(e.numero_serie)
            )
          ),
        },
      ];
    },
  },
  {
    clave: "D7",
    titulo: "Verificaciones ligadas al requisito por su nombre",
    async medir(leer) {
      const verificaciones = await leer(
        `SELECT e.codigo_expediente AS codigo, v.expediente_id, v.requisito_verificado
         FROM verificaciones v
         JOIN expedientes_diseno e ON e.id = v.expediente_id AND e.deleted_at IS NULL
         WHERE v.deleted_at IS NULL`
      );
      const requisitos = await leer(
        `SELECT expediente_id, requisito FROM requisitos_entrada WHERE deleted_at IS NULL`
      );
      const nombres = new Set(requisitos.map((r) => `${r.expediente_id}|${normal(r.requisito)}`));
      return [
        {
          texto: "Verificaciones cuyo requisito no coincide con ningún requisito del expediente",
          casos: codigos(
            verificaciones.filter(
              (v) => !nombres.has(`${v.expediente_id}|${normal(v.requisito_verificado)}`)
            )
          ),
          total: verificaciones.length,
        },
      ];
    },
  },
  {
    clave: "D8",
    titulo: "Cambios de diseño sin propagar",
    async medir(leer) {
      const cambios = await leer(
        `SELECT e.codigo_expediente AS codigo,
           COALESCE(cd.aprobado_en, cd.updated_at) AS aprobado_en,
           (SELECT MIN(oc.created_at) FROM ordenes_compra oc
              JOIN requisiciones r ON r.id = oc.requisicion_id
             WHERE r.proyecto_id = e.proyecto_id AND oc.deleted_at IS NULL
               AND r.deleted_at IS NULL) AS primera_compra,
           (SELECT MIN(a.fecha_elaboracion) FROM actas_entrega_equipos a
             WHERE a.proyecto_id = e.proyecto_id AND a.deleted_at IS NULL) AS primera_entrega
         FROM cambios_diseno cd
         JOIN expedientes_diseno e ON e.id = cd.expediente_id AND e.deleted_at IS NULL
         WHERE cd.deleted_at IS NULL AND cd.estado = 'aprobado'`
      );
      const despues = (campo) =>
        codigos(cambios.filter((c) => c[campo] && new Date(c.aprobado_en) > new Date(c[campo])));
      return [
        {
          texto: "Cambios aprobados con compras ya hechas (sin saber qué versión se compró)",
          casos: despues("primera_compra"),
          total: cambios.length,
        },
        {
          texto: "Cambios aprobados con equipos ya entregados (sin saber cuáles lo tienen)",
          casos: despues("primera_entrega"),
          total: cambios.length,
        },
      ];
    },
  },
  {
    clave: "D9",
    titulo: "Transferencias a otras áreas",
    async medir(leer) {
      const filas = await leer(
        `SELECT e.codigo_expediente AS codigo, t.area_receptora
         FROM transferencias t
         JOIN expedientes_diseno e ON e.id = t.expediente_id AND e.deleted_at IS NULL
         WHERE t.deleted_at IS NULL`
      );
      const formas = new Map();
      filas
        .filter((f) => normal(f.area_receptora))
        .forEach((f) => {
          const clave = normal(f.area_receptora).replace(/\s+/g, " ");
          formas.set(
            clave,
            new Set([...(formas.get(clave) || []), String(f.area_receptora).trim()])
          );
        });
      const ambiguas = new Set([...formas].filter(([, s]) => s.size > 1).map(([k]) => k));
      return [
        {
          texto: "Transferencias sin área receptora",
          casos: codigos(filas.filter((f) => !normal(f.area_receptora))),
          total: filas.length,
        },
        {
          texto: "Transferencias a un área escrita de varias formas",
          casos: codigos(
            filas.filter((f) => ambiguas.has(normal(f.area_receptora).replace(/\s+/g, " ")))
          ),
          total: filas.length,
        },
        {
          texto: "Transferencias sin confirmación de quién recibió",
          casos: codigos(filas),
          total: filas.length,
          estructural: true,
        },
      ];
    },
  },
  {
    clave: "D10",
    titulo: "Entrega y registro de equipos",
    async medir(leer) {
      const items = await leer(
        `SELECT a.numero_acta AS codigo, ai.numero_serie,
           EXISTS(SELECT 1 FROM equipos q
                  WHERE q.numero_serie = ai.numero_serie AND q.deleted_at IS NULL) AS registrado
         FROM acta_entrega_items ai
         JOIN actas_entrega_equipos a ON a.id = ai.acta_id AND a.deleted_at IS NULL`
      );
      const cierres = await leer(
        `SELECT numero_acta AS codigo FROM actas_cierre_satisfaccion
         WHERE deleted_at IS NULL AND acta_entrega_id IS NULL`
      );
      const conSerial = items.filter((i) => normal(i.numero_serie));
      return [
        {
          texto: "Ítems entregados con un serial que no está en el registro de equipos",
          casos: codigos(conSerial.filter((i) => !i.registrado)),
          total: conSerial.length,
        },
        {
          texto: "Ítems entregados sin serial (accesorio o dato faltante: no se distingue)",
          casos: codigos(items.filter((i) => !normal(i.numero_serie))),
          total: items.length,
        },
        { texto: "Actas de cierre sin acta de entrega", casos: codigos(cierres) },
      ];
    },
  },
  {
    clave: "D11",
    titulo: "Servicio técnico y diseño",
    async medir(leer) {
      const reportes = await leer(
        `SELECT r.numero_reporte AS codigo, r.proyecto_id, r.hallazgos,
                q.proyecto_id AS proyecto_equipo, q.expediente_id
         FROM reportes_servicio_tecnico r
         LEFT JOIN equipos q ON q.numero_serie = r.equipo_numero_serie AND q.deleted_at IS NULL
         WHERE r.deleted_at IS NULL`
      );
      return [
        {
          texto: "Reportes en un proyecto distinto al del equipo",
          casos: codigos(
            reportes.filter((r) => r.proyecto_equipo && r.proyecto_id !== r.proyecto_equipo)
          ),
          total: reportes.length,
        },
        {
          texto: "Hallazgos de campo que no llegan al expediente del modelo",
          casos: codigos(reportes.filter((r) => r.expediente_id && normal(r.hallazgos))),
          total: reportes.length,
          estructural: true,
        },
      ];
    },
  },
  {
    clave: "D12",
    titulo: "Fase del proyecto sin el documento que la respalda",
    async medir(leer, contexto) {
      const proyectos = await hechosDeProyectos(leer, contexto);
      return DOCUMENTO_POR_FASE.map(({ fase, documento, tiene }) => {
        const enFase = proyectos.filter((p) => enFaseDesde(p.estado, fase));
        return {
          texto: `En ${TEXTO_ESTADO[fase]} o después sin ${documento}`,
          casos: codigos(enFase.filter((p) => !tiene(p))),
          total: enFase.length,
        };
      });
    },
  },
  {
    clave: "D13",
    titulo: "Actividades de la plantilla y documentos",
    async medir(leer, contexto) {
      const proyectos = await hechosDeProyectos(leer, contexto);
      const porId = new Map(proyectos.map((p) => [p.id, p]));
      const actividades = await leer(
        `SELECT proyecto_id, descripcion, estado FROM proyecto_actividades
         WHERE deleted_at IS NULL AND descripcion IN (?)`,
        [ACTIVIDAD_DOCUMENTO.map((a) => a.actividad)]
      );
      const sinDocumento = [];
      const sinMarcar = [];
      actividades.forEach((a) => {
        const p = porId.get(a.proyecto_id);
        const regla = ACTIVIDAD_DOCUMENTO.find((r) => r.actividad === a.descripcion);
        if (!p || !regla) return;
        const completada = a.estado === "completada";
        if (completada && !regla.tiene(p)) sinDocumento.push(`${p.codigo} · ${a.descripcion}`);
        if (!completada && regla.tiene(p)) sinMarcar.push(`${p.codigo} · ${a.descripcion}`);
      });
      const recibir = await leer(
        `SELECT p.codigo_pry AS codigo FROM proyecto_actividades a
         JOIN proyectos p ON p.id = a.proyecto_id AND p.deleted_at IS NULL
         WHERE a.deleted_at IS NULL AND a.estado = 'completada'
           AND a.descripcion = 'Recibir materiales'`
      );
      return [
        {
          texto: "Actividades completadas sin su documento",
          casos: sinDocumento,
          total: actividades.length,
        },
        {
          texto: "Documentos hechos con su actividad sin marcar",
          casos: sinMarcar,
          total: actividades.length,
        },
        {
          texto: '"Recibir materiales" completada sin recepción registrada (no existe en el ERP)',
          casos: codigos(recibir),
          estructural: true,
        },
      ];
    },
  },
  {
    clave: "D14",
    titulo: "Personas",
    async medir(leer) {
      const equipo = await leer(
        `SELECT p.codigo_pry AS codigo FROM proyecto_equipo pe
         JOIN proyectos p ON p.id = pe.proyecto_id AND p.deleted_at IS NULL
         WHERE pe.deleted_at IS NULL`
      );
      const tareas = await leer(
        `SELECT CONCAT('TAREA-', id) AS codigo FROM tareas
         WHERE deleted_at IS NULL AND proyecto_id IS NULL`
      );
      const sinQuien = await leer(
        `SELECT DISTINCT p.codigo_pry AS codigo FROM proyecto_actividades a
         JOIN proyectos p ON p.id = a.proyecto_id AND p.deleted_at IS NULL AND p.estado = a.fase
         WHERE a.deleted_at IS NULL AND a.estado <> 'completada' AND a.responsable_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM proyecto_fase_responsables f
                           WHERE f.proyecto_id = p.id AND f.fase = p.estado
                             AND f.deleted_at IS NULL)`
      );
      return [
        {
          texto: 'Personas en el "equipo del proyecto" (oculto en la pantalla)',
          casos: codigos(equipo),
        },
        { texto: "Tareas sin proyecto", casos: codigos(tareas) },
        {
          texto: "Proyectos con actividades de su fase sin responsable ni responsable de etapa",
          casos: codigos(sinQuien),
        },
      ];
    },
  },
  {
    clave: "D15",
    titulo: "Registros que apuntan a datos eliminados",
    async medir(leer) {
      const HIJOS = [
        ["requisiciones", "numero_requisicion"],
        ["expedientes_diseno", "codigo_expediente"],
        ["actas_entrega_equipos", "numero_acta"],
        ["actas_cierre_satisfaccion", "numero_acta"],
        ["reportes_servicio_tecnico", "numero_reporte"],
        ["equipos", "numero_serie"],
      ];
      const huerfanos = [];
      for (const [tabla, columna] of HIJOS) {
        const filas = await leer(
          `SELECT x.${columna} AS codigo FROM ${tabla} x
           JOIN proyectos p ON p.id = x.proyecto_id
           WHERE x.deleted_at IS NULL AND p.deleted_at IS NOT NULL`
        );
        huerfanos.push(...codigos(filas));
      }
      const sinCliente = await leer(
        `SELECT p.codigo_pry AS codigo FROM proyectos p
         JOIN clientes c ON c.id = p.cliente_id
         WHERE p.deleted_at IS NULL AND c.deleted_at IS NOT NULL`
      );
      return [
        { texto: "Documentos ligados a un proyecto eliminado", casos: huerfanos },
        { texto: "Proyectos de un cliente eliminado", casos: codigos(sinCliente) },
      ];
    },
  },
];

// Cuántos registros vivos hay de cada tipo (para comparar staging con producción).
const TABLAS_CONTEO = [
  "clientes",
  "cotizaciones",
  "proyectos",
  "proyecto_actividades",
  "expedientes_diseno",
  "requisiciones",
  "ordenes_compra",
  "equipos",
  "actas_entrega_equipos",
  "actas_cierre_satisfaccion",
  "reportes_servicio_tecnico",
  "tareas",
  "usuarios",
];

async function contarRegistros(leer) {
  const conteos = {};
  for (const tabla of TABLAS_CONTEO) {
    const [fila] = await leer(`SELECT COUNT(*) AS n FROM ${tabla} WHERE deleted_at IS NULL`);
    conteos[tabla] = Number(fila.n);
  }
  return conteos;
}

module.exports = { DESCONEXIONES, contarRegistros, DOCUMENTO_POR_FASE, ACTIVIDAD_DOCUMENTO };
