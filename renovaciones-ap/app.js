import { PARAMETROS_BASE, leerKardex, leerSiniestros, evaluar, mesesEntre, num } from './calc.mjs';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 2) => (n === null || n === undefined || isNaN(n)) ? '—' : (Math.abs(n) < 0.005 ? 0 : n).toLocaleString('es-BO', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (n, d = 1) => (n === null || n === undefined || isNaN(n)) ? '—' : (n * 100).toLocaleString('es-BO', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
const iso = d => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
const deIso = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const dmy = d => d ? d.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';

const estado = { kardex: null, sin: null, sinTexto: null, sinNombre: '', ultimo: null };
const CLAVE = 'renovAP.parametros.v1'; // solo se guardan los parámetros, nunca datos de clientes
const PARAM_IDS = ['aps', 'impuestos', 'reaseguro', 'reembolso', 'comision', 'enfModo', 'enfermeria', 'enfMonto', 'gastoAdm', 'utilidad', 'margenObjetivo', 'redondeo'];

// ---------- parámetros ----------
function cargarParametros() {
  let p = { ...PARAMETROS_BASE };
  try { Object.assign(p, JSON.parse(localStorage.getItem(CLAVE) || '{}')); } catch { }
  for (const k of PARAM_IDS) $(k).value = p[k];
  toggleEnf();
}
function leerParametros() {
  const p = {};
  for (const k of PARAM_IDS) p[k] = k === 'enfModo' ? $(k).value : num($(k).value);
  p.proyectar = $('proyectar').checked;
  try { localStorage.setItem(CLAVE, JSON.stringify(p)); } catch { }
  return p;
}
function toggleEnf() {
  const m = $('enfModo').value === 'monto';
  $('rowEnfPct').classList.toggle('hide', m);
  $('rowEnfMonto').classList.toggle('hide', !m);
}

// ---------- PDF (pdf.js local) ----------
let pdfjs = null;
async function lineasPdf(buffer) {
  if (!pdfjs) {
    pdfjs = await import('./vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
  }
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const lineas = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const filas = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4];
      let f = filas.find(r => Math.abs(r.y - y) < 2.5);
      if (!f) { f = { y, items: [] }; filas.push(f); }
      f.items.push({ x, s: it.str.trim() });
    }
    filas.sort((a, b) => b.y - a.y);
    for (const f of filas) { f.items.sort((a, b) => a.x - b.x); lineas.push(f.items.map(i => i.s).join(' | ')); }
  }
  return lineas;
}

async function cargarKardex(file) {
  $('tKardex').textContent = 'Leyendo ' + file.name + '…';
  try {
    const k = leerKardex(await lineasPdf(await file.arrayBuffer()));
    estado.kardex = k;
    $('dropKardex').classList.add('ok');
    $('tKardex').textContent = file.name;
    $('resKardex').innerHTML = `<b>${esc(k.cliente || 'Cliente sin nombre')}</b><br>${esc(k.poliza)} · ${dmy(k.desde)} al ${dmy(k.hasta)}<br>
      Cuotas ${fmt(k.primaCuotas)} + ${k.anexos.length} anexos ${fmt(k.primaAnexos)} = <b>${esc(k.moneda || '')} ${fmt(k.produccion)}</b> · saldo ${fmt(k.saldo)}`;
    $('produccion').value = k.produccion.toFixed(2);
    if (k.desde) $('desde').value = iso(k.desde);
    if (k.hasta) $('hasta').value = iso(k.hasta);
    if (!$('corte').value && k.generado) $('corte').value = iso(k.generado);
    if (estado.sinTexto) procesarSiniestros();
  } catch (e) {
    console.error(e);
    $('dropKardex').classList.remove('ok');
    $('tKardex').textContent = 'No se pudo leer el PDF (' + e.message + '). Cargá la producción a mano en el paso 3.';
  }
  recalcular();
}

async function cargarSiniestros(file) {
  const buf = await file.arrayBuffer();
  let texto = new TextDecoder('utf-8').decode(buf);
  if (texto.includes('�')) texto = new TextDecoder('windows-1252').decode(buf); // reportes del sistema vienen en ANSI
  estado.sinTexto = texto;
  estado.sinNombre = file.name;
  $('dropSin').classList.add('ok');
  $('tSin').textContent = file.name;
  const m = file.name.match(/(20\d{2})(\d{2})(\d{2})\d{0,4}_/); // 202612071630_Reporte...
  if (m) $('corte').value = `${m[1]}-${m[2]}-${m[3]}`;
  procesarSiniestros();
  recalcular();
}

function procesarSiniestros() {
  const s = leerSiniestros(estado.sinTexto, estado.kardex?.poliza);
  estado.sin = s;
  $('pagados').value = (s.pagados || 0).toFixed(2);
  $('porLiquidar').value = (s.porLiquidar || 0).toFixed(2);
  $('resSin').innerHTML = s.filas.length
    ? `<b>${s.siniestros.length} siniestro(s)</b> en ${s.filas.length} registro(s)<br>Pagado ${fmt(s.pagados)} · por liquidar ${fmt(s.porLiquidar)} · rechazado ${fmt(s.rechazados)}`
    : 'Sin siniestros registrados para la póliza.';
  const f = s.filas[0];
  if (f && !$('desde').value && f.inicio) $('desde').value = iso(f.inicio);
  if (f && !$('hasta').value && f.fin) $('hasta').value = iso(f.fin);
}

// ---------- cálculo y presentación ----------
function recalcular() {
  const p = leerParametros();
  const desde = deIso($('desde').value), hasta = deIso($('hasta').value), corte = deIso($('corte').value) || new Date();
  const d = {
    produccion: num($('produccion').value), pagados: num($('pagados').value), porLiquidar: num($('porLiquidar').value),
    mesesVigencia: desde && hasta ? mesesEntre(desde, hasta) : 12,
    mesesTranscurridos: desde ? Math.min(mesesEntre(desde, corte), desde && hasta ? mesesEntre(desde, hasta) : 12) : 12
  };
  const av = [...(estado.kardex?.avisos || []), ...(estado.sin?.avisos || [])];
  if (p.proyectar && d.mesesTranscurridos > 0 && d.mesesTranscurridos < 6)
    av.push(`Solo transcurrieron ${fmt(d.mesesTranscurridos, 1)} meses de vigencia: la proyección de siniestros es poco confiable, usala con criterio.`);
  if (desde && corte < desde) av.push('La fecha de corte es anterior al inicio de vigencia.');
  if (estado.kardex?.saldo > 0) av.push(`El kardex tiene saldo pendiente de cobro: ${fmt(estado.kardex.saldo)}. Regularizalo antes de renovar.`);
  $('avisos').innerHTML = av.map(a => `<li>${esc(a)}</li>`).join('');

  if (!d.produccion) { $('resultado').classList.add('hide'); return; }
  const e = evaluar(d, p);
  estado.ultimo = { d, p, e, desde, hasta, corte };
  pintar(estado.ultimo);
  $('resultado').classList.remove('hide');
}

function pintar({ d, p, e, desde, hasta, corte }) {
  const k = estado.kardex || {};
  const mon = k.moneda ? (k.moneda.toLowerCase().startsWith('bol') ? 'Bs' : k.moneda.toLowerCase().startsWith('d') ? 'US$' : k.moneda) : 'Bs';
  $('ficha').innerHTML = [
    ['Contratante', k.cliente || estado.sin?.filas[0]?.contratante?.trim() || '—'], ['Póliza', k.poliza || estado.sin?.polizas?.[0] || '—'],
    ['Plan', k.plan || 'Accidentes Personales en Grupo'], ['Intermediario', k.intermediario || '—'],
    ['Vigencia', `${dmy(desde)} al ${dmy(hasta)}`], ['Corte de siniestralidad', `${dmy(corte)} (${fmt(d.mesesTranscurridos, 1)} meses)`]
  ].map(([a, b]) => `<div><span>${a}:</span> <b>${esc(b)}</b></div>`).join('');

  const v = $('veredicto');
  v.className = 'veredicto ' + e.estado;
  if (e.estado === 'rentable') {
    v.innerHTML = `<div><h2>✔ Cuenta rentable · renovar sin incremento</h2>
      <p>Con la siniestralidad ${e.factor > 1 ? 'proyectada' : 'actual'} el margen es <b>${mon} ${fmt(e.M)}</b> (${pct(e.ind.rentPrima)} de la prima neta), después de cubrir costos, gastos y utilidad.
      La prima mínima técnica es ${mon} ${fmt(e.primaMinima)}: hay una holgura de <b>${pct(-e.incremento)}</b> sobre la prima actual para negociar condiciones o retener la cuenta.</p></div>
      <div class="big">0%<small>incremento requerido</small></div>`;
  } else if (e.estado === 'incrementar') {
    v.innerHTML = `<div><h2>▲ Cuenta no rentable · incrementar la prima</h2>
      <p>El margen es <b class="neg">${mon} ${fmt(e.M)}</b> (${pct(e.ind.rentPrima)} de la prima neta). Para cubrir siniestros, costos, gastos y utilidad la prima debe pasar de
      ${mon} ${fmt(e.P)} a por lo menos <b>${mon} ${fmt(e.primaMinima)}</b> (+${pct(e.incremento, 2)}).
      Prima de renovación sugerida: <b>${mon} ${fmt(e.primaSugerida)}</b>.</p></div>
      <div class="big">+${pct(e.sugerido, (p.redondeo % 1) ? 1 : 0)}<small>incremento sugerido</small></div>`;
  } else {
    v.innerHTML = `<div><h2>⚠ Estructura de costos inviable</h2><p>Los porcentajes de reaseguro, comisión, enfermería, gastos y utilidad suman 100% o más de la prima neta: ningún incremento vuelve rentable la cuenta. Revisá los parámetros.</p></div>`;
  }

  const sc = e.ind.sinComercial, max = e.sinMaxAdmisible;
  const color = sc <= max * 0.85 ? 'var(--ok)' : sc <= max ? 'var(--warn)' : 'var(--bad)';
  $('kpis').innerHTML = `
    <div class="kpi"><div class="l">Siniestralidad comercial ${e.factor > 1 ? '(proyectada)' : ''}</div><div class="v" style="color:${color}">${pct(sc)}</div>
      <div class="s">Máxima admisible: <b>${pct(max)}</b> de la prima neta</div>
      <div class="bar"><i style="width:${Math.min(100, sc * 100)}%;background:${color}"></i><em style="left:${Math.min(100, max * 100)}%"></em></div></div>
    <div class="kpi"><div class="l">Siniestros ${e.factor > 1 ? 'proyectados a 12 meses' : 'de la vigencia'}</div><div class="v">${mon} ${fmt(e.S)}</div>
      <div class="s">Reales al corte: ${mon} ${fmt(d.pagados + d.porLiquidar)}${e.factor > 1 ? ` · factor ×${fmt(e.factor, 2)}` : ''}</div></div>
    <div class="kpi"><div class="l">Margen</div><div class="v ${e.M < 0 ? 'neg' : 'pos'}">${mon} ${fmt(e.M)}</div>
      <div class="s">Rentabilidad sobre prima: ${pct(e.ind.rentPrima)}</div></div>
    <div class="kpi"><div class="l">Prima actual → mínima técnica</div><div class="v">${mon} ${fmt(e.P, 0)} → ${fmt(e.primaMinima, 0)}</div>
      <div class="s">${e.incremento > 0 ? '<span class="neg">Faltan ' + mon + ' ' + fmt(e.primaMinima - e.P) + '</span>' : '<span class="pos">Sobran ' + mon + ' ' + fmt(e.P - e.primaMinima) + '</span>'}</div></div>`;

  const filas = [
    [401, 'Producción', e.P], ['', 'Tasa de reaseguro', null, pct(p.reaseguro / 100)],
    [pct(p.aps / 100, 0), 'Aporte APS y recargos', -e.aps], [pct(p.impuestos / 100, 0), 'Impuestos', -e.imp],
    ['', 'Producción neta de aporte e impuestos', e.PN, null, 'tot'],
    [507, 'Cesión a reaseguro', -e.cesion], ['', 'PRIMA NETA DE REASEGURO', e.PNR, null, 'tot'],
    [509, 'Costo de producción', -e.CP],
    [pct(p.comision / 100, 0), '   Comisión intermediario', -e.com],
    [p.enfModo === 'monto' ? 'fijo' : pct(p.enfermeria / 100, 0), '   Gastos de enfermería', -e.enf],
    ['', 'PRODUCCIÓN NETA DE COSTOS', e.PNC, null, 'tot'],
    [511, 'Siniestros' + (e.factor > 1 ? ` (proyectados ×${fmt(e.factor, 2)})` : ''), -e.S],
    ['', '   Pagados', -e.pag], ['', '   Reclamados por liquidar', -e.liq],
    ['', 'RESULTADO TÉCNICO BRUTO', e.RTB, null, 'tot'],
    ['', 'Reembolso de siniestros', p.reembolso],
    ['', 'RESULTADO TÉCNICO NETO', e.RTN, null, 'tot'],
    [pct((p.gastoAdm + p.utilidad) / 100, 0), `Gastos de adm. y utilidad (adm. ${fmt(p.gastoAdm, 0)}% + util. ${fmt(p.utilidad, 0)}%)`, -e.gau],
    ['', 'MARGEN', e.M, null, 'hl']
  ];
  const ind = [
    ['Rentabilidad técnica', e.ind.rentTecnica], ['Rentabilidad sobre prima (margen)', e.ind.rentPrima],
    ['Siniestralidad comercial', e.ind.sinComercial], ['Siniestralidad técnica', e.ind.sinTecnica],
    ['Siniestralidad retenida', e.ind.sinRetenida], ['Gasto de administración efectivo', e.ind.gastoAdm],
    ['Costos de producción s/primas', e.ind.costoProd]
  ];
  $('pPlanilla').innerHTML = `<h2>Planilla de evaluación de cuentas corporativas · Accidentes Personales</h2>
    <div class="grid g3" style="grid-template-columns:minmax(0,3fr) minmax(0,2fr)">
    <table><thead><tr><th>PUC / %</th><th>Concepto</th><th class="n">${mon}</th></tr></thead><tbody>
    ${filas.map(([a, b, c, t, cls]) => `<tr class="${cls || ''}"><td class="puc">${esc(a)}</td><td>${esc(b).replace(/^ {3}/, '&nbsp;&nbsp;&nbsp;&nbsp;')}</td><td class="n ${c < 0 && cls ? 'neg' : ''}">${t ?? fmt(c)}</td></tr>`).join('')}
    </tbody></table>
    <table><thead><tr><th>Indicadores de control</th><th class="n">%</th></tr></thead><tbody>
    ${ind.map(([a, b]) => `<tr><td>${a}</td><td class="n">${pct(b)}</td></tr>`).join('')}
    <tr class="tot"><td>Siniestralidad comercial máxima admisible</td><td class="n">${pct(e.sinMaxAdmisible)}</td></tr>
    </tbody></table></div>`;

  $('pSens').innerHTML = `<h2>Escenarios de prima para la renovación</h2>
    <p class="mini">Margen que deja cada incremento con la misma siniestralidad${e.factor > 1 ? ' proyectada' : ''}. Sirve para negociar con el cliente y el intermediario.</p>
    <table><thead><tr><th>Incremento</th><th class="n">Prima ${mon}</th><th class="n">Siniestralidad comercial</th><th class="n">Margen ${mon}</th><th class="n">Rentab. s/prima</th><th>Resultado</th></tr></thead><tbody>
    ${e.sensibilidad.map(s => `<tr class="${s.sugerido && e.estado === 'incrementar' ? 'sel' : ''}"><td>${s.inc ? '+' + pct(s.inc, s.inc * 100 % 1 ? 1 : 0) : 'Prima actual'}${s.sugerido && e.estado === 'incrementar' ? ' · sugerido' : ''}</td>
      <td class="n">${fmt(s.prima)}</td><td class="n">${pct(s.sinComercial)}</td><td class="n ${s.margen < -0.005 ? 'neg' : 'pos'}">${fmt(s.margen)}</td><td class="n">${pct(s.rentPrima)}</td>
      <td>${s.margen >= -0.005 ? '<span class="pos">Rentable</span>' : '<span class="neg">Pérdida</span>'}</td></tr>`).join('')}
    </tbody></table>`;

  const s = estado.sin;
  if (s && s.siniestros.length) {
    const porCausa = {};
    for (const x of s.siniestros) { const c = x.causa || 'Sin causa'; porCausa[c] = porCausa[c] || { n: 0, m: 0 }; porCausa[c].n++; porCausa[c].m += x.pagado + x.porLiquidar; }
    $('pSin').innerHTML = `<h2>Detalle de siniestros (${s.siniestros.length})</h2>
      <table><thead><tr><th>Siniestro</th><th>Asegurado</th><th>Edad</th><th>Ocurrencia</th><th>Cobertura</th><th>Causa</th><th>Estado</th><th class="n">Pagado</th><th class="n">Por liquidar</th><th class="n">Rechazado</th></tr></thead><tbody>
      ${s.siniestros.map(x => `<tr><td>${esc(x.siniestro)}</td><td>${esc(x.asegurado)}</td><td>${esc(x.edad)}</td><td>${esc(x.ocurrencia)}</td><td>${esc(x.cobertura)}</td><td>${esc(x.causa)}</td><td>${esc(x.estado)}</td>
        <td class="n">${fmt(x.pagado)}</td><td class="n">${fmt(x.porLiquidar)}</td><td class="n">${fmt(x.rechazado)}</td></tr>`).join('')}
      <tr class="tot"><td colspan="7">Total</td><td class="n">${fmt(s.pagados)}</td><td class="n">${fmt(s.porLiquidar)}</td><td class="n">${fmt(s.rechazados)}</td></tr></tbody></table>
      <h2 style="margin-top:16px">Por causa</h2>
      <table><thead><tr><th>Causa</th><th class="n">Siniestros</th><th class="n">Monto ${mon}</th></tr></thead><tbody>
      ${Object.entries(porCausa).sort((a, b) => b[1].m - a[1].m).map(([c, x]) => `<tr><td>${esc(c)}</td><td class="n">${x.n}</td><td class="n">${fmt(x.m)}</td></tr>`).join('')}</tbody></table>
      <p class="nota">Costo promedio por siniestro: ${mon} ${fmt((s.pagados + s.porLiquidar) / s.siniestros.length)}.</p>`;
  } else {
    $('pSin').innerHTML = `<h2>Detalle de siniestros</h2><p class="mini">${s ? 'El reporte no trae siniestros para esta póliza.' : 'No se cargó el reporte de siniestralidad: se usan los montos ingresados en el paso 3.'}</p>`;
  }

  if (k.poliza) {
    $('pKar').innerHTML = `<h2>Kardex · estado de cuenta</h2>
      <table><thead><tr><th>Concepto</th><th class="n">Importe</th><th class="n">Pagado</th><th class="n">Saldo</th></tr></thead><tbody>
      <tr><td>Cuotas (${k.cuotas.length})</td><td class="n">${fmt(k.primaCuotas)}</td><td class="n">${fmt(k.totCuotas?.pagado)}</td><td class="n">${fmt(k.totCuotas?.saldo)}</td></tr>
      <tr><td>Anexos (${k.anexos.length})</td><td class="n">${fmt(k.primaAnexos)}</td><td class="n">${fmt(k.totAnexos?.pagado ?? 0)}</td><td class="n">${fmt(k.totAnexos?.saldo ?? 0)}</td></tr>
      <tr class="tot"><td>Total producción</td><td class="n">${fmt(k.produccion)}</td><td class="n">${fmt(k.cobrado)}</td><td class="n">${fmt(k.saldo)}</td></tr></tbody></table>
      ${k.anexos.length ? `<h2 style="margin-top:16px">Anexos</h2><table><thead><tr><th>N°</th><th>Vencimiento</th><th>Tipo</th><th>Estado</th><th class="n">Importe</th></tr></thead><tbody>
      ${k.anexos.map(a => `<tr><td>${esc(a.nro)}</td><td>${esc(a.vence)}</td><td>${esc(a.tipo)}</td><td>${esc(a.estado)}</td><td class="n">${fmt(a.importe)}</td></tr>`).join('')}</tbody></table>` : ''}`;
  } else {
    $('pKar').innerHTML = `<h2>Kardex</h2><p class="mini">No se cargó el kardex: se usa la producción ingresada en el paso 3.</p>`;
  }
}

// ---------- descarga a Excel (SpreadsheetML: abre directo en Excel, sin problemas de coma/punto) ----------
function descargarExcel() {
  const u = estado.ultimo; if (!u) return;
  const { e, p, d } = u, k = estado.kardex || {};
  const x = s => esc(s);
  const fila = (...cs) => '<Row>' + cs.map(c => c === null || c === undefined ? '<Cell/>' :
    typeof c === 'number' ? `<Cell ss:StyleID="n"><Data ss:Type="Number">${Math.round(c * 100) / 100}</Data></Cell>` :
    c && c.pct !== undefined ? `<Cell ss:StyleID="p"><Data ss:Type="Number">${c.pct}</Data></Cell>` :
    `<Cell><Data ss:Type="String">${x(c)}</Data></Cell>`).join('') + '</Row>';
  const P = v => ({ pct: v });
  const rows = [
    fila('PLANILLA DE EVALUACIÓN DE CUENTAS CORPORATIVAS'), fila(),
    fila('CUENTA:', k.cliente || ''), fila('RAMO:', 'ACCIDENTES PERSONALES'), fila('Póliza', k.poliza || ''),
    fila('Vigencia', `${dmy(u.desde)} al ${dmy(u.hasta)}`), fila('Corte siniestralidad', dmy(u.corte)), fila('Meses transcurridos', d.mesesTranscurridos), fila(),
    fila(401, 'Producción', e.P), fila(P(p.aps / 100), 'Aporte APS y recargos', e.aps), fila(P(p.impuestos / 100), 'Impuestos', e.imp),
    fila(null, 'Producción neta de aporte e impuestos', e.PN), fila(507, 'Cesión a reaseguro', e.cesion), fila(null, 'PRIMA NETA DE REASEGURO', e.PNR),
    fila(509, 'Costo de producción', e.CP), fila(P(p.comision / 100), 'Comisión intermediario', e.com), fila(p.enfModo === 'monto' ? 'fijo' : P(p.enfermeria / 100), 'Gastos de enfermería', e.enf),
    fila(null, 'PRODUCCIÓN NETA DE COSTOS', e.PNC), fila(511, 'Siniestros', e.S), fila(null, 'Pagados', e.pag), fila(null, 'Reclamados por liquidar', e.liq),
    fila(null, 'Factor de proyección', e.factor), fila(null, 'RESULTADO TÉCNICO BRUTO', e.RTB), fila(null, 'Reembolso de siniestros', p.reembolso),
    fila(null, 'RESULTADO TÉCNICO NETO', e.RTN), fila(P((p.gastoAdm + p.utilidad) / 100), 'Gastos de Adm y Utilidad', e.gau), fila(null, 'MARGEN', e.M), fila(),
    fila('INDICADORES DE CONTROL'), fila(null, 'Rentabilidad Técnica', P(e.ind.rentTecnica)), fila(null, 'Rentabilidad sobre Prima', P(e.ind.rentPrima)),
    fila(null, 'Siniestralidad Comercial', P(e.ind.sinComercial)), fila(null, 'Siniestralidad Técnica', P(e.ind.sinTecnica)), fila(null, 'Siniestralidad Retenida', P(e.ind.sinRetenida)),
    fila(null, 'Gasto de Administración Efectivo', P(e.ind.gastoAdm)), fila(null, 'Costos de Producción s/primas', P(e.ind.costoProd)), fila(),
    fila('RESULTADO'), fila(null, 'Estado', e.estado === 'rentable' ? 'RENTABLE' : e.estado === 'incrementar' ? 'INCREMENTAR PRIMA' : 'INVIABLE'),
    fila(null, 'Prima mínima técnica', e.primaMinima), fila(null, 'Incremento necesario', P(Math.max(0, e.incremento || 0))),
    fila(null, 'Incremento sugerido', P(e.sugerido || 0)), fila(null, 'Prima de renovación sugerida', e.primaSugerida), fila(),
    fila('ESCENARIOS'), fila('Incremento', 'Prima', 'Siniestralidad comercial', 'Margen', 'Rentab. s/prima'),
    ...e.sensibilidad.map(s => fila(P(s.inc), s.prima, P(s.sinComercial), s.margen, P(s.rentPrima)))
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="n"><NumberFormat ss:Format="#,##0.00"/></Style><Style ss:ID="p"><NumberFormat ss:Format="0.0%"/></Style></Styles>
<Worksheet ss:Name="AP"><Table><Column ss:Width="70"/><Column ss:Width="260"/><Column ss:Width="110"/><Column ss:Width="90"/><Column ss:Width="90"/>${rows.join('')}</Table></Worksheet></Workbook>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([xml], { type: 'application/vnd.ms-excel' }));
  a.download = `Evaluacion_renovacion_${(k.poliza || 'AP').replace(/[^\w-]/g, '_')}.xls`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- eventos ----------
function zona(dropId, inputId, fn) {
  const z = $(dropId), inp = $(inputId);
  inp.addEventListener('change', () => inp.files[0] && fn(inp.files[0]));
  z.addEventListener('dragover', ev => { ev.preventDefault(); z.classList.add('over'); });
  z.addEventListener('dragleave', () => z.classList.remove('over'));
  z.addEventListener('drop', ev => { ev.preventDefault(); z.classList.remove('over'); const f = ev.dataTransfer.files[0]; if (f) fn(f); });
}
zona('dropKardex', 'fKardex', cargarKardex);
zona('dropSin', 'fSin', cargarSiniestros);
document.querySelectorAll('main input, main select').forEach(el => { if (el.type !== 'file') el.addEventListener('input', recalcular); });
$('enfModo').addEventListener('change', () => { toggleEnf(); recalcular(); });
$('btnReset').addEventListener('click', () => { localStorage.removeItem(CLAVE); cargarParametros(); recalcular(); });
$('btnCsv').addEventListener('click', descargarExcel);
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.panel').forEach(pn => pn.classList.toggle('hide', pn.id !== b.dataset.t));
}));
cargarParametros();
