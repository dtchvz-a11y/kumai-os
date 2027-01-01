// KUMAI OS · pruebas de deshacer: una venta o un "Entregado" por error deja vitrina y cortes como estaban. Corre con: node pruebas/deshacer.test.mjs
import assert from 'node:assert/strict';
import { Base } from '../js/base.js';
import * as op from '../js/operacion.js';

const memoria = () => { const m = {}; return { abrir: async () => {}, leerTodo: async e => [...(m[e] || new Map()).values()], poner: async (e, rs) => { m[e] = m[e] || new Map(); for (const r of rs) m[e].set(r.id || r.clave || r.k, r); }, quitar: async (e, ks) => { for (const k of ks) (m[e] || new Map()).delete(k); } }; };
const HOY = '2027-01-02', R = 'sabor-1';
const nueva = async () => {
  const b = await new Base(memoria()).iniciar();
  await b.guardar('recetas', { id: R, tipo: 'sabor', num: 1, nombre: 'Clásico' });
  await b.guardarVarios('lotes', [
    { id: 'l1', tipo: 'producto', formato: 'bowl', recetaId: R, disponible: 1, fechaProduccion: '2026-12-31', caducidad: '2027-01-05' },
    { id: 'l2', tipo: 'producto', formato: 'bowl', recetaId: R, disponible: 5, fechaProduccion: '2027-01-01', caducidad: '2027-01-06' },
    { id: 'l3', tipo: 'producto', formato: 'molde', recetaId: R, disponible: 5, fechaProduccion: '2027-01-01', caducidad: '2027-01-06' }]);
  return b;
};
const lotes = b => ['l1', 'l2', 'l3'].map(i => b.get('lotes', i).disponible);
const cortes = b => b.lista('cortes').map(c => [c.vendidas, c.ingreso, c.sobrantes, c.promoVendidas || 0, c.promoDescuento || 0]);

{ // la única venta del día: vuelve todo y el corte desaparece
  const b = await nueva(), t = [];
  await op.venderMostrador(b, R, 1, 90, HOY, 'Mostrador', { traza: t });
  assert.deepEqual([lotes(b), cortes(b)], [[0, 5, 5], [[1, 90, 5, 0, 0]]]);
  await op.deshacerVenta(b, t);
  assert.deepEqual([lotes(b), cortes(b)], [[1, 5, 5], []]);
  await op.venderMostrador(b, R, 1, 90, HOY); // y se puede volver a vender desde cero
  assert.deepEqual(cortes(b), [[1, 90, 5, 0, 0]]);
}
{ // deshacer la promo de en medio respeta las ventas de antes y de después
  const b = await nueva(), t = [];
  await op.venderMostrador(b, R, 1, 90, HOY);
  await op.venderMostrador(b, R, 1, 85, HOY, 'Mostrador', { lista: 90, traza: t });
  await op.venderMostrador(b, R, 1, 90, HOY);
  assert.deepEqual(cortes(b), [[3, 265, 3, 1, 5]]);
  await op.deshacerVenta(b, t);
  assert.deepEqual([lotes(b), cortes(b)], [[0, 4, 5], [[2, 180, 4, 0, 0]]]);
}
{ // combo: se deshacen el café y el bowl
  const b = await nueva(), t = [];
  await op.venderOtro(b, { id: 'combo', conRebanada: true, costo: 12.35 }, 1, 130, HOY, 'Mostrador', { recetaId: R, precioRebanada: 90, traza: t });
  assert.equal(b.lista('cortes').reduce((s, c) => s + c.ingreso, 0), 130);
  await op.deshacerVenta(b, t);
  assert.deepEqual([lotes(b), b.lista('cortes').length], [[1, 5, 5], 0]);
}
{ // vender sin stock registrado: al deshacer no aparecen bowls de la nada
  const b = await nueva(), t = [];
  await op.venderMostrador(b, R, 6, 90, HOY); await op.venderMostrador(b, R, 1, 90, HOY, 'Mostrador', { traza: t });
  await op.deshacerVenta(b, t);
  assert.deepEqual([lotes(b), cortes(b)[0][0], cortes(b)[0][2]], [[0, 0, 5], 6, 0]);
}
{ // "Entregado" por error: bowls y molde regresan a su lote, y se puede entregar otra vez
  const b = await nueva();
  const p = await b.guardar('pedidos', { estatus: 'decorado', lineas: [{ recetaId: R, presentacion: 'rebanada', cantidad: 2 }, { recetaId: R, presentacion: 'molde', cantidad: 1 }] });
  await op.entregarPedido(b, p, HOY);
  assert.deepEqual(lotes(b), [0, 4, 0]);
  const r = await op.quitarEntregado(b, b.get('pedidos', p.id), 'decorado');
  assert.deepEqual([lotes(b), r.regreso, r.pedido.estatus, r.pedido.stockDescontado], [[1, 5, 5], 7, 'decorado', false]);
  await op.entregarPedido(b, r.pedido, HOY); await op.entregarPedido(b, b.get('pedidos', p.id), HOY);
  assert.deepEqual([lotes(b), b.get('pedidos', p.id).estatus], [[0, 4, 0], 'entregado']);
}
{ // pedido entregado antes de la 4.6: no inventa stock, y se puede volver a marcar entregado
  const b = await nueva();
  const p = await b.guardar('pedidos', { estatus: 'entregado', stockDescontado: true, lineas: [{ recetaId: R, presentacion: 'rebanada', cantidad: 2 }] });
  const r = await op.quitarEntregado(b, p, 'pendiente');
  assert.deepEqual([r.regreso, lotes(b)], [null, [1, 5, 5]]);
  const e = await op.entregarPedido(b, r.pedido, HOY);
  assert.deepEqual([e.estatus, lotes(b)], ['entregado', [1, 5, 5]]);
}
console.log('deshacer: bien');
