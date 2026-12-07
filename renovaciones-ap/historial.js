// Historial de evaluaciones: modo "equipo" (Apps Script + Hoja de Google, con usuario y PIN)
// o modo "local" (solo en este navegador) cuando no hay enlace configurado.
import { HISTORIAL_URL } from './config.js';

const URL_OK = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(HISTORIAL_URL);
export const modo = URL_OK ? 'equipo' : 'local';
export const configInvalida = !!HISTORIAL_URL && !URL_OK;

const K_SESION = 'renovAP.sesion';
const K_LOCAL = 'renovAP.historial.v1';

export class ErrorSesion extends Error {}

// ---------- modo equipo ----------
let sesion = null;
try { sesion = JSON.parse(sessionStorage.getItem(K_SESION) || 'null'); } catch { }

async function llamar(accion, datos = {}) {
  let r;
  try {
    r = await fetch(HISTORIAL_URL, { method: 'POST', redirect: 'follow', body: JSON.stringify({ accion, token: sesion?.token, ...datos }) });
  } catch {
    throw new Error('No hay conexión con el historial. Revisá internet e intentá de nuevo.');
  }
  let j;
  try { j = await r.json(); } catch { throw new Error('El historial respondió algo inesperado. Revisá el enlace configurado.'); }
  if (!j.ok) {
    if (/^SESION:/.test(j.error)) { cerrarLocal(); throw new ErrorSesion(j.error.replace(/^SESION:\s*/, '')); }
    throw new Error(j.error || 'Error del historial.');
  }
  return j;
}
function cerrarLocal() { sesion = null; sessionStorage.removeItem(K_SESION); }

// ---------- modo local ----------
const leerLocal = () => { try { return JSON.parse(localStorage.getItem(K_LOCAL) || '[]'); } catch { return []; } };
const escribirLocal = l => localStorage.setItem(K_LOCAL, JSON.stringify(l));
const USUARIO_LOCAL = { usuario: 'local', nombre: 'Este equipo', rol: 'jefe' };

export const historial = {
  modo,
  usuario: () => modo === 'local' ? USUARIO_LOCAL : sesion?.usuario || null,
  conectado: () => modo === 'local' || !!sesion,

  async ingresar(usuario, pin) {
    const j = await llamar('login', { usuario, pin });
    sesion = { token: j.token, usuario: j.usuario };
    sessionStorage.setItem(K_SESION, JSON.stringify(sesion));
    return j.usuario;
  },
  async salir() {
    if (modo === 'equipo' && sesion) { try { await llamar('salir'); } catch { } }
    cerrarLocal();
  },

  async listar() {
    if (modo === 'local') return leerLocal().map(({ datos, bitacora, ...r }) => r).reverse();
    return (await llamar('listar')).evaluaciones;
  },

  async obtener(id) {
    if (modo === 'local') {
      const e = leerLocal().find(x => x.id === id);
      if (!e) throw new Error('No existe la evaluación ' + id);
      return e;
    }
    return (await llamar('obtener', { id })).evaluacion;
  },

  async guardar({ id, resumen, datos, comentario }) {
    if (modo === 'equipo') return llamar('guardar', { id, resumen, datos, comentario });
    const l = leerLocal(), ahora = new Date().toISOString();
    let e = id && l.find(x => x.id === id);
    if (id && !e) throw new Error('No existe la evaluación ' + id);
    if (!e) {
      const anio = new Date().getFullYear();
      const max = l.reduce((m, x) => { const r = String(x.id).match(/^EV-(\d{4})-(\d+)$/); return r && +r[1] === anio ? Math.max(m, +r[2]) : m; }, 0);
      e = { id: `EV-${anio}-${String(max + 1).padStart(4, '0')}`, creada: ahora, creadaPor: USUARIO_LOCAL.nombre, estado: 'Borrador', revisor: '', bitacora: [] };
      l.push(e);
    }
    Object.assign(e, resumen, { actualizada: ahora, actualizadaPor: USUARIO_LOCAL.nombre, datos });
    if (comentario) e.comentario = comentario;
    e.bitacora.push({ fecha: ahora, nombre: USUARIO_LOCAL.nombre, accion: e.bitacora.length ? 'Actualizó' : 'Creó', comentario: comentario || '' });
    escribirLocal(l);
    return { id: e.id, estado: e.estado };
  },

  async estado(id, estado, comentario) {
    if (modo === 'equipo') return llamar('estado', { id, estado, comentario });
    const l = leerLocal(), e = l.find(x => x.id === id);
    if (!e) throw new Error('No existe la evaluación ' + id);
    if (estado === 'Observada' && !comentario) throw new Error('Escribí la observación.');
    e.estado = estado; e.actualizada = new Date().toISOString();
    if (estado === 'Aprobada' || estado === 'Observada') e.revisor = USUARIO_LOCAL.nombre;
    if (comentario) e.comentario = comentario;
    e.bitacora.push({ fecha: e.actualizada, nombre: USUARIO_LOCAL.nombre, accion: { 'En revisión': 'Envió a revisión', 'Aprobada': 'Aprobó', 'Observada': 'Observó', 'Borrador': 'Reabrió' }[estado], comentario: comentario || '' });
    escribirLocal(l);
    return { id, estado };
  },

  async borrarLocal(id) {
    if (modo !== 'local') throw new Error('En modo equipo las evaluaciones no se borran desde aquí.');
    escribirLocal(leerLocal().filter(x => x.id !== id));
  }
};
