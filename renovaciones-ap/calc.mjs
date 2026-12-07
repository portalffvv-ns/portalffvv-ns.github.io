// Motor de evaluación de renovaciones · Accidentes Personales en Grupo.
// Replica la "Planilla de evaluación de cuentas corporativas" (hoja AP) y
// agrega la lectura del kardex (estado de cuenta) y del reporte de siniestralidad.
// Todo corre en el navegador: ningún dato sale del equipo.

export const PARAMETROS_BASE = {
  aps: 4,            // Aporte APS 2% + recargo 2% (sobre producción)
  impuestos: 16,     // IVA 13% + IT 3% (sobre producción)
  reaseguro: 0,      // Cesión a reaseguro (% sobre prima neta de aporte e impuestos)
  comision: 20,      // Comisión intermediario (% sobre prima neta)
  enfModo: 'pct',    // 'pct' = % sobre prima neta · 'monto' = monto fijo
  enfermeria: 20,    // Gastos de enfermería (%)
  enfMonto: 0,       // Gastos de enfermería (monto fijo de la vigencia)
  gastoAdm: 15,      // Gasto administrativo (% sobre prima neta)
  utilidad: 8,       // Utilidad (% sobre prima neta)
  reembolso: 0,      // Reembolso de siniestros (reaseguro)
  margenObjetivo: 0, // Margen adicional exigido (% sobre prima neta)
  proyectar: true,   // Anualizar la siniestralidad según meses transcurridos
  redondeo: 1,       // Redondeo del incremento sugerido (puntos %)
  redondeoTarifa: 1  // Redondeo de la tarifa por asegurado (moneda)
};

// ---------- utilidades ----------
export function num(v) {
  if (v === null || v === undefined) return 0;
  let s = String(v).trim().replace(/\s/g, '');
  if (!s) return 0;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s);
  s = s.replace(/[()\-]/g, '');
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  }
  const n = parseFloat(s);
  return isNaN(n) ? 0 : (neg ? -n : n);
}

export function fecha(s) {
  const m = String(s || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export function mesesEntre(a, b) {
  if (!a || !b) return 0;
  return (b - a) / 86400000 / 30.4375;
}

const r2 = n => Math.round(n * 100) / 100;

// ---------- kardex / estado de cuenta (líneas reconstruidas del PDF) ----------
// Cada línea llega con sus celdas separadas por " | ".
export function leerKardex(lineas) {
  const k = { cliente: '', poliza: '', plan: '', ciudad: '', intermediario: '', moneda: '', estado: '', tipo: '',
    desde: null, hasta: null, generado: null, cuotas: [], anexos: [], totCuotas: null, totAnexos: null, avisos: [] };
  const campo = (celdas, nombre) => {
    const i = celdas.findIndex(c => c.toLowerCase() === nombre.toLowerCase());
    if (i < 0) return '';
    let j = i + 1;
    if (celdas[j] === ':') j++;
    else if (celdas[j] && /^(desde|hasta)$/i.test(celdas[j])) { j++; if (celdas[j] === ':') j++; }
    return (celdas[j] && celdas[j] !== ':' ? celdas[j] : '').trim();
  };
  let seccion = '';
  for (let n = 0; n < lineas.length; n++) {
    const linea = lineas[n];
    const c = linea.split(' | ').map(x => x.trim());
    const t = c.join(' ');
    if (/^cuotas$/i.test(t)) { seccion = 'cuotas'; continue; }
    if (/^anexos$/i.test(t)) { seccion = 'anexos'; continue; }
    if (!k.cliente) k.cliente = campo(c, 'Cliente');
    if (!k.poliza) k.poliza = campo(c, 'Poliza') || campo(c, 'Póliza');
    if (!k.plan) k.plan = campo(c, 'Plan de Seguro');
    if (!k.ciudad) k.ciudad = campo(c, 'Ciudad');
    if (!k.intermediario) k.intermediario = campo(c, 'Intermediario');
    if (!k.moneda) k.moneda = campo(c, 'Moneda Producto');
    if (!k.estado && seccion === '') k.estado = campo(c, 'Estado');
    if (!k.tipo) k.tipo = campo(c, 'Tipo Póliza') || campo(c, 'Tipo Poliza');
    if (c.includes('Vigencia') || c.includes('Desde')) { const d = fecha(campo(c, 'Desde')); if (d) k.desde = d; }
    if (c.includes('Hasta')) { const d = fecha(campo(c, 'Hasta')); if (d) k.hasta = d; }
    const gen = t.match(/Generado el\s*:\s*\w+,?\s*(\d{1,2})\s+(\w+),?\s+(\d{4})/i);
    if (gen) { const mi = MESES.indexOf(gen[2].toLowerCase()); if (mi >= 0) k.generado = new Date(+gen[3], mi, +gen[1]); }

    if (/^Totales/i.test(c[0])) {
      const v = c.slice(1).map(num);
      const tot = { importe: v[0] || 0, pagado: v[1] || 0, saldo: v[2] || 0 };
      if (seccion === 'cuotas') k.totCuotas = tot; else if (seccion === 'anexos') k.totAnexos = tot;
      continue;
    }
    const esMonto = s => /^-?\(?[\d.,]+\)?$/.test(s) && /\d[.,]\d{2}\)?$/.test(s);
    if (seccion === 'cuotas' && /^\d+$/.test(c[0]) && fecha(c[1]) && esMonto(c[2] || '')) {
      k.cuotas.push({ nro: c[0], vence: c[1], importe: num(c[2]), tipo: c[3] || '', estado: c[4] || '',
        pagado: c.filter(esMonto).length >= 3 ? num(c.filter(esMonto)[1]) : 0,
        saldo: num(c.filter(esMonto).slice(-1)[0]) });
    }
    if (seccion === 'anexos' && /^\d+$/.test(c[0]) && /^\d+$/.test(c[1]) && fecha(c[2]) && esMonto(c[3] || '')) {
      const sig = (lineas[n + 1] || '').split(' | ').map(x => x.trim());
      const montos = c.filter(esMonto);
      const textoTipo = c.slice(4).filter(x => !esMonto(x) && !fecha(x) && !/^QR/.test(x) && !/^\d+[A-Z]$/.test(x)).slice(1).join(' ')
        + ' ' + sig.filter(x => !fecha(x) && !/^QR/.test(x) && !/^\d+[A-Z]$/.test(x)).join(' ');
      let importe = num(c[3]);
      const tipo = textoTipo.replace(/\s+/g, ' ').trim();
      if (/exclusi|devoluci|anulaci/i.test(tipo) && importe > 0) importe = -importe;
      k.anexos.push({ nro: c[1], vence: c[2], importe, estado: c[4] || '', tipo,
        pagado: montos.length >= 3 ? num(montos[1]) : 0, saldo: num(montos.slice(-1)[0]) });
    }
  }
  const sum = (a, f) => a.reduce((s, x) => s + x[f], 0);
  k.primaCuotas = k.totCuotas ? k.totCuotas.importe : sum(k.cuotas, 'importe');
  k.primaAnexos = k.anexos.length ? sum(k.anexos, 'importe') : (k.totAnexos ? k.totAnexos.importe : 0);
  k.produccion = r2(k.primaCuotas + k.primaAnexos);
  k.cobrado = r2((k.totCuotas ? k.totCuotas.pagado : sum(k.cuotas, 'pagado')) + (k.totAnexos ? k.totAnexos.pagado : sum(k.anexos, 'pagado')));
  k.saldo = r2((k.totCuotas ? k.totCuotas.saldo : sum(k.cuotas, 'saldo')) + (k.totAnexos ? k.totAnexos.saldo : sum(k.anexos, 'saldo')));
  if (k.totAnexos && k.anexos.length && Math.abs(Math.abs(k.totAnexos.importe) - Math.abs(sum(k.anexos, 'importe'))) > 0.01
      && !k.anexos.some(a => a.importe < 0))
    k.avisos.push('La suma de anexos leída no coincide con el total del kardex: revisá la producción.');
  if (!k.poliza) k.avisos.push('No se encontró el número de póliza en el kardex.');
  if (!k.desde || !k.hasta) k.avisos.push('No se encontró la vigencia (Desde / Hasta) en el kardex.');
  if (!k.produccion) k.avisos.push('No se encontró la prima en el kardex.');
  return k;
}

// ---------- reporte de siniestralidad comercial (TXT separado por tabulaciones) ----------
export function leerSiniestros(texto, polizaFiltro) {
  const filas = texto.replace(/\r/g, '').split('\n').filter(l => l.trim());
  const res = { filas: [], siniestros: [], polizas: [], avisos: [] };
  if (!filas.length) { res.avisos.push('El archivo de siniestralidad está vacío.'); return res; }
  const cab = filas[0].split('\t').map(h => h.trim().toLowerCase());
  const col = n => cab.indexOf(n.toLowerCase());
  const req = ['NroPoliza', 'NroSiniestro', 'Pagado', 'ReclamadosPorLiquidar'];
  const falta = req.filter(n => col(n) < 0);
  if (falta.length) { res.avisos.push('Faltan columnas en el reporte: ' + falta.join(', ')); return res; }
  const get = (c, n) => { const i = col(n); return i >= 0 ? (c[i] || '').trim() : ''; };
  const todas = filas.slice(1).map(l => l.split('\t')).filter(c => get(c, 'NroPoliza'));
  res.polizas = [...new Set(todas.map(c => get(c, 'NroPoliza')))];
  let usar = todas;
  if (polizaFiltro && res.polizas.length) {
    const f = todas.filter(c => get(c, 'NroPoliza') === polizaFiltro);
    if (f.length) usar = f;
    else if (res.polizas.length) res.avisos.push('El reporte de siniestralidad es de otra póliza (' + res.polizas.join(', ') + ') que el kardex (' + polizaFiltro + ').');
  }
  if (res.polizas.length > 1 && polizaFiltro) res.avisos.push('El reporte trae varias pólizas; se tomaron solo los siniestros de ' + polizaFiltro + '.');
  for (const c of usar) {
    const estado = get(c, 'Estado');
    let pagado = num(get(c, 'Pagado'));
    let porLiquidar = num(get(c, 'ReclamadosPorLiquidar'));
    const rechazado = num(get(c, 'Rechazado'));
    const liqPorPagar = num(get(c, 'MontoLiquidadoPorPagar'));
    // Liquidado pero aún no pagado: se reserva como pendiente.
    if (/liquidad/i.test(estado) && !/pagad/i.test(estado) && !pagado && !porLiquidar) porLiquidar = liqPorPagar;
    res.filas.push({
      poliza: get(c, 'NroPoliza'), siniestro: get(c, 'NroSiniestro'), asegurado: get(c, 'Asegurado'), edad: get(c, 'Edad'),
      ocurrencia: get(c, 'FechaOcurrencia'), denuncia: get(c, 'FechaDenuncia'), cobertura: get(c, 'CoberturaAfectada') || get(c, 'CoberturaReclamada'),
      tipo: get(c, 'TipoDeSiniestro'), causa: get(c, 'CausasPrimarias'), estado, monto: num(get(c, 'Monto')),
      pagado, porLiquidar, rechazado, motivo: get(c, 'MotivoRechazoAceptacion'),
      inicio: fecha(get(c, 'InicioVigenciaPoliza')), fin: fecha(get(c, 'TerminoVigenciaPoliza')), contratante: get(c, 'Contratante')
    });
  }
  const mapa = new Map();
  for (const f of res.filas) {
    const s = mapa.get(f.siniestro) || { ...f, monto: 0, pagado: 0, porLiquidar: 0, rechazado: 0, items: 0 };
    s.monto += f.monto; s.pagado += f.pagado; s.porLiquidar += f.porLiquidar; s.rechazado += f.rechazado; s.items++;
    mapa.set(f.siniestro, s);
  }
  res.siniestros = [...mapa.values()].map(s => ({ ...s, monto: r2(s.monto), pagado: r2(s.pagado), porLiquidar: r2(s.porLiquidar), rechazado: r2(s.rechazado) }));
  res.pagados = r2(res.filas.reduce((a, f) => a + f.pagado, 0));
  res.porLiquidar = r2(res.filas.reduce((a, f) => a + f.porLiquidar, 0));
  res.rechazados = r2(res.filas.reduce((a, f) => a + f.rechazado, 0));
  res.reclamado = r2(res.filas.reduce((a, f) => a + f.monto, 0));
  return res;
}

// ---------- planilla de evaluación ----------
export function evaluar(d, p) {
  const P = d.produccion;
  const aps = P * p.aps / 100;
  const imp = P * p.impuestos / 100;
  const PN = P - aps - imp;                                   // Producción neta de aporte e impuestos
  const cesion = PN * p.reaseguro / 100;
  const PNR = PN - cesion;                                    // Prima neta de reaseguro
  const com = PN * p.comision / 100;
  const enf = p.enfModo === 'monto' ? p.enfMonto : PN * p.enfermeria / 100;
  const CP = com + enf;                                       // Costo de producción
  const PNC = PNR - CP;                                       // Producción neta de costos
  const factor = p.proyectar && d.mesesTranscurridos > 0 ? Math.max(1, d.mesesVigencia / d.mesesTranscurridos) : 1;
  const pag = d.pagados * factor, liq = d.porLiquidar * factor;
  const S = pag + liq;                                        // Siniestros (proyectados si corresponde)
  const RTB = PNC - S;
  const RTN = RTB + p.reembolso;
  const gau = PN * (p.gastoAdm + p.utilidad) / 100;
  const M = RTN - gau;                                        // Margen
  const ind = {
    rentTecnica: PN ? RTN / PN : 0,
    rentPrima: PN ? M / PN : 0,
    sinComercial: PN ? S / PN : 0,
    sinTecnica: PN - CP ? S / (PN - CP) : 0,
    sinRetenida: PNC ? (pag - p.reembolso) / PNC : 0,
    gastoAdm: PN ? gau / PN : 0,
    costoProd: PN ? CP / PN : 0
  };

  // Prima mínima para que el margen alcance el objetivo.
  const k = 1 - (p.aps + p.impuestos) / 100;
  const pctVariables = (p.reaseguro + p.comision + (p.enfModo === 'monto' ? 0 : p.enfermeria) + p.gastoAdm + p.utilidad + p.margenObjetivo) / 100;
  const disponible = 1 - pctVariables;                        // Parte de la prima neta que queda para siniestros
  const fijos = S - p.reembolso + (p.enfModo === 'monto' ? p.enfMonto : 0);
  let primaMinima = null, incremento = null, sugerido = null, estado;
  if (disponible <= 0 || k <= 0) {
    estado = 'inviable';
  } else {
    primaMinima = Math.max(0, fijos) / disponible / k;
    incremento = P > 0 ? primaMinima / P - 1 : null;
    const metaMargen = PN * p.margenObjetivo / 100;
    if (M >= metaMargen - 0.005) { estado = 'rentable'; sugerido = 0; }
    else {
      estado = 'incrementar';
      const paso = Math.max(0.1, p.redondeo || 1);
      sugerido = Math.ceil((incremento * 100 - 1e-9) / paso) * paso / 100;
    }
  }
  const sinMaxAdmisible = disponible > 0 ? disponible : 0;    // Siniestralidad comercial máxima (s/ prima neta)

  // Sensibilidad: margen con distintos incrementos (misma siniestralidad).
  const margenCon = inc => {
    const P2 = P * (1 + inc), PN2 = P2 * k;
    return PN2 * disponible + PN2 * p.margenObjetivo / 100 - fijos;
  };
  const pasos = [0, 0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.40, 0.50];
  if (sugerido && !pasos.some(x => Math.abs(x - sugerido) < 1e-9)) pasos.push(sugerido);
  pasos.sort((a, b) => a - b);
  const sensibilidad = pasos.map(inc => {
    const P2 = P * (1 + inc), PN2 = P2 * k, m = margenCon(inc);
    return { inc, prima: P2, margen: m, rentPrima: PN2 ? m / PN2 : 0, sinComercial: PN2 ? S / PN2 : 0, sugerido: sugerido !== null && Math.abs(inc - sugerido) < 1e-9 };
  });

  return { P, aps, imp, PN, cesion, PNR, com, enf, CP, PNC, factor, pag, liq, S, RTB, RTN, gau, M, ind,
    primaMinima, incremento, sugerido, estado, sinMaxAdmisible, sensibilidad,
    primaSugerida: sugerido !== null ? P * (1 + sugerido) : null };
}

// ---------- póliza (condiciones particulares + listado de asegurados) ----------
const esMontoTxt = s => /^-?[\d.,]+$/.test(s || '') && /\d[.,]\d{2}$/.test(s || '');
const fechaLarga = t => {
  const m = String(t).match(/(\d{1,2})\s+de\s+(\w+)\s+de\s+(\d{4})/i);
  if (!m) return null;
  const mi = MESES.indexOf(m[2].toLowerCase());
  return mi >= 0 ? new Date(+m[3], mi, +m[1]) : null;
};
export const normNombre = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');

export function leerPoliza(lineas) {
  const p = { numero: '', contratante: '', nit: '', actividad: '', moneda: '', asegInicial: 0, primaInicial: 0, desde: null, hasta: null,
    grupos: {}, asegurados: [], totalCapital: 0, totalPrima: 0, avisos: [] };
  let seccion = '', grupoCob = '', grupoLista = '', trasFila = false;
  const g = n => (p.grupos[n] = p.grupos[n] || { nombre: n, coberturas: [], asegurados: 0, prima: 0, capital: 0, tarifas: {} });
  for (let i = 0; i < lineas.length; i++) {
    const c = lineas[i].split(' | ').map(x => x.trim());
    const t = c.join(' ');
    if (!p.numero) { const m = t.match(/POL-[A-Z0-9-]+/); if (m) p.numero = m[0]; }
    if (/^I\.\s*CONTRATANTE/i.test(t)) seccion = 'contratante';
    else if (/^II\.\s*ASEGURADOS/i.test(t)) seccion = 'asegurados';
    else if (/^IV\.\s*COBERTURAS/i.test(t)) { seccion = 'coberturas'; continue; }
    else if (/^V\.\s*PRIMA/i.test(t)) seccion = 'prima';
    else if (/^VI+\.\s/i.test(t) && seccion !== 'listado') seccion = '';
    else if (/^LISTADO DE ASEGURADOS/i.test(t)) { seccion = 'listado'; continue; }
    const val = c.length > 1 ? c.slice(1).join(' ') : '';
    if (seccion === 'contratante') {
      if (/^NIT:?$/i.test(c[0])) p.nit = val;
      if (/^NOMBRE:?$/i.test(c[0])) p.contratante = val;
      if (/^ACTIVIDAD:?$/i.test(c[0])) p.actividad = val;
    }
    if (/^CANTIDAD:?$/i.test(c[0])) p.asegInicial = parseInt(val) || 0;
    if (/^PRIMA TOTAL:?$/i.test(c[0])) { p.primaInicial = num(val.replace(/[A-Z$]/gi, '')); p.moneda = p.moneda || (val.match(/^[A-Z$]+/i) || [''])[0]; }
    if (/^Desde el/i.test(t)) p.desde = fechaLarga(t) || p.desde;
    if (/^Hasta el/i.test(t)) p.hasta = fechaLarga(t) || p.hasta;
    if (seccion === 'coberturas') {
      if (/CAPITAL ASEGURADO/i.test(t)) { grupoCob = c[0].replace(/CAPITAL ASEGURADO/i, '').trim() || 'GENERAL'; g(grupoCob); continue; }
      if (esMontoTxt(c[c.length - 1]) && c.length >= 2) {
        if (!grupoCob) { grupoCob = 'GENERAL'; g(grupoCob); }
        const nombre = c[0];
        const sigla = (nombre.match(/\(([A-Z]{2,6})\)/) || [])[1] || (/GASTOS MEDICOS/i.test(nombre) ? 'GM' : '');
        g(grupoCob).coberturas.push({ nombre, sigla, moneda: c.length > 2 ? c[1] : '', capital: num(c[c.length - 1]) });
        if (!p.moneda && c.length > 2) p.moneda = c[1];
      }
    }
    if (seccion === 'listado') {
      const mg = t.match(/^Grupo:\s*(.+)$/i);
      if (mg) { grupoLista = mg[1].trim(); g(grupoLista); continue; }
      if (/^Total$/i.test(c[0])) {
        const v = c.slice(1).filter(esMontoTxt).map(num);
        if (v.length >= 2) { p.totalCapital += v[0]; p.totalPrima += v[1]; }
        continue;
      }
      if (/^\d+$/.test(c[0]) && c.length >= 7 && esMontoTxt(c[3]) && esMontoTxt(c[4]) && fecha(c[5])) {
        p.asegurados.push({ nro: +c[0], nombre: c[1], doc: c[2], capital: num(c[3]), prima: num(c[4]), inicio: c[5], fin: c[6],
          cobertura: c.slice(7).join(' '), grupo: grupoLista || 'GENERAL' });
        trasFila = true;
        continue;
      }
      const ult = p.asegurados[p.asegurados.length - 1];
      const seguida = trasFila; trasFila = false;
      // Solo la línea que sigue a una fila puede completar el nombre o la cobertura de ese asegurado.
      if (seguida && ult && c[0] && !/^(Nro|Documento|PÓLIZA|POLIZA|POL-|Santa Cruz|La Paz|Cochabamba|NACIONAL|FIRMAS|_{3,})/i.test(c[0]) && !/^Grupo:/i.test(c[0])) {
        const esCob = x => /^[A-Z]{2,5}\s+[\d,]+\.\d{2}/.test(x);
        if (esCob(c[0])) ult.cobertura += ' ' + c.join(' ');
        else if (/^[A-ZÑÁÉÍÓÚÜ ]+$/.test(c[0]) && c[0] !== p.contratante && c.length <= 2) { ult.nombre += ' ' + c[0]; if (c[1]) ult.cobertura += ' ' + c[1]; }
      }
    }
  }
  for (const a of p.asegurados) {
    const gr = g(a.grupo);
    gr.asegurados++; gr.prima += a.prima; gr.capital += a.capital;
    gr.tarifas[a.prima] = (gr.tarifas[a.prima] || 0) + 1;
  }
  for (const gr of Object.values(p.grupos)) {
    const t = Object.entries(gr.tarifas).sort((a, b) => b[1] - a[1])[0];
    gr.tarifa = t ? +t[0] : 0;
    gr.prima = r2(gr.prima);
    if (!gr.asegurados && !gr.coberturas.length) delete p.grupos[gr.nombre];
  }
  p.nAsegurados = p.asegurados.length;
  const sumP = r2(p.asegurados.reduce((s, a) => s + a.prima, 0));
  if (!p.totalPrima) p.totalPrima = sumP;
  if (!p.totalCapital) p.totalCapital = r2(p.asegurados.reduce((s, a) => s + a.capital, 0));
  if (p.asegurados.length && Math.abs(sumP - p.totalPrima) > 0.01) p.avisos.push(`La suma de primas del listado (${sumP}) no coincide con el total de la póliza (${p.totalPrima}).`);
  if (!p.numero) p.avisos.push('No se encontró el número de póliza en el PDF de la póliza.');
  if (!p.asegurados.length) p.avisos.push('No se encontró el listado de asegurados en la póliza.');
  return p;
}

// Propuesta de renovación por grupo y control de siniestros contra los capitales de la póliza.
// Siniestros por asegurado y cobertura contra el capital contratado (no depende de los parámetros).
export function consumoSiniestros(pol, sin) {
  const consumo = [];
  if (!pol || !sin || !sin.filas) return consumo;
  const idx = new Map((pol.asegurados || []).map(a => [normNombre(a.nombre), a]));
  const m = new Map();
  for (const f of sin.filas) {
    const k = normNombre(f.asegurado) + '|' + f.cobertura;
    const x = m.get(k) || { asegurado: f.asegurado, cobertura: f.cobertura, monto: 0, siniestros: new Set() };
    x.monto += f.pagado + f.porLiquidar; x.siniestros.add(f.siniestro); m.set(k, x);
  }
  for (const x of m.values()) {
    const a = idx.get(normNombre(x.asegurado));
    const gr = a ? pol.grupos[a.grupo] : Object.values(pol.grupos)[0];
    const cob = gr && gr.coberturas.find(c => c.nombre.toUpperCase() === String(x.cobertura).toUpperCase()
      || (c.sigla === 'GM' && /GASTOS MEDICOS/i.test(x.cobertura)) || (c.sigla && new RegExp('\\(' + c.sigla + '\\)').test(x.cobertura)));
    consumo.push({ asegurado: x.asegurado, enPoliza: !!a, grupo: a?.grupo || '', cobertura: x.cobertura, siniestros: x.siniestros.size,
      monto: r2(x.monto), capital: cob ? cob.capital : 0, uso: cob && cob.capital ? x.monto / cob.capital : null });
  }
  return consumo.sort((a, b) => b.monto - a.monto);
}

export function analizarPoliza(pol, sin, e, redondeoTarifa = 1) {
  if (!pol || !pol.nAsegurados) return null;
  const inc = e.estado === 'incrementar' ? e.sugerido : 0;
  const paso = redondeoTarifa > 0 ? redondeoTarifa : 0.01;
  const grupos = Object.values(pol.grupos).filter(gr => gr.asegurados).map(gr => {
    const nueva = inc > 0 ? Math.ceil(gr.tarifa * (1 + inc) / paso - 1e-9) * paso : gr.tarifa;
    return { ...gr, tarifaNueva: r2(nueva), primaNueva: r2(nueva * gr.asegurados),
      tasa: gr.capital ? gr.prima / gr.capital * 1000 : 0, gm: (gr.coberturas.find(c => c.sigla === 'GM') || {}).capital || 0 };
  });
  const primaNueva = r2(grupos.reduce((s, gr) => s + gr.primaNueva, 0));
  const primaActual = r2(grupos.reduce((s, gr) => s + gr.prima, 0));
  const n = pol.nAsegurados;
  const consumo = pol.consumo || consumoSiniestros(pol, sin);
  const nSin = sin && sin.siniestros ? sin.siniestros.length : 0;
  return {
    grupos, primaActual, primaNueva, incEfectivo: primaActual ? primaNueva / primaActual - 1 : 0, n,
    frecuencia: n ? nSin / n * (e.factor || 1) : 0,
    costoPorAsegurado: n ? e.S / n : 0,
    primaPorAsegurado: n ? e.P / n : 0,
    riesgoAdmisiblePorAsegurado: n ? e.PN * e.sinMaxAdmisible / n : 0,
    consumo, noEncontrados: consumo.filter(c => !c.enPoliza).map(c => c.asegurado)
  };
}
