// KUMAI OS · pantalla: foco, avisos de error junto al campo, confirmaciones y botón Atrás
const $ = id => document.getElementById(id);

// ---------- foco: al repintar, el teclado sigue donde estaba ----------
function huella(el) {
  if (!el || el === document.body) return null;
  if (el.id) return '#' + CSS.escape(el.id);
  const d = [...el.attributes].filter(a => a.name.startsWith('data-'));
  return d.length ? el.tagName.toLowerCase() + d.map(a => `[${a.name}="${CSS.escape(a.value)}"]`).join('') : null;
}
/** Cambia el contenido de un bloque sin perder el foco y marca para lectores de pantalla qué opción está elegida. */
export function pintar(el, html) {
  const h = el.contains(document.activeElement) ? huella(document.activeElement) : null;
  el.innerHTML = html;
  for (const b of el.querySelectorAll('.seg button,.chip.on')) b.setAttribute('aria-pressed', b.classList.contains('on'));
  if (h) { const n = el.querySelector(h); if (n) n.focus({ preventScroll: true }); }
}

// ---------- errores junto al campo ----------
/** Marca los campos con error, lleva al primero y quita cada aviso en cuanto se corrige. `errores`: [[id, mensaje]]. */
export function marcarErrores(errores) {
  errores.forEach(([id, msg], i) => {
    const el = $(id); if (!el) return;
    quitarError(id);
    const p = document.createElement('p');
    p.className = 'campo-error'; p.id = id + '-error'; p.textContent = msg; p.setAttribute('role', 'alert');
    const campo = /INPUT|SELECT|TEXTAREA/.test(el.tagName);
    if (campo) {
      el.setAttribute('aria-invalid', 'true'); el.setAttribute('aria-describedby', p.id); el.after(p);
      el.addEventListener('input', () => quitarError(id), { once: true });
    } else el.before(p);
    if (i === 0) {
      (campo ? el : el.querySelector('button') || el).focus({ preventScroll: true });
      (campo ? el : p).scrollIntoView({ block: 'center' });
    }
  });
  return errores.length > 0;
}
export function quitarError(id) {
  const p = $(id + '-error'), el = $(id);
  if (p) p.remove();
  if (el) { el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby'); }
}

// ---------- confirmación para lo que no se puede deshacer ----------
export function confirmar({ titulo, texto, si, no = 'Conservar' }) {
  const d = $('confirma');
  if (d.open) return Promise.resolve(false);
  $('confTitulo').textContent = titulo; $('confTexto').textContent = texto; $('confSi').textContent = si; $('confNo').textContent = no;
  d.returnValue = '';
  return new Promise(res => {
    $('confSi').onclick = () => d.close('si'); $('confNo').onclick = () => d.close('');
    d.onclose = () => res(d.returnValue === 'si');
    d.showModal(); $('confNo').focus();
  });
}

// ---------- botón Atrás ----------
/**
 * Cada pantalla y cada ventana abierta es un paso del historial, así que Atrás cierra la ventana
 * y luego regresa a la pantalla anterior. `cerrando` distingue el Atrás de la persona del que pide la app al cerrar.
 */
export class Historial {
  constructor(app, { atrasEnJuego }) {
    this.app = app; this.atrasEnJuego = atrasEnJuego; this.cerrando = false;
    history.scrollRestoration = 'manual';
    history.replaceState({ vista: app.vista }, '');
    window.addEventListener('popstate', () => this.alRegresar());
  }
  ir(vista) {
    const s = history.state || {};
    if (s.vista === vista && !s.modal) return;
    if (s.modal) { history.replaceState({ vista }, ''); return; }
    history.replaceState({ ...s, y: window.scrollY }, '');
    history.pushState({ vista }, '');
  }
  abrirModal() { if (!this.cerrando && !(history.state || {}).modal) history.pushState({ vista: this.app.vista, modal: true }, ''); }
  cerrarModal() { if (!this.cerrando && (history.state || {}).modal) { this.cerrando = true; history.back(); } }
  alRegresar() {
    const s = history.state || {}, app = this.app;
    if (this.cerrando) { // lo pidió la app; si mientras tanto se abrió otra cosa, se pone al día
      this.cerrando = false;
      if (s.vista !== app.vista) history.pushState({ vista: app.vista }, '');
      if (app.modalAbierto()) this.abrirModal();
      return;
    }
    if (document.body.classList.contains('modo-ruleta')) { history.pushState({ vista: app.vista }, ''); this.atrasEnJuego(); return; }
    if ($('confirma').open) { $('confirma').close(''); if (app.modalAbierto()) this.abrirModal(); else if (s.vista !== app.vista) history.pushState({ vista: app.vista }, ''); return; }
    if (app.modalAbierto()) { app.ocultarModal(); if ((s.vista || 'hoy') === app.vista) return; }
    if (s.modal) history.replaceState({ vista: s.vista }, ''); // Adelante hacia una ventana que ya se cerró
    app.vista = s.vista || 'hoy'; app.render(); window.scrollTo({ top: s.y || 0, behavior: 'instant' });
  }
}
