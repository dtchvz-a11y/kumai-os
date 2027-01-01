// KUMAI OS · operación diaria: lo que pasa en la base cuando se produce, se vende o se compra.
// El plan no se guarda: se recalcula siempre desde el estado real (pedidos, lotes, existencias).
// Marcar una tarea como hecha crea lotes y descuenta insumos; al recalcular, esa necesidad ya está cubierta.
import { sumarDias, diasEntre } from './util.js';
import { existencia, formatoDe, loteSirve } from './modelo.js';
import { parametros, planificar, vidaVenta, consumoDelPlan, soletasDe, armadoDe } from './motor.js';
import { ID_BASE_CREMA, ID_BASE_SOLETAS, ID_GRENETINA } from './costeo.js';
import { pedidosDeEventos } from './analisis.js';

const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const sabores = base => base.lista('recetas').filter(r => r.tipo === 'sabor');

/** Datos de entrada del motor a partir de la base. `cambios` sirve para simular (F4) sin tocar datos reales. */
export function entradaMotor(base, cfg, { dias = 14, ahora = new Date(), hoy, cambios = {} } = {}) {
  return {
    hoy, ahoraMin: ahora.getHours() * 60 + ahora.getMinutes(), dias,
    P: parametros(cfg, cambios), recetas: sabores(base), lotes: base.lista('lotes'),
    pedidos: [...base.lista('pedidos'), ...pedidosDeEventos(base.lista('eventos'), hoy)], // los eventos confirmados cuentan como demanda
  };
}
export function plan(base, cfg, opciones) { return planificar(entradaMotor(base, cfg, opciones)); }

// ---------- lotes ----------
const vivos = (base, tipo) => base.lista('lotes').filter(l => l.tipo === tipo && l.disponible > 0);
const porAntiguedad = (a, b) => a.fechaProduccion.localeCompare(b.fechaProduccion) || a.createdAt - b.createdAt;

/** Descuenta `n` de los lotes de un tipo, primero el más viejo que siga vigente. Devuelve lo que no se pudo descontar.
 * `traza` (arreglo) anota de qué lote salió cada pieza, para poder deshacer. */
async function consumirLotes(base, tipo, n, hoy, filtro = () => true, multiplo = 1, traza = null) {
  const cambios = [];
  for (const l of vivos(base, tipo).filter(l => l.caducidad >= hoy && filtro(l)).sort(porAntiguedad)) {
    if (n <= 0) break;
    const k = Math.floor(Math.min(l.disponible, n) / multiplo) * multiplo; // multiplo 5: solo piezas enteras (molde o pastel)
    if (!k) continue;
    cambios.push({ ...l, disponible: l.disponible - k }); n -= k;
    if (traza) traza.push({ lote: l.id, k });
  }
  if (cambios.length) await base.guardarVarios('lotes', cambios);
  return n;
}

/** Bowls en vitrina por sabor: vendibles hoy (armados antes de hoy y dentro de su vida) y los que salen mañana. */
export function stockVitrina(base, hoy) {
  const R = base.porId('recetas'), out = new Map();
  for (const l of vivos(base, 'producto')) {
    if (l.caducidad < hoy || !loteSirve(l, 'bowl')) continue;
    const x = out.get(l.recetaId) || { recetaId: l.recetaId, receta: R.get(l.recetaId), hoy: 0, manana: 0, vence: null };
    if (l.fechaProduccion < hoy) { x.hoy += l.disponible; if (!x.vence || l.caducidad < x.vence) x.vence = l.caducidad; } else x.manana += l.disponible;
    out.set(l.recetaId, x);
  }
  return [...out.values()].filter(x => x.receta).sort((a, b) => a.receta.num - b.receta.num);
}
/** Moldes completos y pasteles ya armados y vigentes. No cuentan en la vitrina de bowls: salen al entregar su pedido. */
export function piezasEnteras(base, hoy, porMolde = 5) {
  const R = base.porId('recetas'), P = base.porId('pedidos');
  return vivos(base, 'producto').filter(l => l.caducidad >= hoy && !loteSirve(l, 'bowl') && R.get(l.recetaId)).sort(porAntiguedad)
    .map(l => ({ lote: l, receta: R.get(l.recetaId), formato: l.formato, piezas: Math.floor(l.disponible / porMolde), folio: (P.get(l.pedidoId) || {}).folio || null }));
}
export function caducados(base, hoy) { return base.lista('lotes').filter(l => l.disponible > 0 && l.caducidad < hoy); }

// ---------- producción ----------
async function consumoInsumos(base, baseId, factor, hoy, referencia) {
  const b = base.get('recetas', baseId);
  if (!b || !factor) return;
  await base.guardarVarios('movimientos', b.insumos.map(l => ({ insumoId: l.insumoId, tipo: 'consumo', cantidad: Math.round(l.cantidad * factor * 1000) / 1000, fecha: hoy, referencia })));
}

/** Batch de crema hecho: entra un lote de botes (vida 7 días contando el de hoy) y salen los insumos. */
export async function hacerCrema(base, cfg, hoy, botes) {
  const P = parametros(cfg);
  const lote = await base.guardar('lotes', { tipo: 'crema', cantidadProducida: botes, disponible: botes, fechaProduccion: hoy, caducidad: sumarDias(hoy, P.cremaVidaDias - 1) });
  await consumoInsumos(base, ID_BASE_CREMA, botes / P.cremaRinde, hoy, 'Batch de crema');
  await base.guardar('tareas', { tipo: 'crema', fecha: hoy, duracionMin: P.cremaBatchMin + P.lavadoCremaMin, recursoId: 'recurso-persona', cantidad: botes, loteId: lote.id, estatus: 'hecha' });
  return lote;
}

/** Horneadas hechas: entra un lote de soletas (30 días) y salen los insumos de cada tanda. */
export async function hornear(base, cfg, hoy, tandas, piezas) {
  const P = parametros(cfg);
  const lote = await base.guardar('lotes', { tipo: 'soletas', cantidadProducida: piezas, disponible: piezas, fechaProduccion: hoy, caducidad: sumarDias(hoy, P.soletasVidaDias) });
  await consumoInsumos(base, ID_BASE_SOLETAS, tandas, hoy, `Horneado · ${tandas} ${tandas === 1 ? 'tanda' : 'tandas'}`);
  await base.guardar('tareas', { tipo: 'horneado', fecha: hoy, duracionMin: tandas * P.horneadaMin + P.lavadoHorneadoMin, recursoId: 'recurso-persona', cantidad: piezas, tandas, loteId: lote.id, estatus: 'hecha' });
  return lote;
}

/**
 * Botes armados: por cada uno entra un lote de 5 porciones del sabor (5 bowls, 1 molde o 1 pastel) y sale
 * 1 bote, sus soletas y su grenetina. Sin `formato` se toma como bowls.
 * @param moldes [{recetaId, formato?, motivo?, pedidoId?}] · devuelve avisos si no había crema o soletas suficientes registradas
 */
export async function armar(base, cfg, hoy, moldes) {
  const P = parametros(cfg), R = base.porId('recetas'), avisos = [];
  let botes = 0, piezas = 0, gren = 0, minutos = 0;
  const lotes = [];
  for (const m of moldes) {
    const r = R.get(m.recetaId), formato = m.formato || 'bowl'; if (!r) continue;
    lotes.push({ tipo: 'producto', formato, recetaId: r.id, cantidadProducida: P.rebanadas, disponible: P.rebanadas, fechaProduccion: hoy, caducidad: sumarDias(hoy, vidaVenta(r)), motivo: m.motivo || 'mostrador', pedidoId: m.pedidoId || null });
    if (!r.sinBatch) botes++;
    piezas += soletasDe(r, formato, P);
    minutos += armadoDe(formato, P);
    gren += r.grenetinaG || 0;
  }
  const guardados = await base.guardarVarios('lotes', lotes);
  const faltaBotes = await consumirLotes(base, 'crema', botes, hoy);
  const faltaSol = await consumirLotes(base, 'soletas', piezas, hoy);
  if (faltaBotes) avisos.push(`Faltaron ${faltaBotes} ${faltaBotes === 1 ? 'bote' : 'botes'} de crema en el registro. Revisa los lotes.`);
  if (faltaSol) avisos.push(`Faltaron ${faltaSol} soletas en el registro. Revisa los lotes.`);
  if (gren) await base.guardar('movimientos', { insumoId: ID_GRENETINA, tipo: 'consumo', cantidad: gren, fecha: hoy, referencia: `Armado · ${moldes.length} ${moldes.length === 1 ? 'molde' : 'moldes'}` });
  await base.guardar('tareas', { tipo: 'armado', fecha: hoy, duracionMin: minutos + P.lavadoArmadoMin, recursoId: 'recurso-persona', moldes: moldes.map(m => ({ recetaId: m.recetaId, formato: m.formato || 'bowl', motivo: m.motivo || 'mostrador', pedidoId: m.pedidoId || null })), loteIds: guardados.map(l => l.id), estatus: 'hecha' });
  return avisos;
}

// ---------- vitrina y ventas de mostrador ----------
/** Saca bowls de la vitrina: primero los que vencen antes. Prefiere los vendibles hoy. */
export async function sacarDeVitrina(base, recetaId, n, hoy, traza = null) {
  let falta = await consumirLotes(base, 'producto', n, hoy, l => l.recetaId === recetaId && loteSirve(l, 'bowl') && l.fechaProduccion < hoy, 1, traza);
  if (falta) falta = await consumirLotes(base, 'producto', falta, hoy, l => l.recetaId === recetaId && loteSirve(l, 'bowl'), 1, traza);
  return falta;
}
/** Saca moldes o pasteles enteros (n en porciones). Un molde también puede salir de un lote de antes de la 4.5, sin formato. */
async function sacarEnteros(base, recetaId, formato, n, hoy, porMolde, traza = null) {
  const falta = await consumirLotes(base, 'producto', n, hoy, l => l.recetaId === recetaId && l.formato === formato, porMolde, traza);
  return falta && formato === 'molde' ? consumirLotes(base, 'producto', falta, hoy, l => l.recetaId === recetaId && !l.formato, porMolde, traza) : falta;
}

/** Suma al corte y anota en la traza lo que cambió, para poder restarlo después. */
async function sumarAlCorte(base, nuevo, delta, extra, traza) {
  const previo = base.get('cortes', nuevo.id), c = previo && !previo.deleted ? previo : nuevo;
  const suma = Object.fromEntries(Object.entries(delta).map(([k, v]) => [k, Math.round(((c[k] || 0) + v) * 100) / 100]));
  if (traza) traza.push({ corte: nuevo.id, delta, nuevo: c === nuevo });
  return base.guardar('cortes', { ...c, ...suma, ...extra, deleted: false });
}
/** Deshace una venta: regresa cada pieza a su lote y resta del corte. Suma y resta, no restaura: respeta lo vendido después. */
export async function deshacerVenta(base, traza) {
  await regresarALotes(base, traza.filter(t => t.lote));
  const piezas = traza.reduce((s, t) => s + (t.k || 0), 0);
  for (const t of traza.filter(x => x.corte)) {
    const c = base.get('cortes', t.corte);
    if (!c || c.deleted) continue;
    const resta = Object.fromEntries(Object.entries(t.delta).map(([k, v]) => [k, Math.round(((c[k] || 0) - v) * 100) / 100]));
    const sobran = c.sobrantes === undefined ? {} : { sobrantes: c.sobrantes + piezas };
    await base.guardar('cortes', { ...c, ...resta, ...sobran, deleted: !!t.nuevo && resta.vendidas <= 0 });
  }
}
async function regresarALotes(base, salidas) {
  const porLote = new Map();
  for (const s of salidas) porLote.set(s.lote, (porLote.get(s.lote) || 0) + s.k);
  const lotes = [...porLote].map(([id, k]) => [base.get('lotes', id), k]).filter(([l]) => l && !l.deleted).map(([l, k]) => ({ ...l, disponible: l.disponible + k }));
  if (lotes.length) await base.guardarVarios('lotes', lotes);
  return lotes.length;
}

/** Venta de mostrador: descuenta vitrina y la suma al corte del día (un corte por fecha, sabor y equipo). */
/** `lista`: precio normal cuando se vende a precio promo; la diferencia queda anotada en el corte. */
export async function venderMostrador(base, recetaId, n, precio, hoy, punto = 'Mostrador', { lista = null, traza = null } = {}) {
  const antes = stockVitrina(base, hoy).find(x => x.recetaId === recetaId);
  const habia = antes ? antes.hoy + antes.manana : 0;
  await sacarDeVitrina(base, recetaId, n, hoy, traza);
  const id = `corte-${hoy}-${recetaId}-${punto === 'Mostrador' ? '' : slug(punto) + '-'}${base.deviceId.slice(0, 8)}`;
  const promo = lista && lista > precio ? { promoVendidas: n, promoDescuento: n * (lista - precio) } : {};
  return sumarAlCorte(base, { id, fecha: hoy, puntoVenta: punto, recetaId, disponibles: habia, vendidas: 0, sobrantes: habia, ingreso: 0 },
    { vendidas: n, ingreso: n * precio, ...promo }, { sobrantes: Math.max(0, habia - n) }, traza);
}

/**
 * Venta de otra línea (pastelito, café). Un corte por fecha, producto y equipo, aparte de los de tiramisú.
 * El combo lleva un bowl: sale de la vitrina y se anota en el corte de su sabor a su precio de lista;
 * al combo le queda el resto, para que la venta por sabor y el sell-through sigan cuadrando.
 */
export async function venderOtro(base, producto, n, precio, hoy, punto = 'Mostrador', { recetaId = null, precioRebanada = 0, traza = null } = {}) {
  let ingreso = n * precio;
  if (producto.conRebanada && recetaId) { await venderMostrador(base, recetaId, n, precioRebanada, hoy, punto, { traza }); ingreso -= n * precioRebanada; }
  const id = `corte-${hoy}-${producto.id}-${punto === 'Mostrador' ? '' : slug(punto) + '-'}${base.deviceId.slice(0, 8)}`;
  return sumarAlCorte(base, { id, fecha: hoy, puntoVenta: punto, productoId: producto.id, recetaId: null, vendidas: 0, ingreso: 0, costo: 0 },
    { vendidas: n, ingreso, costo: n * (producto.costo || 0) }, {}, traza);
}

/**
 * Conteo al cierre: Griz cuenta lo que quedó de cada sabor. La diferencia contra lo que la app creía
 * se registra como venta (si quedó menos) o como corrección de stock (si quedó más).
 */
export async function conteoCierre(base, conteo, precioDe, hoy, punto = 'Mostrador') {
  const r = { vendidas: 0, corregidas: 0 };
  for (const x of stockVitrina(base, hoy)) {
    if (conteo[x.recetaId] === undefined || conteo[x.recetaId] === '') continue;
    const contado = Math.max(0, Math.round(Number(conteo[x.recetaId]) || 0)), creia = x.hoy + x.manana;
    if (contado < creia) { await venderMostrador(base, x.recetaId, creia - contado, precioDe(x.recetaId), hoy, punto); r.vendidas += creia - contado; }
    else {
      if (contado > creia) { await corregirVitrina(base, x.recetaId, contado, hoy); r.corregidas += contado - creia; }
      await venderMostrador(base, x.recetaId, 0, 0, hoy, punto); // deja el corte del día aunque no se haya vendido: sirve para el sell-through
    }
  }
  return r;
}

/** Corrección manual: deja la vitrina de un sabor en `total` bowls (sin registrar venta). */
export async function corregirVitrina(base, recetaId, total, hoy) {
  const x = stockVitrina(base, hoy).find(s => s.recetaId === recetaId);
  const hay = x ? x.hoy + x.manana : 0;
  if (total < hay) return sacarDeVitrina(base, recetaId, hay - total, hoy);
  if (total > hay) {
    const r = base.get('recetas', recetaId), ayer = sumarDias(hoy, -1);
    await base.guardar('lotes', { tipo: 'producto', formato: 'bowl', recetaId, cantidadProducida: total - hay, disponible: total - hay, fechaProduccion: ayer, caducidad: sumarDias(ayer, vidaVenta(r)), motivo: 'corrección' });
  }
  return 0;
}

/** Al entregar un pedido, sus bowls salen de la vitrina y sus moldes o pasteles, de los armados (una sola vez). */
export async function entregarPedido(base, pedido, hoy, porMolde = 5) {
  if (pedido.stockDescontado) return pedido.estatus === 'entregado' ? pedido : base.guardar('pedidos', { ...pedido, estatus: 'entregado' });
  const porSabor = new Map(), traza = [];
  for (const l of pedido.lineas) { const k = l.recetaId + '|' + formatoDe(l.presentacion); porSabor.set(k, (porSabor.get(k) || 0) + l.cantidad); }
  for (const [clave, n] of porSabor) {
    const [recetaId, formato] = clave.split('|');
    if (formato === 'bowl') await sacarDeVitrina(base, recetaId, n, hoy, traza);
    else await sacarEnteros(base, recetaId, formato, n * porMolde, hoy, porMolde, traza);
  }
  return base.guardar('pedidos', { ...base.get('pedidos', pedido.id), estatus: 'entregado', stockDescontado: true, stockSalida: traza });
}
/** Quita el "Entregado": cada pieza vuelve al lote del que salió. Los entregados antes de la 4.6 no guardaron su salida: `regreso` es null. */
export async function quitarEntregado(base, pedido, estatus) {
  if (!pedido.stockDescontado) return { pedido: await base.guardar('pedidos', { ...pedido, estatus }), regreso: 0 };
  if (!pedido.stockSalida) return { pedido: await base.guardar('pedidos', { ...pedido, estatus }), regreso: null };
  await regresarALotes(base, pedido.stockSalida);
  const g = await base.guardar('pedidos', { ...pedido, estatus, stockDescontado: false, stockSalida: null });
  return { pedido: g, regreso: pedido.stockSalida.reduce((s, x) => s + x.k, 0) };
}

// ---------- inventario y compras ----------
export function existencias(base) {
  const movs = base.lista('movimientos');
  return base.lista('insumos').map(i => {
    const ex = existencia(i.id, movs), pres = (i.presentacion && i.presentacion.cantidad) || 1;
    return { insumo: i, existencia: ex, enPresentaciones: Math.round(ex / pres * 100) / 100, bajo: (i.umbralMin || 0) > 0 && ex < i.umbralMin };
  }).sort((a, b) => (a.insumo.grupo || '').localeCompare(b.insumo.grupo || '') || a.insumo.nombre.localeCompare(b.insumo.nombre));
}

/** Compra, merma o ajuste. `cantidad` viene en presentaciones (barras, kilos, bolsas, botes). */
export async function registrarMovimiento(base, { insumoId, tipo, presentaciones, hoy, costoPagado = null, referencia = '' }) {
  const i = base.get('insumos', insumoId), pres = (i.presentacion && i.presentacion.cantidad) || 1;
  let cantidad = Math.round(presentaciones * pres * 1000) / 1000;
  if (tipo === 'ajuste') cantidad = Math.round((cantidad - existencia(insumoId, base.lista('movimientos'))) * 1000) / 1000; // "hay X": se guarda la diferencia
  if (cantidad === 0 && tipo === 'ajuste') return null;
  const m = await base.guardar('movimientos', { insumoId, tipo, cantidad, fecha: hoy, referencia, costo: costoPagado });
  if (tipo === 'compra' && costoPagado > 0 && presentaciones > 0) {
    await base.guardar('insumos', { ...i, costoUnitario: costoPagado / (presentaciones * pres) });
    // La compra con importe también queda como gasto en Dinero.
    await base.guardar('gastos', { fecha: hoy, categoria: 'Insumos', concepto: `${i.nombre} · ${presentaciones} ${(i.presentacion && i.presentacion.nombre) || i.unidad}`, proveedor: i.proveedor || '', monto: costoPagado, deducible: false, conFactura: false, comprobante: '', movimientoId: m.id });
  }
  return m;
}

/** Lista de compras: lo que pide el plan de los próximos `dias` días, menos lo que hay, en presentaciones enteras. */
export function listaCompras(base, cfg, dias, opciones = {}) {
  const pl = plan(base, cfg, { ...opciones, dias: Math.max(dias, 7) });
  const bases = { crema: base.get('recetas', ID_BASE_CREMA), soletas: base.get('recetas', ID_BASE_SOLETAS) };
  const c = consumoDelPlan(pl, dias, sabores(base), bases);
  const filas = existencias(base).map(x => {
    const uso = c.uso.get(x.insumo.id) || 0, pres = (x.insumo.presentacion && x.insumo.presentacion.cantidad) || 1;
    const falta = Math.max(0, uso + (x.insumo.umbralMin || 0) - Math.max(0, x.existencia));
    return { ...x, uso, falta, comprar: Math.ceil(Math.round(falta / pres * 1000) / 1000), costo: Math.ceil(Math.round(falta / pres * 1000) / 1000) * pres * x.insumo.costoUnitario };
  });
  return { filas: filas.filter(f => f.uso > 0 || f.bajo), batches: c.batches, tandas: c.tandas, moldes: c.moldes, total: filas.reduce((s, f) => s + f.costo, 0), plan: pl };
}

export function diasParaCaducar(lote, hoy) { return diasEntre(hoy, lote.caducidad); }
