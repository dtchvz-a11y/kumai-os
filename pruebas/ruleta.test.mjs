// KUMAI OS · pruebas de la ruleta. Correr con: node pruebas/ruleta.test.mjs
import assert from 'node:assert/strict';
import * as L from '../js/ruleta-logica.js';

const P = L.PREMIOS_RECOMENDADOS;
const N = 50000, c = P.map(() => 0);
for (let k = 0; k < N; k++) c[L.elegir(P, [])]++;
const { prob, costoEsperado } = L.resumen(P);
P.forEach((p, i) => assert.ok(Math.abs(c[i] / N - prob[i]) < 0.01, `${p.texto}: ${c[i] / N} vs ${prob[i]}`));
assert.ok(costoEsperado > 6.5 && costoEsperado < 7.5, 'costo esperado ≈ $7');

for (let n = 2; n <= 10; n++) for (let i = 0; i < n; i++) for (let r = 0; r < 50; r++) {
  const fin = L.anguloDestino(Math.random() * 50, i, n, 6, Math.random() - 0.5);
  assert.equal(L.gajoEn(fin, n), i, 'la flecha cae en el premio elegido');
}

const tope = [{ premioId: 'p8' }, { premioId: 'p7' }, { premioId: 'p7' }, { premioId: 'p7' }];
for (let k = 0; k < 20000; k++) { const i = L.elegir(P, tope); assert.ok(i !== 6 && i !== 7, 'tope por día'); }
const todos = P.map(p => ({ ...p, tope: 1 }));
assert.equal(todos[L.elegir(todos, todos.map(p => ({ premioId: p.id })))].texto, '¡Casi!', 'todo agotado cae en un premio sin costo');

const cod = L.codigoCupon('2026-12-06');
assert.match(cod, /^K1206-[A-Z2-9]{3}$/);
assert.ok(L.buscarCupon([{ fecha: '2026-12-06', giros: [{ codigo: cod }] }], cod.toLowerCase().replace('-', ' ')));
const t = L.totalesDia({ giros: [{ texto: 'a', costo: 10 }, { texto: 'a', costo: 10 }, { texto: 'b', costo: 0, codigo: 'K' }] });
assert.deepEqual([t.giros, t.costo, t.cupones, t.por.a.veces], [3, 20, 1, 2]);
console.log('ruleta: todo bien');
