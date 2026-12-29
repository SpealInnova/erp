// Fotos del operario (Fase 8a): antes de guardarlas o subirlas se reducen en el navegador a
// JPEG de máximo 1600 px por lado, para que suban rápido con poca señal. Un PDF o una imagen
// que no se puede leer se deja como está (el servidor aplica el límite de 10 MB).
(function () {
  const LADO_MAXIMO = 1600;
  const CALIDAD = 0.8;

  function cargarImagen(archivo) {
    return new Promise((resolver, rechazar) => {
      const url = URL.createObjectURL(archivo);
      const imagen = new Image();
      imagen.onload = () => {
        URL.revokeObjectURL(url);
        resolver(imagen);
      };
      imagen.onerror = () => {
        URL.revokeObjectURL(url);
        rechazar(new Error("imagen"));
      };
      imagen.src = url;
    });
  }

  function nombreJpg(nombre) {
    const base = String(nombre || "foto").replace(/\.[^.]+$/, "") || "foto";
    return `${base}.jpg`;
  }

  // Devuelve { blob, nombre, tipo }.
  async function prepararArchivo(archivo) {
    const original = { blob: archivo, nombre: archivo.name || "archivo", tipo: archivo.type };
    if (!/^image\/(jpeg|png|webp)$/.test(archivo.type)) return original;
    try {
      const imagen = await cargarImagen(archivo);
      const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
      const lienzo = document.createElement("canvas");
      lienzo.width = Math.round(imagen.width * escala);
      lienzo.height = Math.round(imagen.height * escala);
      lienzo.getContext("2d").drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
      const blob = await new Promise((r) => lienzo.toBlob(r, "image/jpeg", CALIDAD));
      if (!blob || blob.size >= archivo.size) return original;
      return { blob, nombre: nombreJpg(archivo.name), tipo: "image/jpeg" };
    } catch {
      return original;
    }
  }

  window.fotosOperario = { prepararArchivo, LADO_MAXIMO };
})();
