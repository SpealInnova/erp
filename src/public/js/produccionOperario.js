// Vista del operario (Fase 8a), página /operario, primero el celular: sus tareas de producción,
// con Iniciar, Pausar, fotos, novedades y Finalizar; desde la 8a-2, la barra de abajo (Hoy,
// Todas y Mi semana), "Hoy llevas X de 8 h" y la barra de acciones fija en la tarea; desde la
// 8a-3, ⏰ Reportar atraso, 🚫 No disponible, Corregir mi tiempo, la tarea suspendida y "Mis
// solicitudes" en Mi semana; desde el 2026-12-30, los mensajes de difusión (la ventana que
// bloquea hasta "Entendido", ventanaDifusion.js). Todo pasa por la cola sin conexión
// (colaSinConexion.js): se guarda en el celular y se sube en orden cuando hay señal. El
// servidor solo le deja al operario /produccion/mis-tareas, /notificaciones y su perfil.
(function () {
  const cola = window.colaSinConexion;
  const fotos = window.fotosOperario;
  const contenido = document.getElementById("contenido");
  const barraEstado = document.getElementById("estado-sincronizacion");

  // --- Sesión ---
  // El operario guarda su sesión (8 horas) también en el celular, para abrir sus tareas sin
  // señal; al salir se borra. La cola es de cada usuario.
  function leerToken() {
    return sessionStorage.getItem("erp_token") || localStorage.getItem("erp_token_operario");
  }
  function datosDelToken(texto) {
    try {
      const parte = texto.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(atob(parte));
    } catch {
      return null;
    }
  }
  const token = leerToken();
  const sesion = token && datosDelToken(token);
  // Al login se lleva el enlace de la tarea: después de entrar vuelve a ella.
  if (!sesion) {
    window.location.replace(`/login${window.location.hash}`);
    return;
  }
  const usuarioId = Number(sesion.id);
  let sesionVencida = !sesion.exp || sesion.exp * 1000 <= Date.now();
  sessionStorage.setItem("erp_token", token);
  localStorage.setItem("erp_token_operario", token);

  // --- Textos ---
  const FASES = {
    planeacion: "Planeación",
    diseno: "Diseño",
    compras: "Compras",
    produccion: "Producción",
    calidad_fat: "Calidad / FAT",
    logistica: "Logística",
    instalacion: "Instalación",
    sat: "SAT",
    seguimiento: "Seguimiento",
  };
  const ESTADOS = {
    pendiente: { texto: "Pendiente", tipo: "mute" },
    en_curso: { texto: "En curso", tipo: "info" },
    en_pausa: { texto: "En pausa", tipo: "warn" },
    por_aprobar: { texto: "Por aprobar", tipo: "warn" },
    finalizada: { texto: "Finalizada", tipo: "good" },
    suspendida: { texto: "Suspendida", tipo: "mute" },
  };
  // Fase 8a-3 (los mismos textos que el servidor).
  const TIPOS_AUSENCIA = {
    vacaciones: "Vacaciones",
    incapacidad: "Incapacidad",
    cita_medica: "Cita médica",
    calamidad: "Calamidad doméstica",
    permiso: "Permiso",
    capacitacion: "Capacitación",
    otra: "Otra",
  };
  const ESTADOS_SOLICITUD = {
    reportado: { texto: "Por decidir", tipo: "warn" },
    solicitada: { texto: "Por decidir", tipo: "warn" },
    aplazada: { texto: "Aplazada", tipo: "good" },
    reasignada: { texto: "Reasignada", tipo: "info" },
    suspendida: { texto: "Suspendida", tipo: "info" },
    rechazado: { texto: "Rechazado", tipo: "crit" },
    rechazada: { texto: "Rechazada", tipo: "crit" },
    aprobada: { texto: "Aprobada", tipo: "good" },
    anulada: { texto: "Anulada", tipo: "mute" },
  };
  const MIN_JUSTIFICACION_ATRASO = 20;
  const MIN_JUSTIFICACION = 10;
  const AVISO_DIAGNOSTICO =
    "No escribas diagnósticos: el soporte médico lo ven solo Talento Humano y SST.";
  const TIPOS_NOVEDAD = {
    falta_material: "Falta material",
    material_no_conforme: "Material dañado o no conforme",
    herramienta: "Herramienta o equipo",
    plano_instruccion: "Plano o instrucción",
    seguridad: "Seguridad",
    otra: "Otra",
  };
  const CAUSAS_RETRASO = {
    cliente: "Cliente",
    proveedor: "Proveedor",
    diseno: "Diseño",
    produccion: "Producción",
    logistica: "Logística",
    interna: "Interna",
    otra: "Otra",
  };

  // --- Piezas de interfaz ---
  function crear(etiqueta, atributos = {}, hijos = []) {
    const el = document.createElement(etiqueta);
    Object.entries(atributos).forEach(([clave, valor]) => {
      if (valor === undefined || valor === null || valor === false) return;
      if (clave === "texto") el.textContent = valor;
      else if (clave === "clase") el.className = valor;
      else if (clave.startsWith("on")) el.addEventListener(clave.slice(2), valor);
      else el.setAttribute(clave, valor === true ? "" : valor);
    });
    (Array.isArray(hijos) ? hijos : [hijos]).filter(Boolean).forEach((h) => el.append(h));
    return el;
  }
  const pill = (texto, tipo) => crear("span", { clase: `pill pill--${tipo}`, texto });
  function aviso(tipo, texto) {
    return crear("div", { clase: `alerta ${tipo}`, role: "status", texto });
  }
  function textoMinutos(minutos) {
    const total = Math.max(0, Math.round(Number(minutos) || 0));
    const horas = Math.floor(total / 60);
    const resto = total % 60;
    if (!horas) return `${resto} min`;
    return `${horas} h ${String(resto).padStart(2, "0")} min`;
  }
  function textoFecha(iso) {
    if (!iso) return null;
    const [a, m, d] = String(iso).slice(0, 10).split("-");
    return `${d}/${m}/${a}`;
  }
  function textoFechaHora(valor) {
    if (!valor) return "";
    return new Date(valor).toLocaleString("es-CO", {
      timeZone: "America/Bogota",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  // Hoy y el domingo de esta semana en Colombia ('AAAA-MM-DD').
  function diaColombia(fecha = new Date()) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(fecha);
  }
  function sumarDiasClave(dia, dias) {
    const d = new Date(`${dia}T12:00:00Z`);
    return new Date(d.getTime() + dias * 86400000).toISOString().slice(0, 10);
  }
  // 'AAAA-MM-DDTHH:MM' en hora de Colombia (para <input type="datetime-local">) y de vuelta.
  // Colombia no cambia de hora: siempre -05:00.
  function localColombia(valor) {
    const partes = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date(valor));
    const v = Object.fromEntries(partes.map((p) => [p.type, p.value]));
    return `${v.year}-${v.month}-${v.day}T${v.hour === "24" ? "00" : v.hour}:${v.minute}`;
  }
  function isoColombia(local) {
    return local ? `${local}:00-05:00` : null;
  }
  function finDeSemana() {
    const hoy = new Date(`${diaColombia()}T12:00:00Z`);
    const diasHastaDomingo = (7 - hoy.getUTCDay()) % 7;
    return diaColombia(new Date(hoy.getTime() + diasHastaDomingo * 86400000));
  }

  // Misma regla que el servidor (repositorios/periodoTrabajo.js): hoy y semana incluyen lo
  // vencido, lo que está en curso y lo que no tiene fechas.
  function enPeriodo(tarea, periodo) {
    if (periodo === "todas") return true;
    const hoy = diaColombia();
    const limite = periodo === "hoy" ? hoy : finDeSemana();
    const inicio = tarea.fecha_inicio;
    const fin = tarea.fecha_fin;
    if (!inicio && !fin) return true;
    if (tarea.estado !== "completada" && fin && fin < hoy) return true;
    if (tarea.estado === "en_curso") return true;
    return (inicio || fin) <= limite && (fin || inicio) >= hoy;
  }

  // --- Red ---
  // Rechaza con { red } (sin señal o servidor caído: se reintenta), { sesion } (401) o
  // { mensaje, status, cuerpo } (el servidor no lo aceptó).
  async function pedir(metodo, ruta, cuerpo, formulario) {
    let respuesta;
    try {
      respuesta = await fetch(ruta, {
        method: metodo,
        headers: formulario
          ? { Authorization: `Bearer ${token}` }
          : { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: formulario || (cuerpo ? JSON.stringify(cuerpo) : undefined),
      });
    } catch {
      throw { red: true };
    }
    if (respuesta.status === 401) {
      // El servidor ya no la acepta: se olvida, para que el login no vuelva a traerlo aquí.
      // La cola no se borra; se sube al entrar de nuevo.
      sesionVencida = true;
      if (localStorage.getItem("erp_token_operario") === token) {
        localStorage.removeItem("erp_token_operario");
      }
      if (sessionStorage.getItem("erp_token") === token) sessionStorage.removeItem("erp_token");
      throw { sesion: true };
    }
    if (respuesta.status >= 500) throw { red: true };
    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok) {
      // Con las reglas de la 8a-3 el servidor manda la lista de problemas (400).
      const problemas = datos && Array.isArray(datos.problemas) ? datos.problemas : [];
      throw {
        mensaje:
          (problemas.length ? problemas.join(" ") : datos && datos.error) ||
          `No se pudo (error ${respuesta.status})`,
        status: respuesta.status,
        cuerpo: datos,
      };
    }
    return datos;
  }

  // Lo que el servidor guarda con cada registro: si pasó más de un minuto entre el toque y el
  // envío, se marca como hecho sin conexión.
  function datosComunes(r) {
    const tarde = Date.now() - Date.parse(r.registrado_en) > 60000;
    return {
      id_cliente: r.id_cliente,
      registrado_en: r.registrado_en,
      sin_conexion: Boolean(r.sin_conexion || tarde),
    };
  }

  async function enviarRegistro(r) {
    const base = `/produccion/mis-tareas/${r.actividadId}`;
    const comun = datosComunes(r);
    if (r.tipo === "iniciar" || r.tipo === "pausar") {
      return pedir("POST", `${base}/${r.tipo}`, comun);
    }
    if (r.tipo === "finalizar") {
      return pedir("POST", `${base}/finalizar`, { ...comun, ...r.datos });
    }
    if (r.tipo === "novedad") {
      const respuesta = await pedir("POST", `${base}/novedades`, {
        id_cliente: comun.id_cliente,
        registrada_en: comun.registrado_en,
        sin_conexion: comun.sin_conexion,
        ...r.datos,
      });
      await cola.guardar(`novedad:${r.id_cliente}`, respuesta.novedad.id);
      return respuesta;
    }
    if (r.tipo === "atraso") {
      return pedir("POST", `${base}/atrasos`, { ...comun, ...r.datos });
    }
    if (r.tipo === "correccion") {
      return pedir("POST", `${base}/periodos/${r.periodoId}/correccion`, {
        id_cliente: comun.id_cliente,
        ...r.datos,
      });
    }
    if (r.tipo === "ausencia") {
      const respuesta = await pedir("POST", "/produccion/mis-ausencias", { ...comun, ...r.datos });
      await cola.guardar(`ausencia:${r.id_cliente}`, respuesta.ausencia.id);
      return respuesta;
    }
    if (r.tipo === "soporte") {
      const ausenciaId = await cola.leer(`ausencia:${r.ausenciaIdCliente}`);
      if (!ausenciaId) throw { mensaje: "La solicitud de este soporte todavía no se ha subido." };
      const formulario = new FormData();
      formulario.append("id_cliente", r.id_cliente);
      formulario.append("archivo", r.blob, r.nombre);
      return pedir("POST", `/produccion/mis-ausencias/${ausenciaId}/soporte`, null, formulario);
    }
    if (r.tipo === "foto") {
      const formulario = new FormData();
      formulario.append("id_cliente", r.id_cliente);
      if (r.novedadIdCliente) {
        const novedadId = await cola.leer(`novedad:${r.novedadIdCliente}`);
        if (!novedadId) throw { mensaje: "La novedad de esta foto todavía no se ha subido." };
        formulario.append("novedad_id", String(novedadId));
      }
      formulario.append("archivo", r.blob, r.nombre);
      return pedir("POST", `${base}/fotos`, null, formulario);
    }
    if (r.tipo === "entendido") {
      // Mensaje de difusión: el servidor lo acepta una sola vez (repetirlo no cambia la hora).
      return pedir("POST", `/difusiones/${r.difusionId}/entendido`, {
        registrado_en: comun.registrado_en,
        sin_conexion: comun.sin_conexion,
      });
    }
    throw { mensaje: "Registro desconocido" };
  }

  // --- Estado de la sincronización ---
  const QUE_ES = {
    iniciar: "Iniciar",
    pausar: "Pausar",
    foto: "Foto",
    novedad: "Novedad",
    finalizar: "Finalizar",
    atraso: "Reportar atraso",
    correccion: "Corregir tiempo",
    ausencia: "No disponible",
    soporte: "Soporte de la ausencia",
    entendido: "Mensaje de difusión: Entendido",
  };

  async function pintarEstado(resultado) {
    const pendientes = await cola.pendientes(usuarioId);
    const conError = pendientes.find((r) => r.error);
    const sinSenal = !navigator.onLine || (resultado && resultado.detenido === "red");
    barraEstado.replaceChildren();
    barraEstado.dataset.pendientes = String(pendientes.length);
    let texto;
    let tipo;
    if (sesionVencida) {
      tipo = "aviso";
      texto = pendientes.length
        ? `Tu sesión venció: entra de nuevo para subir ${pendientes.length} registro(s).`
        : "Tu sesión venció: entra de nuevo.";
    } else if (!pendientes.length) {
      tipo = "ok";
      texto = sinSenal ? "Sin conexión. Todo al día." : "Todo al día";
    } else if (sinSenal) {
      tipo = "aviso";
      texto = `Sin conexión: ${pendientes.length} registro(s) por subir`;
    } else {
      tipo = "aviso";
      texto = `${pendientes.length} registro(s) por subir`;
    }
    barraEstado.className = `estado-sincronizacion estado-${tipo}`;
    barraEstado.append(crear("span", { texto }));
    if (sesionVencida) {
      barraEstado.append(
        crear("a", {
          href: `/login${window.location.hash}`,
          clase: "boton boton-pequeno",
          texto: "Entrar",
        })
      );
    } else if (pendientes.length && !conError) {
      barraEstado.append(
        crear("button", {
          type: "button",
          clase: "boton boton-pequeno",
          texto: "Sincronizar",
          "data-accion": "sincronizar",
          onclick: () => sincronizar(),
        })
      );
    }
    if (conError) {
      const caja = crear("div", { clase: "registro-con-error", "data-registro-error": "" }, [
        crear("p", {
          texto: `No se pudo subir «${QUE_ES[conError.tipo] || conError.tipo}»: ${conError.error}`,
        }),
        crear("div", { clase: "acciones-fila" }, [
          crear("button", {
            type: "button",
            clase: "boton boton-pequeno",
            texto: "Reintentar",
            onclick: async () => {
              await cola.reintentar(conError);
              await sincronizar();
            },
          }),
          crear("button", {
            type: "button",
            clase: "boton boton-pequeno boton-secundario",
            texto: "Descartar",
            onclick: async () => {
              if (!window.confirm("¿Descartar este registro? No se subirá.")) return;
              await cola.quitar(conError.n);
              await sincronizar();
            },
          }),
        ]),
      ]);
      barraEstado.append(caja);
    }
  }

  let sincronizando = false;
  async function sincronizar() {
    if (sesionVencida || sincronizando) return pintarEstado();
    const pendientes = await cola.pendientes(usuarioId);
    if (pendientes.some((r) => r.error)) return pintarEstado();
    sincronizando = true;
    try {
      const resultado = await cola.procesar(usuarioId, enviarRegistro);
      await pintarEstado(resultado);
      if (resultado.enviados > 0 && navigator.onLine) await mostrarRuta();
      return resultado;
    } finally {
      sincronizando = false;
    }
  }

  // --- Datos (servidor o lo guardado en el celular) ---
  async function cargarTareas() {
    try {
      const { tareas } = await pedir("GET", "/produccion/mis-tareas?periodo=todas");
      await cola.guardar(`tareas:${usuarioId}`, { tareas, guardado: Date.now() });
      return { tareas, guardadoEn: null };
    } catch (error) {
      const guardado = await cola.leer(`tareas:${usuarioId}`);
      if (!guardado) throw error;
      return { tareas: guardado.tareas, guardadoEn: guardado.guardado };
    }
  }

  // "Mi semana" (8a-2): horas por día y lo finalizado; se guarda para verla sin señal.
  async function cargarSemana() {
    try {
      const { semana } = await pedir("GET", "/produccion/mi-semana");
      await cola.guardar(`semana:${usuarioId}`, { semana, guardado: Date.now() });
      return { semana, guardadoEn: null };
    } catch (error) {
      const guardado = await cola.leer(`semana:${usuarioId}`);
      if (!guardado) throw error;
      return { semana: guardado.semana, guardadoEn: guardado.guardado };
    }
  }

  async function cargarTarea(id) {
    try {
      const { tarea } = await pedir("GET", `/produccion/mis-tareas/${id}`);
      await cola.guardar(`tarea:${usuarioId}:${id}`, { tarea, guardado: Date.now() });
      guardarReferencias(tarea);
      return { tarea, guardadoEn: null };
    } catch (error) {
      if (error && error.status === 404) throw error;
      const guardado = await cola.leer(`tarea:${usuarioId}:${id}`);
      if (guardado) return { tarea: guardado.tarea, guardadoEn: guardado.guardado };
      const lista = await cola.leer(`tareas:${usuarioId}`);
      const deLista = lista && lista.tareas.find((t) => t.id === id);
      if (!deLista) throw error;
      return {
        tarea: { ...deLista, archivos_referencia: [], fotos: [], novedades: [] },
        guardadoEn: lista.guardado,
      };
    }
  }

  // Los archivos (planos, fotos) se piden al ERP con la sesión y se guardan en el celular.
  async function archivoBlob(actividadId, archivoId) {
    const clave = `archivo:${usuarioId}:${archivoId}`;
    const guardado = await cola.leer(clave);
    if (guardado) return guardado;
    const respuesta = await fetch(`/produccion/mis-tareas/${actividadId}/archivos/${archivoId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!respuesta.ok) throw new Error("archivo");
    const blob = await respuesta.blob();
    await cola.guardar(clave, blob);
    return blob;
  }

  // Los archivos de referencia quedan guardados para verlos sin señal.
  function guardarReferencias(tarea) {
    (tarea.archivos_referencia || []).forEach((a) => {
      archivoBlob(tarea.id, a.id).catch(() => {});
    });
  }

  // Estado que se ve: lo del servidor más lo que falta subir de esa tarea.
  function conPendientes(tarea, pendientes) {
    const suyos = pendientes.filter((r) => r.actividadId === tarea.id);
    let estado = tarea.estado_operario;
    let fotosPorSubir = 0;
    for (const r of suyos) {
      const cerrada = ["finalizada", "por_aprobar", "suspendida"].includes(estado);
      if (r.tipo === "iniciar" && !cerrada) estado = "en_curso";
      if (r.tipo === "pausar" && estado === "en_curso") estado = "en_pausa";
      if (r.tipo === "novedad" && r.datos.detiene && estado === "en_curso") estado = "en_pausa";
      if (r.tipo === "finalizar" && !cerrada)
        estado = tarea.es_critica ? "por_aprobar" : "finalizada";
      if (r.tipo === "foto" && !r.novedadIdCliente) fotosPorSubir += 1;
    }
    return { ...tarea, estado_operario: estado, fotos_por_subir: fotosPorSubir, pendientes: suyos };
  }

  // --- Registrar una acción (va a la cola y se intenta subir de una vez) ---
  async function registrar(registro) {
    await cola.agregar(usuarioId, { ...registro, sin_conexion: !navigator.onLine });
  }

  async function registrarYSubir(registros) {
    for (const r of registros) await registrar(r);
    await mostrarRuta();
    sincronizar();
  }

  // --- Mensajes de difusión (2026-12-30) ---
  // Los por ver se guardan en el celular: sin señal sale lo último que se bajó. "Entendido" va a
  // la cola (sube con lo demás) y el mensaje ya no vuelve a salir aunque siga sin señal.
  async function difusionesPorVer() {
    const clave = `difusiones:${usuarioId}`;
    let lista;
    try {
      ({ difusiones: lista } = await pedir("GET", "/difusiones/pendientes"));
      await cola.guardar(clave, lista);
    } catch (error) {
      if (error && error.sesion) return [];
      lista = (await cola.leer(clave)) || [];
    }
    const enCola = (await cola.pendientes(usuarioId))
      .filter((r) => r.tipo === "entendido")
      .map((r) => r.difusionId);
    return lista.filter((d) => !enCola.includes(d.id));
  }

  async function confirmarDifusion(d) {
    await registrar({ tipo: "entendido", difusionId: d.id });
    const clave = `difusiones:${usuarioId}`;
    const guardadas = (await cola.leer(clave)) || [];
    await cola.guardar(
      clave,
      guardadas.filter((g) => g.id !== d.id)
    );
    sincronizar();
    return null;
  }

  async function revisarDifusiones() {
    if (sesionVencida) return;
    try {
      const lista = await difusionesPorVer();
      if (lista.length) window.ventanaDifusion.mostrar(lista, { confirmar: confirmarDifusion });
    } catch {
      // se revisa en la siguiente vuelta
    }
  }

  // --- Vista: lista ---
  // Hoy o Todas (barra de abajo, 8a-2). "semana" de la versión anterior pasa a "hoy".
  let periodo = localStorage.getItem("operario-periodo") === "todas" ? "todas" : "hoy";

  function tarjetaTarea(tarea) {
    const estado = ESTADOS[tarea.estado_operario] || ESTADOS.pendiente;
    const fechas = [textoFecha(tarea.fecha_inicio), textoFecha(tarea.fecha_fin)]
      .filter(Boolean)
      .join(" → ");
    const marcas = [pill(estado.texto, estado.tipo)];
    if (tarea.vencida && tarea.estado_operario !== "finalizada")
      marcas.push(pill("Vencida", "crit"));
    if (tarea.prioridad === "urgente") marcas.push(pill("Urgente", "crit"));
    if (tarea.prioridad === "alta") marcas.push(pill("Alta", "warn"));
    if (tarea.es_critica) marcas.push(pill("Crítica", "info"));
    if (tarea.estado_operario === "suspendida" && tarea.suspendida_hasta) {
      marcas.push(pill(`Hasta ${textoFecha(tarea.suspendida_hasta)}`, "mute"));
    }
    if (tarea.pendientes && tarea.pendientes.length) marcas.push(pill("Por subir", "warn"));
    return crear(
      "a",
      { clase: "tarjeta-tarea", href: `#/produccion/tarea/${tarea.id}`, "data-tarea": tarea.id },
      [
        crear("div", { clase: "tarjeta-tarea-marcas" }, marcas),
        crear("h3", { texto: tarea.descripcion }),
        crear("p", {
          clase: "tarjeta-tarea-dato",
          texto: `${tarea.codigo_pry} · ${tarea.nombre_proyecto}`,
        }),
        crear("p", {
          clase: "tarjeta-tarea-dato",
          texto: [
            FASES[tarea.fase] || tarea.fase,
            tarea.equipo_serial ? `Equipo ${tarea.equipo_serial}` : null,
            fechas || null,
          ]
            .filter(Boolean)
            .join(" · "),
        }),
        crear("p", {
          clase: "tarjeta-tarea-dato",
          texto: `Trabajado ${textoMinutos(tarea.minutos_trabajados)}${
            tarea.tiempo_estimado_min
              ? ` de ${textoMinutos(tarea.tiempo_estimado_min)} estimados`
              : ""
          }`,
        }),
      ]
    );
  }

  async function vistaLista() {
    let datos;
    try {
      datos = await cargarTareas();
    } catch (error) {
      contenido.replaceChildren(
        crear("h2", { texto: "Mis tareas de producción" }),
        aviso(
          "error",
          error && error.sesion
            ? "Tu sesión venció: entra de nuevo."
            : "No hay conexión y aún no hay tareas guardadas en este celular."
        )
      );
      return;
    }
    const pendientes = await cola.pendientes(usuarioId);
    const tareas = datos.tareas.map((t) => conPendientes(t, pendientes));
    const visibles = tareas.filter((t) => enPeriodo(t, periodo));
    const partes = [crear("h2", { texto: "Mis tareas de producción" })];
    // Arriba, lo que lleva hoy frente a la jornada (lo guardado si no hay señal).
    const llevas = crear("p", { clase: "hoy-llevas", "data-destino": "hoy-llevas" });
    partes.push(llevas);
    // 🚫 No disponible (8a-3): avisa que no estará (también sin señal).
    partes.push(
      crear("div", { clase: "acciones-fila acciones-lista" }, [
        botonAccion("🚫 No disponible", "no-disponible", () => abrirDialogoNoDisponible(), true),
      ])
    );
    cargarSemana()
      .then(({ semana }) => {
        if (!semana.hoy) return;
        llevas.textContent = semana.hoy.meta
          ? `Hoy llevas ${textoMinutos(semana.hoy.minutos)} de ${textoMinutos(semana.hoy.meta)}`
          : `Hoy no es día laborable · llevas ${textoMinutos(semana.hoy.minutos)}`;
      })
      .catch(() => llevas.remove());
    if (datos.guardadoEn) {
      partes.push(
        aviso(
          "aviso",
          `Sin conexión: mostrando lo guardado el ${textoFechaHora(datos.guardadoEn)}.`
        )
      );
    }
    if (!visibles.length) {
      partes.push(
        crear("p", {
          clase: "subtitulo",
          texto:
            periodo === "todas"
              ? "No tienes tareas asignadas."
              : "No tienes tareas para este periodo.",
        })
      );
    }
    partes.push(crear("div", { clase: "lista-tareas" }, visibles.map(tarjetaTarea)));
    contenido.replaceChildren(...partes);
  }

  // --- Vista: Mi semana ---
  const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

  function barra(minutos, meta) {
    const porcentaje = meta ? Math.min(100, Math.round((minutos / meta) * 100)) : 0;
    const relleno = crear("span", { clase: "barra-horas-relleno" });
    relleno.style.width = `${porcentaje}%`;
    return crear("span", { clase: "barra-horas", "aria-hidden": "true" }, relleno);
  }

  async function vistaSemana() {
    let datos;
    try {
      datos = await cargarSemana();
    } catch (error) {
      contenido.replaceChildren(
        crear("h2", { texto: "Mi semana" }),
        aviso(
          "error",
          error && error.sesion
            ? "Tu sesión venció: entra de nuevo."
            : "No hay conexión y tu semana aún no está guardada en este celular."
        )
      );
      return;
    }
    const { semana } = datos;
    const partes = [crear("h2", { texto: "Mi semana" })];
    if (datos.guardadoEn) {
      partes.push(
        aviso(
          "aviso",
          `Sin conexión: mostrando lo guardado el ${textoFechaHora(datos.guardadoEn)}.`
        )
      );
    }
    partes.push(
      crear("section", { clase: "seccion-tarea resumen-semana", "data-destino": "total-semana" }, [
        crear("p", {
          clase: "total-semana",
          texto: `${textoMinutos(semana.minutos)} de ${textoMinutos(semana.meta)}`,
        }),
        barra(semana.minutos, semana.meta),
        crear("p", {
          clase: "subtitulo",
          texto: `Jornada: lunes a viernes, 7:30 a 12:00 y 14:00 a 17:30 (8 h). Semana completa: ${textoMinutos(semana.meta_semana)}.`,
        }),
      ]),
      crear(
        "ul",
        { clase: "dias-semana" },
        semana.dias.map((d) => {
          const fecha = new Date(`${d.dia}T12:00:00Z`);
          const nombre = `${DIAS[fecha.getUTCDay()]} ${textoFecha(d.dia).slice(0, 5)}`;
          const esHoy = semana.hoy && semana.hoy.dia === d.dia;
          return crear(
            "li",
            { clase: `dia-semana${esHoy ? " hoy" : ""}${d.laborable ? "" : " no-laborable"}` },
            [
              crear("span", { clase: "dia-nombre", texto: esHoy ? `${nombre} (hoy)` : nombre }),
              crear("span", {
                clase: "dia-horas",
                texto: d.laborable
                  ? `${textoMinutos(d.minutos)} de ${textoMinutos(d.meta)}`
                  : d.minutos
                    ? `${textoMinutos(d.minutos)} (no laborable)`
                    : "No laborable",
              }),
              d.laborable ? barra(d.minutos, d.meta) : null,
            ]
          );
        })
      ),
      seccion("Lo que hiciste", [
        crear("p", {
          texto: `Finalizaste ${semana.finalizadas} tarea(s), ${semana.a_tiempo} a tiempo.`,
        }),
        crear("p", {
          clase: "subtitulo",
          texto: semana.minutos_fuera_jornada
            ? `Trabajaste ${textoMinutos(semana.minutos_fuera_jornada)} fuera de la jornada.`
            : "No trabajaste fuera de la jornada.",
        }),
      ]),
      await seccionSolicitudes(semana.solicitudes)
    );
    contenido.replaceChildren(...partes);
  }

  // "Mis solicitudes" (8a-3): atrasos, ausencias y correcciones, con su estado y la respuesta;
  // arriba, lo que aún está en el celular por subir.
  function pillSolicitud(estado) {
    const e = ESTADOS_SOLICITUD[estado] || { texto: estado, tipo: "mute" };
    return pill(e.texto, e.tipo);
  }

  function respuestaDe(s) {
    return s.respuesta
      ? crear("p", {
          clase: "respuesta",
          texto: `Respuesta${s.decidido_por_nombre ? ` de ${s.decidido_por_nombre}` : ""}: ${s.respuesta}`,
        })
      : null;
  }

  async function anularAusencia(ausencia) {
    if (!window.confirm("¿Anular esta solicitud de ausencia?")) return;
    try {
      await pedir("POST", `/produccion/mis-ausencias/${ausencia.id}/anulacion`, {});
      await mostrarRuta();
    } catch (error) {
      window.alert(
        error && error.red
          ? "Sin conexión: anula la solicitud cuando vuelva la señal."
          : (error && error.mensaje) || "No se pudo anular."
      );
    }
  }

  async function seccionSolicitudes(solicitudes) {
    const datos = solicitudes || { atrasos: [], ausencias: [], correcciones: [] };
    const porSubir = (await cola.pendientes(usuarioId)).filter((r) =>
      ["atraso", "ausencia", "correccion"].includes(r.tipo)
    );
    const items = [];
    porSubir.forEach((r) => {
      let texto = QUE_ES[r.tipo];
      if (r.tipo === "ausencia") {
        texto = `🚫 ${TIPOS_AUSENCIA[r.datos.tipo]} · ${textoFechaHora(r.datos.desde)} → ${textoFechaHora(r.datos.hasta)}`;
      }
      if (r.tipo === "atraso")
        texto = `⏰ Atraso · nueva fecha ${textoFecha(r.datos.fecha_fin_propuesta)}`;
      if (r.tipo === "correccion") texto = "🕒 Corrección de tiempo";
      items.push(
        crear("li", { clase: "solicitud", "data-solicitud": `cola-${r.tipo}` }, [
          crear("b", { texto }),
          pill("Por subir", "warn"),
        ])
      );
    });
    datos.ausencias.forEach((a) => {
      items.push(
        crear("li", { clase: "solicitud", "data-solicitud": `ausencia-${a.id}` }, [
          crear("b", { texto: `🚫 ${TIPOS_AUSENCIA[a.tipo] || a.tipo}` }),
          crear("p", {
            clase: "subtitulo",
            texto: `${textoFechaHora(a.desde)} → ${textoFechaHora(a.hasta)}${
              a.origen === "registro" ? " · registrada por tu supervisor" : ""
            }`,
          }),
          pillSolicitud(a.estado),
          respuestaDe(a),
          a.estado === "solicitada"
            ? crear("div", { clase: "acciones-fila" }, [
                botonAccion("Anular", "anular-ausencia", () => anularAusencia(a), true),
              ])
            : null,
        ])
      );
    });
    datos.atrasos.forEach((a) => {
      items.push(
        crear("li", { clase: "solicitud", "data-solicitud": `atraso-${a.id}` }, [
          crear("a", {
            href: `#/produccion/tarea/${a.actividad_id}`,
            texto: `⏰ ${a.actividad_descripcion || "Tarea"} (${a.codigo_pry || ""})`,
          }),
          crear("p", {
            clase: "subtitulo",
            texto: `${CAUSAS_RETRASO[a.causa] || a.causa} · pediste hasta el ${textoFecha(a.fecha_fin_propuesta)}`,
          }),
          pillSolicitud(a.estado),
          respuestaDe(a),
        ])
      );
    });
    datos.correcciones.forEach((c) => {
      items.push(
        crear("li", { clase: "solicitud", "data-solicitud": `correccion-${c.id}` }, [
          crear("a", {
            href: `#/produccion/tarea/${c.actividad_id}`,
            texto: `🕒 ${c.actividad_descripcion || "Tarea"}`,
          }),
          crear("p", {
            clase: "subtitulo",
            texto: `${textoFechaHora(c.inicio_propuesto)} → ${textoFechaHora(c.fin_propuesto)}`,
          }),
          pillSolicitud(c.estado),
          respuestaDe(c),
        ])
      );
    });
    const seccionLista = crear("section", {
      clase: "seccion-tarea",
      "data-destino": "mis-solicitudes",
    });
    seccionLista.append(
      crear("h3", { texto: "Mis solicitudes" }),
      items.length
        ? crear("ul", { clase: "lista-solicitudes" }, items)
        : crear("p", { clase: "subtitulo", texto: "No tienes solicitudes." })
    );
    return seccionLista;
  }

  // --- Vista: detalle ---
  function botonAccion(texto, accion, onclick, secundario) {
    return crear("button", {
      type: "button",
      clase: `boton boton-accion${secundario ? " boton-secundario" : ""}`,
      "data-accion": accion,
      texto,
      onclick,
    });
  }

  function selectorArchivo({ camara, alElegir }) {
    const entrada = crear("input", {
      type: "file",
      accept: camara ? "image/*" : "image/*,application/pdf",
      capture: camara ? "environment" : null,
      multiple: camara ? null : true,
      hidden: true,
    });
    entrada.addEventListener("change", async () => {
      const elegidos = [...entrada.files];
      entrada.value = "";
      if (elegidos.length) await alElegir(elegidos);
    });
    return entrada;
  }

  async function registrosDeFotos(actividadId, archivos, novedadIdCliente) {
    const registros = [];
    for (const archivo of archivos) {
      const listo = await fotos.prepararArchivo(archivo);
      registros.push({
        tipo: "foto",
        actividadId,
        novedadIdCliente: novedadIdCliente || null,
        blob: listo.blob,
        nombre: listo.nombre,
      });
    }
    return registros;
  }

  function miniatura(actividadId, archivo) {
    const figura = crear("figure", { clase: "miniatura" });
    const pie = crear("figcaption", { texto: archivo.nombre_archivo || "Archivo" });
    if (/^image\//.test(archivo.mime_type || "")) {
      const img = crear("img", { alt: archivo.nombre_archivo || "Foto", loading: "lazy" });
      figura.append(img);
      archivoBlob(actividadId, archivo.id)
        .then((blob) => (img.src = URL.createObjectURL(blob)))
        .catch(() => img.replaceWith(crear("span", { clase: "subtitulo", texto: "Sin conexión" })));
    }
    figura.append(pie);
    figura.addEventListener("click", async () => {
      try {
        const blob = await archivoBlob(actividadId, archivo.id);
        window.open(URL.createObjectURL(blob), "_blank");
      } catch {
        window.alert("Este archivo no está guardado en el celular y no hay conexión.");
      }
    });
    return figura;
  }

  function miniaturaPorSubir(registro) {
    const img = crear("img", { alt: "Foto por subir", src: URL.createObjectURL(registro.blob) });
    return crear("figure", { clase: "miniatura por-subir" }, [
      img,
      crear("figcaption", { texto: "Por subir" }),
    ]);
  }

  function abrirDialogoNovedad(tarea) {
    const tipo = crear(
      "select",
      { id: "novedad-tipo", required: true },
      [crear("option", { value: "", texto: "— Elige —" })].concat(
        Object.entries(TIPOS_NOVEDAD).map(([valor, texto]) =>
          crear("option", { value: valor, texto })
        )
      )
    );
    const descripcion = crear("textarea", {
      id: "novedad-descripcion",
      rows: "4",
      maxlength: "1000",
    });
    const detiene = crear("input", { type: "checkbox", id: "novedad-detiene" });
    let elegidas = [];
    const resumenFotos = crear("p", { clase: "subtitulo", texto: "Sin fotos" });
    const agregarFotos = (archivos) => {
      elegidas = elegidas.concat(archivos);
      resumenFotos.textContent = `${elegidas.length} foto(s)`;
    };
    const camara = selectorArchivo({ camara: true, alElegir: agregarFotos });
    const galeria = selectorArchivo({ camara: false, alElegir: agregarFotos });
    const error = crear("p", { clase: "alerta error oculto", role: "alert" });
    const dialogo = crear("dialog", {
      clase: "dialogo-operario",
      "aria-label": "Reportar novedad",
    });
    dialogo.append(
      crear("h3", { texto: "⚠ Reportar novedad" }),
      crear("label", { for: "novedad-tipo", texto: "Qué pasó" }),
      tipo,
      crear("label", { for: "novedad-descripcion", texto: "Descripción" }),
      descripcion,
      crear("label", { clase: "casilla" }, [
        detiene,
        document.createTextNode(" La tarea quedó detenida"),
      ]),
      crear("div", { clase: "acciones-fila" }, [
        botonAccion("📷 Tomar foto", "novedad-foto", () => camara.click(), true),
        botonAccion("🖼 Elegir archivo", "novedad-archivo", () => galeria.click(), true),
      ]),
      camara,
      galeria,
      resumenFotos,
      error,
      crear("div", { clase: "acciones-fila" }, [
        botonAccion("Guardar novedad", "guardar-novedad", async () => {
          if (!tipo.value || !descripcion.value.trim()) {
            error.textContent = "Elige qué pasó y escribe la descripción.";
            error.classList.remove("oculto");
            return;
          }
          const idNovedad = cola.nuevoId();
          const registros = [
            {
              tipo: "novedad",
              actividadId: tarea.id,
              id_cliente: idNovedad,
              datos: {
                tipo: tipo.value,
                descripcion: descripcion.value.trim(),
                detiene: detiene.checked,
              },
            },
            ...(await registrosDeFotos(tarea.id, elegidas, idNovedad)),
          ];
          dialogo.close();
          dialogo.remove();
          await registrarYSubir(registros);
        }),
        botonAccion(
          "Cancelar",
          "cancelar-novedad",
          () => {
            dialogo.close();
            dialogo.remove();
          },
          true
        ),
      ])
    );
    document.body.append(dialogo);
    dialogo.showModal();
  }

  function abrirDialogoFinalizar(tarea) {
    const vencida = tarea.fecha_fin && tarea.fecha_fin < diaColombia();
    const causa = crear(
      "select",
      { id: "finalizar-causa" },
      [crear("option", { value: "", texto: "— Elige —" })].concat(
        Object.entries(CAUSAS_RETRASO).map(([valor, texto]) =>
          crear("option", { value: valor, texto })
        )
      )
    );
    const detalle = crear("input", { type: "text", id: "finalizar-detalle", maxlength: "500" });
    const error = crear("p", { clase: "alerta error oculto", role: "alert" });
    const dialogo = crear("dialog", { clase: "dialogo-operario", "aria-label": "Finalizar tarea" });
    const campos = vencida
      ? [
          crear("p", {
            texto: `La tarea se finaliza después de su fecha de fin (${textoFecha(tarea.fecha_fin)}). Indica la causa del retraso.`,
          }),
          crear("label", { for: "finalizar-causa", texto: "Causa del retraso" }),
          causa,
          crear("label", { for: "finalizar-detalle", texto: "Detalle (si es «Otra»)" }),
          detalle,
        ]
      : [crear("p", { texto: "¿Terminaste esta tarea?" })];
    dialogo.append(
      crear("h3", { texto: "✓ Finalizar tarea" }),
      ...campos,
      error,
      crear("div", { clase: "acciones-fila" }, [
        botonAccion("Finalizar", "confirmar-finalizar", async () => {
          const datos = {};
          if (vencida) {
            if (!causa.value || (causa.value === "otra" && !detalle.value.trim())) {
              error.textContent = causa.value
                ? "Escribe el detalle de la causa."
                : "Elige la causa del retraso.";
              error.classList.remove("oculto");
              return;
            }
            datos.causa_retraso = causa.value;
            if (detalle.value.trim()) datos.causa_retraso_detalle = detalle.value.trim();
          }
          dialogo.close();
          dialogo.remove();
          await registrarYSubir([{ tipo: "finalizar", actividadId: tarea.id, datos }]);
        }),
        botonAccion(
          "Cancelar",
          "cancelar-finalizar",
          () => {
            dialogo.close();
            dialogo.remove();
          },
          true
        ),
      ])
    );
    document.body.append(dialogo);
    dialogo.showModal();
  }

  // --- Fase 8a-3: diálogos de atraso, no disponible y corrección de tiempo ---
  function cerrarDialogo(dialogo) {
    dialogo.close();
    dialogo.remove();
  }

  // Botones grandes para elegir una opción: uno queda marcado (aria-pressed).
  function grupoOpciones(nombre, opciones, { inicial = "", alCambiar } = {}) {
    let valor = inicial;
    const grupo = crear("div", {
      clase: "grupo-opciones",
      role: "group",
      "aria-label": nombre,
      "data-grupo": nombre,
    });
    const botones = Object.entries(opciones).map(([clave, texto]) =>
      crear("button", {
        type: "button",
        clase: "boton opcion",
        "data-valor": clave,
        "aria-pressed": clave === valor ? "true" : "false",
        texto,
        onclick: () => {
          valor = clave;
          botones.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.valor === valor)));
          if (alCambiar) alCambiar(valor);
        },
      })
    );
    grupo.append(...botones);
    return { grupo, valor: () => valor };
  }

  // Texto con contador de caracteres y la pista de dictado.
  function campoJustificacion(id, minimo, etiqueta) {
    const area = crear("textarea", { id, rows: "4", maxlength: "1000" });
    const cuenta = crear("p", { clase: "subtitulo contador", "aria-live": "polite" });
    const actualizar = () => {
      const n = area.value.trim().length;
      cuenta.textContent = n >= minimo ? `${n} caracteres` : `${n} de ${minimo} caracteres mínimos`;
    };
    area.addEventListener("input", actualizar);
    actualizar();
    return {
      nodos: [
        crear("label", { for: id, texto: etiqueta }),
        crear("p", {
          clase: "subtitulo",
          texto: "🎤 Puedes dictarla con el micrófono del teclado.",
        }),
        area,
        cuenta,
      ],
      valor: () => area.value.trim(),
    };
  }

  function mostrarError(error, texto) {
    error.textContent = texto;
    error.classList.remove("oculto");
  }

  function abrirDialogoAtraso(tarea) {
    const hoy = diaColombia();
    const despuesDelFin = tarea.fecha_fin ? sumarDiasClave(tarea.fecha_fin, 1) : hoy;
    const minimo = despuesDelFin > hoy ? despuesDelFin : hoy;
    const causa = grupoOpciones("Causa del atraso", CAUSAS_RETRASO);
    const fecha = crear("input", { type: "date", id: "atraso-fecha", min: minimo, value: minimo });
    const justificacion = campoJustificacion(
      "atraso-justificacion",
      MIN_JUSTIFICACION_ATRASO,
      "Por qué vas atrasado"
    );
    const error = crear("p", { clase: "alerta error oculto", role: "alert" });
    const dialogo = crear("dialog", { clase: "dialogo-operario", "aria-label": "Reportar atraso" });
    dialogo.append(
      crear("h3", { texto: "⏰ Reportar atraso" }),
      crear("p", {
        clase: "subtitulo",
        texto: tarea.fecha_fin
          ? `Fecha de fin actual: ${textoFecha(tarea.fecha_fin)}.`
          : "La tarea no tiene fecha de fin.",
      }),
      crear("p", { clase: "etiqueta", texto: "Causa" }),
      causa.grupo,
      crear("label", { for: "atraso-fecha", texto: "¿Para cuándo la terminas?" }),
      fecha,
      ...justificacion.nodos,
      error,
      crear("div", { clase: "acciones-fila" }, [
        botonAccion("Enviar", "enviar-atraso", async () => {
          if (!causa.valor()) return mostrarError(error, "Elige la causa del atraso.");
          if (!fecha.value || fecha.value < minimo) {
            return mostrarError(error, `Elige una fecha desde el ${textoFecha(minimo)}.`);
          }
          if (justificacion.valor().length < MIN_JUSTIFICACION_ATRASO) {
            return mostrarError(
              error,
              `Explica el atraso (al menos ${MIN_JUSTIFICACION_ATRASO} caracteres).`
            );
          }
          cerrarDialogo(dialogo);
          await registrarYSubir([
            {
              tipo: "atraso",
              actividadId: tarea.id,
              datos: {
                causa: causa.valor(),
                fecha_fin_propuesta: fecha.value,
                justificacion: justificacion.valor(),
              },
            },
          ]);
          return undefined;
        }),
        botonAccion("Cancelar", "cancelar-atraso", () => cerrarDialogo(dialogo), true),
      ])
    );
    document.body.append(dialogo);
    dialogo.showModal();
  }

  // 🚫 No disponible: Hoy, Mañana u otro rango; las horas por defecto son las de la jornada.
  function abrirDialogoNoDisponible() {
    const hoy = diaColombia();
    const manana = sumarDiasClave(hoy, 1);
    const desde = crear("input", {
      type: "datetime-local",
      id: "ausencia-desde",
      value: `${manana}T07:30`,
    });
    const hasta = crear("input", {
      type: "datetime-local",
      id: "ausencia-hasta",
      value: `${manana}T17:30`,
    });
    const rango = crear("div", { clase: "rango-ausencia oculto", "data-destino": "otro-rango" }, [
      crear("label", { for: "ausencia-desde", texto: "Desde" }),
      desde,
      crear("label", { for: "ausencia-hasta", texto: "Hasta" }),
      hasta,
    ]);
    const cuando = grupoOpciones(
      "Cuándo",
      { hoy: "Hoy", manana: "Mañana", otro: "Otro rango" },
      { alCambiar: (v) => rango.classList.toggle("oculto", v !== "otro") }
    );
    const tipo = grupoOpciones("Tipo de ausencia", TIPOS_AUSENCIA);
    const justificacion = campoJustificacion(
      "ausencia-justificacion",
      MIN_JUSTIFICACION,
      "Justificación"
    );
    let soportes = [];
    const resumen = crear("p", { clase: "subtitulo", texto: "Sin soporte (opcional)" });
    const agregar = (archivos) => {
      soportes = soportes.concat(archivos);
      resumen.textContent = `${soportes.length} archivo(s) de soporte`;
    };
    const camara = selectorArchivo({ camara: true, alElegir: agregar });
    const galeria = selectorArchivo({ camara: false, alElegir: agregar });
    const error = crear("p", { clase: "alerta error oculto", role: "alert" });
    const dialogo = crear("dialog", { clase: "dialogo-operario", "aria-label": "No disponible" });
    dialogo.append(
      crear("h3", { texto: "🚫 No disponible" }),
      crear("p", { clase: "etiqueta", texto: "Cuándo" }),
      cuando.grupo,
      rango,
      crear("p", { clase: "etiqueta", texto: "Tipo" }),
      tipo.grupo,
      ...justificacion.nodos,
      crear("p", { clase: "alerta aviso", texto: AVISO_DIAGNOSTICO }),
      crear("div", { clase: "acciones-fila" }, [
        botonAccion("📷 Foto del soporte", "soporte-foto", () => camara.click(), true),
        botonAccion("🖼 Elegir archivo", "soporte-archivo", () => galeria.click(), true),
      ]),
      camara,
      galeria,
      resumen,
      error,
      crear("div", { clase: "acciones-fila" }, [
        botonAccion("Enviar", "enviar-ausencia", async () => {
          const cual = cuando.valor();
          if (!cual) return mostrarError(error, "Elige cuándo no estarás.");
          let inicio;
          let fin;
          if (cual === "otro") {
            inicio = desde.value;
            fin = hasta.value;
          } else {
            const dia = cual === "hoy" ? hoy : manana;
            inicio = `${dia}T07:30`;
            fin = `${dia}T17:30`;
          }
          if (!inicio || !fin || fin <= inicio) {
            return mostrarError(error, "La hora de fin debe ser posterior a la de inicio.");
          }
          if (!tipo.valor()) return mostrarError(error, "Elige el tipo de ausencia.");
          if (justificacion.valor().length < MIN_JUSTIFICACION) {
            return mostrarError(
              error,
              `Escribe la justificación (al menos ${MIN_JUSTIFICACION} caracteres).`
            );
          }
          const idAusencia = cola.nuevoId();
          const registros = [
            {
              tipo: "ausencia",
              actividadId: null,
              id_cliente: idAusencia,
              datos: {
                tipo: tipo.valor(),
                desde: isoColombia(inicio),
                hasta: isoColombia(fin),
                justificacion: justificacion.valor(),
              },
            },
          ];
          for (const archivo of soportes) {
            const listo = await fotos.prepararArchivo(archivo);
            registros.push({
              tipo: "soporte",
              actividadId: null,
              ausenciaIdCliente: idAusencia,
              blob: listo.blob,
              nombre: listo.nombre,
            });
          }
          cerrarDialogo(dialogo);
          await registrarYSubir(registros);
          return undefined;
        }),
        botonAccion("Cancelar", "cancelar-ausencia", () => cerrarDialogo(dialogo), true),
      ])
    );
    document.body.append(dialogo);
    dialogo.showModal();
  }

  // Corregir mi tiempo: nuevo inicio y nuevo fin de un periodo, con justificación.
  function abrirDialogoCorreccion(tarea, periodo) {
    const inicio = crear("input", {
      type: "datetime-local",
      id: "correccion-inicio",
      value: localColombia(periodo.inicio),
    });
    const fin = crear("input", {
      type: "datetime-local",
      id: "correccion-fin",
      value: localColombia(periodo.fin || new Date()),
    });
    const justificacion = campoJustificacion(
      "correccion-justificacion",
      MIN_JUSTIFICACION,
      "Por qué hay que corregirlo"
    );
    const error = crear("p", { clase: "alerta error oculto", role: "alert" });
    const dialogo = crear("dialog", { clase: "dialogo-operario", "aria-label": "Corregir tiempo" });
    dialogo.append(
      crear("h3", { texto: "🕒 Corregir mi tiempo" }),
      crear("p", {
        clase: "subtitulo",
        texto: `Registrado: ${textoFechaHora(periodo.inicio)} → ${
          periodo.fin ? textoFechaHora(periodo.fin) : "sigue abierto"
        }`,
      }),
      crear("label", { for: "correccion-inicio", texto: "Inicio correcto" }),
      inicio,
      crear("label", { for: "correccion-fin", texto: "Fin correcto" }),
      fin,
      ...justificacion.nodos,
      error,
      crear("div", { clase: "acciones-fila" }, [
        botonAccion("Enviar", "enviar-correccion", async () => {
          if (!inicio.value || !fin.value || fin.value <= inicio.value) {
            return mostrarError(error, "El fin debe ser posterior al inicio.");
          }
          if (justificacion.valor().length < MIN_JUSTIFICACION) {
            return mostrarError(
              error,
              `Explica la corrección (al menos ${MIN_JUSTIFICACION} caracteres).`
            );
          }
          cerrarDialogo(dialogo);
          await registrarYSubir([
            {
              tipo: "correccion",
              actividadId: tarea.id,
              periodoId: periodo.id,
              datos: {
                inicio: isoColombia(inicio.value),
                fin: isoColombia(fin.value),
                justificacion: justificacion.valor(),
              },
            },
          ]);
          return undefined;
        }),
        botonAccion("Cancelar", "cancelar-correccion", () => cerrarDialogo(dialogo), true),
      ])
    );
    document.body.append(dialogo);
    dialogo.showModal();
  }

  function seccion(titulo, hijos) {
    return crear("section", { clase: "seccion-tarea" }, [crear("h3", { texto: titulo }), ...hijos]);
  }

  async function vistaTarea(id) {
    let datos;
    try {
      datos = await cargarTarea(id);
    } catch (error) {
      contenido.replaceChildren(
        crear("a", { href: "#/produccion/mis-tareas", clase: "volver", texto: "← Mis tareas" }),
        aviso(
          "error",
          error && error.status === 404
            ? "Esta tarea ya no está asignada a ti."
            : "No hay conexión y esta tarea no está guardada en el celular."
        )
      );
      return;
    }
    const pendientes = await cola.pendientes(usuarioId);
    const tarea = conPendientes(datos.tarea, pendientes);
    const estado = ESTADOS[tarea.estado_operario] || ESTADOS.pendiente;
    const cerrada = ["finalizada", "por_aprobar"].includes(tarea.estado_operario);
    // Suspendida (8a-3): sin botones de trabajo hasta la fecha en que se retoma.
    const suspendida = tarea.estado_operario === "suspendida";
    const suspension = tarea.suspension || {
      hasta: tarea.suspendida_hasta,
      motivo: tarea.suspension_motivo,
    };
    const atrasos = tarea.atrasos || [];
    const atrasoPorSubir = tarea.pendientes.some((r) => r.tipo === "atraso");
    const atrasoPorDecidir = atrasoPorSubir || atrasos.some((a) => a.estado === "reportado");

    const subirFotos = async (archivos) =>
      registrarYSubir(await registrosDeFotos(tarea.id, archivos));
    const camara = selectorArchivo({ camara: true, alElegir: subirFotos });
    const galeria = selectorArchivo({ camara: false, alElegir: subirFotos });

    // Barra fija abajo, al alcance del pulgar: Iniciar o Pausar en grande; Foto, Novedad,
    // Finalizar y "Más" (elegir un archivo) en el resto.
    const principal = [];
    const acciones = [];
    if (!cerrada && !suspendida && tarea.estado_operario !== "en_curso") {
      principal.push(
        botonAccion("▶ Iniciar", "iniciar", () =>
          registrarYSubir([{ tipo: "iniciar", actividadId: tarea.id }])
        )
      );
    }
    if (tarea.estado_operario === "en_curso") {
      principal.push(
        botonAccion("⏸ Pausar", "pausar", () =>
          registrarYSubir([{ tipo: "pausar", actividadId: tarea.id }])
        )
      );
    }
    if (tarea.estado_operario !== "finalizada" && !suspendida) {
      acciones.push(botonAccion("📷 Foto", "tomar-foto", () => camara.click(), true));
    }
    if (!cerrada && !suspendida) {
      acciones.push(
        botonAccion("⚠ Novedad", "novedad", () => abrirDialogoNovedad(tarea), true),
        botonAccion("✓ Finalizar", "finalizar", () => {
          const evidencias = (tarea.fotos || []).length + tarea.fotos_por_subir;
          if (!evidencias) {
            window.alert("Para finalizar la tarea sube al menos una foto o evidencia.");
            return;
          }
          abrirDialogoFinalizar(tarea);
        })
      );
    }
    if (tarea.estado_operario !== "finalizada" && !suspendida) {
      acciones.push(
        crear("details", { clase: "mas-acciones" }, [
          crear("summary", { clase: "boton boton-accion boton-secundario", texto: "Más" }),
          crear("div", { clase: "mas-acciones-menu" }, [
            botonAccion("🖼 Elegir archivo", "elegir-archivo", () => galeria.click(), true),
            !cerrada && !atrasoPorDecidir
              ? botonAccion(
                  "⏰ Reportar atraso",
                  "reportar-atraso",
                  () => abrirDialogoAtraso(tarea),
                  true
                )
              : null,
          ]),
        ])
      );
    }

    const datosTarea = [
      `${tarea.codigo_pry} · ${tarea.nombre_proyecto}`,
      `Etapa: ${FASES[tarea.fase] || tarea.fase}`,
      tarea.equipo_serial
        ? `Equipo: ${tarea.equipo_serial}${tarea.equipo_modelo ? ` (${tarea.equipo_modelo})` : ""}`
        : null,
      tarea.fecha_inicio || tarea.fecha_fin
        ? `Fechas: ${textoFecha(tarea.fecha_inicio) || "—"} → ${textoFecha(tarea.fecha_fin) || "—"}`
        : null,
      `Trabajado: ${textoMinutos(tarea.minutos_trabajados)}${
        tarea.tiempo_estimado_min ? ` de ${textoMinutos(tarea.tiempo_estimado_min)} estimados` : ""
      }`,
    ].filter(Boolean);

    const marcas = [pill(estado.texto, estado.tipo)];
    if (tarea.vencida && tarea.estado_operario !== "finalizada")
      marcas.push(pill("Vencida", "crit"));
    if (tarea.es_critica) marcas.push(pill("Crítica", "info"));
    if (atrasoPorDecidir) marcas.push(pill("Atraso por decidir", "warn"));

    const fotosServidor = (tarea.fotos || []).map((a) => miniatura(tarea.id, a));
    const fotosCola = tarea.pendientes
      .filter((r) => r.tipo === "foto" && !r.novedadIdCliente)
      .map(miniaturaPorSubir);
    const novedadesCola = tarea.pendientes
      .filter((r) => r.tipo === "novedad")
      .map((r) =>
        crear("li", { clase: "novedad" }, [
          crear("b", { texto: TIPOS_NOVEDAD[r.datos.tipo] }),
          crear("p", { texto: r.datos.descripcion }),
          pill("Por subir", "warn"),
        ])
      );
    const novedades = (tarea.novedades || []).map((n) =>
      crear("li", { clase: "novedad", "data-novedad": n.id }, [
        crear("b", { texto: `${TIPOS_NOVEDAD[n.tipo]}${n.detiene ? " · detuvo la tarea" : ""}` }),
        crear("p", { texto: n.descripcion }),
        crear("p", { clase: "subtitulo", texto: textoFechaHora(n.registrada_en) }),
        n.respuesta
          ? crear("p", {
              clase: "respuesta",
              texto: `Respuesta de ${n.atendida_por_nombre}: ${n.respuesta}`,
            })
          : pill("Sin respuesta", "mute"),
        n.fotos && n.fotos.length
          ? crear(
              "div",
              { clase: "miniaturas" },
              n.fotos.map((a) => miniatura(tarea.id, a))
            )
          : null,
      ])
    );

    const partes = [
      crear("a", { href: "#/produccion/mis-tareas", clase: "volver", texto: "← Mis tareas" }),
      crear("div", { clase: "tarjeta-tarea-marcas" }, marcas),
      crear("h2", { texto: tarea.descripcion }),
      ...datosTarea.map((t) => crear("p", { clase: "tarjeta-tarea-dato", texto: t })),
    ];
    if (datos.guardadoEn) {
      partes.push(
        aviso(
          "aviso",
          `Sin conexión: mostrando lo guardado el ${textoFechaHora(datos.guardadoEn)}.`
        )
      );
    }
    if (suspendida) {
      const caja = aviso(
        "aviso",
        `Suspendida hasta el ${textoFecha(suspension.hasta) || "—"}${
          suspension.motivo ? `: ${suspension.motivo}` : "."
        }`
      );
      caja.dataset.destino = "suspension";
      partes.push(caja);
    }
    if (principal.length || acciones.length) {
      partes.push(
        crear("div", { clase: "barra-acciones-tarea", "data-destino": "acciones-tarea" }, [
          crear("div", { clase: "acciones-principal" }, principal),
          crear("div", { clase: "acciones-tarea" }, acciones),
        ])
      );
    }
    partes.push(camara, galeria);
    partes.push(
      seccion("Instrucciones", [
        crear("p", {
          clase: "instrucciones",
          texto:
            tarea.instrucciones ||
            "Sin instrucciones escritas. Pregunta a Producción si tienes dudas.",
        }),
        (tarea.archivos_referencia || []).length
          ? crear(
              "div",
              { clase: "miniaturas" },
              tarea.archivos_referencia.map((a) => miniatura(tarea.id, a))
            )
          : null,
      ]),
      seccion(`Mis fotos (${fotosServidor.length + fotosCola.length})`, [
        fotosServidor.length || fotosCola.length
          ? crear("div", { clase: "miniaturas" }, [...fotosServidor, ...fotosCola])
          : crear("p", { clase: "subtitulo", texto: "Aún no hay fotos." }),
      ]),
      seccion("Novedades", [
        novedades.length || novedadesCola.length
          ? crear("ul", { clase: "lista-novedades" }, [...novedadesCola, ...novedades])
          : crear("p", { clase: "subtitulo", texto: "Sin novedades." }),
      ])
    );
    const listaAtrasos = [
      ...tarea.pendientes
        .filter((r) => r.tipo === "atraso")
        .map((r) =>
          crear("li", { clase: "solicitud" }, [
            crear("b", {
              texto: `${CAUSAS_RETRASO[r.datos.causa]} · hasta el ${textoFecha(r.datos.fecha_fin_propuesta)}`,
            }),
            crear("p", { texto: r.datos.justificacion }),
            pill("Por subir", "warn"),
          ])
        ),
      ...atrasos.map((a) =>
        crear("li", { clase: "solicitud", "data-atraso": a.id }, [
          crear("b", {
            texto: `${CAUSAS_RETRASO[a.causa] || a.causa} · hasta el ${textoFecha(a.fecha_fin_propuesta)}`,
          }),
          crear("p", { texto: a.justificacion }),
          pillSolicitud(a.estado),
          respuestaDe(a),
        ])
      ),
    ];
    if (listaAtrasos.length) {
      partes.push(seccion("Atrasos", [crear("ul", { clase: "lista-solicitudes" }, listaAtrasos)]));
    }
    const periodos = tarea.periodos || [];
    if (periodos.length) {
      const correccionesCola = tarea.pendientes.filter((r) => r.tipo === "correccion");
      partes.push(
        seccion("Mi tiempo", [
          crear(
            "ul",
            { clase: "lista-periodos" },
            periodos
              .slice()
              .reverse()
              .map((p) => {
                const enCola = correccionesCola.some((r) => r.periodoId === p.id);
                const pedida = p.correccion && p.correccion.estado === "solicitada";
                return crear("li", { clase: "periodo", "data-periodo": p.id }, [
                  crear("span", {
                    texto: `${textoFechaHora(p.inicio)} → ${p.fin ? textoFechaHora(p.fin) : "sigue abierto"}`,
                  }),
                  enCola ? pill("Corrección por subir", "warn") : null,
                  p.correccion ? pillSolicitud(p.correccion.estado) : null,
                  p.correccion ? respuestaDe(p.correccion) : null,
                  !enCola && !pedida
                    ? botonAccion(
                        "Corregir",
                        "corregir-periodo",
                        () => abrirDialogoCorreccion(tarea, p),
                        true
                      )
                    : null,
                ]);
              })
          ),
        ])
      );
    }
    contenido.replaceChildren(...partes);
  }

  // --- Avisos (campana) ---
  async function pintarAvisos() {
    const boton = document.getElementById("btn-avisos");
    const panel = document.getElementById("panel-avisos");
    try {
      const datos = await pedir("GET", "/notificaciones");
      const contador = document.getElementById("avisos-contador");
      contador.hidden = !datos.no_leidas;
      contador.textContent = String(datos.no_leidas || "");
      panel.replaceChildren(
        ...(datos.notificaciones.length
          ? datos.notificaciones.map((n) =>
              crear(
                "a",
                {
                  clase: `notificacion-item${n.leida_en ? "" : " no-leida"}`,
                  href: n.enlace || "#/produccion/mis-tareas",
                  onclick: async () => {
                    panel.classList.add("oculto");
                    boton.setAttribute("aria-expanded", "false");
                    if (!n.leida_en)
                      await pedir("PATCH", `/notificaciones/${n.id}/leida`).catch(() => {});
                    pintarAvisos();
                  },
                },
                [
                  crear("span", { clase: "notificacion-mensaje", texto: n.mensaje }),
                  crear("span", {
                    clase: "notificacion-fecha",
                    texto: textoFechaHora(n.created_at),
                  }),
                ]
              )
            )
          : [crear("p", { clase: "notificacion-vacio", texto: "No tienes avisos." })])
      );
    } catch {
      // sin señal: la campana se actualiza al volver la conexión
    }
  }

  document.getElementById("btn-avisos").addEventListener("click", () => {
    const panel = document.getElementById("panel-avisos");
    const abrir = panel.classList.contains("oculto");
    panel.classList.toggle("oculto", !abrir);
    document.getElementById("btn-avisos").setAttribute("aria-expanded", String(abrir));
    if (abrir) pintarAvisos();
  });

  document.getElementById("btn-salir").addEventListener("click", async () => {
    const pendientes = await cola.pendientes(usuarioId);
    if (
      pendientes.length &&
      !window.confirm(
        `Tienes ${pendientes.length} registro(s) por subir. Se subirán cuando vuelvas a entrar. ¿Salir?`
      )
    ) {
      return;
    }
    sessionStorage.removeItem("erp_token");
    sessionStorage.removeItem("erp_usuario");
    localStorage.removeItem("erp_token_operario");
    window.location.replace("/login");
  });

  // --- Barra de navegación de abajo: Hoy, Todas y Mi semana (8a-2) ---
  const navegacion = document.getElementById("nav-operario");

  function pintarNavegacion(vista) {
    if (!navegacion) return;
    navegacion.hidden = vista === "tarea";
    document.body.classList.toggle("con-barra-tarea", vista === "tarea");
    const activa = vista === "semana" ? "semana" : periodo;
    navegacion.querySelectorAll("button[data-vista]").forEach((b) => {
      const actual = b.dataset.vista === activa;
      b.setAttribute("aria-current", actual ? "page" : "false");
      b.classList.toggle("activa", actual);
    });
  }

  if (navegacion) {
    navegacion.addEventListener("click", (evento) => {
      const b = evento.target.closest("button[data-vista]");
      if (!b) return;
      if (b.dataset.vista === "semana") {
        window.location.hash = "#/produccion/mi-semana";
        return;
      }
      periodo = b.dataset.vista;
      localStorage.setItem("operario-periodo", periodo);
      if (window.location.hash === "#/produccion/mis-tareas") mostrarRuta();
      else window.location.hash = "#/produccion/mis-tareas";
    });
  }

  // --- Enrutador ---
  // Si se pide pintar mientras se pinta (otra ruta o datos nuevos), se vuelve a
  // pintar al terminar: la última petición es la que queda en pantalla.
  let pintando = null;
  let repintar = false;
  function mostrarRuta() {
    if (pintando) {
      repintar = true;
      return pintando;
    }
    const hash = window.location.hash || "#/produccion/mis-tareas";
    const tarea = hash.match(/^#\/produccion\/tarea\/(\d+)/);
    const semana = /^#\/produccion\/mi-semana/.test(hash);
    pintarNavegacion(tarea ? "tarea" : semana ? "semana" : "lista");
    let vista;
    if (tarea) vista = vistaTarea(Number(tarea[1]));
    else if (semana) vista = vistaSemana();
    else vista = vistaLista();
    pintando = vista.finally(() => {
      pintando = null;
      if (repintar) {
        repintar = false;
        return mostrarRuta();
      }
      return undefined;
    });
    return pintando;
  }

  window.addEventListener("hashchange", () => mostrarRuta());
  window.addEventListener("online", () => sincronizar());
  window.addEventListener("offline", () => pintarEstado());
  setInterval(() => sincronizar(), 60000);
  setInterval(() => pintarAvisos(), 60000);
  setInterval(() => revisarDifusiones(), 45000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") revisarDifusiones();
  });

  async function arrancar() {
    const nombre =
      localStorage.getItem("erp_usuario_operario") || sessionStorage.getItem("erp_usuario");
    if (nombre) document.getElementById("nombre-operario").textContent = nombre;
    // Con señal: confirma que es operario (si no, va al ERP) y guarda su nombre.
    try {
      const { usuario } = await pedir("GET", "/auth/perfil");
      if (!usuario.operario) {
        window.location.replace(`/inicio${window.location.hash}`);
        return;
      }
      localStorage.setItem("erp_usuario_operario", usuario.nombre || "");
      document.getElementById("nombre-operario").textContent = usuario.nombre || "";
    } catch {
      // sin señal o sesión vencida: sigue con lo guardado
    }
    await mostrarRuta();
    await sincronizar();
    pintarAvisos();
    revisarDifusiones();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }

  arrancar();
})();
