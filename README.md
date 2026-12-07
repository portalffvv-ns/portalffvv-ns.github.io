# Portal FFVV · app para celular

Acceso directo instalable (PWA) al Portal Integral FFVV. Esta página solo muestra la pantalla de instalación y el ícono; el portal y sus datos están en Google Apps Script (ingreso con carnet y PIN). En el celular no se guarda ningún dato del portal.

- Dirección para instalar: https://portalffvv-ns.github.io/
- Android (Chrome): botón **Instalar en este celular** o menú ⋮ → **Instalar app**.
- iPhone (Safari): **Compartir** → **Agregar a inicio**.
- El enlace del portal se configura en `index.html` (`PORTAL_URL`).

## Evaluador de renovaciones · Accidentes Personales en Grupo

`renovaciones-ap/` → https://portalffvv-ns.github.io/renovaciones-ap/

Carga la **póliza** (PDF: condiciones particulares y listado de asegurados), el **kardex** (PDF del estado de cuenta) y el **reporte de siniestralidad comercial** (TXT). Arma la planilla de evaluación de cuentas corporativas (misma lógica de la hoja de costos AP), indica si la cuenta es rentable o qué incremento de prima necesita y propone la tarifa por asegurado. Los archivos se procesan en el navegador y no se suben a ningún servidor.

**Historial del equipo**: evaluaciones guardadas con estados Borrador → En revisión → Aprobada / Observada, roles jefe y asistente, y bitácora de comentarios en una Hoja de Google. Instalación: `renovaciones-ap/apps-script/INSTALAR.md`. Sin configurar, el historial se guarda solo en el navegador.

- `calc.mjs`: lectura de póliza, kardex y siniestralidad; planilla, incremento y propuesta por asegurado.
- `app.js`: pantalla, historial, impresión y descarga a Excel.
- `historial.js` y `config.js`: conexión con el historial (`HISTORIAL_URL`).
- `apps-script/Codigo.gs`: servicio del historial (Apps Script de la Hoja de Google).
- `vendor/`: pdf.js (Mozilla, licencia Apache 2.0) para leer los PDF sin servicios externos.
