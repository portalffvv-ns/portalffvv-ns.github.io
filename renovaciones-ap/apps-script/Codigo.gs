/**
 * Historial compartido · Evaluador de renovaciones AP en Grupo
 *
 * Va pegado en el Apps Script de una Hoja de Google (Extensiones → Apps Script).
 * Guarda las evaluaciones, su estado (Borrador → En revisión → Aprobada / Observada)
 * y una bitácora de quién hizo qué. El ingreso es con usuario y PIN; los PIN se
 * guardan cifrados (hash), nunca en texto.
 * Pasos de instalación: ver INSTALAR.md en esta carpeta.
 */

const HOJA_USUARIOS = 'Usuarios';
const HOJA_EVAL = 'Evaluaciones';
const HOJA_BIT = 'Bitacora';
const COLS_USUARIOS = ['Usuario', 'Nombre', 'Rol', 'Activo', 'Sal', 'PIN (hash)'];
const COLS_EVAL = ['ID', 'Creada', 'Actualizada', 'Creada por', 'Actualizada por', 'Cliente', 'Póliza', 'Vigencia', 'Asegurados',
  'Prima actual', 'Siniestros proyectados', 'Siniestralidad comercial', 'Margen', 'Resultado', 'Incremento sugerido',
  'Prima sugerida', 'Estado', 'Revisor', 'Último comentario', 'Datos'];
const COLS_BIT = ['Fecha', 'ID evaluación', 'Usuario', 'Nombre', 'Acción', 'Comentario'];
const ROLES = ['jefe', 'asistente'];
const SESION_SEG = 21600;      // 6 horas (máximo de CacheService)
const MAX_INTENTOS = 5;        // intentos fallidos antes de bloquear
const BLOQUEO_SEG = 900;       // 15 minutos de bloqueo
const MAX_DATOS = 49000;       // límite de una celda de Hojas de Google: 50.000 caracteres

// ---------------- menú de administración (solo dentro de la hoja) ----------------
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Renovaciones AP')
    .addItem('1. Preparar hojas', 'preparar')
    .addItem('2. Agregar usuario o cambiar PIN', 'agregarUsuario')
    .addItem('Desactivar usuario', 'desactivarUsuario')
    .addToUi();
}

function preparar() {
  const ss = SpreadsheetApp.getActive();
  [[HOJA_USUARIOS, COLS_USUARIOS], [HOJA_EVAL, COLS_EVAL], [HOJA_BIT, COLS_BIT]].forEach(([nombre, cols]) => {
    const h = ss.getSheetByName(nombre) || ss.insertSheet(nombre);
    if (h.getLastRow() === 0) h.appendRow(cols);
    h.getRange(1, 1, 1, cols.length).setFontWeight('bold').setBackground('#0a2878').setFontColor('#ffffff');
    h.setFrozenRows(1);
  });
  const ev = ss.getSheetByName(HOJA_EVAL);
  ev.getRange('L:L').setNumberFormat('0.0%');
  ev.getRange('O:O').setNumberFormat('0.0%');
  ev.getRange('J:K').setNumberFormat('#,##0.00');
  ev.getRange('M:M').setNumberFormat('#,##0.00');
  ev.getRange('P:P').setNumberFormat('#,##0.00');
  ss.getSheetByName(HOJA_USUARIOS).hideColumns(5, 2);
  const ui = SpreadsheetApp.getUi();
  ui.alert('Listo. Ahora agregá a los usuarios con "Renovaciones AP → 2. Agregar usuario o cambiar PIN".');
}

function agregarUsuario() {
  const ui = SpreadsheetApp.getUi();
  const pedir = (t, m) => { const r = ui.prompt(t, m, ui.ButtonSet.OK_CANCEL); if (r.getSelectedButton() !== ui.Button.OK) throw new Error('Cancelado'); return r.getResponseText().trim(); };
  try {
    const usuario = pedir('Usuario', 'Usuario de ingreso (por ejemplo, el número de carnet):').toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) return ui.alert('Usuario inválido: usá letras, números, punto o guion (3 a 40).');
    const nombre = pedir('Nombre', 'Nombre completo:');
    const rol = pedir('Rol', 'Rol: escribí "jefe" o "asistente".').toLowerCase();
    if (ROLES.indexOf(rol) < 0) return ui.alert('Rol inválido. Debe ser "jefe" o "asistente".');
    const pin = pedir('PIN', 'PIN de 4 a 8 dígitos (comunicáselo a la persona en privado):');
    if (!/^\d{4,8}$/.test(pin)) return ui.alert('El PIN debe tener de 4 a 8 dígitos.');
    const sal = Utilities.getUuid();
    const h = hoja_(HOJA_USUARIOS);
    const fila = buscarFila_(h, usuario);
    const valores = [[usuario, limpiar_(nombre), rol, 'SI', sal, hash_(pin, sal)]];
    if (fila) h.getRange(fila, 1, 1, 6).setValues(valores); else h.appendRow(valores[0]);
    CacheService.getScriptCache().remove('f:' + usuario);
    ui.alert((fila ? 'Usuario actualizado: ' : 'Usuario creado: ') + usuario + ' (' + rol + ').');
  } catch (e) { if (e.message !== 'Cancelado') throw e; }
}

function desactivarUsuario() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Desactivar usuario', 'Usuario a desactivar:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const h = hoja_(HOJA_USUARIOS);
  const fila = buscarFila_(h, r.getResponseText().trim().toLowerCase());
  if (!fila) return ui.alert('No existe ese usuario.');
  h.getRange(fila, 4).setValue('NO');
  ui.alert('Usuario desactivado. Sus sesiones abiertas vencen en un máximo de 6 horas.');
}

// ---------------- servicio web ----------------
function doGet() {
  return json_({ ok: true, servicio: 'renovaciones-ap' });
}

function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const acciones = { login: login_, yo: yo_, listar: listar_, obtener: obtener_, guardar: guardar_, estado: cambiarEstado_, salir: salir_ };
    const fn = acciones[req.accion];
    if (!fn) throw new Error('Acción no válida.');
    return json_(Object.assign({ ok: true }, fn(req)));
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function login_(req) {
  const usuario = String(req.usuario || '').trim().toLowerCase();
  const pin = String(req.pin || '');
  if (!usuario || !pin) throw new Error('Ingresá usuario y PIN.');
  const cache = CacheService.getScriptCache();
  const fallos = Number(cache.get('f:' + usuario) || 0);
  if (fallos >= MAX_INTENTOS) throw new Error('Usuario bloqueado por intentos fallidos. Probá de nuevo en 15 minutos.');
  const h = hoja_(HOJA_USUARIOS);
  const fila = buscarFila_(h, usuario);
  const u = fila ? h.getRange(fila, 1, 1, 6).getValues()[0] : null;
  if (!u || String(u[3]).toUpperCase() !== 'SI' || hash_(pin, u[4]) !== u[5]) {
    cache.put('f:' + usuario, String(fallos + 1), BLOQUEO_SEG);
    throw new Error('Usuario o PIN incorrecto.');
  }
  cache.remove('f:' + usuario);
  const sesion = { usuario: usuario, nombre: String(u[1]), rol: String(u[2]).toLowerCase() };
  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put('t:' + token, JSON.stringify(sesion), SESION_SEG);
  return { token: token, usuario: sesion };
}

function salir_(req) {
  if (req.token) CacheService.getScriptCache().remove('t:' + req.token);
  return {};
}

function yo_(req) {
  return { usuario: sesion_(req.token) };
}

function listar_(req) {
  sesion_(req.token);
  const h = hoja_(HOJA_EVAL);
  const n = h.getLastRow() - 1;
  if (n < 1) return { evaluaciones: [] };
  const filas = h.getRange(2, 1, n, COLS_EVAL.length - 1).getValues(); // sin la columna Datos
  const evals = filas.filter(f => f[0]).map(f => resumen_(f)).reverse();
  return { evaluaciones: evals };
}

function obtener_(req) {
  sesion_(req.token);
  const h = hoja_(HOJA_EVAL);
  const fila = buscarFila_(h, req.id);
  if (!fila) throw new Error('No existe la evaluación ' + req.id + '.');
  const f = h.getRange(fila, 1, 1, COLS_EVAL.length).getValues()[0];
  const ev = resumen_(f);
  ev.datos = JSON.parse(f[COLS_EVAL.length - 1] || '{}');
  ev.bitacora = bitacora_(req.id);
  return { evaluacion: ev };
}

function guardar_(req) {
  const s = sesion_(req.token);
  const r = req.resumen || {};
  const datos = JSON.stringify(req.datos || {});
  if (datos.length > MAX_DATOS) throw new Error('La evaluación es demasiado grande para guardarse.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const h = hoja_(HOJA_EVAL);
    const ahora = new Date();
    let id = req.id ? String(req.id) : '';
    let fila = id ? buscarFila_(h, id) : 0;
    if (id && !fila) throw new Error('No existe la evaluación ' + id + '.');
    let previo = null;
    if (fila) {
      previo = h.getRange(fila, 1, 1, COLS_EVAL.length).getValues()[0];
      const est = previo[16];
      if (s.rol !== 'jefe' && (est === 'En revisión' || est === 'Aprobada'))
        throw new Error('La evaluación está "' + est + '": solo un jefe puede modificarla.');
    } else {
      id = nuevoId_(h, ahora);
    }
    const estado = previo ? previo[16] : 'Borrador';
    const comentario = limpiar_(String(req.comentario || '').slice(0, 1000));
    const fil = [
      id, previo ? previo[1] : ahora, ahora, previo ? previo[3] : s.nombre, s.nombre,
      limpiar_(r.cliente), limpiar_(r.poliza), limpiar_(r.vigencia), numero_(r.asegurados),
      numero_(r.prima), numero_(r.siniestros), numero_(r.sinComercial), numero_(r.margen),
      limpiar_(r.resultado), numero_(r.incremento), numero_(r.primaSugerida),
      estado, previo ? previo[17] : '', comentario || (previo ? previo[18] : ''), datos
    ];
    if (fila) h.getRange(fila, 1, 1, fil.length).setValues([fil]);
    else { h.appendRow(fil); fila = h.getLastRow(); }
    registrar_(id, s, previo ? 'Actualizó' : 'Creó', comentario);
    return { id: id, estado: estado };
  } finally {
    lock.releaseLock();
  }
}

function cambiarEstado_(req) {
  const s = sesion_(req.token);
  const nuevo = String(req.estado || '');
  const comentario = limpiar_(String(req.comentario || '').slice(0, 1000));
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const h = hoja_(HOJA_EVAL);
    const fila = buscarFila_(h, req.id);
    if (!fila) throw new Error('No existe la evaluación ' + req.id + '.');
    const actual = h.getRange(fila, 17).getValue();
    const permitido = {
      'En revisión': (actual === 'Borrador' || actual === 'Observada'),
      'Aprobada': actual === 'En revisión' && s.rol === 'jefe',
      'Observada': actual === 'En revisión' && s.rol === 'jefe',
      'Borrador': (actual === 'Aprobada' || actual === 'En revisión') && s.rol === 'jefe'
    }[nuevo];
    if (!permitido) throw new Error('No se puede pasar de "' + actual + '" a "' + nuevo + '"' + (s.rol !== 'jefe' ? ' con rol asistente.' : '.'));
    if (nuevo === 'Observada' && !comentario) throw new Error('Escribí la observación para el asistente.');
    h.getRange(fila, 3).setValue(new Date());
    h.getRange(fila, 5).setValue(s.nombre);
    h.getRange(fila, 17).setValue(nuevo);
    if (nuevo === 'Aprobada' || nuevo === 'Observada') h.getRange(fila, 18).setValue(s.nombre);
    if (comentario) h.getRange(fila, 19).setValue(comentario);
    registrar_(req.id, s, { 'En revisión': 'Envió a revisión', 'Aprobada': 'Aprobó', 'Observada': 'Observó', 'Borrador': 'Reabrió' }[nuevo], comentario);
    return { id: req.id, estado: nuevo };
  } finally {
    lock.releaseLock();
  }
}

// ---------------- utilidades ----------------
function sesion_(token) {
  const v = token && CacheService.getScriptCache().get('t:' + token);
  if (!v) throw new Error('SESION: tu sesión venció. Ingresá de nuevo.');
  return JSON.parse(v);
}

function resumen_(f) {
  const fecha = d => d instanceof Date ? d.toISOString() : String(d || '');
  return {
    id: f[0], creada: fecha(f[1]), actualizada: fecha(f[2]), creadaPor: f[3], actualizadaPor: f[4], cliente: f[5], poliza: f[6],
    vigencia: f[7], asegurados: f[8], prima: f[9], siniestros: f[10], sinComercial: f[11], margen: f[12], resultado: f[13],
    incremento: f[14], primaSugerida: f[15], estado: f[16], revisor: f[17], comentario: f[18]
  };
}

function bitacora_(id) {
  const h = hoja_(HOJA_BIT);
  const n = h.getLastRow() - 1;
  if (n < 1) return [];
  return h.getRange(2, 1, n, COLS_BIT.length).getValues().filter(f => f[1] === id)
    .map(f => ({ fecha: f[0] instanceof Date ? f[0].toISOString() : String(f[0]), nombre: f[3], accion: f[4], comentario: f[5] }));
}

function registrar_(id, s, accion, comentario) {
  hoja_(HOJA_BIT).appendRow([new Date(), id, s.usuario, s.nombre, accion, comentario || '']);
}

function nuevoId_(h, ahora) {
  const anio = Utilities.formatDate(ahora, Session.getScriptTimeZone(), 'yyyy');
  const n = h.getLastRow() - 1;
  let max = 0;
  if (n > 0) h.getRange(2, 1, n, 1).getValues().forEach(f => {
    const m = String(f[0]).match(/^EV-(\d{4})-(\d+)$/);
    if (m && m[1] === anio) max = Math.max(max, Number(m[2]));
  });
  return 'EV-' + anio + '-' + ('0000' + (max + 1)).slice(-4);
}

function hoja_(nombre) {
  const h = SpreadsheetApp.getActive().getSheetByName(nombre);
  if (!h) throw new Error('Falta la hoja "' + nombre + '". Ejecutá "Renovaciones AP → 1. Preparar hojas".');
  return h;
}

function buscarFila_(h, clave) {
  const n = h.getLastRow() - 1;
  if (n < 1 || !clave) return 0;
  const col = h.getRange(2, 1, n, 1).getValues();
  for (let i = 0; i < col.length; i++) if (String(col[i][0]) === String(clave)) return i + 2;
  return 0;
}

function hash_(pin, sal) {
  const b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sal + '|' + pin, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(b);
}

// Evita que un texto leído de un archivo se interprete como fórmula en la hoja.
function limpiar_(v) {
  const s = String(v === undefined || v === null ? '' : v).slice(0, 500);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function numero_(v) {
  const n = Number(v);
  return isFinite(n) ? n : '';
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
