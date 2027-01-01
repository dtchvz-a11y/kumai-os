// KUMAI OS · Ruleta de promociones (Andador): ajustes en Más → Ruleta y modo juego a pantalla completa.
// Datos: config "ruleta" (premios y ajustes) y un registro config "ruleta-AAAA-MM-DD" por día con sus giros.
// Así viajan con la sincronización y el respaldo sin crear tablas nuevas.
import { esc, dinero, fechaCorta, clonar, diasEntre } from '../util.js';
import {
  RULETA_INICIAL, PREMIOS_RECOMENDADOS, COLORES, TIPOS, MIN_GAJOS, MAX_GAJOS, VIGENCIA_CUPON_DIAS,
  idDia, elegir, resumen, anguloDestino, codigoCupon, buscarCupon, totalesDia,
} from '../ruleta-logica.js';

const $ = id => document.getElementById(id);
const azar = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;

export function conf(app) {
  const c = app.base.get('config', 'ruleta');
  return c && !c.deleted ? { ...clonar(RULETA_INICIAL), ...c } : clonar(RULETA_INICIAL);
}
const guardarConf = (app, c) => app.base.guardar('config', { ...c, id: 'ruleta' });
export function dias(app) {
  return app.base.lista('config').filter(r => r.id.startsWith('ruleta-') && r.fecha).sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
}
const dia = (app, fecha) => app.base.get('config', idDia(fecha)) || { id: idDia(fecha), fecha, giros: [] };

// =====================================================================
//  Ajustes (vista dentro de la app)
// =====================================================================
const UMBRAL_PCT = 10; // meta: que la promo cueste menos de 10 % de un bowl por cliente

function kpis(app, c) {
  const r = resumen(c.premios), reb = (app.cfg().precios || {}).rebanada || 85, pct = r.costoEsperado / reb * 100;
  return `<div class="rl-kpis"><div class="rl-kpi ${pct > UMBRAL_PCT ? 'alto' : ''}"><b>${dinero(Math.round(r.costoEsperado * 10) / 10)}</b><span>costo esperado por cliente que gira</span></div>
    <div class="rl-kpi ${pct > UMBRAL_PCT ? 'alto' : ''}"><b>${pct.toFixed(1)}%</b><span>de un bowl de ${dinero(reb)} · meta: menos de ${UMBRAL_PCT}%</span></div></div>`;
}

function filaPremio(p, i, prob) {
  const sel = (f, opciones, v) => `<select id="rl-${i}-${f}" data-entrada="ruleta.campo" data-i="${i}" data-f="${f}">${opciones.map(([k, t]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const num = (f, etq, v) => `<div><label for="rl-${i}-${f}">${etq}</label><input id="rl-${i}-${f}" type="number" inputmode="numeric" min="0" value="${esc(v)}" data-entrada="ruleta.campo" data-i="${i}" data-f="${f}"></div>`;
  return `<div class="rl-premio">
    <div class="rl-cab"><i class="rl-sw" id="rlSw${i}" style="background:${(COLORES[p.color] || COLORES.terracota)[0]}"></i>
      <input class="rl-texto" maxlength="22" value="${esc(p.texto)}" data-entrada="ruleta.campo" data-i="${i}" data-f="texto" aria-label="Texto en la ruleta">
      <b class="rl-prob" id="rlP${i}">${(prob * 100).toFixed(1)}%</b></div>
    <label for="rl-${i}-detalle">Lo que lee el cliente</label><input id="rl-${i}-detalle" value="${esc(p.detalle)}" data-entrada="ruleta.campo" data-i="${i}" data-f="detalle">
    <div class="tres">${num('peso', 'Peso', p.peso)}${num('tope', 'Tope por día', p.tope)}${num('costo', 'Te cuesta $', p.costo)}</div>
    <div class="dos"><div><label for="rl-${i}-tipo">Tipo</label>${sel('tipo', Object.entries(TIPOS), p.tipo)}</div><div><label for="rl-${i}-color">Color</label>${sel('color', Object.keys(COLORES).map(k => [k, k]), p.color)}</div></div>
    <button class="ghost" data-accion="ruleta.quitar" data-i="${i}">Quitar opción</button></div>`;
}

function cuponHtml(app) {
  const q = app.ui.rlCupon || '';
  if (!q) return '';
  const r = buscarCupon(dias(app), q);
  if (!r) return `<div class="mini">No encuentro ese código.</div>`;
  const edad = diasEntre(r.dia.fecha, app.hoy()), vencido = edad > VIGENCIA_CUPON_DIAS;
  return `<div class="rl-cupon"><b>${esc(r.giro.texto)}</b><span>Salió el ${esc(fechaCorta(r.dia.fecha))} a las ${esc(r.giro.hora)} · ${vencido ? `<b class="rl-mal">vencido hace ${edad - VIGENCIA_CUPON_DIAS} días</b>` : `vigente ${VIGENCIA_CUPON_DIAS - edad} días más`}</span>
    ${r.giro.canjeado ? `<span class="rl-mal">Ya se canjeó el ${esc(fechaCorta(r.giro.canjeado))}.</span>` : vencido ? '' : `<button class="primary" data-accion="ruleta.canjear" data-fecha="${esc(r.dia.fecha)}" data-k="${r.k}">Marcar como canjeado</button>`}</div>`;
}

export function render(app) {
  const c = conf(app), r = resumen(c.premios), hoy = app.hoy();
  const dh = dia(app, hoy), th = totalesDia(dh);
  const hist = dias(app).slice(0, 12);
  const gasto = dh.gastoId ? app.base.get('gastos', dh.gastoId) : null;
  const cerradoAlDia = gasto && !gasto.deleted && Number(gasto.monto) === th.costo;
  return `<h2 class="viewtitle">Ruleta</h2>
    <div class="mini">Promociones del Andador. El cliente gira con compra mínima; tú ajustas premios, probabilidades y topes aquí.</div>
    <button class="primary" style="margin:14px 0" data-accion="ruleta.abrir">Abrir ruleta</button>
    <div class="taskday"><h3>Hoy</h3>
      <div class="rl-kpis"><div class="rl-kpi"><b>${th.giros}</b><span>giros</span></div><div class="rl-kpi"><b>${dinero(th.costo)}</b><span>costo estimado</span></div><div class="rl-kpi"><b>${th.cupones}</b><span>cupones</span></div></div>
      ${th.giros ? `<table class="tabla">${Object.entries(th.por).sort((a, b) => b[1].veces - a[1].veces).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r">${v.veces}</td><td class="r">${dinero(v.costo)}</td></tr>`).join('')}</table>` : ''}
      ${th.costo > 0 ? (cerradoAlDia ? `<div class="smallnote">Ya está en Dinero como gasto de Promociones.</div>` : `<button class="secondary" style="width:100%;margin:8px 0" data-accion="ruleta.cerrar" data-fecha="${hoy}">Cerrar día · pasar ${dinero(th.costo)} a Dinero</button>`) : ''}
    </div>
    <div class="taskday"><h3>Canjear cupón</h3>
      <input id="rlBuscar" aria-label="Código del cupón" placeholder="Código, ej. K1206-7QX" autocapitalize="characters" value="${esc(app.ui.rlCupon || '')}" data-entrada="ruleta.buscar">
      <div id="rlCupon">${cuponHtml(app)}</div></div>
    <div class="taskday"><h3>Premios</h3>
      <div id="rlKpis">${kpis(app, c)}</div>
      <div class="smallnote">Probabilidad = peso ÷ suma de pesos. Tope por día 0 = sin tope; al llegar al tope el gajo se sigue viendo pero ya no sale. Los gajos se ven iguales: pon "Aplican condiciones" en el puesto.</div>
      ${c.premios.map((p, i) => filaPremio(p, i, r.prob[i])).join('')}
      <div class="dos" style="margin:10px 0"><button class="secondary" data-accion="ruleta.agregar">+ Agregar opción</button><button class="secondary" data-accion="ruleta.restaurar">Restaurar recomendados</button></div></div>
    <div class="taskday"><h3>General</h3>
      <label for="rlMinimo">Texto de compra mínima</label><input id="rlMinimo" value="${esc(c.minimo)}" data-entrada="ruleta.general" data-f="minimo">
      <div class="dos"><div><label for="rlPin">PIN para salir del juego</label><input id="rlPin" inputmode="numeric" maxlength="4" value="${esc(c.pin)}" data-entrada="ruleta.general" data-f="pin"></div>
      <div><label for="rlSonido">Sonido</label><button id="rlSonido" class="secondary" style="width:100%" data-accion="ruleta.sonido">${c.sonido ? 'Activado' : 'En silencio'}</button></div></div>
      <div class="smallnote">En la tablet activa "No suspender" o deja la ruleta abierta: la app pide que la pantalla no se apague mientras juega.</div></div>
    ${hist.length ? `<div class="taskday"><h3>Domingos anteriores</h3><table class="tabla"><tr><th>Día</th><th class="r">Giros</th><th class="r">Costo</th></tr>${hist.map(d => { const t = totalesDia(d); return `<tr><td>${esc(fechaCorta(d.fecha))}</td><td class="r">${t.giros}</td><td class="r">${dinero(t.costo)}</td></tr>`; }).join('')}</table></div>` : ''}`;
}

function refrescarPremios(app) {
  const c = conf(app), r = resumen(c.premios);
  $('rlKpis').innerHTML = kpis(app, c);
  c.premios.forEach((p, i) => { const e = $('rlP' + i); if (e) e.textContent = (r.prob[i] * 100).toFixed(1) + '%'; const s = $('rlSw' + i); if (s) s.style.background = (COLORES[p.color] || COLORES.terracota)[0]; });
}

let armadoRestaurar = 0;
export const acciones = {
  abrir: app => abrirJuego(app),
  quitar: async (app, d) => {
    const c = conf(app);
    if (c.premios.length <= MIN_GAJOS) return app.toast(`Mínimo ${MIN_GAJOS} opciones`);
    c.premios.splice(Number(d.i), 1); await guardarConf(app, c); app.render();
  },
  agregar: async app => {
    const c = conf(app);
    if (c.premios.length >= MAX_GAJOS) return app.toast(`Máximo ${MAX_GAJOS} opciones para que se lean de lejos`);
    const colores = Object.keys(COLORES);
    c.premios.push({ id: 'p' + Date.now().toString(36), texto: 'Nueva opción', detalle: '', peso: 5, tope: 0, costo: 0, tipo: 'normal', color: colores[c.premios.length % 4] });
    await guardarConf(app, c); app.render();
  },
  restaurar: async app => {
    if (Date.now() - armadoRestaurar > 4000) { armadoRestaurar = Date.now(); return app.toast('Toca otra vez para volver a los premios recomendados'); }
    const c = conf(app); c.premios = clonar(PREMIOS_RECOMENDADOS); await guardarConf(app, c); app.render(); app.toast('Premios recomendados restaurados');
  },
  sonido: async app => { const c = conf(app); c.sonido = !c.sonido; await guardarConf(app, c); app.render(); },
  cerrar: async (app, d) => {
    const dd = dia(app, d.fecha), t = totalesDia(dd);
    const previo = dd.gastoId ? app.base.get('gastos', dd.gastoId) : null;
    const g = await app.base.guardar('gastos', {
      ...(previo && !previo.deleted ? previo : {}), fecha: d.fecha, categoria: 'Promociones', concepto: `Ruleta del Andador · ${t.giros} giros`,
      proveedor: '', monto: t.costo, deducible: false, conFactura: false, comprobante: '', ruletaDia: d.fecha,
    });
    await app.base.guardar('config', { ...dd, gastoId: g.id });
    const cfg = app.cfg(), cats = cfg.categoriasGasto;
    if (cats && !cats.includes('Promociones')) await app.base.guardar('config', { ...cfg, categoriasGasto: [...cats, 'Promociones'] });
    app.render(); app.toast(`${dinero(t.costo)} anotados en Dinero como Promociones`);
  },
  canjear: async (app, d) => {
    const dd = clonar(dia(app, d.fecha)), g = dd.giros[Number(d.k)];
    if (!g) return;
    g.canjeado = app.hoy(); await app.base.guardar('config', dd);
    $('rlCupon').innerHTML = cuponHtml(app); app.toast('Cupón canjeado');
  },
};
export const entradas = {
  campo: async (app, d, el) => {
    const c = conf(app), p = c.premios[Number(d.i)];
    if (!p) return;
    p[d.f] = ['peso', 'tope', 'costo'].includes(d.f) ? Math.max(0, Number(el.value) || 0) : el.value;
    await guardarConf(app, c); refrescarPremios(app);
  },
  general: async (app, d, el) => {
    const c = conf(app);
    if (d.f === 'pin') { const v = el.value.replace(/\D/g, '').slice(0, 4); el.value = v; if (v.length !== 4) return; c.pin = v; app.toast('PIN guardado'); }
    else c[d.f] = el.value;
    await guardarConf(app, c);
  },
  buscar: (app, d, el) => { app.ui.rlCupon = el.value; $('rlCupon').innerHTML = cuponHtml(app); },
};

// =====================================================================
//  Juego (capa a pantalla completa, fuera del repintado de la app)
// =====================================================================
let J = null; // estado del juego mientras está abierto

const ICONO = {
  sonOn: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>',
  sonOff: '<svg viewBox="0 0 24 24"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6M16 9l6 6"/></svg>',
  pantalla: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  salir: '<svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
};

export function abrirJuego(app) {
  const capa = $('ruletaJuego'), c = conf(app);
  J = { app, rot: 0, girando: false, ac: null, ro: null, wake: null, pin: '' };
  capa.innerHTML = `<div class="rj">
    <div class="rj-rueda"><svg class="rj-flecha" viewBox="0 0 40 46" aria-hidden="true"><path d="M20 44 3 8a17 17 0 0 1 34 0Z" fill="#f9e6d3" stroke="#151617" stroke-width="3"/><circle cx="20" cy="14" r="6" fill="#c9420c"/></svg><canvas id="rjCanvas" aria-label="Ruleta de promociones"></canvas></div>
    <div class="rj-lado"><h1>Gira<br>y gana</h1><p class="rj-min">${esc(c.minimo)}</p>
      <button class="rj-girar" id="rjGirar">Girar</button>
      <div class="rj-tools"><button id="rjSon" aria-label="Sonido"></button><button id="rjPant" aria-label="Pantalla completa">${ICONO.pantalla}</button><button id="rjSalir" aria-label="Salir">${ICONO.salir}</button></div>
      <div class="rj-firma"><b>KUMAI</b><small>TIRAMISÚ · AGUASCALIENTES</small></div></div>
    <div class="rj-ov" id="rjRes"><div class="rj-carta" role="dialog" aria-live="polite"><p class="rj-k" id="rjK"></p><h2 id="rjT"></h2><p id="rjD"></p><div id="rjC"></div><button class="rj-btn" id="rjOk">Listo</button></div></div>
    <div class="rj-ov" id="rjPin"><div class="rj-pin"><p>PIN para salir</p><div class="rj-dots" id="rjDots"></div>
      <div class="rj-pad" id="rjPad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '⌫', 0, '×'].map(k => `<button data-k="${k}">${k}</button>`).join('')}</div></div></div></div>`;
  capa.hidden = false; document.body.classList.add('modo-ruleta');
  pintarSonido();
  $('rjGirar').onclick = girar;
  $('rjSon').onclick = async () => { const c2 = conf(app); c2.sonido = !c2.sonido; await guardarConf(app, c2); pintarSonido(); if (c2.sonido) tic(); };
  $('rjPant').onclick = () => pantallaCompleta(true);
  $('rjSalir').onclick = pedirPin;
  $('rjPad').onclick = ev => teclaPin(ev.target.dataset.k);
  $('rjOk').onclick = () => { $('rjRes').classList.remove('on'); if ($('rjOk').dataset.otra) setTimeout(girar, 250); };
  J.ro = new ResizeObserver(dibujar); J.ro.observe($('rjCanvas'));
  if (document.fonts && document.fonts.load) document.fonts.load('40px Chango').then(dibujar, () => {});
  pantallaCompleta(false);
  mantenerPantalla();
}

function cerrarJuego() {
  if (!J) return;
  J.ro && J.ro.disconnect();
  try { J.wake && J.wake.release(); } catch (e) { /* ya liberado */ }
  try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch (e) { /* sin bloqueo */ }
  try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch (e) { /* sin pantalla completa */ }
  const app = J.app; J = null;
  $('ruletaJuego').hidden = true; $('ruletaJuego').innerHTML = ''; document.body.classList.remove('modo-ruleta');
  app.render();
}

async function pantallaCompleta(avisar) {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    // En la tablet, la ruleta se ve mejor acostada; si el equipo no deja, se queda como está.
    if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape').catch(() => {});
  } catch (e) { if (avisar) J && J.app.toast('Este navegador no deja pantalla completa'); }
}
async function mantenerPantalla() {
  try { if (navigator.wakeLock) J.wake = await navigator.wakeLock.request('screen'); } catch (e) { /* sin bloqueo de pantalla */ }
}
document.addEventListener('visibilitychange', () => { if (J && !document.hidden) mantenerPantalla(); });

// ---------- dibujo ----------
function partirTexto(ctx, txt, anchoMax, altoMax) {
  const T = txt.toUpperCase(), palabras = T.split(' ');
  ctx.font = altoMax + 'px Chango';
  const f1 = Math.min(altoMax, altoMax * anchoMax / ctx.measureText(T).width);
  if (palabras.length < 2 || f1 >= altoMax * 0.7) return { lineas: [T], fs: f1 };
  let mejor = null;
  for (let i = 1; i < palabras.length; i++) {
    const l = [palabras.slice(0, i).join(' '), palabras.slice(i).join(' ')], m = Math.max(...l.map(x => x.length));
    if (!mejor || m < mejor.m) mejor = { m, l };
  }
  const h2 = altoMax * 0.72; ctx.font = h2 + 'px Chango';
  const f2 = Math.min(h2, h2 * anchoMax / Math.max(...mejor.l.map(x => ctx.measureText(x).width)));
  return f2 > f1 ? { lineas: mejor.l, fs: f2 } : { lineas: [T], fs: f1 };
}

function dibujar() {
  if (!J) return;
  const cv = $('rjCanvas'), ctx = cv.getContext('2d'), premios = conf(J.app).premios;
  const caja = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1, S = Math.round(caja.width * dpr);
  if (!S) return;
  if (cv.width !== S) cv.width = cv.height = S;
  const R = S / 2, n = premios.length, a = 2 * Math.PI / n, ro = R * 0.95;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, S, S); ctx.translate(R, R);
  ctx.beginPath(); ctx.arc(0, 0, R * 0.995, 0, 7); ctx.fillStyle = '#2a2b2e'; ctx.fill();
  ctx.rotate(J.rot);
  premios.forEach((p, i) => {
    const [fondo, letra] = COLORES[p.color] || COLORES.terracota, ini = -Math.PI / 2 - a / 2 + i * a;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, ro, ini, ini + a); ctx.closePath();
    ctx.fillStyle = fondo; ctx.fill(); ctx.strokeStyle = '#151617'; ctx.lineWidth = R * 0.012; ctx.stroke();
    ctx.save(); ctx.rotate(ini + a / 2);
    const dentro = R * 0.24, largo = ro - dentro - R * 0.06, cuerda = 2 * Math.sin(a / 2) * (dentro + largo * 0.55);
    const f = partirTexto(ctx, p.texto || '', largo, Math.min(R * 0.12, cuerda * 0.42));
    ctx.fillStyle = letra; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.font = f.fs + 'px Chango';
    const lh = f.fs * 1.02, y0 = -(f.lineas.length - 1) * lh / 2;
    f.lineas.forEach((l, j) => ctx.fillText(l, ro - R * 0.06, y0 + j * lh));
    ctx.restore();
  });
  for (let i = 0; i < n; i++) { const ini = -Math.PI / 2 - a / 2 + i * a; ctx.beginPath(); ctx.arc(Math.cos(ini) * R * 0.975, Math.sin(ini) * R * 0.975, R * 0.016, 0, 7); ctx.fillStyle = '#f9e6d3'; ctx.fill(); }
  ctx.rotate(-J.rot);
  ctx.beginPath(); ctx.arc(0, 0, R * 0.2, 0, 7); ctx.fillStyle = '#151617'; ctx.fill(); ctx.lineWidth = R * 0.018; ctx.strokeStyle = '#f9e6d3'; ctx.stroke();
  ctx.fillStyle = '#f9e6d3'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = (R * 0.075) + 'px Chango'; ctx.fillText('KUMAI', 0, R * 0.005);
}

// ---------- sonido (sintetizado: no hay archivos que cargar) ----------
function audio() {
  try { J.ac = J.ac || new (window.AudioContext || window.webkitAudioContext)(); if (J.ac.state === 'suspended') J.ac.resume(); } catch (e) { /* sin audio */ }
  return J.ac;
}
function tono(f, dur, tipo, vol, despues = 0) {
  if (!J || !conf(J.app).sonido) return;
  const c = audio(); if (!c) return;
  const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + despues;
  o.type = tipo; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur);
}
const tic = () => tono(1500, 0.04, 'square', 0.06);
function campana(grande) {
  [659, 784, 988, 1319].forEach((f, i) => tono(f, 0.5, 'triangle', 0.18, i * 0.11));
  if (grande) [1319, 1568, 1976].forEach((f, i) => tono(f, 0.6, 'triangle', 0.14, 0.5 + i * 0.1));
}
function pintarSonido() { const s = conf(J.app).sonido; $('rjSon').innerHTML = s ? ICONO.sonOn : ICONO.sonOff; $('rjSon').setAttribute('aria-label', s ? 'Silenciar' : 'Activar sonido'); }

// ---------- giro ----------
function girar() {
  if (!J || J.girando) return;
  const app = J.app, premios = conf(app).premios, n = premios.length;
  if (n < MIN_GAJOS) return;
  audio();
  const hoy = app.hoy(), i = elegir(premios, dia(app, hoy).giros, azar), a = 2 * Math.PI / n;
  const suave = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ini = J.rot, fin = anguloDestino(ini, i, n, suave ? 1 : 6 + Math.floor(azar() * 2), azar() - 0.5);
  const dur = suave ? 1200 : 5600, t0 = performance.now();
  let ultimo = Math.floor((ini + a / 2) / a);
  J.girando = true; $('rjGirar').disabled = true;
  const paso = ahora => {
    if (!J) return;
    const t = Math.min(1, (ahora - t0) / dur), e = 1 - Math.pow(1 - t, 4);
    J.rot = ini + (fin - ini) * e; dibujar();
    const g = Math.floor((J.rot + a / 2) / a); if (g !== ultimo) { ultimo = g; tic(); }
    if (t < 1) requestAnimationFrame(paso); else terminar(premios[i], hoy);
  };
  requestAnimationFrame(paso);
}

async function terminar(p, fecha) {
  const app = J.app;
  const codigo = p.tipo === 'cupon' ? codigoCupon(fecha, azar) : '';
  const d = new Date(), hora = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const dd = clonar(dia(app, fecha));
  dd.giros.push({ hora, premioId: p.id, texto: p.texto, costo: Math.max(0, Number(p.costo) || 0), tipo: p.tipo, codigo });
  try { await app.base.guardar('config', dd); } catch (e) { app.error(e); }
  J.girando = false; $('rjGirar').disabled = false;
  campana((Number(p.costo) || 0) >= 20);
  const sinPremio = !Number(p.costo) && p.tipo === 'normal';
  $('rjK').textContent = p.tipo === 'vuelta' ? '¡Suerte!' : sinPremio ? 'Esta vez' : 'Te tocó';
  $('rjT').textContent = p.texto; $('rjD').textContent = p.detalle || '';
  $('rjC').innerHTML = codigo ? `<div class="rj-codigo">${esc(codigo)}</div><p class="rj-foto">Tómale foto a este código.</p>` : '';
  $('rjOk').textContent = p.tipo === 'vuelta' ? 'Girar otra vez' : 'Listo';
  $('rjOk').dataset.otra = p.tipo === 'vuelta' ? '1' : '';
  $('rjRes').classList.add('on'); $('rjOk').focus();
}

// ---------- PIN para salir ----------
export function pedirPin() { if (!J) return; J.pin = ''; pintarPin(); $('rjPin').classList.add('on'); }
function pintarPin() { $('rjDots').textContent = '●'.repeat(J.pin.length) + '○'.repeat(4 - J.pin.length); }
function teclaPin(k) {
  if (k == null || !J) return;
  if (k === '×') { $('rjPin').classList.remove('on'); return; }
  if (k === '⌫') J.pin = J.pin.slice(0, -1); else if (J.pin.length < 4) J.pin += k;
  pintarPin();
  if (J.pin.length === 4) {
    if (J.pin === String(conf(J.app).pin)) cerrarJuego();
    else { J.app.toast('PIN incorrecto'); J.pin = ''; pintarPin(); }
  }
}
