// KUMAI OS · pruebas de bowl y pastel. Correr con: node pruebas/formatos.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Base } from '../js/base.js';
import { construirSemilla, sembrar, idReceta, compararConActual, ALZA } from '../js/semilla.js';
import { contexto, costoFormatos } from '../js/costeo.js';
import { migrar, aplicarPreciosDeLista } from '../js/migraciones.js';
import { parametros, planificar, vidaVenta } from '../js/motor.js';
import { precioPromo, rebanadasPedido, textoLinea } from '../js/modelo.js';
import * as op from '../js/operacion.js';
import { ventas, tableros, pedidosDeEventos } from '../js/analisis.js';

const leido = JSON.parse(fs.readFileSync(new URL('../datos/recetario-semilla.json', import.meta.url))).leido;
const semilla = (hoy = HOY) => construirSemilla(structuredClone(leido), { hoy });
const memoria = () => { const m = {}; return { abrir: async () => {}, leerTodo: async e => [...(m[e] || new Map()).values()], poner: async (e, rs) => { m[e] = m[e] || new Map(); for (const r of rs) m[e].set(r.id || r.clave || r.k, r); }, quitar: async (e, ks) => { for (const k of ks) (m[e] || new Map()).delete(k); } }; };
const nuevaBase = async s => { const b = await new Base(memoria()).iniciar(); await sembrar(b, s); return b; };
const CLASICO = idReceta(1), MANGO = idReceta(3), FRUTOS = idReceta(26), OREO = idReceta(20), MARIA = idReceta(21), BISCOFF = idReceta(28), NUTELLA = idReceta(17);
const HOY = '2026-12-28', D = n => `2026-12-${String(28 + n).padStart(2, '0')}`;

// ---------- 1. costos y precios contra el recetario, en los 28 sabores ----------
{
  const s = semilla('2027-01-01'), ctx = contexto(s.insumos, s.recetas, s.config), P = new Map(s.productos.map(p => [p.id, p]));
  assert.equal(leido.version, '4.5');
  assert.deepEqual(leido.precios.alza, ALZA);
  assert.equal(Object.keys(leido.formatos.sabores).length, 28);
  for (const r of s.recetas.filter(r => r.tipo === 'sabor')) {
    const f = leido.formatos.sabores[r.num], c = costoFormatos(r, ctx), de = pres => P.get(`prod-${r.id}-${pres}`).precios;
    assert.ok(Math.abs(c.bowl - f.bowl.costo) <= 0.51, `bowl #${r.num}: ${c.bowl} vs ${f.bowl.costo}`);
    assert.ok(Math.abs(c.pastel - f.pastel.costo) <= 0.51, `pastel #${r.num}: ${c.pastel} vs ${f.pastel.costo}`);
    assert.deepEqual([de('rebanada').Mostrador, de('rappi').Rappi, de('pastel').WhatsApp, de('pastelx').WhatsApp], [f.bowl.precio, f.bowl.rappi, f.pastel.precio, f.pastel.especial]);
    assert.equal(vidaVenta(r), f.fruta ? 3 : 5, `vida #${r.num}`);
  }
  const promo = id => precioPromo(s.config.precios, P.get(`prod-${id}-rebanada`).precios.Mostrador, P.get(`prod-${id}-rebanada`).sinPromo);
  assert.deepEqual([promo(CLASICO), promo(FRUTOS), promo(NUTELLA)], [85, null, null]);
}

// ---------- 2. plan: bowls, molde y pastel no se mezclan ----------
const plan = (b, extra = {}) => planificar({ hoy: HOY, ahoraMin: 0, dias: 7, P: parametros(b.get('config', 'config')), recetas: b.lista('recetas').filter(r => r.tipo === 'sabor'), lotes: b.lista('lotes'), pedidos: b.lista('pedidos'), sinMostrador: true, ...extra });
const pedido = (b, lineas, fecha = D(2)) => b.guardar('pedidos', { folio: 'IND-A0001', canal: 'WhatsApp', estatus: 'pendiente', fechaEntrega: fecha, lineas, pagos: [] });
{
  const b = await nuevaBase(semilla()), cfg = b.get('config', 'config'), P = parametros(cfg);
  assert.deepEqual([P.soletasBowl, P.soletasPorMolde, P.soletasBorde, P.armadoBowlMin], [21, 24, 18, 10]);
  await op.corregirVitrina(b, CLASICO, 9, HOY);
  await pedido(b, [{ recetaId: CLASICO, presentacion: 'pastel', cantidad: 1, precioUnit: 490 }, { recetaId: CLASICO, presentacion: 'rebanada', cantidad: 3, precioUnit: 85 }]);
  const pl = plan(b), armados = pl.tareas.filter(t => t.tipo === 'armado').flatMap(t => t.moldes);
  assert.deepEqual(armados.map(m => m.formato), ['pastel'], 'los bowls salen de la vitrina; el pastel se arma');
  assert.equal(pl.dias[2].rebanadasPedidos, 8);
  assert.equal(pl.tareas.find(t => t.tipo === 'armado').trabajoMin, 20);

  // armar el pastel: 1 bote, 42 soletas, no entra a la vitrina, y el plan ya no lo pide
  await op.hacerCrema(b, cfg, HOY, 10); await op.hornear(b, cfg, HOY, 2, 84);
  assert.deepEqual(await op.armar(b, cfg, HOY, armados), []);
  const quedan = tipo => b.lista('lotes').filter(l => l.tipo === tipo).reduce((s, l) => s + l.disponible, 0);
  assert.deepEqual([quedan('crema'), quedan('soletas')], [9, 42]);
  assert.equal(op.stockVitrina(b, HOY)[0].hoy, 9);
  assert.equal(op.piezasEnteras(b, HOY).length, 1);
  assert.equal(plan(b).tareas.filter(t => t.tipo === 'armado').length, 0);

  // entregar: baja 3 bowls y el pastel
  await op.entregarPedido(b, b.lista('pedidos')[0], D(1));
  assert.equal(op.stockVitrina(b, D(1))[0].hoy, 6);
  assert.equal(op.piezasEnteras(b, D(1)).length, 0);

  // bowls: 21 soletas por bote; el sabor de galleta María no gasta soletas en bowl, sí en el borde del pastel
  await op.armar(b, cfg, HOY, [{ recetaId: MANGO }]); assert.equal(quedan('soletas'), 21);
  await op.armar(b, cfg, HOY, [{ recetaId: MARIA }]); assert.equal(quedan('soletas'), 21);
  await op.armar(b, cfg, HOY, [{ recetaId: MARIA, formato: 'pastel' }]); assert.equal(quedan('soletas'), 3);
}

// ---------- 3. lotes de antes (sin formato): vitrina, y todavía cubren un molde ----------
{
  const b = await nuevaBase(semilla());
  await b.guardar('lotes', { tipo: 'producto', recetaId: OREO, cantidadProducida: 5, disponible: 5, fechaProduccion: '2026-12-27', caducidad: '2027-01-01' });
  assert.equal(op.stockVitrina(b, HOY)[0].hoy, 5);
  const p = await pedido(b, [{ recetaId: OREO, presentacion: 'molde', cantidad: 1, precioUnit: 385 }]);
  assert.equal(plan(b).necesidades.length, 0);
  await op.entregarPedido(b, p, HOY);
  assert.equal(op.stockVitrina(b, HOY).length, 0);
}

// ---------- 4. un evento se surte con bowls; ventas por formato ----------
{
  const ev = pedidosDeEventos([{ id: 'e', nombre: 'FICO', estatus: 'confirmado', fechaInicio: D(3), plan: [{ recetaId: CLASICO, moldes: 2 }] }], HOY)[0];
  assert.equal(rebanadasPedido(ev), 10);
  const peds = [{ canal: 'WhatsApp', estatus: 'entregado', fechaEntrega: HOY, lineas: [{ recetaId: CLASICO, presentacion: 'pastelx', cantidad: 1, precioUnit: 550 }, { recetaId: CLASICO, presentacion: 'rebanada', cantidad: 2, precioUnit: 85 }] }];
  assert.equal(ventas({ pedidos: peds }).reduce((s, f) => s + f.rebanadas, 0), 7);
  assert.deepEqual(tableros({ pedidos: peds, cortes: [] }).porFormato.map(f => [f.clave, f.piezas, f.ingreso]), [['pastel', 1, 550], ['bowl', 2, 170]]);
  assert.equal(textoLinea({ recetaId: 'x', presentacion: 'pastel', cantidad: 1 }, new Map([['x', { nombre: 'Moka' }]])), '1 pastel KUMAI de Moka');
}

// ---------- 5. migración de una app 4.4.2: agrega lo nuevo, respeta lo editado, y correrla dos veces no cambia nada ----------
{
  const s = semilla(), vieja = semilla();
  vieja.productos = vieja.productos.filter(p => !/^pastel/.test(p.presentacion || ''));
  for (const p of vieja.productos) { delete p.sinPromo; if (p.presentacion === 'rappi') p.precios = { Rappi: p.precios.Rappi === 125 ? 100 : 90 }; }
  for (const r of vieja.recetas) if (r.id === BISCOFF) { r.vidaVentaDias = 3; r.notas = r.notas.map(n => (/Vida de venta:/i.test(n) ? 'Vida de venta: 3 días.' : n)); } else delete r.vidaVentaDias;
  delete vieja.config.formatos;
  Object.assign(vieja.config, { recetarioVersion: '4.3.1', precios: { rebanada: 85, premium: 100, molde: 385, moldePremium: 450, rappi: 90, rappiPremium: 100, promo: 80 } });
  const b = await nuevaBase(vieja), rappi = id => b.get('productos', `prod-${id}-rappi`).precios.Rappi;
  await b.guardar('productos', { ...b.get('productos', `prod-${MANGO}-rappi`), precios: { Rappi: 95 } });      // editado a mano
  await b.guardar('recetas', { ...b.get('recetas', CLASICO), vidaVentaDias: 4 });                               // editado a mano
  await b.guardar('lotes', { tipo: 'producto', recetaId: OREO, cantidadProducida: 5, disponible: 5, fechaProduccion: '2026-12-27', caducidad: '2026-12-30' });
  assert.ok((await migrar(b, { semilla, hoy: HOY })).includes('bowl y pastel'));
  assert.deepEqual([rappi(CLASICO), rappi(NUTELLA), rappi(MANGO)], [110, 125, 95]);
  assert.deepEqual([OREO, BISCOFF, CLASICO, MANGO].map(id => vidaVenta(b.get('recetas', id))), [5, 5, 4, 3]);
  assert.equal(b.lista('lotes')[0].caducidad, '2027-01-01');
  assert.equal(b.lista('productos').filter(p => /^pastel/.test(p.presentacion)).length, 56);
  assert.equal(b.get('productos', `prod-${FRUTOS}-pastel`).precios.WhatsApp, 550);
  assert.equal(b.get('productos', `prod-${FRUTOS}-rebanada`).sinPromo, true);
  assert.equal(b.get('config', 'config').recetarioVersion, '4.5');
  const dif = compararConActual(s, { insumos: b.todos('insumos'), recetas: b.todos('recetas'), productos: b.todos('productos'), config: b.get('config', 'config') });
  assert.deepEqual(dif.cambios.map(c => c.id).sort(), [`prod-${MANGO}-rappi`, CLASICO].sort(), 'solo difiere lo editado a mano');
  assert.deepEqual(await migrar(b, { semilla, hoy: HOY }), []);

  // precios de lista: el pastel a precio normal cambia, el de Frutos Rojos se queda
  assert.equal(await aplicarPreciosDeLista(b, { ...b.get('config', 'config').precios, pastel: 510 }), 28);
  assert.deepEqual([CLASICO, FRUTOS].map(id => b.get('productos', `prod-${id}-pastel`).precios.WhatsApp), [510, 550]);
}
// ---------- alza de $5 desde el 1 de enero de 2027 ----------
{
  const ENERO = '2027-01-01', DIC31 = '2026-12-31';
  const de = (b, id, pres) => Object.values(b.get('productos', `prod-${id}-${pres}`).precios)[0];
  const fila = (b, id) => ['rebanada', 'molde', 'rappi', 'pastel', 'pastelx'].map(p => de(b, id, p));
  const lista = b => { const { rebanada, premium, molde, moldePremium, rappi, rappiPremium, promo, pastel, pastelEspecial } = b.get('config', 'config').precios; return [rebanada, premium, molde, moldePremium, rappi, rappiPremium, promo, pastel, pastelEspecial]; };
  const ANTES = [85, 100, 385, 450, 110, 125, 80, 490, 550], DESPUES = ANTES.map(x => x + 5);
  const otros = b => b.lista('productos').filter(p => p.linea === 'otros').map(p => p.precios);

  // Hasta el 31 de diciembre nada se mueve; el 1 de enero sube una sola vez, también lo cambiado a mano.
  const b = await nuevaBase(semilla(DIC31)), antesOtros = otros(b);
  await b.guardar('config', { ...b.get('config', 'config'), recetarioVersion: '4.4.1' });
  await b.guardar('productos', { ...b.get('productos', `prod-${MANGO}-rebanada`), precios: { WhatsApp: 92, Mostrador: 95, Evento: 92 } });
  const p = await pedido(b, [{ recetaId: CLASICO, presentacion: 'rebanada', cantidad: 2, precioUnit: 85 }], '2027-01-03');
  await migrar(b, { semilla, hoy: DIC31 });
  assert.deepEqual([lista(b), fila(b, CLASICO), b.get('config', 'config').recetarioVersion], [ANTES, [85, 385, 110, 490, 550], '4.5']);
  assert.deepEqual(await migrar(b, { semilla, hoy: ENERO }), ['alza de precios']);
  assert.deepEqual([lista(b), fila(b, CLASICO), fila(b, FRUTOS), fila(b, NUTELLA)], [DESPUES, [90, 390, 115, 495, 555], [90, 390, 115, 555, 615], [105, 455, 130, 755, 815]]);
  assert.deepEqual(b.get('productos', `prod-${MANGO}-rebanada`).precios, { WhatsApp: 97, Mostrador: 100, Evento: 97 });
  assert.deepEqual(otros(b), antesOtros, 'churro y café de olla no suben');
  assert.equal(b.get('pedidos', p.id).lineas[0].precioUnit, 85, 'lo ya pedido conserva su precio');
  assert.deepEqual(await migrar(b, { semilla, hoy: '2027-01-02' }), []);
  const cambios = compararConActual(semilla(ENERO), { insumos: b.todos('insumos'), recetas: b.todos('recetas'), productos: b.todos('productos'), config: b.get('config', 'config') }).cambios;
  assert.deepEqual(cambios.map(c => c.id), [`prod-${MANGO}-rebanada`], 'solo difiere lo cambiado a mano');

  // Equipo nuevo después de la fecha: entra ya con el alza y no se vuelve a sumar. Importar el .md tampoco.
  const n = await nuevaBase(semilla('2027-02-01'));
  assert.deepEqual([await migrar(n, { semilla, hoy: '2027-02-01' }), lista(n)], [[], DESPUES]);

  // Dos equipos: uno ya subió, el otro recibe la mitad de los registros y sube solo lo que falta.
  const a = await nuevaBase(semilla(DIC31)), c = await nuevaBase(semilla(DIC31));
  await migrar(a, { semilla, hoy: ENERO });
  await c.guardarVarios('productos', a.lista('productos').filter((_, i) => i % 2));
  await migrar(c, { semilla, hoy: ENERO });
  assert.deepEqual([fila(c, CLASICO), lista(c)], [fila(a, CLASICO), DESPUES]);

  // De una versión sin bowl ni pastel, abierta por primera vez en enero: también termina con +$5 una sola vez.
  const v = semilla(DIC31);
  v.productos = v.productos.filter(x => !/^pastel/.test(x.presentacion));
  for (const x of v.productos) if (x.presentacion === 'rappi') x.precios = { Rappi: x.precios.Rappi === 125 ? 100 : 90 };
  delete v.config.formatos;
  Object.assign(v.config, { recetarioVersion: '4.3.1', precios: { rebanada: 85, premium: 100, molde: 385, moldePremium: 450, rappi: 90, rappiPremium: 100, promo: 80 } });
  const w = await nuevaBase(v);
  await migrar(w, { semilla, hoy: '2027-01-05' });
  assert.deepEqual([lista(w), fila(w, CLASICO), fila(w, FRUTOS)], [DESPUES, [90, 390, 115, 495, 555], [90, 390, 115, 555, 615]]);
  assert.deepEqual(await migrar(w, { semilla, hoy: '2027-01-05' }), []);

  // Las notas con margen se ponen al día junto con el precio.
  const m = await nuevaBase(semilla(DIC31)), MATCHA = idReceta(7), rm = m.get('recetas', MATCHA), iNota = rm.notas.findIndex(x => /\(49%\).*\$105 \(margen 56%\)/.test(x));
  assert.ok(iNota >= 0);
  await m.guardar('recetas', { ...rm, notas: rm.notas.map((x, i) => (i === iNota ? x.replace('49%', '46%').replace('$105', '$100').replace('56%', '54%') : x)) });
  await migrar(m, { semilla, hoy: ENERO });
  assert.deepEqual(m.get('recetas', MATCHA).notas, rm.notas);
}

console.log('formatos: todo bien');
