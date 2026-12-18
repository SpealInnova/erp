# Copias de seguridad del ERP

Cada copia guarda el estado completo del ERP: la estructura y los datos de todas las tablas de la
base. Se guarda como un archivo `.sql.gz` en Google Drive. Las evidencias y los adjuntos ya están
en Drive, así que no se copian de nuevo.

Cada intento queda registrado en la tabla `copias_seguridad`, con su fecha, resultado, tamaño y
archivo en Drive. El panel **Control → Copias de seguridad** muestra ese registro y el botón
**Hacer copia ahora**. Solo pueden usarlo el rol `admin` y el Gerente General. El servidor también
lo valida (permiso `gestionar_copias`).

## Configuración (variables de entorno en hPanel)

| Variable | Valor |
|---|---|
| `COPIAS_DIARIAS` | `1` solo en producción. Activa la copia automática diaria. |
| `COPIAS_HORA` | Hora de la copia del día, de 0 a 23, en hora de Colombia. Por defecto es 2. En producción: `3`. |
| `DRIVE_COPIAS_FOLDER_ID` | ID de la carpeta de copias en el Drive de innova@speal-intl.com. Si está vacía, se usa `DRIVE_FOLDER_ID`. |

Las copias usan el mismo token de Google que el correo y las evidencias (`GMAIL_REFRESH_TOKEN`).
Ese token necesita el permiso de Drive `drive.file`. Para regenerarlo:

1. Corre `scripts/autorizar-gmail.js` en tu equipo.
2. Pega el token directo en hPanel.

Nadie más debe ver ni guardar ese token.

Con el permiso `drive.file`, la aplicación solo puede escribir en las carpetas que ella misma creó
o que se le abrieron. Si la subida falla con "File not found" en la carpeta, crea la carpeta de
copias desde la aplicación o usa la misma carpeta que ya funciona para las evidencias.

## Cómo funciona

- **Copia automática:** el servidor revisa cada 10 minutos. A partir de `COPIAS_HORA` (hora de
  Colombia, sin importar la zona horaria del servidor), si hoy no hay una copia automática
  exitosa, hace una. Con `COPIAS_HORA=3` sale entre las 3:00 y las 3:10 a. m.
  - Si falla, lo reintenta en la siguiente revisión, hasta 3 veces al día.
  - Las copias manuales no la reemplazan: la automática sale igual.
- **Copia manual:** el botón **Hacer copia ahora** funciona en cualquier momento, también con la
  copia automática activa.
- **Nombre del archivo:** lleva la fecha y la hora de Colombia.
- **Sin cruces:** solo se hace una copia a la vez. Staging y producción comparten el servidor
  MySQL, por eso el bloqueo es por base de datos.
- **Copias interrumpidas:** una copia que quede a medias, por ejemplo por un reinicio, aparece
  como fallida después de una hora.
- **Errores:** si Drive no está configurado o rechaza el archivo, la copia queda como **fallida**
  con el motivo, y el ERP sigue funcionando.
- **Retención:** no se borran copias antiguas automáticamente. Si el espacio de Drive lo exige,
  bórralas a mano desde Drive.

## Restaurar una copia

Restaurar reemplaza los datos. Hazlo solo con la aprobación de quien administra el servidor y con
la aplicación detenida.

1. Descarga el archivo `copia-erp-<base>-<fecha>.sql.gz` desde Drive y descomprímelo para obtener
   el `.sql`.
2. En hPanel → Bases de datos → phpMyAdmin, elige una base **vacía** (o crea una nueva) y usa
   **Importar** con ese `.sql`.
   - El archivo trae `DROP TABLE IF EXISTS` y `CREATE TABLE` de cada tabla, y sus datos en
     `INSERT`.
3. Apunta la aplicación a esa base (`DB_NAME`) y reiníciala.
4. Verifica `/health/db` y el inicio de sesión.

La copia contiene datos personales y los hashes de las contraseñas. La carpeta de Drive debe
compartirse solo con quien administra el ERP.

## Prueba de recuperación (cada trimestre)

Una copia sirve solo si se puede restaurar. Una vez por trimestre se restaura la última copia de
producción en una base aparte y se comprueba. **No toca producción ni staging.**

- **Cuándo:** en la primera semana de enero, abril, julio y octubre, y antes de cada paso a
  producción.
- **Quién:** quien administra el ERP la hace. El Gerente General revisa el resultado.
- **Dónde:** en una base nueva y vacía del equipo de quien la hace (MariaDB 11, por ejemplo con
  Docker). La copia trae datos personales, así que no se sube a ningún otro sitio.

### Pasos

1. En **Control → Copias de seguridad**, revisa que la última copia automática sea de hoy o de ayer
   y que diga "exitosa". Descárgala desde Drive y anota la hora en que empiezas.
2. Descomprímela y cárgala en la base nueva (aquí, `erp_recuperacion`):

   ```
   mariadb -u root -p -e "CREATE DATABASE erp_recuperacion DEFAULT CHARSET utf8mb4"
   mariadb -u root -p --default-character-set=utf8mb4 erp_recuperacion < copia.sql
   ```

3. Con las variables `DB_*` apuntando a esa base, comprueba que el esquema está al día y que la
   auditoría está íntegra. En `--sello` va el que se anotó en la prueba anterior (la primera vez no
   hay: corre el comando sin `--sello`):

   ```
   npm run migrate
   npm run verificar-auditoria -- local --sello <sello de la prueba anterior>
   ```

   Debe decir "Cadena: íntegra" y "El sello anotado sigue en la cadena". `npm run migrate` debe
   decir solo "Migraciones al día": si aplica alguna, la copia es de una versión anterior.
4. Arranca el ERP contra esa base (`npm start`), sin las variables de Google, para que no envíe
   correos ni toque Drive. Inicia sesión y abre un proyecto, una cotización, una orden de compra y
   un ítem de almacén recientes. Deben coincidir con producción.
5. Anota la hora en que terminas y llena el registro.
6. Borra la base `erp_recuperacion` y los archivos descargados.

### Registro

Guarda una fila por prueba en el formato que defina el SIG. Los datos mínimos son:

| Dato | Ejemplo |
|---|---|
| Fecha y quién la hizo | 2027-01-05, administrador del ERP |
| Archivo restaurado | `copia-erp-<base>-2027-01-05_0301.sql.gz` |
| Tiempo total de la recuperación | 25 minutos |
| Auditoría | Íntegra; el sello anterior sigue en la cadena |
| **Último sello** (para la próxima prueba) | registro 5120 y sus 64 caracteres |
| Resultado y qué se corrigió | Conforme |

### Si algo falla

- **La copia no carga o faltan datos:** haz una copia manual y repite la prueba con ella. Si también
  falla, la copia no sirve: se corrige antes de cualquier otro cambio en el ERP.
- **La auditoría sale rota o el sello anotado no está:** alguien cambió registros directo en la
  base. No restaures ni borres nada. Conserva esa copia y las anteriores, avisa al Gerente General y
  compara los registros que dice el reporte con los de una copia anterior.
