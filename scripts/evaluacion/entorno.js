// Entorno de evaluación (docs/EVALUACION.md): SOLO LOCAL.
//
// - Base: erp_eval en el contenedor de pruebas (127.0.0.1:3309). Se niega con cualquier otra.
// - No lee .env: así nunca usa el token de Google. Sin correo; las evidencias van al Drive local.
// - Levanta la aplicación en 127.0.0.1 en un puerto libre y entra con un usuario admin local.

const crypto = require("crypto");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const mysql = require("mysql2/promise");

const BASE_EVALUACION = "erp_eval";
const HOSTS_LOCALES = ["127.0.0.1", "localhost"];
const CARPETA = path.join(__dirname, "..", "..", "evaluacion-resultados");
const USUARIO = {
  nombre: "Evaluación ERP",
  correo: "evaluacion@speal.local",
  password: "Evaluacion12345",
};

function configurarEntorno() {
  const env = process.env;
  env.DB_HOST = env.EVAL_DB_HOST || "127.0.0.1";
  env.DB_PORT = env.EVAL_DB_PORT || "3309";
  env.DB_USER = env.EVAL_DB_USER || "root";
  env.DB_PASSWORD = env.EVAL_DB_PASSWORD || "root";
  env.DB_NAME = env.EVAL_DB_NAME || BASE_EVALUACION;
  if (!HOSTS_LOCALES.includes(env.DB_HOST) || !env.DB_NAME.startsWith(BASE_EVALUACION)) {
    throw new Error(
      `La evaluación solo corre en una base local "${BASE_EVALUACION}" (recibido ${env.DB_NAME} en ${env.DB_HOST}).`
    );
  }
  env.JWT_SECRET = env.JWT_SECRET || crypto.randomBytes(24).toString("hex");
  env.APP_ENV = "evaluacion";
  // Nada de Google: sin token no hay correo ni Drive real.
  Object.keys(env)
    .filter((k) => k.startsWith("GMAIL_") || k.startsWith("DRIVE_") || k === "COPIAS_DIARIAS")
    .forEach((k) => delete env[k]);
  env.DRIVE_LOCAL_DIR = path.join(CARPETA, "drive-local");
}

// Crea erp_eval si no existe, la migra y deja el usuario admin de la evaluación.
async function prepararBase() {
  const { DB_HOST: host, DB_PORT: port, DB_USER: user, DB_PASSWORD: password } = process.env;
  const conexion = await mysql.createConnection({ host, port: Number(port), user, password });
  await conexion.query(
    `CREATE DATABASE IF NOT EXISTS \`${process.env.DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await conexion.end();

  const { crearPool } = require("../../src/config/db");
  const { ejecutarMigraciones } = require("../../src/migrador");
  const pool = crearPool();
  try {
    await ejecutarMigraciones(pool);
    const hash = await bcrypt.hash(USUARIO.password, 10);
    await pool.query(
      `INSERT INTO usuarios (nombre, correo, password_hash, rol, cargo, activo)
       VALUES (?, ?, ?, 'admin', 'Gerente General', 1)
       ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), activo = 1,
         intentos_fallidos = 0, bloqueado_hasta = NULL, deleted_at = NULL`,
      [USUARIO.nombre, USUARIO.correo, hash]
    );
  } finally {
    await pool.end();
  }
}

async function iniciarServidor() {
  const { crearApp } = require("../../src/app");
  const app = crearApp();
  const servidor = await new Promise((resolver) => {
    const s = app.listen(0, "127.0.0.1", () => resolver(s));
  });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  return {
    base,
    cerrar: async () => {
      await new Promise((resolver) => servidor.close(resolver));
      await app.locals.pool.end();
    },
  };
}

// Cliente de la API que registra cada petición: paso, tiempo y campos que se digitan.
// Entra con el usuario de la evaluación, salvo que se den otras credenciales (datos ficticios)
// o una sesión ya firmada ({ token, usuario }, ver `como`). `pasos` se comparte entre clientes.
async function crearClienteApi(base, credenciales = USUARIO, pasos = []) {
  let token = credenciales.token;
  let usuario = credenciales.usuario;
  if (!token) {
    const entrada = await fetch(`${base}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ correo: credenciales.correo, password: credenciales.password }),
    });
    if (!entrada.ok) throw new Error(`No se pudo entrar: ${entrada.status}`);
    ({ token, usuario } = await entrada.json());
  }
  const autorizacion = { Authorization: `Bearer ${token}` };

  async function pedir(metodo, ruta, cuerpo, { paso, formulario } = {}) {
    const inicio = performance.now();
    const respuesta = await fetch(`${base}${ruta}`, {
      method: metodo,
      headers: formulario ? autorizacion : { ...autorizacion, "Content-Type": "application/json" },
      body: formulario || (cuerpo === undefined ? undefined : JSON.stringify(cuerpo)),
    });
    const ms = performance.now() - inicio;
    const texto = await respuesta.text();
    const datos = texto ? JSON.parse(texto) : {};
    if (metodo !== "GET") {
      pasos.push({
        paso,
        metodo,
        ruta,
        estado: respuesta.status,
        ms: Math.round(ms),
        ...contar(cuerpo),
      });
    }
    if (!respuesta.ok) {
      throw new Error(`${metodo} ${ruta} → ${respuesta.status}: ${datos.error || texto}`);
    }
    return { datos, ms, principal: Object.values(datos)[0] };
  }

  // Una acción que el ERP debe rechazar: devuelve el estado HTTP y no cuenta como paso.
  async function intentar(metodo, ruta, cuerpo) {
    const respuesta = await fetch(`${base}${ruta}`, {
      method: metodo,
      headers: { ...autorizacion, "Content-Type": "application/json" },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
    const texto = await respuesta.text();
    return { estado: respuesta.status, error: texto ? JSON.parse(texto).error || "" : "" };
  }

  return {
    usuario,
    pasos,
    intentar,
    // Fase 8a: la sesión de otro usuario de la base local, con los mismos pasos. El operario
    // crea su contraseña con el enlace del correo, que en la evaluación no sale; por eso se
    // firma con el secreto de este proceso (configurarEntorno), como lo haría el login.
    como: (otro) =>
      crearClienteApi(
        base,
        {
          token: jwt.sign(
            { id: otro.id, correo: otro.correo, rol: otro.rol },
            process.env.JWT_SECRET,
            { expiresIn: "1h" }
          ),
          usuario: otro,
        },
        pasos
      ),
    get: (ruta) => pedir("GET", ruta),
    post: (ruta, cuerpo, paso) => pedir("POST", ruta, cuerpo, { paso }),
    put: (ruta, cuerpo, paso) => pedir("PUT", ruta, cuerpo, { paso }),
    patch: (ruta, cuerpo, paso) => pedir("PATCH", ruta, cuerpo, { paso }),
    del: (ruta, cuerpo, paso) => pedir("DELETE", ruta, cuerpo, { paso }),
    subir: (ruta, formulario, paso) => pedir("POST", ruta, undefined, { paso, formulario }),
  };
}

// Campos de un cuerpo: los *_id y las listas cerradas se eligen; el resto se digita.
const SE_ELIGEN = [
  "estado",
  "procedencia",
  "tipo_identificacion",
  "tipo_persona",
  "origen",
  "clasificacion",
  "cumple",
  "cierre",
  "tipo_servicio",
  "en_garantia",
  "tipo_entrega",
  "tipo_documento_referencia",
  "no_serializado",
  "afecta_diseno",
  // Fase 6d: módulo lógico (Sí/No)
  "aplica",
  "respaldo",
  "control_acceso",
  "prueba_secuencia",
];
function contar(cuerpo) {
  let digitados = 0;
  let elegidos = 0;
  const recorrer = (valor, clave) => {
    if (Array.isArray(valor)) valor.forEach((v) => recorrer(v, clave));
    else if (valor && typeof valor === "object") {
      Object.entries(valor).forEach(([k, v]) => recorrer(v, k));
    } else if (clave && (/_id$/.test(clave) || SE_ELIGEN.includes(clave))) elegidos += 1;
    else if (clave) digitados += 1;
  };
  recorrer(cuerpo);
  return { digitados, elegidos };
}

module.exports = {
  configurarEntorno,
  prepararBase,
  iniciarServidor,
  crearClienteApi,
  CARPETA,
  USUARIO,
};
