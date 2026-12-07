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
  redondeo: 1        // Redondeo del incremento sugerido (puntos %)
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
