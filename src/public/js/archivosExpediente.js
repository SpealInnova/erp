/* global boton, contenidoEvidencias */
/* ------------------------------------------------------------------
   Archivos del expediente de diseño (Fase 6b, decisiones del 2026-12-10).

   - botonArchivos: el botón "Archivos (n)" de cada fila de Salidas,
     Verificaciones, Validaciones y Cambios; abre un diálogo con la lista.
   - bloqueArchivos: "Archivos del expediente" (plan firmado, FO-ID-010,
     respaldo del programa…), en el paso Liberación.

   Qué tipos se aceptan (PDF, imágenes, Word, Excel, CAD y ZIP, hasta
   25 MB) y si se pueden subir o quitar lo decide el servidor
   (src/dominio/archivosExpediente.js); contenidoEvidencias lo pinta.
   ------------------------------------------------------------------ */
(function () {
  const { crear } = window.filasExpandibles;
  const texto = (n) => `Archivos (${Number(n) || 0})`;

  function dialogoArchivos({ tabla, registroId, antetitulo, titulo, alContar }) {
    const dialogo = crear("dialog", "dialogo");
    dialogo.setAttribute("aria-label", `${antetitulo}: ${titulo}`);
    const cabecera = crear("div", "dialogo-cabecera");
    const titulos = crear("div");
    titulos.append(crear("p", "subtitulo", antetitulo), crear("h3", "", titulo));
    cabecera.append(
      titulos,
      boton("Cerrar", () => dialogo.close(), true)
    );
    const cuerpo = crear("div", "dialogo-cuerpo");
    cuerpo.append(contenidoEvidencias(tabla, registroId, alContar, { archivos: true }));
    dialogo.append(cabecera, cuerpo);
    dialogo.addEventListener("close", () => dialogo.remove());
    document.body.append(dialogo);
    dialogo.showModal();
  }

  /**
   * Botón de una fila. registro.archivos trae cuántos tiene (lo da la lista).
   * nombre: cómo se llama el registro en el diálogo (p. ej. "Salida: Plano general").
   */
  function botonArchivos(tabla, registro, nombre) {
    const b = boton(
      texto(registro.archivos),
      () =>
        dialogoArchivos({
          tabla,
          registroId: registro.id,
          antetitulo: "Archivos",
          titulo: nombre,
          alContar: (n) => {
            b.textContent = texto(n);
          },
        }),
      true
    );
    b.setAttribute("aria-label", `Archivos de ${nombre}`);
    return b;
  }

  // Bloque del expediente completo, con la lista y el formulario a la vista.
  function bloqueArchivos(expedienteId) {
    const bloque = crear("section", "exp-archivos");
    bloque.setAttribute("aria-label", "Archivos del expediente");
    bloque.append(
      crear("h4", "", "Archivos del expediente"),
      crear(
        "p",
        "subtitulo ayuda-seccion",
        "El plan de gestión de riesgos firmado (FO-ID-009), la lista pre-liberación firmada (FO-ID-010), el respaldo del programa y los demás documentos del expediente. Los planos y protocolos de cada salida, verificación, validación o cambio van en su fila."
      ),
      contenidoEvidencias("expedientes_diseno", expedienteId, null, { archivos: true })
    );
    return bloque;
  }

  window.archivosExpediente = { botonArchivos, bloqueArchivos };
})();
