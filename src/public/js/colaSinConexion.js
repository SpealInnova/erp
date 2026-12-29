// Trabajo sin conexión del operario (Fase 8a). Guarda en el celular (IndexedDB):
//  - "cola": lo que el operario hizo y falta subir (iniciar, pausar, foto, novedad, finalizar),
//    en orden y de cada usuario; la foto va como archivo (Blob).
//  - "cache": la última lista de tareas y el detalle de cada una, para verlas sin señal, y el
//    id del servidor de cada novedad enviada (sus fotos lo necesitan).
// Cada registro lleva su id_cliente: si el servidor ya lo tiene, devuelve el mismo y no se
// duplica. Se envía en orden; si uno falla por algo que no es la señal, la cola se detiene
// ahí y el operario decide: Reintentar o Descartar.
(function () {
  const BASE = "erp-operario";
  const VERSION = 1;
  let conexionBD = null;

  function abrir() {
    if (conexionBD) return conexionBD;
    conexionBD = new Promise((resolver, rechazar) => {
      const pedido = indexedDB.open(BASE, VERSION);
      pedido.onupgradeneeded = () => {
        const bd = pedido.result;
        if (!bd.objectStoreNames.contains("cola")) {
          const cola = bd.createObjectStore("cola", { keyPath: "n", autoIncrement: true });
          cola.createIndex("usuario", "usuarioId");
        }
        if (!bd.objectStoreNames.contains("cache")) {
          bd.createObjectStore("cache", { keyPath: "clave" });
        }
      };
      pedido.onsuccess = () => resolver(pedido.result);
      pedido.onerror = () => rechazar(pedido.error);
    });
    return conexionBD;
  }

  async function operar(almacen, modo, accion) {
    const bd = await abrir();
    return new Promise((resolver, rechazar) => {
      const transaccion = bd.transaction(almacen, modo);
      const pedido = accion(transaccion.objectStore(almacen));
      transaccion.oncomplete = () => resolver(pedido ? pedido.result : undefined);
      transaccion.onerror = () => rechazar(transaccion.error);
      transaccion.onabort = () => rechazar(transaccion.error);
    });
  }

  // UUID v4. crypto.randomUUID solo existe con https (o localhost); en la red local por http
  // se arma con getRandomValues.
  function nuevoId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    const b = window.crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }

  // --- cola ---
  async function agregar(usuarioId, registro) {
    const completo = {
      ...registro,
      usuarioId,
      id_cliente: registro.id_cliente || nuevoId(),
      registrado_en: registro.registrado_en || new Date().toISOString(),
      error: null,
    };
    const n = await operar("cola", "readwrite", (s) => s.add(completo));
    return { ...completo, n };
  }

  async function pendientes(usuarioId) {
    const todos = await operar("cola", "readonly", (s) =>
      s.index("usuario").getAll(IDBKeyRange.only(usuarioId))
    );
    return (todos || []).sort((a, b) => a.n - b.n);
  }

  const quitar = (n) => operar("cola", "readwrite", (s) => s.delete(n));
  const guardarRegistro = (registro) => operar("cola", "readwrite", (s) => s.put(registro));

  // --- cache ---
  async function leer(clave) {
    const fila = await operar("cache", "readonly", (s) => s.get(clave));
    return fila ? fila.valor : null;
  }
  const guardar = (clave, valor) =>
    operar("cache", "readwrite", (s) => s.put({ clave, valor, guardado: Date.now() }));

  // enviar(registro): promesa que resuelve si el servidor lo aceptó, o rechaza con
  // { red: true } (sin señal), { sesion: true } (401) o { mensaje } (lo rechazó).
  // Devuelve { enviados, detenido: null | "red" | "sesion" | registro con error }.
  let enCurso = null;
  function procesar(usuarioId, enviar) {
    if (enCurso) return enCurso;
    enCurso = (async () => {
      let enviados = 0;
      try {
        for (const registro of await pendientes(usuarioId)) {
          try {
            await enviar(registro);
            await quitar(registro.n);
            enviados += 1;
          } catch (error) {
            if (error && error.red) return { enviados, detenido: "red" };
            if (error && error.sesion) return { enviados, detenido: "sesion" };
            const conError = { ...registro, error: (error && error.mensaje) || "No se pudo subir" };
            await guardarRegistro(conError);
            return { enviados, detenido: conError };
          }
        }
        return { enviados, detenido: null };
      } finally {
        enCurso = null;
      }
    })();
    return enCurso;
  }

  // Reintentar: le quita el error para que el próximo envío lo vuelva a intentar.
  async function reintentar(registro) {
    await guardarRegistro({ ...registro, error: null });
  }

  window.colaSinConexion = {
    nuevoId,
    agregar,
    pendientes,
    quitar,
    reintentar,
    procesar,
    leer,
    guardar,
  };
})();
