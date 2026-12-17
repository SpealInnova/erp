// Las 15 desconexiones entre los datos de los proyectos (evaluación del 2026-12-03), más las de la
// Fase 6 (D16 y D17), la 7a (D18), la 7b (D19 y D20), la 7c (D21) y la 7d (D22), cada una con las consultas que la miden. Solo lectura: cada consulta pasa
// por leer() (ver lectura.js).
//
// Cada desconexión devuelve indicadores { texto, casos, total?, estructural? }:
//  - casos: códigos de los registros afectados (PRY-, COT-, REQ-...), sin datos personales;
//  - total: sobre cuántos registros se midió, cuando aplica;
//  - estructural: el ERP no tiene dónde registrar el enlace, así que todo registro cuenta.
// Donde ya hay una regla en el código, se reutiliza (no se repite en SQL).

const { ESTADOS: FASES, TEXTO_ESTADO } = require("../../src/dominio/estadoProyecto");
const { normal, incumplimientosCriticos } = require("../../src/dominio/liberacionExpediente");
const { estadoDeModelos, claveModelo } = require("../../src/dominio/modelosProyecto");
const { esVersionAnterior } = require("../../src/dominio/trazabilidadDiseno");
const impactoCambio = require("../../src/dominio/impactoCambio");
const { VERIFICACIONES_CIERRE } = require("../../src/dominio/cierreProyecto");
const { costoRealDe } = require("../../src/repositorios/costoProyecto");
const { ESTADOS_APROBADA } = require("../../src/dominio/valorOrdenCompra");
const { RECIBIDO_LINEA_OC_SQL } = require("../../src/repositorios/recibidoOc");
const { totalSql } = require("../../src/repositorios/valorOrdenCompra");
const { nivelPara, nivelCotizacion } = require("../../src/dominio/nivelesAprobacion");
const { resumenCotizacion, sinCosto } = require("../../src/dominio/margenCotizacion");
const { ESTADOS: ESTADOS_COTIZACION } = require("../../src/dominio/estadoCotizacion");
const { DIAS_ALERTA: DIAS_CUARENTENA } = require("../../src/dominio/cuarentena");
const { esSuperusuario, normalizarCargo } = require("../../src/dominio/permisos");
const { ESTADOS: ESTADOS_OC } = require("../../src/dominio/estadoOrdenCompra");
const {
  REQUISITOS_DE_FASE,
  ACTIVIDADES_CON_DOCUMENTO,
  DOCUMENTOS,
  actividadConDocumento,
} = require("../../src/dominio/requisitosDeFase");

const LIBERADOS = ["aprobado", "aprobado_con_restricciones"];
const OC_APROBADAS = ESTADOS_APROBADA;
// Días que puede esperar una OC aprobada a que llegue al almacén (D4.d).
const DIAS_POR_RECIBIR = 30;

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
const contiene = (texto, parte) => normal(texto).includes(normal(parte));

// Lo que tiene cada proyecto (lo usan D12 y D13; se consulta una vez).
async function hechosDeProyectos(leer, contexto) {
  if (contexto.hechos) return contexto.hechos;
  const filas = await leer(
    `SELECT p.id, p.codigo_pry AS codigo, p.estado,
       (SELECT c.estado FROM cotizaciones c
         WHERE (c.id = p.cotizacion_id OR c.proyecto_id = p.id) AND c.deleted_at IS NULL
         ORDER BY c.estado = 'aceptada' DESC, c.id LIMIT 1) AS cotizacion,
       (SELECT COUNT(*) FROM requisiciones r
         WHERE r.proyecto_id = p.id AND r.deleted_at IS NULL) AS requisiciones,
       (SELECT COUNT(*) FROM ordenes_compra oc JOIN requisiciones r ON r.id = oc.requisicion_id
         WHERE r.proyecto_id = p.id AND oc.deleted_at IS NULL AND r.deleted_at IS NULL) AS ordenes,
       EXISTS(SELECT 1 FROM ordenes_compra oc JOIN requisiciones r ON r.id = oc.requisicion_id
         WHERE r.proyecto_id = p.id AND oc.deleted_at IS NULL AND r.deleted_at IS NULL
           AND oc.estado IN (?)) AS oc_aprobada,
       EXISTS(SELECT 1 FROM actas_entrega_equipos a
         WHERE a.proyecto_id = p.id AND a.deleted_at IS NULL) AS acta_entrega,
       EXISTS(SELECT 1 FROM actas_cierre_satisfaccion a
         WHERE a.proyecto_id = p.id AND a.deleted_at IS NULL) AS acta_cierre
     FROM proyectos p
     WHERE p.deleted_at IS NULL AND p.estado <> ?`,
    [OC_APROBADAS, FASES.CANCELADO]
  );
  // Modelos, equipos y FAT de cada proyecto (Fase 3a): misma regla que la aplicación.
  const lineas = await leer(
    `SELECT m.id, m.proyecto_id, m.expediente_id, m.cantidad, e.estado_liberacion
     FROM proyecto_modelos m
     JOIN expedientes_diseno e ON e.id = m.expediente_id AND e.deleted_at IS NULL
     WHERE m.deleted_at IS NULL ORDER BY m.id`
  );
  const equipos = await leer(
    `SELECT id, proyecto_id, expediente_id FROM equipos
     WHERE expediente_id IS NOT NULL AND deleted_at IS NULL ORDER BY id`
  );
  const fats = await leer(
    `SELECT f.id, f.equipo_id, DATE_FORMAT(f.fecha, '%Y-%m-%d') AS fecha, f.resultado
     FROM pruebas_fat f WHERE f.deleted_at IS NULL`
  );
  const delProyecto = (lista, id) => lista.filter((x) => Number(x.proyecto_id) === Number(id));
  const modelosDe = (id) => {
    const suyos = delProyecto(equipos, id);
    const ids = new Set(suyos.map((e) => Number(e.id)));
    return estadoDeModelos({
      lineas: delProyecto(lineas, id).map((l) => ({ ...l, cantidad: Number(l.cantidad) })),
      equipos: suyos,
      fats: fats.filter((f) => ids.has(Number(f.equipo_id))),
    });
  };
  // Mismas claves que documentosDelProyecto (src/dominio/requisitosDeFase.js).
  contexto.hechos = filas.map((f) => {
    const modelos = modelosDe(f.id);
    return {
      id: f.id,
      codigo: f.codigo,
      estado: f.estado,
      // El proyecto existe con código y cliente: completa las actividades de su creación.
      proyecto: true,
      cotizacion_aceptada: f.cotizacion === "aceptada",
      expediente_liberado: Boolean(modelos.expediente_liberado),
      requisicion: Number(f.requisiciones) > 0,
      orden_compra: Number(f.ordenes) > 0,
      oc_aprobada: Boolean(f.oc_aprobada),
      equipo: Boolean(modelos.equipo),
      fat_conforme: Boolean(modelos.fat_conforme),
      acta_entrega: Boolean(f.acta_entrega),
      acta_cierre: Boolean(f.acta_cierre),
      // Para D6.c: equipos que faltan por registrar.
      equipos_por_registrar: modelos.avance.reduce((suma, a) => suma + a.faltan, 0),
      con_modelos: modelos.avance.length > 0,
    };
  });
  return contexto.hechos;
}

const DESCONEXIONES = [
  {
    clave: "D1",
    titulo: "Cotización y proyecto",
    // Fase 4: cada cotización es de un proyecto (cotizaciones.proyecto_id) y el presupuesto es
    // la suma antes de IVA de las aceptadas (src/dominio/comercialEntrega.js).
    async medir(leer) {
      const sinProyecto = await leer(
        `SELECT c.numero_cotizacion AS codigo FROM cotizaciones c
         WHERE c.deleted_at IS NULL AND c.estado = 'aceptada' AND c.proyecto_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM proyectos p
                           WHERE p.cotizacion_id = c.id AND p.deleted_at IS NULL)`
      );
      const enMarcha = await leer(
        `SELECT p.codigo_pry AS codigo, p.presupuesto_estimado,
           EXISTS(SELECT 1 FROM cotizaciones c
                  WHERE (c.proyecto_id = p.id OR c.id = p.cotizacion_id)
                    AND c.deleted_at IS NULL AND c.estado = 'aceptada') AS con_cotizacion
         FROM proyectos p WHERE p.deleted_at IS NULL AND p.estado IN (?)`,
        [desde(FASES.PLANEACION)]
      );
      const comparados = await leer(
        `SELECT p.codigo_pry AS codigo, p.presupuesto_estimado AS presupuesto,
           SUM(i.cantidad * i.valor_unitario * (1 - i.descuento_porcentaje / 100)) AS subtotal
         FROM proyectos p
         JOIN cotizaciones c ON c.proyecto_id = p.id AND c.deleted_at IS NULL
           AND c.estado = 'aceptada'
         JOIN cotizacion_items i ON i.cotizacion_id = c.id
         WHERE p.deleted_at IS NULL
         GROUP BY p.id, p.codigo_pry, p.presupuesto_estimado`
      );
      const compartidas = await leer(
        `SELECT c.numero_cotizacion AS codigo FROM cotizaciones c
         JOIN proyectos p ON p.cotizacion_id = c.id AND p.deleted_at IS NULL
         WHERE c.deleted_at IS NULL
         GROUP BY c.id, c.numero_cotizacion HAVING COUNT(*) > 1`
      );
      return [
        { texto: "Cotizaciones aceptadas sin proyecto", casos: codigos(sinProyecto) },
        {
          texto: "Proyectos en marcha sin cotización aceptada ligada",
          casos: codigos(enMarcha.filter((p) => !Number(p.con_cotizacion))),
          total: enMarcha.length,
        },
        {
          texto: "Proyectos en marcha sin presupuesto",
          casos: codigos(enMarcha.filter((p) => !(Number(p.presupuesto_estimado) > 0))),
          total: enMarcha.length,
        },
        {
          texto: "Presupuesto distinto de la suma de las cotizaciones aceptadas (antes de IVA)",
          casos: codigos(
            comparados.filter((f) => Math.abs(Number(f.presupuesto || 0) - Number(f.subtotal)) >= 1)
          ),
          total: comparados.length,
        },
        {
          texto: "Cotizaciones de origen de varios proyectos (por revisar)",
          casos: codigos(compartidas),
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
         JOIN cotizaciones c ON (c.proyecto_id = p.id OR c.id = p.cotizacion_id)
           AND c.deleted_at IS NULL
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
      // Desde la 2b cada línea lleva el código del inventario o la marca de
      // servicio; las demás (material nuevo o anteriores a la 2b) no tienen código.
      const comprados = await leer(
        `SELECT r.numero_requisicion AS codigo,
           MAX(ri.inventario_item_id IS NULL AND ri.no_inventariable = 0) AS sin_codigo
         FROM requisicion_items ri
         JOIN requisiciones r ON r.id = ri.requisicion_id AND r.deleted_at IS NULL
         GROUP BY r.id, r.numero_requisicion
         UNION ALL
         SELECT oc.numero_oc AS codigo,
           MAX(oci.inventario_item_id IS NULL AND oci.no_inventariable = 0) AS sin_codigo
         FROM orden_compra_items oci
         JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id AND oc.deleted_at IS NULL
         GROUP BY oc.id, oc.numero_oc`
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
          texto: "Requisiciones y órdenes de compra con líneas sin código (sin contar servicios)",
          casos: codigos(comprados.filter((f) => Number(f.sin_codigo))),
          total: comprados.length,
        },
      ];
    },
  },
  {
    clave: "D3",
    titulo: "Diseño (BOM) y requisiciones",
    // Las reposiciones de almacén (sin proyecto) no nacen de un diseño: no cuentan.
    // Desde la Fase 3a los expedientes del proyecto son los de sus modelos (proyecto_modelos).
    async medir(leer) {
      const filas = await leer(
        `SELECT r.numero_requisicion AS codigo, r.created_at AS creada,
           EXISTS(SELECT 1 FROM proyecto_modelos m
                  JOIN expedientes_diseno e ON e.id = m.expediente_id AND e.deleted_at IS NULL
                  WHERE m.proyecto_id = r.proyecto_id AND m.deleted_at IS NULL
                    AND e.estado_liberacion IN (?)) AS liberado,
           (SELECT MIN(au.creado_en) FROM auditoria au
              JOIN proyecto_modelos m ON m.expediente_id = au.registro_id
                AND m.proyecto_id = r.proyecto_id AND m.deleted_at IS NULL
             WHERE au.tabla = 'expedientes_diseno'
               AND JSON_UNQUOTE(JSON_EXTRACT(au.datos_nuevos, '$.estado_liberacion')) IN (?)
           ) AS liberado_en,
           EXISTS(SELECT 1 FROM requisicion_items ri
                  WHERE ri.requisicion_id = r.id AND ri.bom_item_id IS NULL
                    AND ri.no_inventariable = 0) AS fuera_de_bom
         FROM requisiciones r
         WHERE r.deleted_at IS NULL AND r.proyecto_id IS NOT NULL`,
        [LIBERADOS, LIBERADOS]
      );
      // Desde la 2c la BOM lleva ítems y la requisición se llena desde ella: lo que
      // falta por pedir de los expedientes liberados, en proyectos que ya pasaron de Compras.
      // Desde la 3a, cada proyecto pide cantidad por equipo × sus equipos del modelo.
      const porPedir = await leer(
        `SELECT p.codigo_pry AS codigo, p.estado,
           SUM(b.cantidad * m.cantidad > (
             SELECT COALESCE(SUM(ri.cantidad), 0) FROM requisicion_items ri
               JOIN requisiciones r ON r.id = ri.requisicion_id AND r.deleted_at IS NULL
              WHERE ri.bom_item_id = b.id AND r.proyecto_id = p.id)) AS lineas_por_pedir
         FROM proyectos p
         JOIN proyecto_modelos m ON m.proyecto_id = p.id AND m.deleted_at IS NULL
         JOIN expedientes_diseno e ON e.id = m.expediente_id AND e.deleted_at IS NULL
           AND e.estado_liberacion IN (?)
         JOIN bom_items b ON b.expediente_id = e.id AND b.deleted_at IS NULL
         WHERE p.deleted_at IS NULL
         GROUP BY p.id, p.codigo_pry, p.estado`,
        [LIBERADOS]
      );
      const despuesDeCompras = porPedir.filter((f) => enFaseDesde(f.estado, FASES.PRODUCCION));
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
          texto: "Requisiciones de proyecto con materiales fuera de la BOM (con o sin motivo)",
          casos: codigos(filas.filter((f) => Number(f.fuera_de_bom))),
          total: filas.length,
        },
        {
          texto: "Proyectos en Producción o después con líneas de la BOM por pedir",
          casos: codigos(despuesDeCompras.filter((f) => Number(f.lineas_por_pedir) > 0)),
          total: despuesDeCompras.length,
        },
      ];
    },
  },
  {
    clave: "D4",
    titulo: "Requisición, orden de compra y recepción",
    async medir(leer) {
      // Desde la 2b cada línea de OC apunta a su línea de requisición; sin enlace
      // solo los cargos adicionales (no inventariables: flete, transporte).
      const ordenes = await leer(
        `SELECT oc.numero_oc AS codigo, oc.estado,
           COALESCE(oc.aprobado_en, oc.created_at) < DATE_SUB(NOW(), INTERVAL ? DAY) AS antigua,
           MAX(oci.requisicion_item_id IS NULL AND oci.no_inventariable = 0) AS sin_enlace,
           MAX(oci.inventario_item_id IS NOT NULL) AS con_codigo,
           MAX(oci.inventario_item_id IS NOT NULL
             AND oci.cantidad > ${RECIBIDO_LINEA_OC_SQL("oci")}) AS por_recibir
         FROM ordenes_compra oc
         JOIN orden_compra_items oci ON oci.orden_compra_id = oc.id
         WHERE oc.deleted_at IS NULL
         GROUP BY oc.id, oc.numero_oc, oc.estado, oc.aprobado_en, oc.created_at`,
        [DIAS_POR_RECIBIR]
      );
      const requisiciones = await leer(
        `SELECT r.numero_requisicion AS codigo, r.estado,
           (SELECT COUNT(*) FROM ordenes_compra oc
             WHERE oc.requisicion_id = r.id AND oc.deleted_at IS NULL) AS ordenes
         FROM requisiciones r WHERE r.deleted_at IS NULL`
      );
      const aprobadasConCodigo = ordenes.filter(
        (o) => OC_APROBADAS.includes(o.estado) && Number(o.con_codigo)
      );
      return [
        {
          texto:
            "Órdenes de compra con líneas sin enlace a su requisición (sin contar cargos adicionales)",
          casos: codigos(ordenes.filter((o) => Number(o.sin_enlace))),
          total: ordenes.length,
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
          texto: `Órdenes de compra aprobadas hace más de ${DIAS_POR_RECIBIR} días con líneas por recibir en almacén`,
          casos: codigos(
            aprobadasConCodigo.filter((o) => Number(o.antigua) && Number(o.por_recibir))
          ),
          total: aprobadasConCodigo.length,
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
      // Costo real (Fase 2b): consumido de almacén + compras directas aprobadas.
      const gastos = await leer(
        `SELECT p.codigo_pry AS codigo, p.presupuesto_estimado AS presupuesto,
           ${costoRealDe("p.id")} AS gasto
         FROM proyectos p WHERE p.deleted_at IS NULL`
      );
      const conGasto = gastos.filter((g) => Number(g.gasto) > 0);
      // Desde la 2b el costo solo cuenta OC aprobadas (src/repositorios/costoProyecto.js):
      // queda en 0 mientras la regla no cuente las pendientes de aprobar.
      const cuentaPendientes = OC_APROBADAS.includes(ESTADOS_OC.PTE_APROBAR);
      return [
        {
          texto: "Proyectos cuyo costo incluye órdenes de compra sin aprobar",
          casos: cuentaPendientes ? codigos(conPendientes) : [],
          total: conGasto.length,
        },
        {
          texto: "Proyectos con costo real mayor al presupuesto",
          casos: codigos(
            conGasto.filter(
              (g) => Number(g.presupuesto) > 0 && Number(g.gasto) > Number(g.presupuesto)
            )
          ),
          total: conGasto.length,
        },
        {
          texto: "Proyectos con costo real pero sin presupuesto",
          casos: codigos(conGasto.filter((g) => !(Number(g.presupuesto) > 0))),
          total: conGasto.length,
        },
      ];
    },
  },
  {
    clave: "D6",
    titulo: "Diseño (modelo) y equipo (unidad)",
    // Desde la Fase 3a el expediente es del modelo y se reutiliza (proyecto_modelos); un
    // segundo expediente del mismo modelo da 409 (misma clave que la aplicación).
    async medir(leer, contexto) {
      const expedientes = await leer(
        `SELECT codigo_expediente AS codigo, modelo, estado_liberacion
         FROM expedientes_diseno WHERE deleted_at IS NULL ORDER BY id`
      );
      const porModelo = new Map();
      expedientes
        .filter((e) => claveModelo(e.modelo) && e.estado_liberacion !== "rechazado")
        .forEach((e) => {
          const clave = claveModelo(e.modelo);
          porModelo.set(clave, [...(porModelo.get(clave) || []), e.codigo]);
        });
      const repetidos = [...porModelo.values()]
        .filter((l) => l.length > 1)
        .flatMap((l) => l.slice(1));
      const sinExpediente = await leer(
        `SELECT numero_serie AS codigo FROM equipos
         WHERE deleted_at IS NULL AND expediente_id IS NULL`
      );
      const proyectos = await hechosDeProyectos(leer, contexto);
      const enFat = proyectos.filter((p) => enFaseDesde(p.estado, FASES.CALIDAD_FAT));
      return [
        {
          texto: "Expedientes que repiten el diseño de un modelo que ya tiene expediente",
          casos: repetidos,
          total: expedientes.length,
        },
        { texto: "Equipos sin expediente de diseño", casos: codigos(sinExpediente) },
        {
          texto: "Proyectos en Calidad/FAT o después con equipos por registrar",
          casos: codigos(enFat.filter((p) => !p.con_modelos || p.equipos_por_registrar > 0)),
          total: enFat.length,
        },
      ];
    },
  },
  {
    clave: "D7",
    titulo: "Verificaciones ligadas al requisito",
    // Desde la Fase 3b la verificación se liga al requisito por su id (verificaciones.requisito_id);
    // la migración 091 ligó las anteriores cuyo nombre coincidía. Las demás quedan por revisar.
    async medir(leer) {
      const verificaciones = await leer(
        `SELECT e.codigo_expediente AS codigo,
           (SELECT r.id FROM requisitos_entrada r
             WHERE r.id = v.requisito_id AND r.deleted_at IS NULL) AS requisito_id
         FROM verificaciones v
         JOIN expedientes_diseno e ON e.id = v.expediente_id AND e.deleted_at IS NULL
         WHERE v.deleted_at IS NULL`
      );
      return [
        {
          texto: "Verificaciones por revisar (sin un requisito de la lista)",
          casos: codigos(verificaciones.filter((v) => !v.requisito_id)),
          total: verificaciones.length,
        },
      ];
    },
  },
  {
    clave: "D8",
    titulo: "Cambios de diseño y versión de lo comprado y fabricado",
    // Desde la Fase 3b cada cambio aprobado sube la versión del diseño y las líneas de la BOM
    // pedidas y los equipos guardan la suya (dominio/trazabilidadDiseno.js). Cuenta lo que quedó
    // con una versión anterior a la vigente: el cambio lo lista para revisarlo.
    async medir(leer) {
      const lineas = await leer(
        `SELECT r.numero_requisicion AS codigo, ri.version_diseno, e.version_diseno AS vigente
         FROM requisicion_items ri
         JOIN bom_items b ON b.id = ri.bom_item_id
         JOIN expedientes_diseno e ON e.id = b.expediente_id AND e.deleted_at IS NULL
         JOIN requisiciones r ON r.id = ri.requisicion_id AND r.deleted_at IS NULL`
      );
      const equipos = await leer(
        `SELECT q.numero_serie AS codigo, q.version_diseno, e.version_diseno AS vigente
         FROM equipos q
         JOIN expedientes_diseno e ON e.id = q.expediente_id AND e.deleted_at IS NULL
         WHERE q.deleted_at IS NULL`
      );
      const anteriores = (filas) =>
        filas.filter((f) => esVersionAnterior(f.version_diseno, f.vigente));
      const requisiciones = new Set(codigos(lineas));
      return [
        {
          texto: "Requisiciones con materiales de una versión anterior del diseño",
          casos: [...new Set(codigos(anteriores(lineas)))],
          total: requisiciones.size,
        },
        {
          texto: "Equipos fabricados con una versión anterior del diseño",
          casos: codigos(anteriores(equipos)),
          total: equipos.length,
        },
      ];
    },
  },
  {
    clave: "D9",
    titulo: "Transferencias a otras áreas",
    // Desde la Fase 3b el área es de una lista cerrada (transferencias.area) y quien recibe lo
    // confirma (recibido_por, recibido_en). El texto anterior que no coincidió queda por revisar.
    async medir(leer) {
      const filas = await leer(
        `SELECT e.codigo_expediente AS codigo, t.area, t.area_receptora, t.recibido_en
         FROM transferencias t
         JOIN expedientes_diseno e ON e.id = t.expediente_id AND e.deleted_at IS NULL
         WHERE t.deleted_at IS NULL`
      );
      const sinArea = filas.filter((f) => !f.area);
      return [
        {
          texto: "Transferencias sin área receptora",
          casos: codigos(sinArea.filter((f) => !normal(f.area_receptora))),
          total: filas.length,
        },
        {
          texto: "Transferencias con el área en texto anterior, por revisar",
          casos: codigos(sinArea.filter((f) => normal(f.area_receptora))),
          total: filas.length,
        },
        {
          texto: "Transferencias sin confirmación de quién recibió",
          casos: codigos(filas.filter((f) => !f.recibido_en)),
          total: filas.length,
        },
      ];
    },
  },
  {
    clave: "D10",
    titulo: "Entrega y registro de equipos",
    // Fase 4: cada ítem es un equipo del registro o un ítem no serializado; el acta de cierre
    // exige el acta de entrega. Lo que quede aquí son datos anteriores por revisar.
    async medir(leer) {
      const items = await leer(
        `SELECT a.numero_acta AS codigo, ai.numero_serie, ai.equipo_id, ai.no_serializado
         FROM acta_entrega_items ai
         JOIN actas_entrega_equipos a ON a.id = ai.acta_id AND a.deleted_at IS NULL`
      );
      const cierres = await leer(
        `SELECT numero_acta AS codigo FROM actas_cierre_satisfaccion
         WHERE deleted_at IS NULL AND acta_entrega_id IS NULL`
      );
      const sinDefinir = items.filter((i) => !i.equipo_id && i.no_serializado === null);
      const conSerial = items.filter((i) => normal(i.numero_serie));
      return [
        {
          texto:
            "Ítems entregados con un serial que no está ligado al registro ni marcado no serializado",
          casos: codigos(sinDefinir.filter((i) => normal(i.numero_serie))),
          total: conSerial.length,
        },
        {
          texto: "Ítems entregados sin serial ni marca de no serializado (por revisar)",
          casos: codigos(sinDefinir.filter((i) => !normal(i.numero_serie))),
          total: items.length,
        },
        { texto: "Actas de cierre sin acta de entrega", casos: codigos(cierres) },
      ];
    },
  },
  {
    clave: "D11",
    titulo: "Servicio técnico y diseño",
    // Fase 4: la falla que afecta el diseño crea un cambio propuesto en el expediente del modelo.
    async medir(leer) {
      const reportes = await leer(
        `SELECT r.numero_reporte AS codigo, r.proyecto_id, r.hallazgos, r.afecta_diseno,
                q.proyecto_id AS proyecto_equipo, q.expediente_id,
                EXISTS(SELECT 1 FROM cambios_diseno cd
                       WHERE cd.reporte_servicio_id = r.id AND cd.deleted_at IS NULL) AS con_cambio
         FROM reportes_servicio_tecnico r
         LEFT JOIN equipos q ON q.numero_serie = r.equipo_numero_serie AND q.deleted_at IS NULL
         WHERE r.deleted_at IS NULL`
      );
      const conHallazgos = reportes.filter((r) => r.expediente_id && normal(r.hallazgos));
      return [
        {
          texto: "Reportes en un proyecto distinto al del equipo",
          casos: codigos(
            reportes.filter((r) => r.proyecto_equipo && r.proyecto_id !== r.proyecto_equipo)
          ),
          total: reportes.length,
        },
        {
          texto:
            "Hallazgos de campo sin decidir si afectan el diseño, o marcados sin su cambio en el expediente",
          casos: codigos(
            conHallazgos.filter(
              (r) => r.afecta_diseno === null || (Number(r.afecta_diseno) && !Number(r.con_cambio))
            )
          ),
          total: conHallazgos.length,
        },
      ];
    },
  },
  {
    clave: "D12",
    titulo: "Fase del proyecto sin el documento que la respalda",
    async medir(leer, contexto) {
      const proyectos = await hechosDeProyectos(leer, contexto);
      return REQUISITOS_DE_FASE.map(({ fase, clave }) => {
        const enFase = proyectos.filter((p) => enFaseDesde(p.estado, fase));
        return {
          texto: `En ${TEXTO_ESTADO[fase]} o después sin ${DOCUMENTOS[clave].texto}`,
          casos: codigos(enFase.filter((p) => !p[clave])),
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
        `SELECT proyecto_id, fase, origen, descripcion, estado FROM proyecto_actividades
         WHERE deleted_at IS NULL AND descripcion IN (?)`,
        [ACTIVIDADES_CON_DOCUMENTO.map((a) => a.descripcion)]
      );
      const sinDocumento = [];
      const sinMarcar = [];
      actividades.forEach((a) => {
        const p = porId.get(a.proyecto_id);
        const regla = actividadConDocumento(a);
        if (!p || !regla) return;
        const completada = a.estado === "completada";
        if (completada && !p[regla.clave]) sinDocumento.push(`${p.codigo} · ${a.descripcion}`);
        if (!completada && p[regla.clave]) sinMarcar.push(`${p.codigo} · ${a.descripcion}`);
      });
      // La recepción existe desde la Fase 2b (recepciones_oc): ya no es estructural.
      const recibir = await leer(
        `SELECT p.codigo_pry AS codigo FROM proyecto_actividades a
         JOIN proyectos p ON p.id = a.proyecto_id AND p.deleted_at IS NULL
         WHERE a.deleted_at IS NULL AND a.estado = 'completada'
           AND a.descripcion = 'Recibir materiales'
           AND NOT EXISTS (
             SELECT 1 FROM recepciones_oc rc
             JOIN ordenes_compra oc ON oc.id = rc.orden_compra_id AND oc.deleted_at IS NULL
             JOIN requisiciones r ON r.id = oc.requisicion_id AND r.deleted_at IS NULL
             WHERE r.proyecto_id = p.id)`
      );
      const conRecibir = await leer(
        `SELECT COUNT(*) AS n FROM proyecto_actividades a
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
          texto: '"Recibir materiales" completada sin recepción registrada en el almacén',
          casos: codigos(recibir),
          total: Number(conRecibir[0].n),
        },
      ];
    },
  },
  {
    clave: "D14",
    titulo: "Personas",
    async medir(leer) {
      // Desde la Fase 5 responden el responsable del proyecto y los de cada etapa (el equipo
      // oculto se retiró): un responsable inactivo deja el proyecto sin quién responda.
      const inactivo = await leer(
        `SELECT p.codigo_pry AS codigo FROM proyectos p
         JOIN usuarios u ON u.id = p.responsable_id
         WHERE p.deleted_at IS NULL AND p.estado NOT IN ('cerrado', 'cancelado')
           AND (u.activo = 0 OR u.deleted_at IS NOT NULL)`
      );
      const activos = await leer(
        `SELECT COUNT(*) AS n FROM proyectos
         WHERE deleted_at IS NULL AND estado NOT IN ('cerrado', 'cancelado')`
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
          texto: "Proyectos activos con responsable inactivo (hasta la 5: equipo oculto)",
          casos: codigos(inactivo),
          total: Number(activos[0].n),
        },
        // Las tareas internas o personales son válidas (decisión del 2026-12-10): solo informa.
        {
          texto: "Tareas sin proyecto (internas o personales)",
          casos: codigos(tareas),
          informativo: true,
        },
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
        ["cotizaciones", "numero_cotizacion"],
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
  {
    clave: "D16",
    titulo: "Gestión de riesgos",
    // Desde la Fase 6a, liberar como Aprobado exige el plan FO-ID-009 aprobado, la lista
    // FO-ID-010 con resultado "aprobada" y, en cada riesgo, la verificación del control y si es
    // aceptable. Lo que quede aquí son expedientes aprobados antes: quedan por revisar.
    async medir(leer) {
      const aprobados = await leer(
        `SELECT e.codigo_expediente AS codigo, e.resultado_preliberacion,
                (SELECT COUNT(*) FROM planes_gestion_riesgos p
                 WHERE p.expediente_id = e.id AND p.deleted_at IS NULL
                   AND p.aprobado_en IS NOT NULL) AS planes
         FROM expedientes_diseno e
         WHERE e.deleted_at IS NULL AND e.estado_liberacion = 'aprobado'`
      );
      const riesgos = await leer(
        `SELECT DISTINCT e.codigo_expediente AS codigo FROM riesgos_diseno r
         JOIN expedientes_diseno e ON e.id = r.expediente_id AND e.deleted_at IS NULL
         WHERE r.deleted_at IS NULL AND e.estado_liberacion = 'aprobado'
           AND (r.verificacion_control IS NULL OR TRIM(r.verificacion_control) = ''
                OR r.aceptable IS NULL)`
      );
      return [
        {
          texto:
            "Expedientes aprobados sin plan de gestión de riesgos aprobado o sin la lista pre-liberación aprobada",
          casos: codigos(
            aprobados.filter((f) => !Number(f.planes) || f.resultado_preliberacion !== "aprobada")
          ),
          total: aprobados.length,
        },
        {
          texto: 'Expedientes aprobados con riesgos sin verificación del control o sin "aceptable"',
          casos: codigos(riesgos),
          total: aprobados.length,
        },
      ];
    },
  },
  {
    clave: "D17",
    titulo: "Cambios de diseño",
    // Desde la Fase 6c, aprobar un cambio exige su evaluación de impacto completa
    // (src/dominio/impactoCambio.js; desde la 6e, también la justificación técnica). Lo que quede
    // aquí son cambios aprobados antes: quedan por revisar.
    async medir(leer) {
      const aprobados = await leer(
        `SELECT c.id, CONCAT(e.codigo_expediente, ' cambio N.° ', c.numero) AS codigo,
                c.documentos_afectados, c.requiere_verificacion, c.requiere_validacion,
                c.justificacion_tecnica
         FROM cambios_diseno c
         JOIN expedientes_diseno e ON e.id = c.expediente_id AND e.deleted_at IS NULL
         WHERE c.deleted_at IS NULL AND c.estado = 'aprobado'`
      );
      const respuestas = await leer(
        `SELECT i.cambio_id, i.pregunta, i.respuesta FROM cambios_diseno_impacto i
         JOIN cambios_diseno c ON c.id = i.cambio_id
         WHERE i.deleted_at IS NULL AND c.deleted_at IS NULL AND c.estado = 'aprobado'`
      );
      const incompletos = aprobados.filter(
        (c) =>
          !impactoCambio.evaluar(
            c,
            respuestas.filter((r) => r.cambio_id === c.id)
          ).completo
      );
      return [
        {
          texto: "Cambios aprobados sin la evaluación de impacto completa",
          casos: codigos(incompletos),
          total: aprobados.length,
        },
      ];
    },
  },
];

// D18 (Fase 7a): proyectos cerrados antes del cierre verificado que hoy no lo pasarían. Misma
// regla que la aplicación (src/dominio/cierreProyecto.js); no se tocan, quedan por revisar.
const D18 = {
  clave: "D18",
  titulo: "Cierre verificado",
  async medir(leer, contexto) {
    const cerrados = (await hechosDeProyectos(leer, contexto)).filter(
      (p) => p.estado === FASES.CERRADO
    );
    const conteos = await leer(
      `SELECT p.id,
         (SELECT COUNT(*) FROM proyecto_actividades a
           WHERE a.proyecto_id = p.id AND a.deleted_at IS NULL AND a.es_critica = 1
             AND (a.estado <> 'completada' OR a.aprobada_en IS NULL)) AS criticas_sin_aprobar,
         (SELECT COUNT(*) FROM ordenes_compra oc JOIN requisiciones r ON r.id = oc.requisicion_id
           WHERE r.proyecto_id = p.id AND oc.deleted_at IS NULL AND r.deleted_at IS NULL
             AND oc.estado NOT IN (?)) AS oc_sin_pagar,
         (SELECT COUNT(*) FROM requisiciones r
           WHERE r.proyecto_id = p.id AND r.deleted_at IS NULL AND r.estado <> 'cerrada')
           AS requisiciones_abiertas
       FROM proyectos p WHERE p.deleted_at IS NULL AND p.estado = ?`,
      [[ESTADOS_OC.PAGA, ESTADOS_OC.CONTABILIZADA], FASES.CERRADO]
    );
    const porId = new Map(conteos.map((c) => [Number(c.id), c]));
    const hechos = cerrados.map((p) => {
      const c = porId.get(Number(p.id)) || {};
      return {
        ...p,
        criticas_sin_aprobar: Number(c.criticas_sin_aprobar) || 0,
        oc_sin_pagar: Number(c.oc_sin_pagar) || 0,
        requisiciones_abiertas: Number(c.requisiciones_abiertas) || 0,
      };
    });
    const tipos = [...new Set(VERIFICACIONES_CIERRE.map((v) => v.tipo))];
    return tipos.map((tipo) => {
      const suyas = VERIFICACIONES_CIERRE.filter((v) => v.tipo === tipo);
      return {
        texto: `Proyectos cerrados sin lo ${tipo.toLowerCase()} del cierre (${suyas
          .map((v) => (/^[A-Z]{2}/.test(v.etiqueta) ? v.etiqueta : v.etiqueta.toLowerCase()))
          .join("; ")})`,
        casos: codigos(hechos.filter((h) => suyas.some((v) => v.falta(h)))),
        total: hechos.length,
      };
    });
  },
};
DESCONEXIONES.push(D18);

// D19 (Fase 7b): expedientes liberados antes de la 7b sin código del diseño o con un
// incumplimiento crítico (misma regla que la aplicación, src/dominio/liberacionExpediente.js).
// No se tocan: quedan por revisar.
const D19 = {
  clave: "D19",
  titulo: "Identificación y liberación del diseño",
  async medir(leer) {
    const liberados = await leer(
      `SELECT id, codigo_expediente AS codigo, codigo_diseno, resultado_preliberacion
       FROM expedientes_diseno WHERE deleted_at IS NULL AND estado_liberacion IN (?)`,
      [LIBERADOS]
    );
    const ids = liberados.map((e) => e.id);
    const listas = { riesgos: [], validaciones: [], modulos: [], pruebas_modulo: [] };
    if (ids.length) {
      const de = (tabla, columnas) =>
        leer(
          `SELECT id, expediente_id, ${columnas} FROM ${tabla}
           WHERE deleted_at IS NULL AND expediente_id IN (?)`,
          [ids]
        );
      listas.riesgos = await de("riesgos_diseno", "peligro, aceptable");
      listas.validaciones = await de("validaciones", "aspecto_validado, resultado");
      listas.modulos = await de("configuraciones_modulo_logico", "aplica, resultado");
      listas.pruebas_modulo = await de("pruebas_modulo_logico", "funcion, cumple");
    }
    const vacio = (v) => v === null || v === undefined || String(v).trim() === "";
    return [
      {
        texto: "Expedientes liberados sin código del diseño",
        casos: codigos(liberados.filter((e) => vacio(e.codigo_diseno))),
        total: liberados.length,
      },
      {
        texto:
          "Expedientes liberados con un incumplimiento crítico (riesgo no aceptable, validación o módulo lógico no conforme, pre-liberación no aprobada)",
        casos: codigos(liberados.filter((e) => incumplimientosCriticos(e, listas).length > 0)),
        total: liberados.length,
      },
    ];
  },
};
DESCONEXIONES.push(D19);

// D20 (Fase 7b): fallas en campo llevadas a diseño antes de la evaluación técnica (causa y
// análisis, src/dominio/evaluacionFalla.js). No se tocan: quedan por revisar.
const D20 = {
  clave: "D20",
  titulo: "Fallas en campo",
  async medir(leer) {
    const llevadas = await leer(
      `SELECT numero_reporte AS codigo, causa_falla FROM reportes_servicio_tecnico
       WHERE deleted_at IS NULL AND afecta_diseno = 1`
    );
    return [
      {
        texto: "Fallas llevadas a diseño sin evaluación técnica (causa y análisis)",
        casos: codigos(llevadas.filter((r) => !r.causa_falla)),
        total: llevadas.length,
      },
    ];
  },
};
DESCONEXIONES.push(D20);

// D21 (Fase 7c): lo que lleva más de 15 días en cuarentena sin la decisión de Calidad, y las OC
// aprobadas por un cargo distinto del de su nivel (src/dominio/nivelesAprobacion.js; el admin y
// el Gerente General aprueban cualquiera). Las OC aprobadas antes de la 7c con el permiso
// anterior (Director Administrativo) cuadran con el nivel inicial.
const D21 = {
  clave: "D21",
  titulo: "Inspección al recibir y niveles de aprobación de OC",
  async medir(leer) {
    const cuarentena = await leer(
      `SELECT CONCAT(oc.numero_oc, ' · ', i.codigo) AS codigo,
         q.decidido_en IS NULL AND q.created_at < DATE_SUB(NOW(), INTERVAL ? DAY) AS vencida
       FROM recepciones_oc_cuarentena q
       JOIN inventario_items i ON i.id = q.inventario_item_id
       JOIN orden_compra_items oci ON oci.id = q.orden_compra_item_id
       JOIN ordenes_compra oc ON oc.id = oci.orden_compra_id`,
      [DIAS_CUARENTENA]
    );
    const niveles = await leer(
      `SELECT monto_desde, cargo FROM niveles_aprobacion
       WHERE deleted_at IS NULL AND documento = 'orden_compra'`
    );
    const aprobadas = await leer(
      `SELECT oc.numero_oc AS codigo, u.rol, u.cargo,
         (SELECT COALESCE(SUM(${totalSql("oci")}), 0) FROM orden_compra_items oci
           WHERE oci.orden_compra_id = oc.id) AS total
       FROM ordenes_compra oc JOIN usuarios u ON u.id = oc.aprobado_por
       WHERE oc.deleted_at IS NULL`
    );
    const fueraDeNivel = aprobadas.filter((oc) => {
      if (esSuperusuario(oc)) return false;
      const nivel = nivelPara(
        niveles.map((n) => ({ ...n, monto_desde: Number(n.monto_desde) })),
        Number(oc.total)
      );
      return !nivel || normalizarCargo(nivel.cargo) !== normalizarCargo(oc.cargo);
    });
    return [
      {
        texto: `Recibido en cuarentena hace más de ${DIAS_CUARENTENA} días sin la decisión de Calidad`,
        casos: codigos(cuarentena.filter((q) => Number(q.vencida) === 1)),
        total: cuarentena.length,
      },
      {
        texto: "Órdenes de compra aprobadas por un cargo distinto del de su nivel",
        casos: codigos(fueraDeNivel),
        total: aprobadas.length,
      },
    ];
  },
};
DESCONEXIONES.push(D21);

// D22 (Fase 7d): cotizaciones enviadas o aceptadas con ítems sin costo (se enviaron sin margen,
// antes de la 7d) y cotizaciones que salieron de aprobación decididas por un cargo distinto del
// de su nivel (src/dominio/nivelesAprobacion.js, con sus ítems de hoy; el admin y el Gerente
// General deciden cualquiera). Antes de la 7d las aprobaba el Gerente Comercial, que es el nivel
// inicial: esas cuadran.
const D22 = {
  clave: "D22",
  titulo: "Costo, margen y aprobación de las cotizaciones",
  async medir(leer) {
    const items = await leer(
      `SELECT q.id, q.numero_cotizacion AS codigo, q.estado, ci.cantidad, ci.valor_unitario,
         ci.costo_unitario, ci.descuento_porcentaje, ci.iva_porcentaje
       FROM cotizaciones q JOIN cotizacion_items ci ON ci.cotizacion_id = q.id
       WHERE q.deleted_at IS NULL`
    );
    const cotizaciones = new Map();
    items.forEach((f) => {
      if (!cotizaciones.has(f.id)) {
        cotizaciones.set(f.id, { codigo: f.codigo, estado: f.estado, items: [] });
      }
      cotizaciones.get(f.id).items.push(f);
    });
    const enviadas = [...cotizaciones.values()].filter((c) =>
      [ESTADOS_COTIZACION.ENVIADA, ESTADOS_COTIZACION.ACEPTADA].includes(c.estado)
    );
    const numeroONulo = (v) => (v === null || v === undefined ? null : Number(v));
    const niveles = (
      await leer(
        `SELECT monto_desde, descuento_desde, margen_hasta, cargo FROM niveles_aprobacion
         WHERE deleted_at IS NULL AND documento = 'cotizacion'`
      )
    ).map((n) => ({
      ...n,
      monto_desde: Number(n.monto_desde),
      descuento_desde: numeroONulo(n.descuento_desde),
      margen_hasta: numeroONulo(n.margen_hasta),
    }));
    const decisiones = await leer(
      `SELECT au.registro_id AS id, u.rol, u.cargo
       FROM auditoria au JOIN usuarios u ON u.id = au.usuario_id
       WHERE au.tabla = 'cotizaciones' AND au.accion = 'actualizar'
         AND JSON_UNQUOTE(JSON_EXTRACT(au.datos_anteriores, '$.estado')) = ?
         AND JSON_UNQUOTE(JSON_EXTRACT(au.datos_nuevos, '$.estado')) <> ?`,
      [ESTADOS_COTIZACION.APROBACION, ESTADOS_COTIZACION.APROBACION]
    );
    const fueraDeNivel = new Set();
    decisiones.forEach((d) => {
      const cotizacion = cotizaciones.get(d.id);
      if (!cotizacion || esSuperusuario(d)) return;
      const nivel = nivelCotizacion(niveles, resumenCotizacion(cotizacion.items));
      if (!nivel || normalizarCargo(nivel.cargo) !== normalizarCargo(d.cargo)) {
        fueraDeNivel.add(cotizacion.codigo);
      }
    });
    return [
      {
        texto: "Cotizaciones enviadas o aceptadas con ítems sin costo (sin margen)",
        casos: codigos(enviadas.filter((c) => c.items.some(sinCosto))),
        total: enviadas.length,
      },
      {
        texto: "Cotizaciones decididas en aprobación por un cargo distinto del de su nivel",
        casos: [...fueraDeNivel],
        total: new Set(decisiones.map((d) => d.id)).size,
      },
    ];
  },
};
DESCONEXIONES.push(D22);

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

module.exports = { DESCONEXIONES, contarRegistros };
