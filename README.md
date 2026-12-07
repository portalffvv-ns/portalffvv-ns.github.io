# Portal FFVV · app para celular

Acceso directo instalable (PWA) al Portal Integral FFVV. Esta página solo muestra la pantalla de instalación y el ícono; el portal y sus datos están en Google Apps Script (ingreso con carnet y PIN). En el celular no se guarda ningún dato del portal.

- Dirección para instalar: https://portalffvv-ns.github.io/
- Android (Chrome): botón **Instalar en este celular** o menú ⋮ → **Instalar app**.
- iPhone (Safari): **Compartir** → **Agregar a inicio**.
- El enlace del portal se configura en `index.html` (`PORTAL_URL`).

## Evaluador de renovaciones · Accidentes Personales en Grupo

`renovaciones-ap/` → https://portalffvv-ns.github.io/renovaciones-ap/

Carga el **kardex** (PDF del estado de cuenta) y el **reporte de siniestralidad comercial** (TXT), arma la planilla de evaluación de cuentas corporativas (misma lógica de la hoja de costos AP) e indica si la cuenta es rentable o qué porcentaje de incremento de prima necesita. Todo se procesa en el navegador: los archivos no se suben a ningún servidor. Solo se recuerdan los parámetros (porcentajes), nunca datos de clientes.

- `calc.mjs`: lectura de kardex y siniestralidad, planilla e incremento requerido.
- `app.js`: pantalla, impresión y descarga a Excel.
- `vendor/`: pdf.js (Mozilla, licencia Apache 2.0) para leer el PDF sin conexión a terceros.
