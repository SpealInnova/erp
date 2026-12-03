# Evaluación de desconexiones de datos (Fase 0)

Mide, antes de corregir nada, cuánto se desconectan los datos de un proyecto entre sus documentos
(cotización → proyecto → expediente → compras → equipo → entrega → servicio → cierre). Las fases 1
a 5 del plan de corrección se comparan contra esta línea base.

Los resultados van a `evaluacion-resultados/`, que git ignora (no a `test-results/`, que Playwright
vacía en cada corrida). Llevan conteos y códigos
(PRY-, COT-, REQ-, OC-…), nunca datos personales.

## Scripts

| Comando | Dónde corre | Qué hace |
|---|---|---|
| `npm run auditar -- local` | base de `DB_*` | Mide D1 a D15 (solo lectura) |
| `npm run auditar -- staging` | base de staging | Igual, con `AUDITORIA_STAGING_*` |
| `npm run auditar -- produccion` | base de producción | Igual, con `AUDITORIA_PROD_*` |
| `npm run escenario [-- --evidencia <pdf>]` | solo `erp_eval` local | Proyecto ficticio completo por la API |
| `npm run volumen [-- --proyectos N]` | solo `erp_eval` local | Repite el escenario N veces (50 por omisión) |
| `npm run rendimiento [-- --veces N]` | solo `erp_eval` local | p50/p95 de listas y tableros (20 por omisión) |

### Auditor (`scripts/auditar-desconexiones.js`)

- **Solo lectura, en dos capas:**
  - abre la sesión con `SET SESSION TRANSACTION READ ONLY`, así que la base rechaza cualquier
    escritura;
  - `leer()` solo envía una sentencia `SELECT` o `WITH`, y rechaza cualquier otra antes de
    mandarla (`scripts/desconexiones/lectura.js`).
- **Credenciales remotas:** van en `~/.erp-auditoria.env`, en el equipo del usuario y fuera del
  repositorio. `AUDITORIA_ARCHIVO` cambia la ruta. Un agente nunca abre ni repite ese archivo.

  ```
  AUDITORIA_PROD_HOST=      AUDITORIA_STAGING_HOST=
  AUDITORIA_PROD_PORT=3306  AUDITORIA_STAGING_PORT=3306
  AUDITORIA_PROD_USER=      AUDITORIA_STAGING_USER=
  AUDITORIA_PROD_PASSWORD=  AUDITORIA_STAGING_PASSWORD=
  AUDITORIA_PROD_NAME=      AUDITORIA_STAGING_NAME=
  ```

- **Remote MySQL en hPanel:** déjalo restringido a tu IP y quítalo al terminar la medición.
- **Dónde están las reglas:** en `scripts/desconexiones/consultas.js`. Reutiliza las del código
  (`normal` y `esConforme` de la liberación, las fases de `estadoProyecto` y el gasto real de
  `proyectosRepositorio`) en vez de repetirlas.
- **Salida:** una tabla en consola y el archivo `linea-base-<entorno>-<fecha>.json` (en local lleva también el nombre de la base).

### Escenario, volumen y rendimiento

- **Solo local:** se niegan si la base no es `erp_eval` en `127.0.0.1` o `localhost`. No leen
  `.env`, borran del proceso las variables `GMAIL_*` y `DRIVE_*`, y por eso nunca envían correo ni
  suben a Google.
- **Arranque:** levantan la aplicación en `127.0.0.1`, en un puerto libre, y entran con un usuario
  admin local (`evaluacion@speal.local`). Antes crean la base, si falta, y la migran.
- **Base:** usan el contenedor de pruebas (`erp-test-db-3309`). `EVAL_DB_*` cambia la conexión.
- **Evidencias:** van al **Drive local** (`src/servicios/driveLocal.js`), en
  `evaluacion-resultados/drive-local/`, y se ven en `/evidencias-locales/…`.
  - El modo se activa solo con `DRIVE_LOCAL_DIR` y una base local; en los sitios publicados nunca.
  - El PDF de `--evidencia` se sube como `evidencia-instalacion.pdf` y no se copia al repositorio.
- **Qué registra el escenario:**
  - peticiones;
  - campos digitados y campos elegidos (los `*_id` y las listas cerradas);
  - cuántas veces se escribe o se elige el mismo dato: producto, seriales, materiales, cantidades,
    cliente y proyecto;
  - lo que hoy no se puede registrar.
- **Desconexiones provocadas:** el escenario provoca seis a propósito (D1.a, D4.a, D4.c, D5.a,
  D6.b y D10.a). Si el auditor no encuentra alguna, el script sale con código 1.
- **Al repetir el escenario:** desde la segunda corrida aparece D6.a, porque cada unidad del mismo
  modelo abre otro expediente.

## Qué mide cada desconexión

Las marcadas **[E]** son estructurales: el ERP no tiene dónde registrar el dato, así que se
cuentan todos los registros y no suman al total de casos.

| Clave | Indicadores |
|---|---|
| D1 Cotización y proyecto | a. Aceptadas sin proyecto · b. En marcha sin cotización · c. En marcha sin presupuesto · d. Presupuesto distinto del valor cotizado, con y sin IVA |
| D2 Producto en texto libre | a. Producto del expediente que no está en la cotización · b. Equipo entregado que no nombra el producto · c. [E] Ítems de compra sin código de producto |
| D3 BOM y requisiciones | a. Requisición sin expediente liberado · b. Requisición creada antes de liberar · c. [E] Requisición sin enlace a la BOM |
| D4 Requisición, OC y recepción | a. Ítem de OC que no coincide con la requisición · b. Requisición convertida o cerrada sin OC · c. Requisición con varias OC · d. [E] OC sin recepción |
| D5 Costos | a. Gasto con OC sin aprobar · b. Gasto mayor al presupuesto · c. Gasto sin presupuesto |
| D6 Modelo y unidad | a. Expediente que repite un modelo · b. Equipo sin expediente · c. Expediente liberado sin serial |
| D7 Verificaciones | a. Verificación que no coincide con ningún requisito |
| D8 Cambios sin propagar | a. Cambio aprobado después de comprar · b. Cambio aprobado después de entregar |
| D9 Transferencias | a. Sin área receptora · b. Área escrita de varias formas · c. [E] Sin confirmación de recibido |
| D10 Entrega y equipos | a. Serial entregado que no está en el registro · b. Ítem entregado sin serial · c. Acta de cierre sin acta de entrega |
| D11 Servicio y diseño | a. Reporte en un proyecto distinto al del equipo · b. [E] Hallazgos que no llegan al expediente |
| D12 Fase sin documento | a–g. Diseño o después sin cotización aceptada · Compras sin expediente liberado · Producción sin OC aprobada · Calidad/FAT sin equipo con serial · Logística sin validación conforme · Instalación sin acta de entrega · Seguimiento sin acta de cierre |
| D13 Actividades y documentos | a. Completada sin su documento · b. Documento hecho y actividad sin marcar · c. [E] "Recibir materiales" completada sin recepción |
| D14 Personas | a. Filas en el "equipo del proyecto" (oculto) · b. Tareas sin proyecto · c. Actividades de la fase actual sin responsable ni responsable de etapa |
| D15 Datos eliminados | a. Documentos de un proyecto eliminado · b. Proyectos de un cliente eliminado |

Cada indicador tiene un id estable (`D4.c`), que sirve para comparar mediciones entre fases.

## Pruebas

- `tests/integration/auditoriaDesconexiones.test.js`:
  - arma en `erp_test` un caso de cada indicador y verifica que el auditor lo encuentre;
  - comprueba que un proyecto en regla no aparezca en ninguno;
  - comprueba que la sesión sea de solo lectura.
- `tests/unit/archivosDriveLocal.test.js`: el Drive local solo se activa con una base local y no
  escribe fuera de su carpeta.
