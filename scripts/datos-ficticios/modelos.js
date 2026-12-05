// Listas de materiales ficticias (Fase 2c): 4 modelos con ~80 líneas en total.
//
// Cada línea es un ítem del catálogo ficticio (`codigo`) o un material nuevo, sin código
// (`descripcion` y `unidad`): ese toma el código cuando Compras lo compra.
// La cantidad es por equipo; `observaciones` es la posición en el plano.

const { PREFIJO } = require("./catalogo");

const c = (codigo, cantidad, observaciones = "") => ({
  codigo: `${PREFIJO}${codigo}`,
  cantidad,
  observaciones,
});
const nuevo = (descripcion, unidad, cantidad, observaciones = "") => ({
  descripcion,
  unidad,
  cantidad,
  observaciones,
});

const MODELOS = [
  {
    clave: "O2-10",
    producto: "Generador de oxígeno PSA 10 Nm3/h",
    modelo: "PSA-O2-10",
    requisitos: [
      ["Caudal de oxígeno", "10 Nm3/h"],
      ["Pureza de oxígeno", "93 % ± 3"],
      ["Presión de salida", "4 bar"],
    ],
    bom: [
      c("TAM-13X", 120, "Columnas A y B"),
      c("ALU-ACT", 20, "Capa inferior de las columnas"),
      c("COL-ADS", 2, "C-01 y C-02"),
      c("VS-12", 8, "Bloque de válvulas"),
      c("VR-12", 2, "Salida de columnas"),
      c("VB-12", 4, "Aislamiento"),
      c("VA-12", 2, "Pulmones"),
      c("REG-PR", 1, "Salida de producto"),
      c("MAN-063", 4, "Columnas y pulmones"),
      c("SEN-O2G", 1, "Analizador en línea"),
      c("ROT-10", 1, "Purga"),
      c("FIL-COA", 1, "Entrada de aire"),
      c("FIL-PAR", 1, "Salida de producto"),
      c("TAN-300", 1, "Pulmón de oxígeno"),
      c("COMP-15", 1, "Aire de proceso"),
      c("SEC-100", 1, "Aire de proceso"),
      c("PLC-14", 1, "Tablero de control"),
      c("TUB-12", 18.5, "Interconexión"),
      c("COD-12", 16, "Interconexión"),
      nuevo("Manifold de distribución de 4 salidas", "und", 1, "Salida de producto"),
      nuevo("Placa de identificación grabada", "und", 1, "Bastidor"),
      nuevo("Bastidor en acero galvanizado (fabricación)", "und", 1, "Base del equipo"),
    ],
    // Línea que agrega el cambio de diseño aprobado del expediente liberado.
    porCambio: c("FLU-MAS", 1, "Medición de caudal (cambio de diseño)"),
  },
  {
    clave: "O2-30",
    producto: "Generador de oxígeno PSA 30 Nm3/h",
    modelo: "PSA-O2-30",
    requisitos: [
      ["Caudal de oxígeno", "30 Nm3/h"],
      ["Pureza de oxígeno", "93 % ± 3"],
      ["Presión de salida", "5 bar"],
    ],
    bom: [
      c("TAM-LIX", 320, "Columnas A y B"),
      c("ALU-ACT", 45, "Capa inferior de las columnas"),
      c("VN-1", 6, "Bloque de válvulas"),
      c("VS-34", 2, "Purga y venteo"),
      c("VR-12", 2, "Salida de columnas"),
      c("VB-1", 4, "Aislamiento"),
      c("VA-12", 3, "Pulmones"),
      c("REG-PR", 1, "Salida de producto"),
      c("MAN-100", 6, "Columnas y pulmones"),
      c("TP-420", 2, "Pulmones"),
      c("SEN-O2Z", 1, "Analizador en línea"),
      c("FLU-MAS", 1, "Salida de producto"),
      c("FIL-COA", 2, "Entrada de aire"),
      c("FIL-CAR", 1, "Entrada de aire"),
      c("FIL-BAC", 1, "Salida de producto"),
      c("TAN-1000", 1, "Pulmón de aire"),
      c("TAN-500", 1, "Pulmón de oxígeno"),
      c("COMP-30", 1, "Aire de proceso"),
      c("SEC-200", 1, "Aire de proceso"),
      c("HMI-7", 1, "Tablero de control"),
      c("TUB-34", 24.75, "Interconexión"),
      nuevo('Columna de adsorción 10" x 1,8 m (fabricación)', "und", 2, "C-01 y C-02"),
      nuevo("Tablero de control y potencia ensamblado", "und", 1, "Tablero"),
      nuevo("Juego de planos as-built impresos", "juego", 1, "Entrega"),
    ],
  },
  {
    clave: "N2-20",
    producto: "Generador de nitrógeno PSA 20 Nm3/h",
    modelo: "PSA-N2-20",
    requisitos: [
      ["Caudal de nitrógeno", "20 Nm3/h"],
      ["Pureza de nitrógeno", "99,5 %"],
      ["Presión de salida", "6 bar"],
    ],
    bom: [
      c("TAM-CMS", 180, "Columnas A y B"),
      c("COL-ADS", 2, "C-01 y C-02"),
      c("VN-112", 4, "Bloque de válvulas"),
      c("VS-12", 2, "Purga"),
      c("VR-12", 2, "Salida de columnas"),
      c("VB-12", 6, "Aislamiento"),
      c("VA-12", 2, "Pulmones"),
      c("MAN-063", 4, "Columnas y pulmones"),
      c("SEN-O2Z", 1, "Oxígeno residual"),
      c("FIL-COA", 1, "Entrada de aire"),
      c("FIL-PAR", 2, "Entrada y salida"),
      c("TAN-500", 2, "Pulmones de aire y de nitrógeno"),
      c("SEC-100", 1, "Aire de proceso"),
      c("PLC-14", 1, "Tablero de control"),
      c("CAB-18", 35.5, "Tablero"),
      c("TUB-CU12", 12.5, "Interconexión"),
      c("SIL-12", 2, "Escape"),
      c("TEE-12", 6, "Interconexión"),
      nuevo("Sensor de punto de rocío -40 °C", "und", 1, "Salida de aire seco"),
      nuevo('Válvula de control proporcional 1/2"', "und", 1, "Salida de producto"),
    ],
  },
  {
    clave: "ANZ",
    producto: "Analizador de oxígeno portátil",
    modelo: "ANZ-O2",
    requisitos: [
      ["Rango de medición", "0-100 % O2"],
      ["Exactitud", "± 1 %"],
    ],
    bom: [
      c("ANZ-CAJ", 1, "Cuerpo"),
      c("ANZ-PCB", 1, "Electrónica"),
      c("ANZ-LCD", 1, "Frente"),
      c("ANZ-BOM", 1, "Muestreo"),
      c("SEN-O2G", 1, "Celda de medición"),
      c("FUE-24", 1, "Alimentación"),
      c("REL-24", 2, "Alarmas"),
      c("BOR-DIN", 8, "Conexiones"),
      c("MAN-PNE8", 1.5, "Línea de muestra"),
      c("RAC-12", 2, "Entrada y salida de muestra"),
      c("ALA-SV", 1, "Frente"),
      c("ANZ-CAL", 1, "Accesorio de entrega"),
      nuevo("Batería de litio 12 V 6 Ah", "und", 1, "Alimentación"),
      nuevo("Maletín de transporte con espuma", "und", 1, "Accesorio de entrega"),
    ],
  },
];

module.exports = { MODELOS };
