// Catálogo ficticio del almacén (Fase 2c): ítems FIC-… para probar la lista de materiales.
//
// - La mitad con existencias y costo (se entregan desde el almacén); la otra mitad sin
//   existencias (se compran).
// - Ninguno queda bajo el mínimo: el stock mínimo, cuando lo hay, está muy por debajo de la
//   cantidad inicial.
// - Todo código empieza por PREFIJO: así se encuentran y se borran (`--borrar`).

const PREFIJO = "FIC-";

// [codigo, tipo, categoria, descripcion, unidad, cantidad, costo, minimo, ubicacion]
// ubicacion: [area, bloque, nivel]
const A2 = "ALMACEN 2 PISO";
const A1 = "ALMACEN 1 PISO";
const PSA = "PSA MEZZANINE";
// prettier-ignore
const FILAS = [
  // Adsorbentes
  ["TAM-13X", "material", "Adsorbentes", "Tamiz molecular 13X", "kg", 400, 38000, 50, [A2, "BLOQUE A1", "NIVEL 1"]],
  ["TAM-LIX", "material", "Adsorbentes", "Tamiz de zeolita LiX", "kg", 0],
  ["TAM-CMS", "material", "Adsorbentes", "Tamiz de carbono CMS (nitrógeno)", "kg", 300, 52000, 40, [A2, "BLOQUE A2", "NIVEL 1"]],
  ["ALU-ACT", "material", "Adsorbentes", "Alúmina activada", "kg", 150, 12000, null, [A2, "BLOQUE A2", "NIVEL 2"]],
  // Válvulas
  ["VS-12", "material", "Válvulas", 'Válvula solenoide 1/2" 24 VDC', "und", 12, 420000, 2, [A2, "BLOQUE B1", "NIVEL 2"]],
  ["VS-34", "material", "Válvulas", 'Válvula solenoide 3/4" 24 VDC', "und", 0],
  ["VS-1", "material", "Válvulas", 'Válvula solenoide 1" 24 VDC', "und", 0],
  ["VN-1", "material", "Válvulas", 'Válvula neumática angular 1"', "und", 6, 980000, null, [A2, "BLOQUE B1", "NIVEL 3"]],
  ["VN-112", "material", "Válvulas", 'Válvula neumática angular 1 1/2"', "und", 0],
  ["VR-12", "material", "Válvulas", 'Válvula de retención 1/2" inox', "und", 10, 95000, null, [A2, "BLOQUE B2", "NIVEL 1"]],
  ["VB-12", "material", "Válvulas", 'Válvula de bola 1/2" inox', "und", 20, 68000, 4, [A2, "BLOQUE B2", "NIVEL 2"]],
  ["VB-1", "material", "Válvulas", 'Válvula de bola 1" inox', "und", 0],
  ["VA-12", "material", "Válvulas", 'Válvula de alivio 1/2" 10 bar', "und", 4, 260000, null, [A2, "BLOQUE B2", "NIVEL 3"]],
  ["REG-PR", "material", "Válvulas", 'Regulador de presión 1/2" 0-10 bar', "und", 3, 540000, null, [A2, "BLOQUE B3", "NIVEL 1"]],
  // Instrumentos
  ["MAN-063", "material", "Instrumentos", "Manómetro 63 mm 0-16 bar con glicerina", "und", 25, 45000, 5, [A2, "BLOQUE C1", "NIVEL 1"]],
  ["MAN-100", "material", "Instrumentos", "Manómetro 100 mm 0-16 bar inox", "und", 0],
  ["TP-420", "material", "Instrumentos", "Transmisor de presión 4-20 mA 0-16 bar", "und", 0],
  ["SEN-O2Z", "material", "Instrumentos", "Sensor de oxígeno de zirconia", "und", 0],
  ["SEN-O2G", "material", "Instrumentos", "Celda galvánica de oxígeno", "und", 8, 680000, null, [A1, "BLOQUE C1", "NIVEL 2"]],
  ["SEN-PT100", "material", "Instrumentos", "Sensor de temperatura PT100", "und", 0],
  ["FLU-MAS", "material", "Instrumentos", "Flujómetro másico 0-50 Nm3/h", "und", 0],
  ["ROT-10", "material", "Instrumentos", "Rotámetro 0-10 Nm3/h", "und", 5, 310000, null, [A1, "BLOQUE C2", "NIVEL 1"]],
  // Filtración
  ["FIL-COA", "material", "Filtración", 'Filtro coalescente 1/2" 0,01 µm', "und", 6, 390000, null, [A2, "BLOQUE C3", "NIVEL 1"]],
  ["FIL-PAR", "material", "Filtración", 'Filtro de partículas 1/2" 1 µm', "und", 6, 240000, null, [A2, "BLOQUE C3", "NIVEL 2"]],
  ["FIL-CAR", "material", "Filtración", 'Filtro de carbón activado 1/2"', "und", 0],
  ["FIL-BAC", "material", "Filtración", "Filtro bacteriológico estéril", "und", 0],
  ["ELE-COA", "material", "Filtración", "Elemento filtrante coalescente", "und", 15, 120000, 3, [A2, "BLOQUE C3", "NIVEL 3"]],
  // Equipos mayores
  ["TAN-300", "equipo", "Tanques", "Tanque pulmón 300 L 11 bar", "und", 2, 3800000, null, [PSA, "BLOQUE E1", "NIVEL 1"]],
  ["TAN-500", "equipo", "Tanques", "Tanque pulmón 500 L 11 bar", "und", 0],
  ["TAN-1000", "equipo", "Tanques", "Tanque pulmón 1000 L 11 bar", "und", 0],
  ["COL-ADS", "material", "Columnas", 'Columna de adsorción 6" x 1,2 m', "und", 0],
  ["COMP-15", "equipo", "Compresores", "Compresor de tornillo 15 kW", "und", 0],
  ["COMP-30", "equipo", "Compresores", "Compresor de tornillo 30 kW", "und", 0],
  ["SEC-100", "equipo", "Secadores", "Secador refrigerativo 100 cfm", "und", 1, 9500000, null, [PSA, "BLOQUE E2", "NIVEL 1"]],
  ["SEC-200", "equipo", "Secadores", "Secador refrigerativo 200 cfm", "und", 0],
  // Control y eléctricos
  ["PLC-14", "material", "Control", "PLC compacto 24 VDC 14 E/S", "und", 2, 2100000, null, [A1, "BLOQUE D1", "NIVEL 1"]],
  ["HMI-7", "material", "Control", 'Pantalla HMI 7"', "und", 2, 1850000, null, [A1, "BLOQUE D1", "NIVEL 2"]],
  ["FUE-24", "material", "Eléctricos", "Fuente 24 VDC 5 A", "und", 6, 210000, null, [A1, "BLOQUE D1", "NIVEL 3"]],
  ["BRK-2P", "material", "Eléctricos", "Interruptor termomagnético 2P 16 A", "und", 10, 48000, 2, [A1, "BLOQUE D2", "NIVEL 1"]],
  ["REL-24", "material", "Eléctricos", "Relé 24 VDC con base", "und", 30, 26000, 5, [A1, "BLOQUE D2", "NIVEL 2"]],
  ["GAB-6040", "material", "Eléctricos", "Gabinete metálico 600x400x200 mm", "und", 3, 520000, null, [A1, "BLOQUE D3", "NIVEL 1"]],
  ["CAB-18", "material", "Eléctricos", "Cable de control 18 AWG", "m", 500, 1800, 50, [A1, "BLOQUE D3", "NIVEL 2"]],
  ["CAB-14", "material", "Eléctricos", "Cable encauchetado 3x14 AWG", "m", 200, 6200, null, [A1, "BLOQUE D3", "NIVEL 3"]],
  ["BOR-DIN", "material", "Eléctricos", "Bornera para riel DIN", "und", 200, 3500, null, [A1, "BLOQUE D4", "NIVEL 1"]],
  ["ALA-SV", "material", "Eléctricos", "Alarma sonora y visual 24 VDC", "und", 0],
  // Tubería y accesorios
  ["TUB-12", "material", "Tubería", 'Tubería inox 316 1/2"', "m", 60, 98000, null, [A2, "BLOQUE E3", "NIVEL 1"]],
  ["TUB-34", "material", "Tubería", 'Tubería inox 316 3/4"', "m", 0],
  ["TUB-1", "material", "Tubería", 'Tubería inox 316 1"', "m", 0],
  ["TUB-CU12", "material", "Tubería", 'Tubería de cobre 1/2" tipo L', "m", 40, 52000, null, [A2, "BLOQUE E3", "NIVEL 2"]],
  ["MAN-PNE8", "material", "Tubería", "Manguera neumática 8 mm", "m", 100, 4200, null, [A2, "BLOQUE E3", "NIVEL 3"]],
  ["RAC-12", "material", "Accesorios", 'Racor recto 1/2" NPT inox', "und", 50, 18000, null, [A2, "BLOQUE E4", "NIVEL 1"]],
  ["COD-12", "material", "Accesorios", 'Codo 90° 1/2" inox', "und", 40, 22000, null, [A2, "BLOQUE E4", "NIVEL 2"]],
  ["TEE-12", "material", "Accesorios", 'Tee 1/2" inox', "und", 30, 26000, null, [A2, "BLOQUE E4", "NIVEL 3"]],
  ["UNI-12", "material", "Accesorios", 'Unión universal 1/2" inox', "und", 0],
  ["RED-34", "material", "Accesorios", 'Reducción 3/4" a 1/2" inox', "und", 0],
  ["BRI-1", "material", "Accesorios", 'Brida 1" ANSI 150', "und", 0],
  ["SIL-12", "material", "Accesorios", 'Silenciador de escape 1/2"', "und", 8, 58000, null, [A2, "BLOQUE E5", "NIVEL 1"]],
  ["SOP-COL", "material", "Accesorios", "Soporte de columna en acero", "und", 0],
  // Consumibles
  ["TEF-12", "material", "Consumibles", 'Cinta de teflón 1/2"', "und", 100, 2500, 20, [A2, "BLOQUE E5", "NIVEL 2"]],
  ["ORI-VIT", "material", "Consumibles", "Kit de o-rings Viton", "juego", 0],
  ["PER-M10", "material", "Consumibles", "Perno inox M10 x 40 con tuerca", "und", 300, 1800, 30, [A2, "BLOQUE E5", "NIVEL 3"]],
  ["PIN-EPO", "material", "Consumibles", "Pintura epóxica blanca", "L", 20, 64000, null, [A1, "BLOQUE A3", "NIVEL 1"]],
  ["ETI-O2", "material", "Consumibles", "Etiqueta de seguridad para oxígeno", "und", 0],
  // Analizador de oxígeno
  ["ANZ-CAJ", "material", "Analizador", "Caja IP65 para analizador", "und", 0],
  ["ANZ-PCB", "material", "Analizador", "Tarjeta electrónica del analizador", "und", 0],
  ["ANZ-LCD", "material", "Analizador", "Display LCD de 4 líneas", "und", 10, 95000, null, [A1, "BLOQUE A4", "NIVEL 1"]],
  ["ANZ-BOM", "material", "Analizador", "Bomba de muestreo 12 VDC", "und", 0],
  ["ANZ-CAL", "material", "Analizador", "Kit de calibración del analizador", "juego", 0],
  // Herramientas
  ["HER-TOR", "herramienta", "Herramientas", 'Torquímetro 1/2" 20-200 N·m', "und", 2, 680000, null, [A1, "BLOQUE B4", "NIVEL 1"]],
  ["HER-DET", "herramienta", "Herramientas", "Detector de fugas ultrasónico", "und", 1, 2400000, null, [A1, "BLOQUE B4", "NIVEL 2"]],
  ["HER-MUL", "herramienta", "Herramientas", "Multímetro digital", "und", 3, 350000, null, [A1, "BLOQUE B4", "NIVEL 3"]],
  ["HER-LLA", "herramienta", "Herramientas", "Juego de llaves mixtas", "juego", 2, 280000, null, [A1, "BLOQUE B4", "NIVEL 4"]],
  ["HER-ROS", "herramienta", "Herramientas", 'Roscadora manual 1/2" a 1"', "und", 0],
  ["HER-CAL", "herramienta", "Herramientas", "Calibrador de presión digital", "und", 0],
  // Gases
  ["GAS-O2", "gas", "Gases", "Cilindro de oxígeno medicinal 6 m3", "cilindro", 10, 85000, null, ["CASITA", "", ""]],
  ["GAS-N2", "gas", "Gases", "Cilindro de nitrógeno 6 m3", "cilindro", 6, 78000, null, ["CASITA", "", ""]],
  ["GAS-AIR", "gas", "Gases", "Cilindro de aire sintético", "cilindro", 4, 92000, null, ["CASITA", "", ""]],
  ["GAS-P21", "gas", "Gases", "Cilindro de gas patrón O2 21 %", "cilindro", 0],
  ["GAS-PN2", "gas", "Gases", "Cilindro de gas patrón N2 99,999 %", "cilindro", 0],
  ["GAS-AR", "gas", "Gases", "Cilindro de argón 6 m3", "cilindro", 0],
];

const CATALOGO = FILAS.map(
  ([codigo, tipo, categoria, descripcion, unidad, cantidad, costo, minimo, ubicacion]) => {
    const item = {
      codigo: `${PREFIJO}${codigo}`,
      tipo,
      categoria,
      descripcion,
      unidad,
      marca: "Ficticia",
      novedad: "[Ficticio] Dato de prueba de la Fase 2c: se borra después.",
    };
    if (cantidad > 0) {
      const [area, bloque, nivel] = ubicacion;
      Object.assign(item, {
        cantidad_inicial: cantidad,
        costo_inicial: costo,
        area,
        bloque,
        nivel,
      });
      if (minimo) item.stock_minimo = minimo;
    }
    return item;
  }
);

module.exports = { PREFIJO, CATALOGO };
