const seccionLogin = document.getElementById("seccion-login");
const seccionRecuperar = document.getElementById("seccion-recuperar");
const formLogin = document.getElementById("form-login");
const formRecuperar = document.getElementById("form-recuperar");
const botonLogin = document.getElementById("boton-login");
const botonRecuperar = document.getElementById("boton-recuperar");
const alertaLogin = document.getElementById("alerta-login");
const alertaRecuperar = document.getElementById("alerta-recuperar");

// Fase 8a: el enlace de un aviso del operario (#/produccion/tarea/…, también el del correo)
// lo lleva directo a su tarea si su sesión sigue abierta en este equipo. Sin ese enlace, el
// login se muestra como siempre: otra persona en el mismo equipo entra con su usuario.
(function irALaTareaDelOperario() {
  const destino = window.location.hash;
  if (!/^#\/produccion\/(tarea\/\d+|mis-tareas)/.test(destino)) return;
  const token = localStorage.getItem("erp_token_operario");
  if (!token) return;
  try {
    const parte = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(parte));
    if (exp && exp * 1000 > Date.now()) window.location.replace(`/operario${destino}`);
  } catch {
    // Token ilegible: se entra de nuevo.
  }
})();

function mostrarAlerta(elemento, tipo, mensaje) {
  elemento.className = `alerta ${tipo}`;
  elemento.textContent = mensaje;
}

function ocultarAlerta(elemento) {
  elemento.className = "alerta oculto";
  elemento.textContent = "";
}

async function enviar(url, datos) {
  const respuesta = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  const cuerpo = await respuesta.json().catch(() => ({}));
  return { status: respuesta.status, cuerpo };
}

formLogin.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  ocultarAlerta(alertaLogin);

  // Fase 8a: se entra con el correo o con el documento de identidad.
  const usuario = document.getElementById("correo").value.trim();
  const password = document.getElementById("password").value;
  if (!usuario || !password) {
    mostrarAlerta(alertaLogin, "error", "Escribe tu correo o tu documento, y tu contraseña.");
    return;
  }

  botonLogin.disabled = true;
  try {
    const { status, cuerpo } = await enviar("/auth/login", { usuario, password });
    if (status === 200) {
      sessionStorage.setItem("erp_token", cuerpo.token);
      sessionStorage.setItem("erp_usuario", cuerpo.usuario.nombre);
      // Fase 8a: el operario va a su página; su sesión queda también en el celular para
      // abrir sus tareas sin señal (al salir se borra).
      if (cuerpo.usuario.operario) {
        localStorage.setItem("erp_token_operario", cuerpo.token);
        localStorage.setItem("erp_usuario_operario", cuerpo.usuario.nombre);
        window.location.href = `/operario${window.location.hash}`;
        return;
      }
      // Otra persona en el mismo equipo: la sesión de operario guardada no se reutiliza.
      localStorage.removeItem("erp_token_operario");
      localStorage.removeItem("erp_usuario_operario");
      window.location.href = "/inicio";
      return;
    }
    if (status === 423) {
      const hasta = new Date(cuerpo.bloqueadoHasta).toLocaleTimeString("es-CO", {
        hour: "2-digit",
        minute: "2-digit",
      });
      mostrarAlerta(
        alertaLogin,
        "error",
        `Cuenta bloqueada temporalmente por intentos fallidos. Intenta de nuevo a las ${hasta}.`
      );
    } else {
      mostrarAlerta(alertaLogin, "error", cuerpo.error || "No se pudo iniciar sesión.");
    }
  } catch {
    mostrarAlerta(alertaLogin, "error", "No hay conexión con el servidor. Intenta de nuevo.");
  } finally {
    botonLogin.disabled = false;
  }
});

formRecuperar.addEventListener("submit", async (evento) => {
  evento.preventDefault();
  ocultarAlerta(alertaRecuperar);

  const correo = document.getElementById("correo-recuperar").value.trim();
  if (!correo) {
    mostrarAlerta(alertaRecuperar, "error", "Escribe tu correo.");
    return;
  }

  botonRecuperar.disabled = true;
  try {
    const { cuerpo } = await enviar("/auth/solicitar-recuperacion", { correo });
    mostrarAlerta(alertaRecuperar, "ok", cuerpo.mensaje || "Revisa tu correo.");
  } catch {
    mostrarAlerta(alertaRecuperar, "error", "No hay conexión con el servidor. Intenta de nuevo.");
  } finally {
    botonRecuperar.disabled = false;
  }
});

document.getElementById("ir-recuperar").addEventListener("click", () => {
  seccionLogin.classList.add("oculto");
  seccionRecuperar.classList.remove("oculto");
});

document.getElementById("volver-login").addEventListener("click", () => {
  seccionRecuperar.classList.add("oculto");
  seccionLogin.classList.remove("oculto");
});
