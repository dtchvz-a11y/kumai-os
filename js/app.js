// KUMAI OS · arranque, navegación y cableado de la sincronización
import { crearAlmacenIDB, crearAlmacenMemoria } from './almacen.js';
import { Base } from './base.js';
import { Sync, transporteFetch } from './sync.js';
import { contexto } from './costeo.js';
import { letraLibre, VERSION_APP } from './modelo.js';
import { ALZA, CONFIG_INICIAL, construirSemilla, sembrar } from './semilla.js';
import { esc, ymd, fechaLarga } from './util.js';
import { migrar } from './migraciones.js';
import { pintar, marcarErrores, confirmar, Historial } from './pantalla.js';
import * as hoy from './vistas/hoy.js';
import * as pedidos from './vistas/pedidos.js';
import * as recetario from './vistas/recetario.js';
import * as ajustes from './vistas/ajustes.js';
import * as carga from './vistas/carga-inicial.js';
import * as produccion from './vistas/produccion.js';
import * as inventario from './vistas/inventario.js';
import * as ventas from './vistas/ventas.js';
import * as dinero from './vistas/dinero.js';
import * as mas from './vistas/mas.js';
import * as simulador from './vistas/simulador.js';
import * as ruleta from './vistas/ruleta.js';
import { entradaMotor } from './operacion.js';
import { planificar } from './motor.js';

const $ = id => document.getElementById(id);
const VISTAS = { hoy, pedidos, produccion, inventario, ventas, dinero, mas, recetario, ajustes, simulador, ruleta };
const ETIQUETA_SYNC = {
  ok: () => 'Sincronizado', pendiente: r => `Pendiente ${r.pendientes}`, sincronizando: () => 'Sincronizando',
  'sin-conexion': r => (r.pendientes ? `Sin conexión · ${r.pendientes}` : 'Sin conexión'),
  error: () => 'Revisar sync', 'sin-configurar': r => (r.pendientes ? 'Solo aquí' : 'Solo aquí'),
};

export const app = {
  version: VERSION_APP, base: null, sync: null, vista: 'hoy', ui: {}, _ctx: null, _plan: {}, _toast: null, _renderPendiente: false,

  // ---------- datos de uso común ----------
  cfg() { return this.base.get('config', 'config') || CONFIG_INICIAL; },
  ctx() { return this._ctx || (this._ctx = contexto(this.base.lista('insumos'), this.base.lista('recetas'), this.cfg())); },
  sabores(incluirArchivadas = false) {
    return this.base.lista('recetas').filter(r => r.tipo === 'sabor' && (incluirArchivadas || !r.archivada)).sort((a, b) => a.num - b.num);
  },
  recetasPorId() { return this.base.porId('recetas'); },
  otros() { return this.base.lista('productos').filter(p => p.linea === 'otros' && p.activo !== false); },
  producto(recetaId, presentacion) { return this.base.lista('productos').find(p => p.recetaId === recetaId && p.presentacion === presentacion) || null; },
  letra() { const d = this.cfg().dispositivos || {}; return (d[this.base.deviceId] && d[this.base.deviceId].letra) || this.base.meta.letra || 'A'; },
  hoy() { return ymd(); },
  /** Entrada del motor con el estado real de este momento. */
  motorEntrada(dias = 14) { return entradaMotor(this.base, this.cfg(), { dias, hoy: this.hoy(), ahora: new Date() }); },
  /** Plan de producción; se recalcula en cada repintado. */
  plan(dias = 14) { return this._plan[dias] || (this._plan[dias] = planificar(this.motorEntrada(dias))); },

  // ---------- pantalla ----------
  ir(vista) {
    if (this.modalAbierto()) this.ocultarModal();
    this.historial.ir(vista); this.vista = vista; this.render(); window.scrollTo({ top: 0, behavior: 'instant' });
  },
  render() {
    this._ctx = null; this._plan = {}; this._renderPendiente = false;
    const listo = !!this.base.meta.cargaInicial;
    $('tabbar').hidden = !listo; $('fab').hidden = !listo || this.vista !== 'pedidos';
    $('fechaHoy').textContent = fechaLarga(this.hoy());
    pintar($('view'), listo ? VISTAS[this.vista].render(this) : carga.render(this));
    for (const b of $('tabbar').querySelectorAll('button')) {
      const aqui = b.dataset.vista === (['recetario', 'ajustes', 'simulador', 'inventario', 'dinero', 'ruleta'].includes(this.vista) ? 'mas' : this.vista);
      b.classList.toggle('active', aqui); if (aqui) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
  },
  /** Si estás escribiendo en un campo, no se repinta hasta que sueltes el campo. */
  renderSuave() {
    const a = document.activeElement;
    if (a && $('view').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) { this._renderPendiente = true; return; }
    this.render();
  },
  /** Tema: 'auto' sigue al celular; 'claro' u 'oscuro' lo fijan en este equipo. */
  tema() { try { return localStorage.getItem('kumai-tema') || 'auto'; } catch (e) { return 'auto'; } },
  fijarTema(t) {
    try { if (t === 'auto') localStorage.removeItem('kumai-tema'); else localStorage.setItem('kumai-tema', t); } catch (e) { /* sin almacenamiento: dura esta sesión */ }
    if (t === 'auto') delete document.documentElement.dataset.tema; else document.documentElement.dataset.tema = t;
  },
  /** PC: los pedidos se ven en dos columnas, lista y detalle. */
  ancha() { return matchMedia('(min-width:1000px)').matches; },
  modalAbierto() { return $('modalBg').classList.contains('open'); },
  modal(html, { mismo = false } = {}) {
    const abierto = this.modalAbierto(), c = $('modalBody'), y = c.scrollTop;
    if (!abierto) this._abrio = document.activeElement;
    pintar(c, html);
    const t = c.querySelector('h3'); if (t) t.id = 'modalTitulo';
    $('modalBg').classList.add('open'); $('app').inert = true; // lo de atrás no recibe toques ni teclado
    c.scrollTop = mismo ? y : 0;
    if (!mismo) this._sucio = false;
    if (!c.contains(document.activeElement)) c.focus({ preventScroll: true });
    this.historial.abrirModal();
  },
  /** Cierra la ventana sin tocar el historial. Un pedido a medias se guarda como borrador. */
  ocultarModal() {
    if (!this.modalAbierto()) return;
    pedidos.alCerrar(this);
    $('modalBg').classList.remove('open'); $('modalBody').innerHTML = ''; $('app').inert = false; this._sucio = false;
    const a = this._abrio; this._abrio = null;
    if (a && a.isConnected) a.focus({ preventScroll: true }); else $('view').focus({ preventScroll: true });
  },
  cerrarModal() { if (this.modalAbierto()) { this.ocultarModal(); this.historial.cerrarModal(); } },
  /** Cerrar tocando fuera o con Escape: si escribiste algo que no se guarda como borrador, pregunta. */
  async salirDeModal() {
    if (this._sucio && !this.ui.form && !await confirmar({ titulo: '¿Descartar lo que escribiste?', texto: 'Todavía no está guardado.', si: 'Descartar', no: 'Seguir aquí' })) return;
    this.cerrarModal();
  },
  confirmar, errores: marcarErrores, pintar,
  /** Aviso breve. Con `accion` ({ texto, fn }) lleva un botón, como Deshacer. */
  toast(msg, ms = 2600, accion = null) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show'); t.classList.toggle('con-accion', !!accion);
    if (accion) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = accion.texto;
      b.addEventListener('click', () => { t.classList.remove('show'); t.textContent = ''; Promise.resolve(accion.fn()).catch(err => this.error(err)); }, { once: true });
      t.append(b);
    }
    clearTimeout(this._toast); this._toast = setTimeout(() => { t.classList.remove('show', 'con-accion'); if (accion) t.textContent = ''; }, ms);
  },
  error(err) { console.error(err); this.toast('Algo falló: ' + (err && err.message ? err.message : err), 5000); },
  descargar(nombre, texto, tipo = 'application/json') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([texto], { type: tipo })); a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  },
  async copiar(texto) {
    try { await navigator.clipboard.writeText(texto); this.toast('Mensaje copiado'); }
    catch { this.toast('No pude copiar; selecciónalo a mano'); }
  },

  // ---------- semilla del recetario ----------
  /** Semilla para un día dado: antes y después del alza de precios no es la misma. */
  async semilla(hoy = this.hoy()) {
    if (!this._leido) this._leido = (await (await fetch('datos/recetario-semilla.json')).json()).leido;
    const conAlza = hoy >= ALZA.desde;
    if (!this._semilla || this._semillaConAlza !== conAlza) { this._semilla = construirSemilla(this._leido, { hoy }); this._semillaConAlza = conAlza; }
    return this._semilla;
  },
  /** Ajustes de datos entre versiones y los que dependen de la fecha (el alza de precios). */
  async ponerAlDia() {
    this._dia = this.hoy();
    const hechos = await migrar(this.base, { semilla: d => this.semilla(d), hoy: this._dia });
    if (hechos.includes('alza de precios')) this.toast(`Precios nuevos: +$${ALZA.monto} en bowl, molde y pastel`, 6000);
    return hechos;
  },
  /** La app puede pasar la noche abierta: al cambiar el día se revisa, con o sin sincronización. */
  async revisarDia() {
    if (this._dia === this.hoy()) return;
    await this.ponerAlDia(); this.renderSuave();
  },
  async sembrar() { const s = await this.semilla(); await sembrar(this.base, s); return s; },

  // ---------- sincronización ----------
  configurarSync() {
    const url = (this.base.meta.syncUrl || '').trim();
    this.sync.transporte = url ? transporteFetch(url) : null;
    this.pintarSync();
  },
  pintarSync() {
    const r = this.sync.resumen();
    let fase = r.fase;
    if (fase !== 'sin-configurar' && fase !== 'error' && !navigator.onLine) fase = 'sin-conexion';
    const p = $('syncpill'); p.dataset.fase = fase;
    p.querySelector('span').textContent = ETIQUETA_SYNC[fase](r);
    p.title = r.error || '';
  },
  async sincronizar(avisar = false) {
    if (!this.sync.transporte) { if (avisar) this.toast('Sincronización sin configurar: los datos viven solo en este equipo'); return this.sync.resumen(); }
    const r = await this.sync.sincronizar();
    if (r.fase === 'ok') {
      await this.registrarDispositivo(); await this.ponerAlDia();
      // Si al registrarse o migrar cambió algo (la letra de folio, por ejemplo), se sube de una vez: así el otro equipo lo ve antes de elegir la suya.
      if (this.base.pendientes().length) await this.sync.sincronizar();
    }
    this.pintarSync();
    if (avisar) this.toast(r.fase === 'ok' ? 'Sincronizado' : r.fase === 'sin-conexion' ? `Sin conexión. ${r.pendientes} cambios esperan en este equipo` : (r.error || 'No se pudo sincronizar'));
    return r;
  },
  /** Cada dispositivo se anota en Ajustes generales con su letra de folio (A, B, C…). */
  async registrarDispositivo() {
    const cfg = this.base.get('config', 'config');
    if (!cfg) return; // sin ajustes cargados todavía: no se inventa un registro que pise el del otro equipo
    const d = { ...(cfg.dispositivos || {}) }; const yo = this.base.deviceId;
    const mia = d[yo] && d[yo].letra;
    const duplicada = mia && Object.entries(d).some(([id, x]) => id !== yo && x.letra === mia && (x.desde || 0) < (d[yo].desde || 0));
    if (mia && !duplicada) return;
    if (duplicada) delete d[yo];
    const letra = !mia && this.base.meta.letra && !Object.values(d).some(x => x.letra === this.base.meta.letra) ? this.base.meta.letra : letraLibre(d, yo);
    d[yo] = { letra, nombre: this.base.meta.nombreDispositivo || (/Android|iPhone/i.test(navigator.userAgent) ? 'Celular' : 'PC'), desde: Date.now() };
    await this.base.metaSet('letra', letra);
    await this.base.guardar('config', { ...cfg, dispositivos: d });
  },
};

// ---------- acciones generales ----------
const acciones = {
  ir: (a, d) => { if (d.sub && d.vista === 'produccion') produccion.abrirEn(a, d.sub, d.semana); a.ir(d.vista); },
  sync: a => (a.sync.transporte ? a.sincronizar(true) : (a.base.meta.cargaInicial ? (a.ir('ajustes'), a.toast('Configura la sincronización aquí')) : null)),
  cerrarModal: a => a.cerrarModal(),
};
const MODULOS = { app: { acciones }, hoy, pedidos, produccion, inventario, ventas, dinero, mas, recetario, ajustes, simulador, ruleta, carga };

function despachar(tipo, ev) {
  const el = ev.target.closest(tipo === 'acciones' ? '[data-accion]' : '[data-entrada]');
  if (!el) return;
  const [mod, nombre] = (tipo === 'acciones' ? el.dataset.accion : el.dataset.entrada).split('.');
  const fn = MODULOS[mod] && MODULOS[mod][tipo] && MODULOS[mod][tipo][nombre];
  if (!fn) return;
  if (tipo === 'acciones' && el.tagName !== 'INPUT') ev.preventDefault();
  Promise.resolve().then(() => fn(app, el.dataset, el, ev)).catch(err => app.error(err));
}

async function arrancar() {
  let sinDisco = false;
  try { app.base = await new Base(crearAlmacenIDB()).iniciar(); }
  catch (err) { // navegador que no deja guardar (vista previa, modo privado estricto): sigue en memoria y lo dice
    console.warn('IndexedDB no disponible:', err); sinDisco = true;
    app.base = await new Base(crearAlmacenMemoria()).iniciar();
  }
  const antes = history.state && history.state.vista; if (VISTAS[antes]) app.vista = antes; // tras actualizarse, la app vuelve a donde estabas
  app.historial = new Historial(app, { atrasEnJuego: ruleta.pedirPin });
  app.sync = new Sync(app.base, null);
  app.configurarSync();
  let temporizador = null;
  app.base.suscribir(motivo => {
    app.pintarSync();
    if (motivo === 'cambio') { clearTimeout(temporizador); temporizador = setTimeout(() => app.sincronizar(), 1500); }
    if (motivo === 'remoto') app.renderSuave(); else if (motivo === 'importado') app.ponerAlDia().then(() => app.render()).catch(err => app.error(err)); // un respaldo viejo trae precios viejos
  });
  app.sync.suscribir(() => app.pintarSync());

  document.addEventListener('click', ev => despachar('acciones', ev));
  document.addEventListener('input', ev => despachar('entradas', ev));
  document.addEventListener('change', ev => { if (ev.target.matches('[type=file]')) despachar('entradas', ev); });
  document.addEventListener('focusout', () => { if (app._renderPendiente) setTimeout(() => app.renderSuave(), 0); });
  $('modalBg').addEventListener('click', ev => { if (ev.target === $('modalBg')) app.salirDeModal(); });
  $('modalBody').addEventListener('input', () => { app._sucio = true; });
  matchMedia('(min-width:1000px)').addEventListener('change', () => { if (app.vista === 'pedidos') app.renderSuave(); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('confirma').open && app.modalAbierto()) app.salirDeModal(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pedidos.guardarBorrador(app); });
  window.addEventListener('online', () => app.sincronizar());
  window.addEventListener('offline', () => app.pintarSync());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { app.revisarDia().catch(err => app.error(err)); app.sincronizar(); app.renderSuave(); } });
  setInterval(() => { app.revisarDia().catch(err => app.error(err)); if (!document.hidden && navigator.onLine) app.sincronizar(); }, 30000);

  await app.ponerAlDia();
  app.render();
  app.sincronizar();
  if (sinDisco) app.toast('Este navegador no deja guardar datos: lo que captures se pierde al cerrar.', 8000);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      // Versión nueva: se activa sola y la app se recarga en un momento seguro (sin formulario abierto ni ruleta en juego).
      const activar = w => { if (w && navigator.serviceWorker.controller) w.postMessage('actualizar'); };
      activar(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const nuevo = reg.installing;
        nuevo && nuevo.addEventListener('statechange', () => { if (nuevo.state === 'installed') activar(nuevo); });
      });
      let pendiente = false;
      const recargarSiSePuede = () => {
        const ocupado = document.body.classList.contains('modo-ruleta') || $('modalBg').classList.contains('open') || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '');
        if (ocupado) { pendiente = true; return; }
        location.reload();
      };
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (!pendiente) { app.toast('Actualizando KUMAI OS…'); setTimeout(recargarSiSePuede, 800); } });
      // Si estaba ocupado, se recarga la próxima vez que vuelvas a la app o cambies de pantalla.
      document.addEventListener('visibilitychange', () => { if (document.hidden) return; reg.update().catch(() => {}); if (pendiente) recargarSiSePuede(); });
      document.addEventListener('click', ev => { if (pendiente && ev.target.closest('[data-accion="app.ir"]')) setTimeout(recargarSiSePuede, 0); });
    } catch (err) { console.warn('Sin service worker:', err); }
  }
}

window.kumai = app; // para revisar desde la consola
arrancar().catch(err => { $('view').innerHTML = `<div class="alert"><div><b>No pude abrir la base de datos.</b> ${esc(err && err.message)}</div></div>`; console.error(err); });
