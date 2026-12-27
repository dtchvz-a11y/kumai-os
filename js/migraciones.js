// KUMAI OS · ajustes de datos entre versiones. Cada paso revisa antes de tocar: correrlo dos veces no cambia nada.
import { PRESENTACION, UNIDAD_REAL, ALZA, enDirecto, masMonto } from './semilla.js';
import { canon, sumarDias, ymd } from './util.js';
import { MOSTRADOR_INICIAL } from './motor.js';

/** Presentaciones con las que salió la primera F1 (supuestos que Griz corrigió el 11-nov-2026). */
const VIEJAS = {
  'insumo-mantequilla-sin-sal': { nombre: 'barra', cantidad: 90 },
  'insumo-crema-para-batir': { nombre: 'bote', cantidad: 500 },
  'insumo-leche-condensada': { nombre: 'lata', cantidad: 267 },
};

/**
 * `semilla` (opcional): función que devuelve la semilla del recetario para un día dado, para sumar lo que traen versiones nuevas.
 * `hoy`: día de hoy, 'YYYY-MM-DD' (decide si ya entró el alza de precios).
 */
export async function migrar(base, { semilla = null, hoy = ymd() } = {}) {
  const hechos = [];
  const cfg = base.get('config', 'config');
  if (!cfg) return hechos;
  // 1. Mantequilla por kilo, crema en bote de 980 ml, leche condensada por gramos en bolsa de 11 kg.
  for (const [id, vieja] of Object.entries(VIEJAS)) {
    const i = base.get('insumos', id);
    if (!i || i.deleted || canon(i.presentacion) !== canon(vieja)) continue; // ya corregida o editada a mano
    await base.guardar('insumos', { ...i, presentacion: PRESENTACION[id], unidad: UNIDAD_REAL[id] || i.unidad });
    hechos.push('presentación de ' + i.nombre);
  }
  for (const [id, viejo] of [['insumo-crema-para-batir', 'bote Lyncott'], ['insumo-leche-condensada', 'bolsa de 11 kg']]) { // nombres de la 1.1
    const i = base.get('insumos', id);
    if (i && !i.deleted && i.presentacion && i.presentacion.nombre === viejo) await base.guardar('insumos', { ...i, presentacion: PRESENTACION[id] });
  }
  // 2. Rappi: $90 los sencillos y $100 los premium.
  if (cfg.precios && cfg.precios.rappi == null) {
    const precios = { ...cfg.precios, rappi: 90, rappiPremium: 100 };
    const prods = [];
    for (const p of base.lista('productos')) {
      if (p.presentacion !== 'rappi') continue;
      const reb = base.get('productos', p.id.replace(/-rappi$/, '-rebanada'));
      const eraSemilla = reb && p.precios.Rappi === reb.precios.WhatsApp; // nadie lo había cambiado a mano
      if (eraSemilla && p.precios.Rappi < precios.premium) prods.push({ ...p, precios: { Rappi: precios.rappi } });
    }
    if (prods.length) await base.guardarVarios('productos', prods);
    await base.guardar('config', { ...base.get('config', 'config'), precios });
    hechos.push('precios de Rappi');
  }
  // Comisión de Rappi: 30 % + IVA = 34.8 % del precio (Griz, 12-nov-2026). Solo si seguía en el 30 de arranque.
  { const c = base.get('config', 'config'); if (c.comisionRappiPct === 30 && !c.rappiConIva) { await base.guardar('config', { ...c, comisionRappiPct: 34.8, rappiConIva: true }); hechos.push('comisión de Rappi'); } }
  // 3. Crema: el día del batch es el día 1 de 7, así que el último día de uso es fecha + 6 (la 1.0 guardó + 7).
  const cremas = base.lista('lotes').filter(l => l.tipo === 'crema' && l.caducidad === sumarDias(l.fechaProduccion, 7)).map(l => ({ ...l, caducidad: sumarDias(l.fechaProduccion, 6) }));
  if (cremas.length) { await base.guardarVarios('lotes', cremas); hechos.push('caducidad de la crema'); }
  // 4. Reglas de mostrador (F2).
  const c2 = base.get('config', 'config');
  if (!c2.mostrador) { await base.guardar('config', { ...c2, mostrador: MOSTRADOR_INICIAL, semanas: c2.semanas || {} }); hechos.push('reglas de mostrador'); }
  // 5. Precio promo de $80 para vecinos del Andador y amigos (Recetario v4.2, 24-nov-2026).
  const c3 = base.get('config', 'config');
  if (c3.precios && c3.precios.promo == null) { await base.guardar('config', { ...c3, precios: { ...c3.precios, promo: 80 } }); hechos.push('precio promo'); }
  // 6. Otras líneas en prueba (pastelito de churro, café de olla): entran una sola vez; si Griz borra uno, no regresa.
  if (semilla && !base.todos('productos').some(p => p.linea === 'otros')) {
    try {
      const s = await semilla(), otros = s.productos.filter(p => p.linea === 'otros');
      if (otros.length && await base.sembrar('productos', otros)) hechos.push('otras líneas');
    } catch (e) { /* sin semilla a la mano (sin conexión la primera vez): se intenta en el siguiente arranque */ }
  }
  // 7. Bases nuevas (27-nov-2026): grenetina en cubos (recetario v4.3.1) y pastelito de churro (ficha v0.3). Una sola vez.
  if (semilla && base.get('config', 'config')) {
    const faltan = ['base-grenetina', 'base-pastelito'].filter(id => !base.todos('recetas').some(r => r.id === id));
    if (faltan.length) {
      try {
        const s = await semilla(), nuevas = s.recetas.filter(r => faltan.includes(r.id));
        const ids = new Set(nuevas.flatMap(r => r.insumos.map(l => l.insumoId)));
        const ins = s.insumos.filter(i => ids.has(i.id) && !base.todos('insumos').some(x => x.id === i.id));
        if (ins.length) await base.sembrar('insumos', ins);
        if (nuevas.length && await base.sembrar('recetas', nuevas)) hechos.push('bases nuevas');
      } catch (e) { /* se intenta en el siguiente arranque */ }
    }
  }
  // 8. Bowl de 12 oz y pastel KUMAI (Recetario v4.4.1, aprobado por Griz el 27-dic-2026). Una sola vez: la marca es config.formatos.
  if (semilla && !base.get('config', 'config').formatos) {
    let s = null;
    try { s = await semilla(sumarDias(ALZA.desde, -1)); } catch (e) { /* se intenta en el siguiente arranque */ } // precios de antes del alza: el paso 9 la suma
    if (s && s.config.formatos) { await altaDeFormatos(base, s); hechos.push('bowl y pastel'); }
  }
  // 9. Alza general desde el 1 de enero de 2027 (Recetario v4.5). Antes de esa fecha los precios no se mueven.
  const c9 = base.get('config', 'config');
  if (c9.recetarioVersion === '4.4.1' && semilla) { // de la 4.4.1 a la 4.5 solo cambian los precios
    try { const s = await semilla(hoy); if (s.config.recetarioVersion === '4.5') await base.guardar('config', { ...c9, recetarioVersion: '4.5' }); } catch (e) { /* se intenta en el siguiente arranque */ }
  }
  if (c9.formatos && hoy >= ALZA.desde && await subirPrecios(base, semilla, hoy)) hechos.push('alza de precios');
  return hechos;
}

/** Suma el alza a cada precio que no la traiga, sobre lo que haya (también lo cambiado a mano). Las otras líneas no suben. */
async function subirPrecios(base, semilla, hoy) {
  const prods = base.lista('productos').filter(p => p.linea !== 'otros' && p.alza !== ALZA.desde).map(p => ({ ...p, precios: masMonto(p.precios, ALZA.monto), alza: ALZA.desde }));
  if (prods.length) await base.guardarVarios('productos', prods);
  const c = base.get('config', 'config');
  if (c.alza === ALZA.desde) return prods.length > 0;
  // Notas del recetario que citan precio o margen: se cambian solo si lo único distinto son los números.
  try {
    const s = semilla && await semilla(hoy), sinNumeros = t => t.replace(/\d+/g, '#'), recetas = [];
    for (const n of s ? s.recetas : []) {
      const r = n.tipo === 'sabor' && base.get('recetas', n.id);
      if (!r || r.deleted) continue;
      const nuevas = new Map((n.notas || []).filter(x => /margen|precio/i.test(x)).map(x => [sinNumeros(x), x]));
      const notas = (r.notas || []).map(x => nuevas.get(sinNumeros(x)) || x);
      if (notas.some((x, i) => x !== r.notas[i])) recetas.push({ ...r, notas });
    }
    if (recetas.length) await base.guardarVarios('recetas', recetas);
  } catch (e) { /* sin semilla a la mano: suben los precios y las notas se quedan como estaban */ }
  await base.guardar('config', { ...base.get('config', 'config'), precios: masMonto(c.precios, ALZA.monto), alza: ALZA.desde });
  return true;
}

/** Productos de pastel, precios de Rappi del bowl, sabores sin promo y vida de venta. Respeta lo que Griz haya cambiado a mano. */
async function altaDeFormatos(base, s) {
  const c = base.get('config', 'config'), pv = c.precios || {}, pn = s.config.precios;
  const deSemilla = new Map(s.productos.map(p => [p.id, p])), prods = [];
  for (const r of base.lista('recetas')) {
    if (r.tipo !== 'sabor') continue;
    for (const [pres, lista] of [['pastel', pn.pastel], ['pastelx', pn.pastelEspecial]]) {
      const id = `prod-${r.id}-${pres}`;
      if (base.get('productos', id)) continue;
      const d = deSemilla.get(id);
      prods.push({ id, recetaId: r.id, presentacion: pres, precios: d ? d.precios : enDirecto(lista), activo: r.menu === 'operativo' && !r.archivada });
    }
  }
  for (const p of base.lista('productos')) {
    if (p.presentacion === 'rappi' && p.precios.Rappi === 90) prods.push({ ...p, precios: { Rappi: pn.rappi } });
    if (p.presentacion === 'rappi' && p.precios.Rappi === 100) prods.push({ ...p, precios: { Rappi: pn.rappiPremium } });
    if (p.presentacion === 'rebanada' && (deSemilla.get(p.id) || {}).sinPromo && p.sinPromo === undefined) prods.push({ ...p, sinPromo: true });
  }
  await base.guardarVarios('productos', prods);
  // Vida de venta: 3 días solo la fruta. Oreo no traía dato propio; Biscoff traía 3 en su nota.
  const recetas = [];
  for (const n of s.recetas) {
    const r = n.tipo === 'sabor' && base.get('recetas', n.id);
    if (!r || r.deleted) continue;
    const nota = /Vida de venta:\s*3\s*d[ií]as/i, vieja = (r.notas || []).some(x => nota.test(x)) && !(n.notas || []).some(x => nota.test(x));
    if (r.vidaVentaDias && !(vieja && r.vidaVentaDias === 3)) continue;
    const nueva = (n.notas || []).find(x => /Vida de venta:/i.test(x));
    recetas.push({ ...r, vidaVentaDias: n.vidaVentaDias, notas: vieja && nueva ? r.notas.map(x => (nota.test(x) ? nueva : x)) : r.notas });
  }
  await base.guardarVarios('recetas', recetas);
  // Lo ya armado de Oreo y Biscoff también gana sus días.
  const R = base.porId('recetas'), cambiadas = new Set(recetas.map(r => r.id));
  const lotes = base.lista('lotes').filter(l => l.tipo === 'producto' && l.disponible > 0 && cambiadas.has(l.recetaId))
    .map(l => ({ ...l, caducidad: sumarDias(l.fechaProduccion, R.get(l.recetaId).vidaVentaDias) })).filter(l => l.caducidad > base.get('lotes', l.id).caducidad);
  if (lotes.length) await base.guardarVarios('lotes', lotes);
  const precios = { ...pv, pastel: pn.pastel, pastelEspecial: pn.pastelEspecial };
  if (pv.rappi === 90) precios.rappi = pn.rappi;
  if (pv.rappiPremium === 100) precios.rappiPremium = pn.rappiPremium;
  // De la v4.3.1 a la v4.4.1 no hay más cambios que estos: el recetario de la app queda al día.
  await base.guardar('config', { ...c, precios, formatos: s.config.formatos, ...(c.recetarioVersion === '4.3.1' ? { recetarioVersion: s.config.recetarioVersion } : {}) });
}

/**
 * Cambia los precios de lista de todos los sabores de un jalón (Ajustes → Precios de lista).
 * Un sabor es premium si hoy su bowl cuesta lo que marca el precio premium vigente.
 * El pastel solo cambia en los sabores que están a precio de lista: los más caros (Frutos Rojos) se quedan como están.
 * Devuelve cuántos sabores cambió.
 */
export async function aplicarPreciosDeLista(base, nuevos) {
  const cfg = base.get('config', 'config');
  const viejo = cfg.precios;
  const prods = [];
  let sabores = 0;
  for (const r of base.lista('recetas')) {
    if (r.tipo !== 'sabor') continue;
    sabores++;
    const de = pres => base.lista('productos').find(p => p.recetaId === r.id && p.presentacion === pres);
    const reb = de('rebanada'), mol = de('molde'), rap = de('rappi');
    const premium = reb && reb.precios.WhatsApp >= viejo.premium;
    const pr = premium ? nuevos.premium : nuevos.rebanada, pm = premium ? nuevos.moldePremium : nuevos.molde, pp = premium ? nuevos.rappiPremium : nuevos.rappi;
    if (reb) prods.push({ ...reb, precios: { WhatsApp: pr, Mostrador: pr, Evento: pr } });
    if (mol) prods.push({ ...mol, precios: { WhatsApp: pm, Mostrador: pm, Evento: pm } });
    if (rap) prods.push({ ...rap, precios: { Rappi: pp } });
    for (const [pres, k] of [['pastel', 'pastel'], ['pastelx', 'pastelEspecial']]) {
      const p = de(pres);
      if (p && nuevos[k] && p.precios.WhatsApp === viejo[k]) prods.push({ ...p, precios: enDirecto(nuevos[k]) });
    }
  }
  await base.guardarVarios('productos', prods);
  await base.guardar('config', { ...cfg, precios: { ...viejo, ...nuevos } });
  return sabores;
}
