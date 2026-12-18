INSERT INTO auditoria (tabla, registro_id, accion, usuario_id, datos_anteriores, datos_nuevos, hash)
SELECT s.tabla, s.registro_id, s.accion, s.usuario_id, s.datos_anteriores, s.datos_nuevos,
  SHA2(CONCAT_WS('|', tabla, registro_id, accion, COALESCE(usuario_id, '-'),
    COALESCE(CHAR_LENGTH(datos_anteriores), '-'), COALESCE(datos_anteriores, ''),
    COALESCE(CHAR_LENGTH(datos_nuevos), '-'), COALESCE(datos_nuevos, '')), 256)
FROM (
  SELECT 'auditoria' AS tabla, 0 AS registro_id, 'crear' AS accion, NULL AS usuario_id,
    NULL AS datos_anteriores,
    JSON_OBJECT('nombre', 'Inicio de la cadena de integridad',
      'registros_anteriores', COUNT(*), 'ultimo_id', MAX(id)) AS datos_nuevos
  FROM auditoria
) s;
