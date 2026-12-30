-- Mensajes de difusión (decisiones del usuario del 2026-12-30; migraciones confirmadas el mismo
-- día). Los envían Calidad (Jefe SIG), Gerencia (Gerente General y admin) y los Directores
-- (Administrativo y Financiero; de Operaciones y Producción), a todos o a cargos elegidos. Le
-- aparecen a cada destinatario en una ventana que bloquea el ERP hasta que pulsa "Entendido".
-- destino: 'todos' o 'cargos' (cargos: lista JSON de los cargos elegidos). enviar_correo: si
-- quien envía pidió también el correo. Retirar no borra: estado 'retirada', con quién, cuándo y
-- por qué; deja de salirles a los que no lo habían visto. Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS difusiones (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  titulo VARCHAR(150) NOT NULL,
  mensaje VARCHAR(4000) NOT NULL,
  destino ENUM('todos', 'cargos') NOT NULL,
  cargos JSON NULL,
  enviar_correo TINYINT(1) NOT NULL DEFAULT 0,
  estado ENUM('vigente', 'retirada') NOT NULL DEFAULT 'vigente',
  retirada_por INT UNSIGNED NULL,
  retirada_en DATETIME NULL,
  motivo_retiro VARCHAR(500) NULL,
  created_by INT UNSIGNED NOT NULL,
  updated_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  KEY idx_difusiones_estado (estado, created_at),
  KEY idx_difusiones_created_by (created_by),
  CONSTRAINT fk_difusiones_created_by FOREIGN KEY (created_by) REFERENCES usuarios(id),
  CONSTRAINT fk_difusiones_updated_by FOREIGN KEY (updated_by) REFERENCES usuarios(id),
  CONSTRAINT fk_difusiones_retirada_por FOREIGN KEY (retirada_por) REFERENCES usuarios(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
