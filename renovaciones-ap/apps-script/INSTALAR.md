# Historial del equipo · instalación (una sola vez, 10 minutos)

El historial compartido vive en una **Hoja de Google** de la empresa. Jefes y asistentes ingresan con **usuario y PIN**. Sin esta instalación, el evaluador guarda el historial solo en el navegador de cada persona.

## 1. Crear la hoja y el script
1. Con la cuenta de Google que administrará el historial, creá una Hoja de Google nueva: **"Historial Renovaciones AP"**.
2. Menú **Extensiones → Apps Script**.
3. Borrá el contenido de `Código.gs` y pegá todo el archivo `Codigo.gs` de esta carpeta. Guardá con 💾.
4. Volvé a la hoja y recargala: aparece el menú **Renovaciones AP**.
5. **Renovaciones AP → 1. Preparar hojas** y autorizá los permisos (es tu propio script). Se crean las pestañas *Usuarios*, *Evaluaciones* y *Bitacora*.

## 2. Dar de alta a las personas
**Renovaciones AP → 2. Agregar usuario o cambiar PIN**, una vez por persona:
- **Usuario**: por ejemplo el número de carnet.
- **Rol**: `jefe` (aprueba, observa y reabre) o `asistente` (prepara y envía a revisión).
- **PIN**: de 4 a 8 dígitos. Se guarda cifrado; nadie puede leerlo en la hoja. Si alguien lo olvida, se le asigna uno nuevo con el mismo menú.

Para dar de baja: **Renovaciones AP → Desactivar usuario**.

## 3. Publicar el servicio
1. En Apps Script: **Implementar → Nueva implementación → tipo Aplicación web**.
2. *Ejecutar como*: **Yo**. *Quién tiene acceso*: **Cualquier usuario** (el acceso real lo controlan el usuario y el PIN).
3. Copiá la URL que termina en `/exec`.
4. Pegala en `renovaciones-ap/config.js`, en `HISTORIAL_URL`, y publicá el cambio en GitHub.

Si más adelante cambiás el código del script: **Implementar → Gestionar implementaciones → editar → Nueva versión** (así la URL no cambia).

## Cómo trabaja el equipo
| Estado | Quién | Qué puede hacer |
|---|---|---|
| Borrador | asistente o jefe | Guardar cambios, enviar a revisión |
| En revisión | jefe | Aprobar, observar (con comentario obligatorio) o reabrir |
| Observada | asistente o jefe | Corregir y volver a enviar |
| Aprobada | jefe | Reabrir si hay que renegociar |

Cada acción queda en la pestaña **Bitacora** (fecha, persona, acción y comentario).

## Seguridad
- Los PDF y el TXT nunca salen del navegador. A la hoja solo llegan el resultado de la evaluación, los parámetros, el resumen del kardex y la póliza (sin el listado nominal de asegurados) y los siniestros (asegurado, cobertura, montos).
- Se bloquea un usuario 15 minutos después de 5 PIN incorrectos. Las sesiones duran 6 horas.
- No compartas la hoja con edición: el acceso del equipo es por el evaluador.
