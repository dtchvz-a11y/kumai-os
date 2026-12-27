// KUMAI OS · Ruleta de promociones: reglas puras (sin pantalla; corre en navegador y en Node)
// Los gajos se ven del mismo tamaño; lo que decide el premio es el peso. Al llegar a su tope del día, un premio ya no sale.

/** Premios recomendados (6-dic-2026): costo esperado ≈ $7 por cliente que gira, 8 % de un bowl de $85.
 *  Costo = lo que cuesta cada vez que sale. Tiramisú gratis ≈ $43 (bowl operativo: $44–56 con buffer y empaque, Recetario v4.4).
 *  2x1 = $22: medio bowl, porque no todos los cupones regresan. */
export const PREMIOS_RECOMENDADOS = [
  { id: 'p1', texto: '$10 menos', detalle: 'Se descuenta de esta compra.', peso: 20, tope: 0, costo: 10, tipo: 'normal', color: 'terracota' },
  { id: 'p2', texto: '¡Casi!', detalle: 'Gracias por tu compra. Te esperamos el próximo domingo.', peso: 20, tope: 0, costo: 0, tipo: 'normal', color: 'crema' },
  { id: 'p3', texto: '$5 por seguirnos', detalle: 'Síguenos en Instagram @kumai.ags, enséñalo y se descuenta de esta compra.', peso: 18, tope: 0, costo: 5, tipo: 'normal', color: 'canela' },
  { id: 'p4', texto: 'Otra vuelta', detalle: 'Gira de nuevo, va por la casa.', peso: 10, tope: 0, costo: 0, tipo: 'vuelta', color: 'caramelo' },
  { id: 'p5', texto: 'Probadita', detalle: 'Prueba un sabor más de la vitrina.', peso: 12, tope: 0, costo: 7, tipo: 'normal', color: 'terracota' },
  { id: 'p6', texto: '15% en molde', detalle: '15% en tu próximo molde completo por pedido. Válido 30 días con este código.', peso: 10, tope: 0, costo: 0, tipo: 'cupon', color: 'crema' },
  { id: 'p7', texto: '2x1 próxima visita', detalle: 'En tu próxima visita llévate 2 bowls por 1. Válido 30 días con este código.', peso: 8, tope: 3, costo: 22, tipo: 'cupon', color: 'canela' },
  { id: 'p8', texto: 'Tiramisú gratis', detalle: 'Elige tu bowl favorito de la vitrina.', peso: 2, tope: 1, costo: 43, tipo: 'normal', color: 'caramelo' },
];

export const RULETA_INICIAL = { id: 'ruleta', premios: PREMIOS_RECOMENDADOS, minimo: 'Gira con tu compra desde $150', pin: '1234', sonido: true };
export const COLORES = {
  terracota: ['#c9420c', '#f9e6d3'], crema: ['#f9e6d3', '#151617'], caramelo: ['#eead79', '#151617'],
  canela: ['#794028', '#f9e6d3'], chocolate: ['#47332a', '#f9e6d3'], 'caramelo claro': ['#f4ceab', '#151617'],
};
export const TIPOS = { normal: 'Normal', vuelta: 'Otra vuelta', cupon: 'Cupón' };
export const MIN_GAJOS = 2, MAX_GAJOS = 10, VIGENCIA_CUPON_DIAS = 30;

const n0 = v => Math.max(0, Number(v) || 0);
export const idDia = fecha => 'ruleta-' + fecha;

/** Cuántas veces salió cada premio en los giros del día (por id). */
export function conteo(giros) {
  const c = {};
  for (const g of giros || []) c[g.premioId] = (c[g.premioId] || 0) + 1;
  return c;
}

/** Peso efectivo: 0 si el premio llegó a su tope del día. */
export function pesosVigentes(premios, giros) {
  const c = conteo(giros);
  return premios.map(p => (n0(p.tope) > 0 && (c[p.id] || 0) >= n0(p.tope) ? 0 : n0(p.peso)));
}

/** Elige el índice del premio. `azar` devuelve un número en [0, 1). */
export function elegir(premios, giros, azar = Math.random) {
  const w = pesosVigentes(premios, giros);
  const total = w.reduce((a, b) => a + b, 0);
  if (!total) { // todo agotado o sin pesos: cae en el primer premio sin costo
    const i = premios.findIndex(p => !n0(p.costo) && p.tipo === 'normal');
    return i < 0 ? 0 : i;
  }
  const r = azar() * total;
  let acc = 0;
  for (let i = 0; i < w.length; i++) { acc += w[i]; if (r < acc) return i; }
  return w.length - 1;
}

/** Probabilidad de cada premio y costo esperado por cliente (cuenta las "otra vuelta" que vuelven a girar). */
export function resumen(premios) {
  const total = premios.reduce((s, p) => s + n0(p.peso), 0);
  const prob = premios.map(p => (total ? n0(p.peso) / total : 0));
  const pVuelta = premios.reduce((s, p, i) => s + (p.tipo === 'vuelta' ? prob[i] : 0), 0);
  const directo = premios.reduce((s, p, i) => s + prob[i] * n0(p.costo), 0);
  const costoEsperado = pVuelta < 1 ? directo / (1 - pVuelta) : 0;
  return { total, prob, costoEsperado };
}

/** Ángulo final para que la flecha (arriba) quede sobre el gajo `i`. `jitter` en [-0.5, 0.5] mueve dentro del gajo. */
export function anguloDestino(rotActual, i, n, vueltas = 6, jitter = 0) {
  const a = 2 * Math.PI / n, T = 2 * Math.PI;
  const destino = -(i * a) + jitter * a * 0.7;
  const actual = ((rotActual % T) + T) % T;
  const delta = (((destino - actual) % T) + T) % T;
  return rotActual + delta + T * vueltas;
}
/** Gajo bajo la flecha para una rotación dada. */
export function gajoEn(rot, n) { const a = 2 * Math.PI / n; return ((Math.round(-rot / a) % n) + n) % n; }

const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Código de cupón: K + mes + día + 3 letras sin confundibles (K1206-7QX). */
export function codigoCupon(fecha, azar = Math.random) {
  const [, m, d] = fecha.split('-');
  let s = '';
  for (let i = 0; i < 3; i++) s += LETRAS[Math.floor(azar() * LETRAS.length)];
  return `K${m}${d}-${s}`;
}
export const normalizarCodigo = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Busca un cupón en todos los días de ruleta. */
export function buscarCupon(dias, codigo) {
  const q = normalizarCodigo(codigo);
  if (q.length < 4) return null;
  for (const d of dias) for (const [k, g] of (d.giros || []).entries()) {
    if (g.codigo && normalizarCodigo(g.codigo) === q) return { dia: d, k, giro: g };
  }
  return null;
}

/** Totales de un día: giros, costo estimado, cupones y desglose por premio. */
export function totalesDia(dia) {
  const giros = (dia && dia.giros) || [];
  const por = {};
  for (const g of giros) { const x = por[g.texto] || (por[g.texto] = { veces: 0, costo: 0 }); x.veces++; x.costo += n0(g.costo); }
  return { giros: giros.length, costo: giros.reduce((s, g) => s + n0(g.costo), 0), cupones: giros.filter(g => g.codigo).length, por };
}
