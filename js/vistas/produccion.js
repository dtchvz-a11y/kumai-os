// KUMAI OS · Producción: plan del motor, vitrina, sabores de la semana y lotes
import { esc, dinero, sumarDias, fechaCorta, fechaHumana, diasEntre } from '../util.js';
import { lunesDe, precioPromo, FORMATOS_INICIAL } from '../modelo.js';
import { parametros, techoSemanal, minutosSemana, saboresDeSemana, horas, claveDia, vidaVenta, soletasDe } from '../motor.js';
import * as op from '../operacion.js';
import { eventoActivo } from '../analisis.js';
import { deYmd } from '../util.js';

/** Punto de venta de hoy: mostrador, Andador (domingo por defecto) o un evento de puesto propio en curso. */
export function puntos(app) {
  const hoy = app.hoy();
  const evs = app.base.lista('eventos').filter(e => e.tipo === 'puesto' && (eventoActivo(e) || e.estatus === 'entregado') && e.fechaInicio <= hoy && (e.fechaFin || e.fechaInicio) >= hoy).map(e => e.nombre);
  return [...new Set(['Mostrador', 'Andador Raíces Hidrocálidas', ...evs])];
}
export function puntoDeHoy(app) {
  const m = app.base.meta, hoy = app.hoy();
  if (m.puntoVentaFecha === hoy && puntos(app).includes(m.puntoVenta)) return m.puntoVenta;
  return deYmd(hoy).getDay() === 0 ? 'Andador Raíces Hidrocálidas' : 'Mostrador';
}

const estado = app => app.ui.prod || (app.ui.prod = { sub: 'hoy', semana: 'esta' });
/** Abre Producción en una de sus pestañas (desde Hoy). */
export function abrirEn(app, sub, semana) { Object.assign(estado(app), { sub }, semana ? { semana } : {}); }
const discosPorTanda = app => ((app.cfg().formatos || {}).bowl || FORMATOS_INICIAL.bowl).discosPorTanda;
const h1 = min => horas(min) + ' h';
const TIPO = { crema: 'Batch de crema base', horneado: 'Hornear soletas', armado: 'Armar', lavado: 'Lavado del horneado' };
const precioMostrador = (app, id) => ((app.producto(id, 'rebanada') || { precios: {} }).precios.Mostrador) || 0;
const promoDe = (app, id) => precioPromo(app.cfg().precios, precioMostrador(app, id), (app.producto(id, 'rebanada') || {}).sinPromo);
const precioOtro = p => p.precios.Mostrador ?? Object.values(p.precios)[0] ?? 0;
function otrosHtml(app) {
  const os = app.otros();
  if (!os.length) return '';
  return `<div class="taskday"><h3>Otras líneas · en prueba</h3><div class="mini">Cada toque es 1 pieza vendida en el punto de hoy. El combo saca un bowl de la vitrina.</div>
    <div class="chips" style="margin:8px 0 8px">${os.map(p => `<button class="chip" data-accion="produccion.venderOtro" data-id="${esc(p.id)}">${esc(p.nombre)} · ${dinero(precioOtro(p))}</button>`).join('')}</div></div>`;
}

const nBowls = n => `${n} ${n === 1 ? 'bowl' : 'bowls'}`;
const ENTERO = { molde: ['molde completo', 'moldes completos'], pastel: ['pastel', 'pasteles'] };
/** "10 bowls y 1 pastel": lo que sale de una lista de botes por armar. */
function resumenArmado(moldes, porMolde = 5) {
  const n = f => moldes.filter(m => (m.formato || 'bowl') === f).length, partes = [];
  if (n('bowl')) partes.push(nBowls(n('bowl') * porMolde));
  for (const f of ['molde', 'pastel']) if (n(f)) partes.push(`${n(f)} ${ENTERO[f][n(f) === 1 ? 0 : 1]}`);
  return partes.length > 1 ? partes.slice(0, -1).join(', ') + ' y ' + partes[partes.length - 1] : partes[0] || '';
}
const deEntero = m => (ENTERO[m.formato] ? ENTERO[m.formato][0] : '');

export function textoTarea(app, t) {
  const R = app.recetasPorId();
  if (t.tipo === 'armado') {
    const nombres = t.moldes.map(m => `${R.get(m.recetaId) ? R.get(m.recetaId).nombre : '?'}${[deEntero(m), m.motivo === 'pedido' ? m.folio : ''].filter(Boolean).length ? ` (${[deEntero(m), m.motivo === 'pedido' ? m.folio : ''].filter(Boolean).join(', ')})` : ''}`);
    return `Armar ${resumenArmado(t.moldes, app.cfg().rebanadasPorMolde)}: ${nombres.join(', ')}`;
  }
  if (t.tipo === 'horneado') return `Hornear ${t.tandas} ${t.tandas === 1 ? 'tanda' : 'tandas'} de soletas (${t.cantidad} soletillas o ${t.tandas * discosPorTanda(app)} discos)`;
  if (t.tipo === 'crema') return 'Batch de crema base (10 botes) y lavado';
  return TIPO[t.tipo];
}
export function filaTarea(app, t) {
  const sub = t.tipo === 'armado' ? `${h1(t.trabajoMin)} de armado + ${h1(t.lavadoMin)} de lavado` : t.tipo === 'crema' ? '1 h de batido + 1 h de lavado' : h1(t.duracionMin);
  if (t.tipo === 'lavado') return `<div class="checkrow pasivo"><div class="box"></div><div class="checkbody"><div><span class="clock-inline">${t.inicio}</span>${esc(textoTarea(app, t))}</div><div class="mini">${sub}</div></div></div>`;
  return `<button type="button" class="checkrow" data-accion="produccion.tarea" data-id="${esc(t.id)}"><div class="box"></div><div class="checkbody"><div><span class="clock-inline">${t.inicio}</span>${esc(textoTarea(app, t))}</div><div class="mini">${sub}</div></div></button>`;
}
/** Avisos del motor. Si hay más de uno se juntan en un renglón que se abre, para no empujar la vitrina fuera de la pantalla. */
export function alertasHtml(pl, extra = '') {
  const lim = f => f.replace(/(\d{4}-\d{2}-\d{2})/g, x => fechaCorta(x));
  const noCabe = pl.alertas.filter(a => a.tipo === 'no-cabe');
  const items = noCabe.map(a => `<div class="alert"><div><b>No cabe:</b> ${esc(lim(a.texto))} Opciones: mover la fecha, adelantar soletas o rechazarlo.</div></div>`);
  const cortos = pl.alertas.filter(a => a.tipo === 'mostrador-corto');
  if (cortos.length === 1) items.push(`<div class="alert soft"><div><b>Vitrina:</b> ${esc(lim(cortos[0].texto))}</div></div>`);
  else if (cortos.length) items.push(`<div class="alert soft"><div><b>Vitrina corta ${cortos.length} días:</b> ${cortos.map(a => `${esc(fechaCorta(a.fecha))} (faltan ${a.moldes})`).join(', ')}. No alcanzan las horas para el mínimo de mostrador; los pedidos van primero.</div></div>`);
  const nExtra = (extra.match(/class="alert/g) || []).length;
  if (items.length + nExtra <= 1) return items.join('') + extra;
  const partes = [];
  if (noCabe.length) partes.push(`<b>${noCabe.length} ${noCabe.length === 1 ? 'pedido no cabe' : 'pedidos no caben'}</b>`);
  if (cortos.length) partes.push(`vitrina corta ${cortos.length} ${cortos.length === 1 ? 'día' : 'días'}`);
  if (nExtra) partes.push(`${partes.length ? `${nExtra} ${nExtra === 1 ? 'aviso más' : 'avisos más'}` : `<b>${nExtra} avisos</b>`}`);
  return `<details class="avisos"><summary><span>${partes.join(' · ')}</span></summary>${items.join('')}${extra}</details>`;
}

/** Lo siguiente que toca hacer, con su botón. Sale en Hoy y en Producción. */
export function siguienteHtml(app, pl, { verPlan = false } = {}) {
  const t = pl.tareas.find(x => x.tipo !== 'lavado'), hoy = app.hoy();
  if (!t) return '';
  const sub = t.tipo === 'armado' ? `${h1(t.trabajoMin)} de armado + ${h1(t.lavadoMin)} de lavado` : t.tipo === 'crema' ? '1 h de batido + 1 h de lavado' : h1(t.duracionMin);
  return `<section class="siguiente"><div class="cuando">Lo siguiente · ${t.fecha === hoy ? '' : esc(fechaHumana(t.fecha, hoy)) + ', '}${t.inicio}</div>
    <div class="que">${esc(textoTarea(app, t))}</div><div class="sub">${esc(sub)}</div>
    <div class="acciones h"><button class="primary" data-accion="produccion.tarea" data-id="${esc(t.id)}">Marcar hecha</button>${verPlan ? '<button class="secondary" style="flex:0 0 auto" data-accion="app.ir" data-vista="produccion" data-sub="plan">Ver plan</button>' : ''}</div></section>`;
}

/** Moldes completos y pasteles armados: no se venden con "Vender 1", salen al entregar su pedido. */
function enterosHtml(app) {
  const hoy = app.hoy(), xs = op.piezasEnteras(app.base, hoy, app.cfg().rebanadasPorMolde);
  if (!xs.length) return '';
  return `<div class="cintillo">Moldes y pasteles armados</div>${xs.map(x => `<div class="insumorow"><span>${x.formato === 'pastel' ? 'Pastel' : 'Molde'} · ${esc(x.receta.nombre)}${x.lote.fechaProduccion === hoy ? ' · sale mañana' : ` · hasta ${esc(fechaCorta(x.lote.caducidad))}`}</span><span class="folio">${esc(x.folio || 'libre')}</span></div>`).join('')}
    <div class="mini" style="padding:6px 2px 4px">Se descuentan al marcar su pedido como entregado. Si vendes uno en mostrador, captúralo como pedido con canal Mostrador.</div>`;
}

/** Vitrina con venta rápida: se usa en Producción y en Hoy. */
export function vitrinaHtml(app, pl, { completa = true } = {}) {
  const hoy = app.hoy(), vit = op.stockVitrina(app.base, hoy), total = vit.reduce((t, x) => t + x.hoy, 0), obj = pl.dias[0].objetivo, pv = puntoDeHoy(app);
  return `<div class="taskday"><h3>Vitrina · ${nBowls(total)}${obj ? ` · mínimo de hoy ${obj}` : ''}</h3>
    <div class="punto"><label for="pvSel">Hoy vendo en</label><select id="pvSel" data-entrada="produccion.punto">${puntos(app).map(x => `<option ${x === pv ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
    ${vit.length ? vit.map(x => `<div class="saborrow"><div class="crece"><b>${esc(x.receta.nombre)}</b><span class="${x.vence === hoy ? 'urge' : ''}">${nBowls(x.hoy)}${x.vence ? ` · ${x.vence === hoy ? 'último día' : 'hasta ' + fechaCorta(x.vence)}` : ''}${x.manana ? ` · ${x.manana} salen mañana` : ''}</span></div>
      <button class="secondary" ${x.hoy + x.manana ? '' : 'disabled'} data-accion="produccion.vender" data-id="${esc(x.recetaId)}">Vender 1</button>${promoDe(app, x.recetaId) ? `<button class="secondary promo" ${x.hoy + x.manana ? '' : 'disabled'} data-accion="produccion.venderPromo" data-id="${esc(x.recetaId)}" aria-label="Vender 1 de ${esc(x.receta.nombre)} a precio promo">A ${dinero(promoDe(app, x.recetaId))}</button>` : ''}</div>`).join('') : '<div class="mini" style="padding:12px 2px">Sin bowls registrados. Al marcar un armado como hecho aparecen aquí.</div>'}
    ${enterosHtml(app)}
    ${completa ? '<div class="acciones h" style="margin:10px 0 6px"><button class="secondary" data-accion="produccion.conteo">Conteo al cierre</button><button class="secondary" data-accion="produccion.fuera">Registrar producción</button></div>' : ''}</div>`;
}

export function render(app) {
  const u = estado(app), hoy = app.hoy(), cfg = app.cfg(), P = parametros(cfg), pl = app.plan(14);
  const lunes = lunesDe(hoy);
  const s = pl.semanas.find(x => x.lunes === lunes) || { totalMin: 0, horneadoMin: 0, cremaMin: 0, armadoMin: 0, lavadoMin: 0, moldes: 0, moldesPedido: 0, moldesMostrador: 0 };
  const restoSemana = pl.dias.filter(d => d.fecha <= sumarDias(lunes, 6)).reduce((t, d) => t + d.disponibleMin, 0);
  const techo = techoSemanal(P);
  const stats = `<div class="grid2">
      <div class="stat"><div class="n">${horas(s.totalMin)} <small>h</small></div><div class="l">Por hacer esta semana · quedan ${horas(restoSemana)} h</div></div>
      <div class="stat"><div class="n">${s.moldes}</div><div class="l">Botes por armar (5 bowls, 1 molde o 1 pastel) · ${s.moldesPedido} de pedidos, ${s.moldesMostrador} de mostrador</div></div>
      <div class="stat"><div class="n">${horas(s.horneadoMin)} <small>h</small></div><div class="l">De horno · lavado ${horas(s.lavadoMin)} h</div></div>
      <div class="stat"><div class="n">${techo.techo}</div><div class="l">Techo por semana con ${horas(minutosSemana(P))} h y ${P.moldesFisicos} moldes</div></div>
    </div>`;

  // ----- sabores de la semana -----
  const lunesSel = u.semana === 'esta' ? lunes : sumarDias(lunes, 7);
  const oper = app.sabores().filter(r => r.menu === 'operativo');
  const sem = saboresDeSemana(cfg.semanas || {}, lunesSel, oper);
  const sabores = `<div class="taskday"><h3>Sabores de mostrador</h3>
    <div class="seg"><button class="${u.semana === 'esta' ? 'on' : ''}" data-accion="produccion.semana" data-semana="esta">Esta semana</button><button class="${u.semana === 'prox' ? 'on' : ''}" data-accion="produccion.semana" data-semana="prox">Semana del ${esc(fechaCorta(sumarDias(lunes, 7)).slice(4))}</button></div>
    <div class="chips">${oper.map(r => `<button class="chip ${sem.ids.includes(r.id) ? 'on' : ''}" data-accion="produccion.sabor" data-id="${esc(r.id)}" data-lunes="${lunesSel}">${esc(r.nombre)}</button>`).join('')}</div>
    <div class="mini" style="padding:0 2px 8px">${sem.elegida ? `${sem.ids.length} sabores elegidos. La app reparte los botes entre ellos.` : sem.heredadaDe ? 'Sin elegir todavía: se repiten los de la semana anterior. Toca un sabor para cambiarlos.' : 'Sin elegir: entra todo el menú operativo. Toca un sabor para quitarlo.'}</div></div>`;

  // ----- plan por día -----
  let plan = '<div class="cintillo">Plan de producción</div>', alguno = false;
  for (const d of pl.dias.slice(0, 8)) {
    const ts = pl.tareas.filter(t => t.fecha === d.fecha);
    if (!ts.length && !d.objetivo && !d.pedidos.length) continue;
    alguno = true;
    plan += `<div class="taskday"><h3>${esc(fechaHumana(d.fecha, hoy))} · ${h1(d.usadoMin)} de ${h1(d.disponibleMin)}${d.saturado ? ' · lleno' : ''}</h3>
      ${ts.map(t => filaTarea(app, t)).join('') || '<div class="mini" style="padding:12px 2px">Nada que producir.</div>'}
      <div class="mini" style="padding:6px 2px 6px">${d.objetivo ? `Vitrina al abrir, con este plan: ${d.stockPlaneado} de ${d.objetivo} bowls.` : 'Sin mínimo de mostrador.'}${d.pedidos.length ? ` ${d.pedidos.length} ${d.pedidos.length === 1 ? 'pedido' : 'pedidos'}, ${d.rebanadasPedidos} porciones.` : ''}</div></div>`;
  }
  if (!alguno) plan += '<div class="empty">Sin producción pendiente.</div>';

  // ----- lotes -----
  const lotes = app.base.lista('lotes').filter(l => l.disponible > 0 && l.tipo !== 'producto').sort((a, b) => a.caducidad.localeCompare(b.caducidad));
  const lotesH = `<div class="taskday"><h3>Crema y soletas</h3>` + (lotes.length ? lotes.map(l => {
    const q = diasEntre(hoy, l.caducidad), dia = diasEntre(l.fechaProduccion, hoy) + 1;
    return `<div class="insumorow"><span>${l.tipo === 'crema' ? `Crema base · día ${dia} de ${P.cremaVidaDias}${dia >= 3 && q >= 0 ? ' · re-batir' : ''}` : `Soletas del ${esc(fechaCorta(l.fechaProduccion))}`}${q < 0 ? ' · <b>caducó</b>' : q <= 1 ? ` · ${q === 0 ? 'último día' : 'vence mañana'}` : ''}</span><span class="folio">${l.disponible} ${l.tipo === 'crema' ? (l.disponible === 1 ? 'bote' : 'botes') : 'pzas'}</span></div>`;
  }).join('') : '<div class="mini" style="padding:8px 2px 10px">Sin lotes registrados.</div>') + '</div>';

  const deHoy = pl.tareas.filter(t => t.fecha === hoy);
  const cab = `<h2 class="viewtitle">Producción</h2>
    <div class="seg">${[['hoy', 'Hoy'], ['plan', 'Plan'], ['sabores', 'Sabores']].map(([k, t]) => `<button class="${u.sub === k ? 'on' : ''}" data-accion="produccion.sub" data-sub="${k}">${t}</button>`).join('')}</div>`;
  if (u.sub === 'sabores') return cab + sabores;
  if (u.sub === 'plan') return cab + `<div class="cols"><div class="col-a"><div class="o1">${stats}<div class="mini" style="margin:-4px 2px 12px">Esta semana: horneado ${h1(s.horneadoMin)} · crema ${h1(s.cremaMin)} · armado ${h1(s.armadoMin)} · lavado ${h1(s.lavadoMin)}.</div>${alertasHtml(pl)}</div></div>
      <div class="col-b"><div class="o2">${plan}</div></div></div>`;
  return cab + `<div class="cols"><div class="col-a">
      <div class="o1">${siguienteHtml(app, pl)}${alertasHtml(pl)}</div>
      <div class="o4">${deHoy.length ? `<div class="taskday"><h3>Tareas de hoy · ${h1(pl.dias[0].usadoMin)}</h3>${deHoy.map(t => filaTarea(app, t)).join('')}</div>` : ''}</div>
    </div><div class="col-b">
      <div class="o2">${vitrinaHtml(app, pl)}</div>
      <div class="o3">${otrosHtml(app)}</div>
      <div class="o5">${lotesH}<div class="mini" style="margin:2px 2px 14px">El plan se recalcula solo con los pedidos, la vitrina y los lotes reales. Supone que cada día se vende el ${P.mostrador.ventaEsperadaPct}% del mínimo de mostrador (se cambia en Ajustes).</div></div>
    </div></div>`;
}

/** Qué entra y qué se descuenta al marcar el armado, solo de los formatos que trae la tarea. */
function notaArmado(app, moldes) {
  const P = parametros(app.cfg()), hay = f => moldes.some(m => (m.formato || 'bowl') === f), n = f => soletasDe(null, f, P);
  const usa = [];
  if (hay('bowl')) usa.push(`5 bowls llevan ${(P.formatos.bowl.discos * P.rebanadas)} discos (cuentan como ${n('bowl')} soletillas)`);
  if (hay('molde')) usa.push(`un molde, ${n('molde')} soletillas`);
  if (hay('pastel')) usa.push(`un pastel, ${n('pastel')} con su borde`);
  return `${hay('bowl') ? 'Los bowls entran a la vitrina y salen a la venta mañana. ' : ''}Cada uno descuenta 1 bote, su grenetina y sus soletas: ${usa.join('; ')}.`;
}

function modalTarea(app, t) {
  const R = app.recetasPorId();
  let cuerpo = '';
  if (t.tipo === 'crema') cuerpo = `<label for="tBotes">Botes que salieron</label><input id="tBotes" type="number" inputmode="numeric" value="${t.cantidad}">`;
  if (t.tipo === 'horneado') cuerpo = `<div class="dos"><div><label for="tTandas">Tandas horneadas</label><input id="tTandas" type="number" inputmode="numeric" value="${t.tandas}"></div><div><label for="tPiezas">Soletas buenas</label><input id="tPiezas" type="number" inputmode="numeric" value="${t.cantidad}"></div></div>`;
  if (t.tipo === 'armado') cuerpo = `<label>Lo que armaste</label>${t.moldes.map((m, i) => `<label style="text-transform:none;letter-spacing:0;font-size:15px;color:var(--t1);margin:10px 0"><input type="checkbox" checked data-molde="${i}" style="width:auto;margin-right:10px">${esc(R.get(m.recetaId) ? R.get(m.recetaId).nombre : '?')}${` · ${deEntero(m) || '5 bowls'}`}${m.motivo === 'pedido' ? ` · ${esc(m.folio)}` : ' · mostrador'}</label>`).join('')}
    <div class="smallnote">${notaArmado(app, t.moldes)}</div>`;
  app.ui.tarea = t;
  app.modal(`<h3>${esc(TIPO[t.tipo])}</h3><div class="mini">${esc(fechaHumana(t.fecha, app.hoy()))} · ${t.inicio} · ${esc(textoTarea(app, t))}</div>${cuerpo}
    <div class="modal-actions"><button class="secondary" data-accion="app.cerrarModal">Cancelar</button><button class="primary" data-accion="produccion.hecha">Marcar como hecha</button></div>`);
}

const nombreSabor = (app, id) => (app.base.get('recetas', id) || {}).nombre || 'bowl';
/** Toda venta rápida dice qué se vendió y a cuánto, y se puede deshacer por 6 segundos. */
function avisarVenta(app, texto, traza) {
  app.render();
  app.toast(texto, 6000, { texto: 'Deshacer', fn: async () => { await op.deshacerVenta(app.base, traza); app.render(); app.toast('Venta deshecha'); } });
}

export const acciones = {
  sub: (app, d) => { estado(app).sub = d.sub; app.render(); },
  semana: (app, d) => { estado(app).semana = d.semana; app.render(); },
  async sabor(app, d) {
    const cfg = app.cfg(), oper = app.sabores().filter(r => r.menu === 'operativo');
    const actual = saboresDeSemana(cfg.semanas || {}, d.lunes, oper).ids;
    const nuevo = actual.includes(d.id) ? actual.filter(x => x !== d.id) : [...actual, d.id];
    if (!nuevo.length) return app.toast('Deja al menos un sabor');
    await app.base.guardar('config', { ...cfg, semanas: { ...(cfg.semanas || {}), [d.lunes]: nuevo } });
    app.render();
  },
  tarea: (app, d) => { const t = app.plan(14).tareas.find(x => x.id === d.id); if (t) modalTarea(app, t); },
  async hecha(app) {
    const t = app.ui.tarea, cfg = app.cfg(), hoy = app.hoy(), n = id => Number(document.getElementById(id).value) || 0;
    let avisos = [];
    if (t.tipo === 'crema') { if (n('tBotes') <= 0) return app.toast('Escribe cuántos botes salieron'); await op.hacerCrema(app.base, cfg, hoy, n('tBotes')); }
    if (t.tipo === 'horneado') { if (n('tTandas') <= 0) return app.toast('Escribe cuántas tandas'); await op.hornear(app.base, cfg, hoy, n('tTandas'), n('tPiezas')); }
    if (t.tipo === 'armado') {
      const moldes = t.moldes.filter((m, i) => document.querySelector(`[data-molde="${i}"]`).checked);
      if (!moldes.length) return app.toast('Marca al menos uno');
      avisos = await op.armar(app.base, cfg, hoy, moldes);
    }
    app.ui.tarea = null; app.cerrarModal(); app.render();
    app.toast(avisos[0] || 'Hecho. Plan recalculado.', avisos.length ? 6000 : 2600);
  },
  async vender(app, d) {
    const traza = [], precio = precioMostrador(app, d.id);
    await op.venderMostrador(app.base, d.id, 1, precio, app.hoy(), puntoDeHoy(app), { traza });
    avisarVenta(app, `1 ${nombreSabor(app, d.id)} · ${dinero(precio)}`, traza);
  },
  async venderPromo(app, d) {
    const lista = precioMostrador(app, d.id), promo = promoDe(app, d.id);
    if (!promo) return app.toast('Ese sabor no tiene precio promo');
    const traza = [];
    await op.venderMostrador(app.base, d.id, 1, promo, app.hoy(), puntoDeHoy(app), { lista, traza });
    avisarVenta(app, `1 ${nombreSabor(app, d.id)} · ${dinero(promo)} promo`, traza);
  },
  async venderOtro(app, d) {
    const p = app.base.get('productos', d.id);
    if (!p) return;
    if (!p.conRebanada) {
      const traza = [];
      await op.venderOtro(app.base, p, 1, precioOtro(p), app.hoy(), puntoDeHoy(app), { traza });
      return avisarVenta(app, `1 ${p.nombre} · ${dinero(precioOtro(p))}`, traza);
    }
    const vit = op.stockVitrina(app.base, app.hoy()).filter(x => x.hoy + x.manana > 0);
    if (!vit.length) return app.toast('El combo lleva un bowl y la vitrina está vacía');
    app.modal(`<h3>${esc(p.nombre)} · ${dinero(precioOtro(p))}</h3><div class="mini">¿De qué sabor es el bowl?</div>
      ${vit.map(x => `<div class="saborrow"><div class="crece"><b>${esc(x.receta.nombre)}</b><span>${x.hoy + x.manana} en vitrina</span></div><button class="secondary" data-accion="produccion.venderCombo" data-id="${esc(p.id)}" data-receta="${esc(x.recetaId)}">Este</button></div>`).join('')}
      <div class="modal-actions"><button class="secondary" data-accion="app.cerrarModal">Cancelar</button></div>`);
  },
  async venderCombo(app, d) {
    const p = app.base.get('productos', d.id), traza = [];
    await op.venderOtro(app.base, p, 1, precioOtro(p), app.hoy(), puntoDeHoy(app), { recetaId: d.receta, precioRebanada: precioMostrador(app, d.receta), traza });
    app.cerrarModal(); avisarVenta(app, `1 ${p.nombre} · ${dinero(precioOtro(p))}`, traza);
  },
  conteo(app) {
    const vit = op.stockVitrina(app.base, app.hoy());
    if (!vit.length) return app.toast('No hay bowls registrados en vitrina');
    app.modal(`<h3>Conteo de vitrina</h3><div class="mini">Escribe cuántos bowls quedan de cada sabor. Deja vacío lo que no contaste.</div>
      ${vit.map(x => `<div class="stockfila"><div><b>${esc(x.receta.nombre)}</b><span>la app tiene ${x.hoy + x.manana}</span></div><input type="number" inputmode="numeric" min="0" placeholder="${x.hoy + x.manana}" data-conteo="${esc(x.recetaId)}" aria-label="${esc(x.receta.nombre)}"></div>`).join('')}
      <div class="acciones"><button class="primary" data-accion="produccion.guardarConteo" data-modo="venta">Guardar: lo que falta se vendió</button>
      <button class="secondary" data-accion="produccion.guardarConteo" data-modo="corregir">Solo corregir, sin registrar venta</button>
      <button class="ghost" data-accion="app.cerrarModal">Cancelar</button></div>`);
  },
  async guardarConteo(app, d) {
    const conteo = {}; for (const i of document.querySelectorAll('[data-conteo]')) if (i.value !== '') conteo[i.dataset.conteo] = i.value;
    if (!Object.keys(conteo).length) return app.toast('No escribiste ningún conteo');
    if (d.modo === 'venta') {
      const r = await op.conteoCierre(app.base, conteo, id => precioMostrador(app, id), app.hoy(), puntoDeHoy(app));
      app.toast(`Conteo guardado: ${r.vendidas} vendidos${r.corregidas ? `, ${r.corregidas} de más corregidos` : ''}`);
    } else {
      for (const [id, n] of Object.entries(conteo)) await op.corregirVitrina(app.base, id, Math.max(0, Math.round(Number(n) || 0)), app.hoy());
      app.toast('Vitrina corregida');
    }
    app.cerrarModal(); app.render();
  },
  fuera(app) {
    const sab = app.sabores();
    app.modal(`<h3>Registrar producción</h3><div class="mini">Para lo que hiciste fuera del plan, o si la vitrina ya tenía bowls antes de usar la app.</div>
      <label for="xTipo">Qué hiciste</label><select id="xTipo"><option value="armado">Armé bowls (5 por bote)</option><option value="molde">Armé moldes completos</option><option value="pastel">Armé pasteles KUMAI</option><option value="crema">Batch de crema base</option><option value="horneado">Horneé soletas</option><option value="vitrina">Ya tenía bowls en vitrina</option></select>
      <label for="xSabor">Sabor (armado o vitrina)</label><select id="xSabor">${sab.map(r => `<option value="${esc(r.id)}">${esc(r.nombre)}${r.menu === 'operativo' ? '' : ' · reserva'}</option>`).join('')}</select>
      <label for="xCant">Cantidad: botes armados, moldes, pasteles, tandas o bowls en vitrina</label><input id="xCant" type="number" inputmode="numeric" min="1" value="1">
      <div class="modal-actions"><button class="secondary" data-accion="app.cerrarModal">Cancelar</button><button class="primary" data-accion="produccion.guardarFuera">Guardar</button></div>`);
  },
  async guardarFuera(app) {
    const v = id => document.getElementById(id).value, n = Math.max(0, Math.round(Number(v('xCant')) || 0)), cfg = app.cfg(), hoy = app.hoy();
    if (!n) return app.toast('Escribe la cantidad');
    let avisos = [];
    if (v('xTipo') === 'crema') await op.hacerCrema(app.base, cfg, hoy, n);
    else if (v('xTipo') === 'horneado') await op.hornear(app.base, cfg, hoy, n, n * parametros(cfg).horneadaSoletas);
    else if (['armado', 'molde', 'pastel'].includes(v('xTipo'))) avisos = await op.armar(app.base, cfg, hoy, Array.from({ length: n }, () => ({ recetaId: v('xSabor'), formato: v('xTipo') === 'armado' ? 'bowl' : v('xTipo'), motivo: 'mostrador' })));
    else { const x = op.stockVitrina(app.base, hoy).find(s => s.recetaId === v('xSabor')); await op.corregirVitrina(app.base, v('xSabor'), (x ? x.hoy + x.manana : 0) + n, hoy); }
    app.cerrarModal(); app.render(); app.toast(avisos[0] || 'Registrado. Plan recalculado.', avisos.length ? 6000 : 2600);
  },
};

export const entradas = {
  async punto(app, d, el) { await app.base.metaSet('puntoVenta', el.value); await app.base.metaSet('puntoVentaFecha', app.hoy()); app.toast('Las ventas de hoy se anotan en ' + el.value); },
};

export { vidaVenta, claveDia };
