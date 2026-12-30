-- Mensajes de difusión: a quién le llegó cada mensaje y cuándo dio "Entendido" (vacío mientras
-- está pendiente). Los destinatarios se fijan al enviar (usuarios activos con los cargos elegidos,
-- sin quien envía): un usuario creado después no lo recibe. Cada persona una sola vez por mensaje.
-- Es la constancia que ven quien envía, Calidad y Gerencia. En el celular del operario,
-- entendido_en es la hora en que lo pulsó (acotada: no futura ni anterior al mensaje).
-- Los usuarios no se borran en el ERP (borrado suave); si se borrara uno a mano, sus filas se van
-- con él. Aditiva y reintentable.
CREATE TABLE IF NOT EXISTS difusion_destinatarios (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  difusion_id INT UNSIGNED NOT NULL,
  usuario_id INT UNSIGNED NOT NULL,
  entendido_en DATETIME NULL,
  UNIQUE KEY uq_difusion_destinatarios (difusion_id, usuario_id),
  KEY idx_difusion_destinatarios_usuario (usuario_id, entendido_en),
  CONSTRAINT fk_difusion_destinatarios_difusion FOREIGN KEY (difusion_id)
    REFERENCES difusiones(id),
  CONSTRAINT fk_difusion_destinatarios_usuario FOREIGN KEY (usuario_id)
    REFERENCES usuarios(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
