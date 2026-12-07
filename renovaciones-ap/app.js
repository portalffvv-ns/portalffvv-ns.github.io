import { PARAMETROS_BASE, leerKardex, leerSiniestros, leerPoliza, evaluar, analizarPoliza, consumoSiniestros, mesesEntre, num } from './calc.mjs';
import { historial, ErrorSesion, configInvalida } from './historial.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, d = 2) => (n === null || n === undefined || n === '' || isNaN(n)) ? '—' : (Math.abs(n) < 0.005 ? 0 : +n).toLocaleString('es-BO', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (n, d = 1) => (n === null || n === undefined || n === '' || isNaN(n)) ? '—' : (n * 100).toLocaleString('es-BO', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
const iso = d => d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
const deIso = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const aFecha = v => v instanceof Date ? v : (v ? deIso(v) : null);
const dmy = d => d ? d.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
const dmyh = s => { const d = new Date(s); return isNaN(d) ? esc(s) : d.toLocaleString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const chipEstado = e => e ? `<span class="chip e-${esc(String(e).split(' ')[0])}">${esc(e)}</span>` : '';
const chipRes = r => r ? `<span class="chip r-${esc(r)}">${esc(r)}</span>` : '';
const msg = (id, tipo, texto) => { $(id).innerHTML = texto ? `<div class="msg ${tipo}">${esc(texto)}</div>` : ''; };

const st = { kardex: null, sin: null, sinTexto: null, poliza: null, ultimo: null, id: null, estado: null, bitacora: [], sucio: false, hist: [], filtroEstado: '' };
const CLAVE = 'renovAP.parametros.v1'; // parámetros por defecto del usuario (sin datos de clientes)
const PARAM_IDS = ['aps', 'impuestos', 'reaseguro', 'reembolso', 'comision', 'enfModo', 'enfermeria', 'enfMonto', 'gastoAdm', 'utilidad', 'margenObjetivo', 'redondeo', 'redondeoTarifa'];
const INPUT_IDS = ['produccion', 'pagados', 'porLiquidar', 'asegurados', 'desde', 'hasta', 'corte'];

// ---------- parámetros ----------
function ponerParametros(p) { for (const k of PARAM_IDS) $(k).value = p[k] ?? PARAMETROS_BASE[k]; toggleEnf(); }
function cargarParametros() {
  const p = { ...PARAMETROS_BASE };
  try { Object.assign(p, JSON.parse(localStorage.getItem(CLAVE) || '{}')); } catch { }
  ponerParametros(p);
}
function leerParametros(guardar) {
  const p = {};
  for (const k of PARAM_IDS) p[k] = k === 'enfModo' ? $(k).value : num($(k).value);
  p.proyectar = $('proyectar').checked;
  if (guardar) try { localStorage.setItem(CLAVE, JSON.stringify(p)); } catch { }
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
const polizaActual = () => st.kardex?.poliza || st.poliza?.numero || '';

async function cargarPoliza(file) {
  $('tPoliza').textContent = 'Leyendo ' + file.name + '…';
  try {
    const p = leerPoliza(await lineasPdf(await file.arrayBuffer()));
    if (!p.numero && !p.nAsegurados) throw new Error('no parece una póliza');
    st.poliza = p;
    $('dropPoliza').classList.add('ok');
    $('tPoliza').textContent = file.name;
    mostrarPoliza();
    $('asegurados').value = p.nAsegurados || '';
    if (!st.kardex && p.totalPrima) { $('produccion').value = p.totalPrima.toFixed(2); $('fuenteProd').textContent = 'Total del listado de la póliza'; }
    if (!$('desde').value && p.desde) $('desde').value = iso(p.desde);
    if (!$('hasta').value && p.hasta) $('hasta').value = iso(p.hasta);
    if (st.sinTexto) procesarSiniestros();
  } catch (e) {
    console.error(e);
    $('dropPoliza').classList.remove('ok');
    $('tPoliza').textContent = 'No se pudo leer la póliza (' + e.message + ').';
  }
  cambio();
}
function mostrarPoliza() {
  const p = st.poliza; if (!p) return;
  const gr = Object.values(p.grupos).filter(g => g.asegurados);
  $('resPoliza').innerHTML = `<b>${esc(p.contratante || 'Contratante')}</b> · ${esc(p.actividad || '')}<br>${esc(p.numero)}<br>
    <b>${p.nAsegurados}</b> asegurados activos (${p.asegInicial} al emitir) · prima ${esc(p.moneda)} ${fmt(p.totalPrima)}<br>
    ${gr.map(g => `${esc(g.nombre)}: ${g.asegurados} × ${fmt(g.tarifa)}`).join(' · ')}`;
}

async function cargarKardex(file) {
  $('tKardex').textContent = 'Leyendo ' + file.name + '…';
  try {
    const k = leerKardex(await lineasPdf(await file.arrayBuffer()));
    st.kardex = k;
    $('dropKardex').classList.add('ok');
    $('tKardex').textContent = file.name;
    mostrarKardex();
    $('produccion').value = k.produccion.toFixed(2);
    $('fuenteProd').textContent = 'Cuotas + anexos del kardex';
    if (k.desde) $('desde').value = iso(k.desde);
    if (k.hasta) $('hasta').value = iso(k.hasta);
    if (!$('corte').value && k.generado) $('corte').value = iso(k.generado);
    if (st.sinTexto) procesarSiniestros();
  } catch (e) {
    console.error(e);
    $('dropKardex').classList.remove('ok');
    $('tKardex').textContent = 'No se pudo leer el PDF (' + e.message + '). Cargá la producción a mano en el paso 4.';
  }
  cambio();
}
function mostrarKardex() {
  const k = st.kardex; if (!k) return;
  $('resKardex').innerHTML = `<b>${esc(k.cliente || 'Cliente sin nombre')}</b><br>${esc(k.poliza)} · ${dmy(aFecha(k.desde))} al ${dmy(aFecha(k.hasta))}<br>
    Cuotas ${fmt(k.primaCuotas)} + ${k.anexos.length} anexos ${fmt(k.primaAnexos)} = <b>${esc(k.moneda || '')} ${fmt(k.produccion)}</b> · saldo ${fmt(k.saldo)}`;
}

async function cargarSiniestros(file) {
  const buf = await file.arrayBuffer();
  let texto = new TextDecoder('utf-8').decode(buf);
  if (texto.includes('�')) texto = new TextDecoder('windows-1252').decode(buf); // reportes del sistema vienen en ANSI
  st.sinTexto = texto;
  $('dropSin').classList.add('ok');
  $('tSin').textContent = file.name;
  const m = file.name.match(/(20\d{2})(\d{2})(\d{2})\d{0,4}_/); // 202612071630_Reporte...
  if (m) $('corte').value = `${m[1]}-${m[2]}-${m[3]}`;
  procesarSiniestros();
  cambio();
}
function procesarSiniestros() {
  const s = leerSiniestros(st.sinTexto, polizaActual());
  st.sin = s;
  if (st.poliza && st.poliza.asegurados.length) delete st.poliza.consumo; // se vuelve a cruzar con el listado
  $('pagados').value = (s.pagados || 0).toFixed(2);
  $('porLiquidar').value = (s.porLiquidar || 0).toFixed(2);
  mostrarSiniestros();
  const f = s.filas[0];
  if (f && !$('desde').value && f.inicio) $('desde').value = iso(f.inicio);
  if (f && !$('hasta').value && f.fin) $('hasta').value = iso(f.fin);
}
function mostrarSiniestros() {
  const s = st.sin; if (!s) return;
  $('resSin').innerHTML = s.siniestros.length
    ? `<b>${s.siniestros.length} siniestro(s)</b><br>Pagado ${fmt(s.pagados)} · por liquidar ${fmt(s.porLiquidar)} · rechazado ${fmt(s.rechazados)}`
    : 'Sin siniestros registrados para la póliza.';
}

// ---------- cálculo ----------
function cambio() { st.sucio = true; leerParametros(true); recalcular(); }

function recalcular() {
  const p = leerParametros(false);
  const desde = deIso($('desde').value), hasta = deIso($('hasta').value), corte = deIso($('corte').value) || new Date();
  const mv = desde && hasta ? mesesEntre(desde, hasta) : 12;
  const d = {
    produccion: num($('produccion').value), pagados: num($('pagados').value), porLiquidar: num($('porLiquidar').value),
    asegurados: Math.round(num($('asegurados').value)),
    mesesVigencia: mv, mesesTranscurridos: desde ? Math.min(mesesEntre(desde, corte), mv) : 12
  };
  const av = [...(st.poliza?.avisos || []), ...(st.kardex?.avisos || []), ...(st.sin?.avisos || [])];
  if (p.proyectar && d.mesesTranscurridos > 0 && d.mesesTranscurridos < 6)
    av.push(`Solo transcurrieron ${fmt(d.mesesTranscurridos, 1)} meses de vigencia: la proyección de siniestros es poco confiable, usala con criterio.`);
  if (desde && corte < desde) av.push('La fecha de corte es anterior al inicio de vigencia.');
  if (st.kardex?.saldo > 0) av.push(`El kardex tiene saldo pendiente de cobro: ${fmt(st.kardex.saldo)}. Regularizalo antes de renovar.`);
  if (st.kardex?.poliza && st.poliza?.numero && st.kardex.poliza !== st.poliza.numero)
    av.push(`La póliza (${st.poliza.numero}) y el kardex (${st.kardex.poliza}) no son del mismo número.`);
  if (st.kardex && st.poliza?.totalPrima && Math.abs(st.kardex.produccion - st.poliza.totalPrima) > 0.01)
    av.push(`La prima del listado de asegurados (${fmt(st.poliza.totalPrima)}) difiere de lo facturado en el kardex (${fmt(st.kardex.produccion)}): revisá inclusiones o exclusiones pendientes.`);
  if (st.poliza && st.sin && st.poliza.asegurados.length) {
    const nf = consumoSiniestros(st.poliza, st.sin).filter(c => !c.enPoliza).map(c => c.asegurado);
    if (nf.length) av.push('Asegurados con siniestro que no figuran en el listado de la póliza: ' + [...new Set(nf)].join(', ') + '.');
  }
  $('avisos').innerHTML = av.map(a => `<li>${esc(a)}</li>`).join('');

  if (!d.produccion) { $('resultado').classList.add('hide'); st.ultimo = null; pintarBarra(); return; }
  const e = evaluar(d, p);
  const pol = st.poliza && st.poliza.nAsegurados ? analizarPoliza(st.poliza, st.sin, e, p.redondeoTarifa) : null;
  st.ultimo = { d, p, e, pol, desde, hasta, corte };
  pintar(st.ultimo);
  $('resultado').classList.remove('hide');
  pintarTrabajo();
}

// ---------- presentación ----------
function moneda() {
  const m = (st.kardex?.moneda || st.poliza?.moneda || 'Bs').toLowerCase();
  return m.startsWith('bol') || m === 'bs' ? 'Bs' : m.startsWith('d') || m.includes('us') ? 'US$' : m.toUpperCase();
}

function pintar({ d, p, e, pol, desde, hasta, corte }) {
  const k = st.kardex || {}, mon = moneda();
  const n = pol ? pol.n : d.asegurados;
  $('ficha').innerHTML = [
    ['Contratante', k.cliente || st.poliza?.contratante || st.sin?.filas?.[0]?.contratante?.trim() || '—'], ['Póliza', polizaActual() || '—'],
    ['Actividad', st.poliza?.actividad || '—'], ['Intermediario', k.intermediario || '—'],
    ['Vigencia', `${dmy(desde)} al ${dmy(hasta)}`], ['Corte de siniestralidad', `${dmy(corte)} (${fmt(d.mesesTranscurridos, 1)} meses)`],
    ['Asegurados activos', n ? String(n) : '—'], ['Suma asegurada total', st.poliza?.totalCapital ? `${mon} ${fmt(st.poliza.totalCapital, 0)}` : '—']
  ].map(([a, b]) => `<div><span>${a}:</span> <b>${esc(b)}</b></div>`).join('');

  const tarifaTxt = pol && pol.grupos.length === 1
    ? ` Tarifa por asegurado: <b>${mon} ${fmt(pol.grupos[0].tarifa)} → ${mon} ${fmt(pol.grupos[0].tarifaNueva)}</b>.` : pol ? ' Ver tarifas por grupo en “Propuesta por asegurado”.' : '';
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
      ${mon} ${fmt(e.P)} a por lo menos <b>${mon} ${fmt(e.primaMinima)}</b> (+${pct(e.incremento, 2)}). Prima de renovación sugerida: <b>${mon} ${fmt(pol ? pol.primaNueva : e.primaSugerida)}</b>.${tarifaTxt}</p></div>
      <div class="big">+${pct(e.sugerido, (p.redondeo % 1) ? 1 : 0)}<small>incremento sugerido</small></div>`;
  } else {
    v.innerHTML = `<div><h2>⚠ Estructura de costos inviable</h2><p>Los porcentajes de reaseguro, comisión, enfermería, gastos y utilidad suman 100% o más de la prima neta: ningún incremento vuelve rentable la cuenta. Revisá los parámetros.</p></div>`;
  }

  const sc = e.ind.sinComercial, max = e.sinMaxAdmisible;
  const color = sc <= max * 0.85 ? 'var(--ok)' : sc <= max ? 'var(--warn)' : 'var(--bad)';
  const costoAseg = n ? e.S / n : null, admAseg = n ? e.PN * max / n : null;
  $('kpis').innerHTML = `
    <div class="kpi"><div class="l">Siniestralidad comercial ${e.factor > 1 ? '(proyectada)' : ''}</div><div class="v" style="color:${color}">${pct(sc)}</div>
      <div class="s">Máxima admisible: <b>${pct(max)}</b> de la prima neta</div>
      <div class="bar"><i style="width:${Math.min(100, sc * 100)}%;background:${color}"></i><em style="left:${Math.min(100, max * 100)}%"></em></div></div>
    <div class="kpi"><div class="l">Siniestros ${e.factor > 1 ? 'proyectados a 12 meses' : 'de la vigencia'}</div><div class="v">${mon} ${fmt(e.S)}</div>
      <div class="s">Reales al corte: ${mon} ${fmt(d.pagados + d.porLiquidar)}${e.factor > 1 ? ` · factor ×${fmt(e.factor, 2)}` : ''}</div></div>
    <div class="kpi"><div class="l">Margen</div><div class="v ${e.M < 0 ? 'neg' : 'pos'}">${mon} ${fmt(e.M)}</div>
      <div class="s">Rentabilidad sobre prima: ${pct(e.ind.rentPrima)}</div></div>
    <div class="kpi"><div class="l">Prima actual → mínima técnica</div><div class="v">${mon} ${fmt(e.P, 0)} → ${fmt(e.primaMinima, 0)}</div>
      <div class="s">${e.incremento > 0 ? '<span class="neg">Faltan ' + mon + ' ' + fmt(e.primaMinima - e.P) + '</span>' : '<span class="pos">Sobran ' + mon + ' ' + fmt(e.P - e.primaMinima) + '</span>'}</div></div>
    ${n ? `<div class="kpi"><div class="l">Costo de siniestros por asegurado</div><div class="v ${costoAseg > admAseg ? 'neg' : ''}">${mon} ${fmt(costoAseg)}</div>
      <div class="s">Admisible con la tarifa actual: ${mon} ${fmt(admAseg)} · prima ${mon} ${fmt(e.P / n)}</div></div>
    <div class="kpi"><div class="l">Frecuencia de siniestros</div><div class="v">${pct(pol ? pol.frecuencia : (st.sin ? st.sin.siniestros.length * e.factor / n : 0))}</div>
      <div class="s">${st.sin ? st.sin.siniestros.length : 0} siniestro(s) entre ${n} asegurados${e.factor > 1 ? ' (anualizado)' : ''}</div></div>` : ''}`;

  pintarPlanilla(e, p, mon);
  pintarPropuesta(e, pol, p, mon);
  pintarEscenarios(e, mon, n);
  pintarSiniestros(pol, mon);
  pintarKardex(mon);
}

function pintarPlanilla(e, p, mon) {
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
    <div class="grid g2">
    <table><thead><tr><th>PUC / %</th><th>Concepto</th><th class="n">${mon}</th></tr></thead><tbody>
    ${filas.map(([a, b, c, t, cls]) => `<tr class="${cls || ''}"><td class="puc">${esc(a)}</td><td>${esc(b).replace(/^ {3}/, '&nbsp;&nbsp;&nbsp;&nbsp;')}</td><td class="n ${c < 0 && cls ? 'neg' : ''}">${t ?? fmt(c)}</td></tr>`).join('')}
    </tbody></table>
    <table><thead><tr><th>Indicadores de control</th><th class="n">%</th></tr></thead><tbody>
    ${ind.map(([a, b]) => `<tr><td>${a}</td><td class="n">${pct(b)}</td></tr>`).join('')}
    <tr class="tot"><td>Siniestralidad comercial máxima admisible</td><td class="n">${pct(e.sinMaxAdmisible)}</td></tr>
    </tbody></table></div>`;
}

function pintarPropuesta(e, pol, p, mon) {
  if (!pol) {
    $('pPropuesta').innerHTML = `<h2>Propuesta por asegurado</h2><p class="mini">Cargá el PDF de la póliza (paso 1) para ver las tarifas por asegurado, los capitales y el uso de las coberturas.</p>`;
    return;
  }
  const inc = e.estado === 'incrementar';
  $('pPropuesta').innerHTML = `<h2>Propuesta de renovación por grupo</h2>
    <div class="tabla-scroll"><table><thead><tr><th>Grupo</th><th class="n">Asegurados</th><th>Coberturas y capitales</th><th class="n">Tasa ‰</th>
      <th class="n">Tarifa actual</th><th class="n">Tarifa sugerida</th><th class="n">Prima actual</th><th class="n">Prima renovación</th></tr></thead><tbody>
    ${pol.grupos.map(g => `<tr><td><b>${esc(g.nombre)}</b></td><td class="n">${g.asegurados}</td>
      <td class="mini">${g.coberturas.map(c => `${esc(c.sigla || c.nombre)} ${fmt(c.capital, 0)}`).join(' · ')}</td><td class="n">${fmt(g.tasa, 2)}</td>
      <td class="n">${fmt(g.tarifa)}</td><td class="n"><b class="${inc ? 'neg' : ''}">${fmt(g.tarifaNueva)}</b></td><td class="n">${fmt(g.prima)}</td><td class="n"><b>${fmt(g.primaNueva)}</b></td></tr>`).join('')}
    <tr class="tot"><td>Total</td><td class="n">${pol.n}</td><td></td><td></td><td></td><td></td><td class="n">${fmt(pol.primaActual)}</td><td class="n">${fmt(pol.primaNueva)}</td></tr>
    </tbody></table></div>
    <p class="mini">${inc ? `Incremento sugerido ${pct(e.sugerido, 1)} aplicado a la tarifa y redondeado a ${mon} ${fmt(p.redondeoTarifa)} hacia arriba: incremento efectivo <b>${pct(pol.incEfectivo, 2)}</b>.` : 'La cuenta es rentable: se mantiene la tarifa actual.'}
    Calculado sobre los ${pol.n} asegurados activos del listado; las inclusiones durante la nueva vigencia se cobran a la tarifa sugerida.</p>
    <h2 style="margin-top:16px">Uso de coberturas por asegurado con siniestro</h2>
    ${pol.consumo.length ? `<div class="tabla-scroll"><table><thead><tr><th>Asegurado</th><th>Cobertura</th><th class="n">Siniestros</th><th class="n">Monto ${mon}</th><th class="n">Capital ${mon}</th><th class="n">% usado</th></tr></thead><tbody>
      ${pol.consumo.map(c => `<tr><td>${esc(c.asegurado)}${c.enPoliza ? '' : ' <span class="chip r-Inviable">no está en el listado</span>'}</td><td>${esc(c.cobertura)}</td><td class="n">${c.siniestros}</td>
        <td class="n">${fmt(c.monto)}</td><td class="n">${c.capital ? fmt(c.capital, 0) : '—'}</td><td class="n ${c.uso > 0.8 ? 'neg' : ''}">${c.uso === null ? '—' : pct(c.uso)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="mini">Sin siniestros para cruzar con el listado.</p>'}`;
}

function pintarEscenarios(e, mon, n) {
  $('pSens').innerHTML = `<h2>Escenarios de prima para la renovación</h2>
    <p class="mini">Margen que deja cada incremento con la misma siniestralidad${e.factor > 1 ? ' proyectada' : ''}. Sirve para negociar con el cliente y el intermediario.</p>
    <div class="tabla-scroll"><table><thead><tr><th>Incremento</th><th class="n">Prima ${mon}</th>${n ? `<th class="n">Por asegurado</th>` : ''}<th class="n">Siniestralidad comercial</th><th class="n">Margen ${mon}</th><th class="n">Rentab. s/prima</th><th>Resultado</th></tr></thead><tbody>
    ${e.sensibilidad.map(s => `<tr class="${s.sugerido && e.estado === 'incrementar' ? 'sel' : ''}"><td>${s.inc ? '+' + pct(s.inc, s.inc * 100 % 1 ? 1 : 0) : 'Prima actual'}${s.sugerido && e.estado === 'incrementar' ? ' · sugerido' : ''}</td>
      <td class="n">${fmt(s.prima)}</td>${n ? `<td class="n">${fmt(s.prima / n)}</td>` : ''}<td class="n">${pct(s.sinComercial)}</td><td class="n ${s.margen < -0.005 ? 'neg' : 'pos'}">${fmt(s.margen)}</td><td class="n">${pct(s.rentPrima)}</td>
      <td>${s.margen >= -0.005 ? '<span class="pos">Rentable</span>' : '<span class="neg">Pérdida</span>'}</td></tr>`).join('')}
    </tbody></table></div>`;
}

function pintarSiniestros(pol, mon) {
  const s = st.sin;
  if (s && s.siniestros.length) {
    const porCausa = {};
    for (const x of s.siniestros) { const c = x.causa || 'Sin causa'; porCausa[c] = porCausa[c] || { n: 0, m: 0 }; porCausa[c].n++; porCausa[c].m += x.pagado + x.porLiquidar; }
    $('pSin').innerHTML = `<h2>Detalle de siniestros (${s.siniestros.length})</h2>
      <div class="tabla-scroll"><table><thead><tr><th>Siniestro</th><th>Asegurado</th><th>Edad</th><th>Ocurrencia</th><th>Cobertura</th><th>Causa</th><th>Estado</th><th class="n">Pagado</th><th class="n">Por liquidar</th><th class="n">Rechazado</th></tr></thead><tbody>
      ${s.siniestros.map(x => `<tr><td>${esc(x.siniestro)}</td><td>${esc(x.asegurado)}</td><td>${esc(x.edad)}</td><td>${esc(x.ocurrencia)}</td><td>${esc(x.cobertura)}</td><td>${esc(x.causa)}</td><td>${esc(x.estado)}</td>
        <td class="n">${fmt(x.pagado)}</td><td class="n">${fmt(x.porLiquidar)}</td><td class="n">${fmt(x.rechazado)}</td></tr>`).join('')}
      <tr class="tot"><td colspan="7">Total</td><td class="n">${fmt(s.pagados)}</td><td class="n">${fmt(s.porLiquidar)}</td><td class="n">${fmt(s.rechazados)}</td></tr></tbody></table></div>
      <h2 style="margin-top:16px">Por causa</h2>
      <table><thead><tr><th>Causa</th><th class="n">Siniestros</th><th class="n">Monto ${mon}</th></tr></thead><tbody>
      ${Object.entries(porCausa).sort((a, b) => b[1].m - a[1].m).map(([c, x]) => `<tr><td>${esc(c)}</td><td class="n">${x.n}</td><td class="n">${fmt(x.m)}</td></tr>`).join('')}</tbody></table>
      <p class="nota">Costo promedio por siniestro: ${mon} ${fmt((s.pagados + s.porLiquidar) / s.siniestros.length)}.</p>`;
  } else {
    $('pSin').innerHTML = `<h2>Detalle de siniestros</h2><p class="mini">${s ? 'El reporte no trae siniestros para esta póliza.' : 'No se cargó el reporte de siniestralidad: se usan los montos ingresados en el paso 4.'}</p>`;
  }
}

function pintarKardex() {
  const k = st.kardex;
  if (k && k.poliza) {
    $('pKar').innerHTML = `<h2>Kardex · estado de cuenta</h2>
      <table><thead><tr><th>Concepto</th><th class="n">Importe</th><th class="n">Pagado</th><th class="n">Saldo</th></tr></thead><tbody>
      <tr><td>Cuotas (${k.cuotas.length})</td><td class="n">${fmt(k.primaCuotas)}</td><td class="n">${fmt(k.totCuotas?.pagado)}</td><td class="n">${fmt(k.totCuotas?.saldo)}</td></tr>
      <tr><td>Anexos (${k.anexos.length})</td><td class="n">${fmt(k.primaAnexos)}</td><td class="n">${fmt(k.totAnexos?.pagado ?? 0)}</td><td class="n">${fmt(k.totAnexos?.saldo ?? 0)}</td></tr>
      <tr class="tot"><td>Total producción</td><td class="n">${fmt(k.produccion)}</td><td class="n">${fmt(k.cobrado)}</td><td class="n">${fmt(k.saldo)}</td></tr></tbody></table>
      ${k.anexos.length ? `<h2 style="margin-top:16px">Anexos</h2><table><thead><tr><th>N°</th><th>Vencimiento</th><th>Tipo</th><th>Estado</th><th class="n">Importe</th></tr></thead><tbody>
      ${k.anexos.map(a => `<tr><td>${esc(a.nro)}</td><td>${esc(a.vence)}</td><td>${esc(a.tipo)}</td><td>${esc(a.estado)}</td><td class="n">${fmt(a.importe)}</td></tr>`).join('')}</tbody></table>` : ''}`;
  } else {
    $('pKar').innerHTML = `<h2>Kardex</h2><p class="mini">No se cargó el kardex: se usa la producción ${st.poliza ? 'del listado de la póliza' : 'ingresada en el paso 4'}.</p>`;
  }
}

// ---------- historial: guardar, flujo de aprobación ----------
const resultadoTxt = e => e.estado === 'rentable' ? 'Rentable' : e.estado === 'incrementar' ? 'Incrementar' : 'Inviable';

function serializar() {
  const u = st.ultimo;
  const inputs = Object.fromEntries(INPUT_IDS.map(k => [k, $(k).value]));
  inputs.proyectar = $('proyectar').checked;
  const datos = {
    v: 2, inputs, param: u.p,
    kardex: st.kardex,
    sin: st.sin ? { siniestros: st.sin.siniestros, pagados: st.sin.pagados, porLiquidar: st.sin.porLiquidar, rechazados: st.sin.rechazados, polizas: st.sin.polizas, avisos: [] } : null,
    poliza: st.poliza ? { ...st.poliza, asegurados: [], consumo: u.pol ? u.pol.consumo : [] } : null
  };
  // Las celdas de Hojas de Google admiten 50.000 caracteres: si no entra, se resume el detalle.
  if (JSON.stringify(datos).length > 45000) {
    if (datos.kardex) datos.kardex = { ...datos.kardex, anexos: [], cuotas: [] };
    if (datos.sin) datos.sin.siniestros = datos.sin.siniestros.slice(0, 40);
    if (datos.poliza) datos.poliza.consumo = datos.poliza.consumo.slice(0, 40);
  }
  const e = u.e, k = st.kardex || {};
  const resumen = {
    cliente: k.cliente || st.poliza?.contratante || '', poliza: polizaActual(), vigencia: `${dmy(u.desde)} al ${dmy(u.hasta)}`,
    asegurados: u.pol ? u.pol.n : u.d.asegurados || '', prima: +e.P.toFixed(2), siniestros: +e.S.toFixed(2),
    sinComercial: +e.ind.sinComercial.toFixed(4), margen: +e.M.toFixed(2), resultado: resultadoTxt(e),
    incremento: e.estado === 'incrementar' ? +(u.pol ? u.pol.incEfectivo : e.sugerido).toFixed(4) : 0,
    primaSugerida: +(u.pol && e.estado === 'incrementar' ? u.pol.primaNueva : e.primaSugerida ?? e.P).toFixed(2)
  };
  return { resumen, datos };
}

function restaurar(ev) {
  const d = ev.datos || {};
  st.kardex = d.kardex || null;
  st.poliza = d.poliza || null;
  st.sin = d.sin ? { ...d.sin, filas: [] } : null;
  st.sinTexto = null;
  for (const k of INPUT_IDS) $(k).value = d.inputs?.[k] ?? '';
  $('proyectar').checked = d.inputs?.proyectar !== false;
  if (d.param) ponerParametros({ ...PARAMETROS_BASE, ...d.param });
  ['Poliza', 'Kardex', 'Sin'].forEach(x => { $('drop' + x).classList.remove('ok'); $('res' + x).innerHTML = ''; });
  $('tPoliza').textContent = st.poliza ? 'Datos guardados en la evaluación (podés cargar el PDF de nuevo)' : 'Condiciones particulares + listado de asegurados';
  $('tKardex').textContent = st.kardex ? 'Datos guardados en la evaluación' : 'Estado de cuentas de la póliza';
  $('tSin').textContent = st.sin ? 'Datos guardados en la evaluación' : 'Reporte de siniestralidad comercial';
  if (st.poliza) { $('dropPoliza').classList.add('ok'); mostrarPoliza(); }
  if (st.kardex) { $('dropKardex').classList.add('ok'); mostrarKardex(); }
  if (st.sin) { $('dropSin').classList.add('ok'); mostrarSiniestros(); }
  st.id = ev.id; st.estado = ev.estado; st.bitacora = ev.bitacora || []; st.info = ev;
  st.sucio = false;
  recalcular();
  pintarBarra();
}

function puedeEditar() {
  const u = historial.usuario();
  if (!st.id) return true;
  if (u?.rol === 'jefe') return true;
  return st.estado === 'Borrador' || st.estado === 'Observada';
}

function pintarBarra() {
  $('barraTxt').innerHTML = st.id
    ? `Evaluación <b>${esc(st.id)}</b> ${chipEstado(st.estado)} ${st.sucio ? '<span class="mini">· cambios sin guardar</span>' : ''}`
    : 'Nueva evaluación';
  $('printId').textContent = st.id ? '· ' + st.id + ' (' + st.estado + ')' : '';
}

function pintarTrabajo() {
  pintarBarra();
  const u = historial.usuario();
  $('chipEstado').innerHTML = st.id ? chipEstado(st.estado) : '';
  const i = st.info;
  $('trabajoInfo').innerHTML = st.id
    ? `<b>${esc(st.id)}</b> · creada por ${esc(i?.creadaPor || '—')}${i?.revisor ? ' · revisor ' + esc(i.revisor) : ''}${historial.modo === 'local' ? ' · <i>guardada solo en este navegador</i>' : ''}`
    : `Guardá la evaluación para que quede en el historial${historial.modo === 'equipo' ? ' del equipo y un jefe la revise' : ' (modo local: solo en este navegador)'}.`;
  const b = [];
  const edit = puedeEditar();
  if (edit) b.push(`<button class="btn" type="button" data-acc="guardar">${st.id ? 'Guardar cambios' : 'Guardar evaluación'}</button>`);
  if (!st.id || st.estado === 'Borrador' || st.estado === 'Observada') b.push(`<button class="btn sec" type="button" data-acc="enviar">Guardar y enviar a revisión</button>`);
  if (st.id && u?.rol === 'jefe' && st.estado === 'En revisión') {
    b.push(`<button class="btn ok" type="button" data-acc="Aprobada">Aprobar</button>`);
    b.push(`<button class="btn bad" type="button" data-acc="Observada">Observar</button>`);
  }
  if (st.id && u?.rol === 'jefe' && (st.estado === 'Aprobada' || st.estado === 'En revisión')) b.push(`<button class="btn sec" type="button" data-acc="Borrador">Reabrir</button>`);
  if (st.id && !edit) b.push(`<span class="mini">Evaluación ${esc(st.estado).toLowerCase()}: solo un jefe puede modificarla o reabrirla.</span>`);
  $('botonesTrabajo').innerHTML = b.join('');
  $('bitacora').innerHTML = (st.bitacora || []).slice().reverse().map(x =>
    `<li><b>${esc(x.accion)}</b> · ${esc(x.nombre)} <span>· ${dmyh(x.fecha)}</span>${x.comentario ? `<br>${esc(x.comentario)}` : ''}</li>`).join('');
}

async function conSesion(fn) {
  if (!historial.conectado()) { const ok = await pedirLogin(); if (!ok) return null; }
  try { return await fn(); }
  catch (e) {
    if (e instanceof ErrorSesion) { pintarUsuario(); const ok = await pedirLogin(e.message); return ok ? fn() : null; }
    throw e;
  }
}

async function accionTrabajo(acc) {
  if (!st.ultimo) return;
  const comentario = $('comentario').value.trim();
  const botones = $('botonesTrabajo').querySelectorAll('button');
  botones.forEach(x => x.disabled = true);
  msg('msgTrabajo', 'inf', 'Guardando…');
  try {
    await conSesion(async () => {
      if (acc === 'guardar' || acc === 'enviar') {
        if (puedeEditar()) {
          const r = await historial.guardar({ id: st.id, ...serializar(), comentario: acc === 'guardar' ? comentario : '' });
          st.id = r.id; st.estado = r.estado;
        }
        if (acc === 'enviar') { const r = await historial.estado(st.id, 'En revisión', comentario); st.estado = r.estado; }
      } else {
        if (acc === 'Observada' && !comentario) throw new Error('Escribí la observación en el comentario.');
        const r = await historial.estado(st.id, acc, comentario); st.estado = r.estado;
      }
      const ev = await historial.obtener(st.id);
      st.bitacora = ev.bitacora || []; st.info = ev; st.estado = ev.estado; st.sucio = false;
      $('comentario').value = '';
      msg('msgTrabajo', 'ok', { guardar: 'Evaluación guardada.', enviar: 'Enviada a revisión.', Aprobada: 'Evaluación aprobada.', Observada: 'Observación enviada al asistente.', Borrador: 'Evaluación reabierta.' }[acc] + ' ID ' + st.id);
    });
    if (!historial.conectado()) msg('msgTrabajo', '', '');
  } catch (e) {
    msg('msgTrabajo', 'err', e.message);
  }
  pintarTrabajo();
}

// ---------- historial: vista ----------
async function abrirHistorial() {
  mostrarVista('historial');
  $('modoHist').innerHTML = historial.modo === 'local'
    ? `<div class="msg inf" style="margin:0 0 12px">Modo local: el historial se guarda solo en este navegador. Para compartirlo con jefes y asistentes, configurá el historial del equipo (ver <b>renovaciones-ap/apps-script/INSTALAR.md</b>).</div>`
    : '';
  await cargarHistorial();
}
async function cargarHistorial() {
  msg('msgHist', 'inf', 'Cargando…');
  try {
    const l = await conSesion(() => historial.listar());
    if (l === null) { msg('msgHist', 'err', 'Ingresá con tu usuario para ver el historial del equipo.'); return; }
    st.hist = l;
    msg('msgHist', '', '');
    pintarHistorial();
  } catch (e) { msg('msgHist', 'err', e.message); }
}
function pintarHistorial() {
  const est = ['Borrador', 'En revisión', 'Observada', 'Aprobada'];
  const cnt = Object.fromEntries(est.map(e => [e, st.hist.filter(x => x.estado === e).length]));
  $('contadores').innerHTML = [['', 'Todas', st.hist.length], ...est.map(e => [e, e, cnt[e]])].map(([v, l, n]) =>
    `<button type="button" data-est="${esc(v)}" class="${st.filtroEstado === v ? 'on' : ''}"><b>${n}</b>${esc(l)}</button>`).join('');
  const q = $('buscar').value.trim().toLowerCase(), r = $('filtroResultado').value;
  const l = st.hist.filter(x => (!st.filtroEstado || x.estado === st.filtroEstado) && (!r || x.resultado === r)
    && (!q || [x.id, x.cliente, x.poliza, x.creadaPor, x.actualizadaPor, x.revisor].join(' ').toLowerCase().includes(q)));
  $('tablaHist').querySelector('tbody').innerHTML = l.length ? l.map(x => `<tr data-id="${esc(x.id)}">
    <td style="white-space:nowrap"><b>${esc(x.id)}</b></td><td>${dmyh(x.actualizada)}</td><td>${esc(x.cliente)}</td><td class="mini">${esc(x.poliza)}</td><td class="n">${esc(x.asegurados)}</td>
    <td class="n">${fmt(x.prima)}</td><td class="n">${pct(x.sinComercial)}</td><td>${chipRes(x.resultado)}</td>
    <td class="n">${x.resultado === 'Incrementar' ? '+' + pct(x.incremento) : '—'}</td><td>${chipEstado(x.estado)}</td><td>${esc(x.creadaPor)}</td><td>${esc(x.revisor)}</td></tr>`).join('')
    : `<tr><td colspan="12" class="mini">No hay evaluaciones${st.hist.length ? ' con ese filtro' : ' guardadas todavía'}.</td></tr>`;
}
async function abrirEvaluacion(id) {
  if (st.sucio && st.ultimo && !confirm('Hay cambios sin guardar en la evaluación actual. ¿Abrir otra igual?')) return;
  msg('msgHist', 'inf', 'Abriendo ' + id + '…');
  try {
    const ev = await conSesion(() => historial.obtener(id));
    if (!ev) return;
    msg('msgHist', '', '');
    restaurar(ev);
    mostrarVista('evaluar');
    window.scrollTo(0, 0);
  } catch (e) { msg('msgHist', 'err', e.message); }
}

// ---------- sesión ----------
let resolverLogin = null;
function pedirLogin(motivo) {
  $('modalLogin').classList.remove('hide');
  msg('msgLogin', motivo ? 'err' : '', motivo || '');
  $('lPin').value = '';
  setTimeout(() => $('lUsuario').focus(), 50);
  return new Promise(r => { resolverLogin = r; });
}
function cerrarLogin(ok) { $('modalLogin').classList.add('hide'); if (resolverLogin) { resolverLogin(ok); resolverLogin = null; } }
function pintarUsuario() {
  const u = historial.usuario();
  if (historial.modo === 'local') { $('usuarioBox').innerHTML = '<span title="El historial se guarda solo en este navegador">Historial local</span>'; return; }
  $('usuarioBox').innerHTML = u ? `${esc(u.nombre)} · ${esc(u.rol)} · <a id="lnkSalir">Salir</a>` : `<a id="lnkEntrar">Ingresar</a>`;
  $('lnkSalir')?.addEventListener('click', async () => { await historial.salir(); pintarUsuario(); pintarTrabajo(); if (!$('vHistorial').classList.contains('hide')) abrirHistorial(); });
  $('lnkEntrar')?.addEventListener('click', async () => { if (await pedirLogin()) { pintarUsuario(); pintarTrabajo(); } });
}

function mostrarVista(v) {
  $('vEvaluar').classList.toggle('hide', v !== 'evaluar');
  $('vHistorial').classList.toggle('hide', v !== 'historial');
  $('navEvaluar').classList.toggle('on', v === 'evaluar');
  $('navHistorial').classList.toggle('on', v === 'historial');
}

// ---------- descarga a Excel (SpreadsheetML: abre directo en Excel, sin problemas de coma/punto) ----------
function descargarExcel() {
  const u = st.ultimo; if (!u) return;
  const { e, p, d, pol } = u, k = st.kardex || {};
  const fila = (...cs) => '<Row>' + cs.map(c => c === null || c === undefined ? '<Cell/>' :
    typeof c === 'number' ? `<Cell ss:StyleID="n"><Data ss:Type="Number">${Math.round(c * 100) / 100}</Data></Cell>` :
    c && c.pct !== undefined ? `<Cell ss:StyleID="p"><Data ss:Type="Number">${c.pct}</Data></Cell>` :
    `<Cell><Data ss:Type="String">${esc(c)}</Data></Cell>`).join('') + '</Row>';
  const P = v => ({ pct: v });
  const rows = [
    fila('PLANILLA DE EVALUACIÓN DE CUENTAS CORPORATIVAS'), fila(st.id ? `Evaluación ${st.id} · ${st.estado}` : ''),
    fila('CUENTA:', k.cliente || st.poliza?.contratante || ''), fila('RAMO:', 'ACCIDENTES PERSONALES'), fila('Póliza', polizaActual()),
    fila('Vigencia', `${dmy(u.desde)} al ${dmy(u.hasta)}`), fila('Corte siniestralidad', dmy(u.corte)), fila('Meses transcurridos', d.mesesTranscurridos),
    fila('Asegurados activos', pol ? pol.n : d.asegurados || null), fila(),
    fila(401, 'Producción', e.P), fila(P(p.aps / 100), 'Aporte APS y recargos', e.aps), fila(P(p.impuestos / 100), 'Impuestos', e.imp),
    fila(null, 'Producción neta de aporte e impuestos', e.PN), fila(507, 'Cesión a reaseguro', e.cesion), fila(null, 'PRIMA NETA DE REASEGURO', e.PNR),
    fila(509, 'Costo de producción', e.CP), fila(P(p.comision / 100), 'Comisión intermediario', e.com), fila(p.enfModo === 'monto' ? 'fijo' : P(p.enfermeria / 100), 'Gastos de enfermería', e.enf),
    fila(null, 'PRODUCCIÓN NETA DE COSTOS', e.PNC), fila(511, 'Siniestros', e.S), fila(null, 'Pagados', e.pag), fila(null, 'Reclamados por liquidar', e.liq),
    fila(null, 'Factor de proyección', e.factor), fila(null, 'RESULTADO TÉCNICO BRUTO', e.RTB), fila(null, 'Reembolso de siniestros', p.reembolso),
    fila(null, 'RESULTADO TÉCNICO NETO', e.RTN), fila(P((p.gastoAdm + p.utilidad) / 100), 'Gastos de Adm y Utilidad', e.gau), fila(null, 'MARGEN', e.M), fila(),
    fila('INDICADORES DE CONTROL'), fila(null, 'Rentabilidad Técnica', P(e.ind.rentTecnica)), fila(null, 'Rentabilidad sobre Prima', P(e.ind.rentPrima)),
    fila(null, 'Siniestralidad Comercial', P(e.ind.sinComercial)), fila(null, 'Siniestralidad Técnica', P(e.ind.sinTecnica)), fila(null, 'Siniestralidad Retenida', P(e.ind.sinRetenida)),
    fila(null, 'Gasto de Administración Efectivo', P(e.ind.gastoAdm)), fila(null, 'Costos de Producción s/primas', P(e.ind.costoProd)), fila(),
    fila('RESULTADO'), fila(null, 'Estado', resultadoTxt(e).toUpperCase()),
    fila(null, 'Prima mínima técnica', e.primaMinima), fila(null, 'Incremento necesario', P(Math.max(0, e.incremento || 0))),
    fila(null, 'Incremento sugerido', P(e.sugerido || 0)), fila(null, 'Prima de renovación sugerida', pol && e.estado === 'incrementar' ? pol.primaNueva : e.primaSugerida), fila(),
    ...(pol ? [fila('PROPUESTA POR GRUPO'), fila('Grupo', 'Asegurados', 'Tarifa actual', 'Tarifa sugerida', 'Prima renovación'),
      ...pol.grupos.map(g => fila(g.nombre, g.asegurados, g.tarifa, g.tarifaNueva, g.primaNueva)), fila()] : []),
    fila('ESCENARIOS'), fila('Incremento', 'Prima', 'Siniestralidad comercial', 'Margen', 'Rentab. s/prima'),
    ...e.sensibilidad.map(s => fila(P(s.inc), s.prima, P(s.sinComercial), s.margen, P(s.rentPrima)))
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="n"><NumberFormat ss:Format="#,##0.00"/></Style><Style ss:ID="p"><NumberFormat ss:Format="0.0%"/></Style></Styles>
<Worksheet ss:Name="AP"><Table><Column ss:Width="90"/><Column ss:Width="260"/><Column ss:Width="110"/><Column ss:Width="90"/><Column ss:Width="90"/>${rows.join('')}</Table></Worksheet></Workbook>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([xml], { type: 'application/vnd.ms-excel' }));
  a.download = `Evaluacion_renovacion_${(st.id ? st.id + '_' : '') + (polizaActual() || 'AP').replace(/[^\w-]/g, '_')}.xls`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- eventos ----------
function zona(dropId, inputId, fn) {
  const z = $(dropId), inp = $(inputId);
  inp.addEventListener('change', () => { if (inp.files[0]) fn(inp.files[0]); inp.value = ''; });
  z.addEventListener('dragover', ev => { ev.preventDefault(); z.classList.add('over'); });
  z.addEventListener('dragleave', () => z.classList.remove('over'));
  z.addEventListener('drop', ev => { ev.preventDefault(); z.classList.remove('over'); const f = ev.dataTransfer.files[0]; if (f) fn(f); });
}
zona('dropPoliza', 'fPoliza', cargarPoliza);
zona('dropKardex', 'fKardex', cargarKardex);
zona('dropSin', 'fSin', cargarSiniestros);
document.querySelectorAll('#vEvaluar input, #vEvaluar select').forEach(el => { if (el.type !== 'file') el.addEventListener('input', cambio); });
$('enfModo').addEventListener('change', () => { toggleEnf(); cambio(); });
$('btnReset').addEventListener('click', () => { localStorage.removeItem(CLAVE); ponerParametros(PARAMETROS_BASE); cambio(); });
$('btnExcel').addEventListener('click', descargarExcel);
$('btnNueva').addEventListener('click', () => {
  if (st.sucio && st.ultimo && !confirm('Hay cambios sin guardar. ¿Empezar una evaluación nueva igual?')) return;
  location.href = location.pathname;
});
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.panel').forEach(pn => pn.classList.toggle('hide', pn.id !== b.dataset.t));
}));
$('botonesTrabajo').addEventListener('click', ev => { const b = ev.target.closest('button[data-acc]'); if (b) accionTrabajo(b.dataset.acc); });
$('navEvaluar').addEventListener('click', () => mostrarVista('evaluar'));
$('navHistorial').addEventListener('click', abrirHistorial);
$('btnRefrescar').addEventListener('click', cargarHistorial);
$('buscar').addEventListener('input', pintarHistorial);
$('filtroResultado').addEventListener('change', pintarHistorial);
$('contadores').addEventListener('click', ev => { const b = ev.target.closest('button[data-est]'); if (b) { st.filtroEstado = b.dataset.est; pintarHistorial(); } });
$('tablaHist').addEventListener('click', ev => { const tr = ev.target.closest('tr[data-id]'); if (tr) abrirEvaluacion(tr.dataset.id); });
$('formLogin').addEventListener('submit', async ev => {
  ev.preventDefault();
  $('btnLogin').disabled = true;
  msg('msgLogin', 'inf', 'Verificando…');
  try { await historial.ingresar($('lUsuario').value.trim(), $('lPin').value); pintarUsuario(); cerrarLogin(true); }
  catch (e) { msg('msgLogin', 'err', e.message); }
  $('btnLogin').disabled = false;
});
$('btnCancelarLogin').addEventListener('click', () => cerrarLogin(false));
window.addEventListener('beforeunload', ev => { if (st.sucio && st.ultimo && st.id) { ev.preventDefault(); ev.returnValue = ''; } });

cargarParametros();
pintarUsuario();
pintarBarra();
if (configInvalida) $('avisos').innerHTML = '<li>El enlace del historial en config.js no es un enlace válido de Apps Script (debe terminar en /exec). Se usa el historial local.</li>';
