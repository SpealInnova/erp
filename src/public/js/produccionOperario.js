// Vista del operario (Fase 8a), página /operario, primero el celular: sus tareas de producción,
// con Iniciar, Pausar, fotos, novedades y Finalizar; desde la 8a-2, la barra de abajo (Hoy,
// Todas y Mi semana), "Hoy llevas X de 8 h" y la barra de acciones fija en la tarea. Todo pasa por la cola sin conexión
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
  };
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
      throw {
        mensaje: (datos && datos.error) || `No se pudo (error ${respuesta.status})`,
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
    throw { mensaje: "Registro desconocido" };
  }

  // --- Estado de la sincronización ---
  const QUE_ES = {
    iniciar: "Iniciar",
    pausar: "Pausar",
    foto: "Foto",
    novedad: "Novedad",
    finalizar: "Finalizar",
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
      const cerrada = estado === "finalizada" || estado === "por_aprobar";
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
      ])
    );
    contenido.replaceChildren(...partes);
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

    const subirFotos = async (archivos) =>
      registrarYSubir(await registrosDeFotos(tarea.id, archivos));
    const camara = selectorArchivo({ camara: true, alElegir: subirFotos });
    const galeria = selectorArchivo({ camara: false, alElegir: subirFotos });

    // Barra fija abajo, al alcance del pulgar: Iniciar o Pausar en grande; Foto, Novedad,
    // Finalizar y "Más" (elegir un archivo) en el resto.
    const principal = [];
    const acciones = [];
    if (!cerrada && tarea.estado_operario !== "en_curso") {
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
    if (tarea.estado_operario !== "finalizada") {
      acciones.push(botonAccion("📷 Foto", "tomar-foto", () => camara.click(), true));
    }
    if (!cerrada) {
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
    if (tarea.estado_operario !== "finalizada") {
      acciones.push(
        crear("details", { clase: "mas-acciones" }, [
          crear("summary", { clase: "boton boton-accion boton-secundario", texto: "Más" }),
          crear("div", { clase: "mas-acciones-menu" }, [
            botonAccion("🖼 Elegir archivo", "elegir-archivo", () => galeria.click(), true),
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
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }

  arrancar();
})();
