// Service worker de la página del operario (Fase 8a). Guarda la aplicación para que abra sin
// señal. Siempre intenta primero la red (así toma las versiones nuevas) y, si no hay, usa lo
// guardado. Solo guarda páginas, scripts, estilos e imágenes del ERP: nunca respuestas de la
// API (las tareas las guarda colaSinConexion.js, por usuario).
// Se sube la versión cuando cambian los archivos guardados, para renovar la copia sin señal.
const CACHE = "erp-operario-v5";
const PRECARGA = [
  "/operario",
  "/login",
  "/css/estilos.css",
  "/css/produccion.css",
  "/js/colaSinConexion.js",
  "/js/fotos.js",
  "/js/ventanaDifusion.js",
  "/js/produccionOperario.js",
  "/js/login.js",
  "/js/accesibilidad.js",
  "/manifest.webmanifest",
  "/img/icono-operario.svg",
];
const DESTINOS = ["document", "script", "style", "image", "font", "manifest"];

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECARGA))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((claves) => Promise.all(claves.filter((c) => c !== CACHE).map((c) => caches.delete(c))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (evento) => {
  const pedido = evento.request;
  const url = new URL(pedido.url);
  if (pedido.method !== "GET" || url.origin !== self.location.origin) return;
  if (!DESTINOS.includes(pedido.destination)) return;
  evento.respondWith(
    fetch(pedido)
      .then((respuesta) => {
        if (respuesta.ok) {
          const copia = respuesta.clone();
          caches.open(CACHE).then((cache) => cache.put(pedido, copia));
        }
        return respuesta;
      })
      .catch(() =>
        caches
          .match(pedido, { ignoreSearch: true })
          .then((guardada) => guardada || Response.error())
      )
  );
});
