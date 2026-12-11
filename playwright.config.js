const os = require("os");
const path = require("path");
const { defineConfig, devices } = require("@playwright/test");

const PORT = process.env.E2E_PORT || 3100;
const BASE_URL = process.env.BASE_URL || `http://127.0.0.1:${PORT}`;

module.exports = defineConfig({
  testDir: "./tests/e2e",
  globalSetup: require.resolve("./tests/e2e/global-setup.js"),
  globalTeardown: require.resolve("./tests/e2e/global-teardown.js"),
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    // El navegador en hora de Colombia, como los usuarios y como el "hoy" del
    // servidor (src/dominio/fechaColombia.js), sin importar dónde corra la prueba.
    timezoneId: "America/Bogota",
    // La ventana "Actividades pendientes" no se abre sola (taparía botones de
    // otras pruebas); actividades-pendientes.spec.js la vuelve a activar.
    storageState: {
      cookies: [],
      origins: [
        { origin: BASE_URL, localStorage: [{ name: "actividades-pendientes-auto", value: "0" }] },
      ],
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node src/index.js",
    url: `${BASE_URL}/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
    env: {
      PORT: String(PORT),
      DB_HOST: process.env.DB_HOST || "127.0.0.1",
      DB_PORT: process.env.DB_PORT || "3307",
      DB_USER: process.env.DB_USER || "root",
      DB_PASSWORD: process.env.DB_PASSWORD || "root",
      DB_NAME: process.env.DB_NAME || "erp_test",
      JWT_SECRET: process.env.JWT_SECRET || "qa-local-test-secret",
      APP_ENV: "e2e",
      // Los archivos que suben las pruebas van a una carpeta local, nunca a Google Drive
      // (src/servicios/driveLocal.js: solo con una base local).
      DRIVE_LOCAL_DIR: process.env.DRIVE_LOCAL_DIR || path.join(os.tmpdir(), "erp-e2e-drive-local"),
    },
  },
});
