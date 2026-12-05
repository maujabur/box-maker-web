'use strict';
// Fundo apoiado (bottomMode 'plateWindows'): dentes do fundo em janelas fechadas nas paredes.
const test = require('node:test');
const assert = require('node:assert');
const H = require('./lib/harness.js');
const G = H.G;
// sem kerf e sem chanfro: as medidas dos dentes e das janelas saem exatas
const base = { kerf: 0, kerfComp: false, chamfer: 0, bottomMode: 'plateWindows', lidEnabled: false, windowFit: -0.1 };
const cfg = over => H.boxCfg(Object.assign({}, base, over));
const panel = (res, n) => res.panels.find(p => p.name === n);
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m || ''}: ${a} != ${b}`);

// intervalos [x0, x1] dos dentes da aresta y = 0 do fundo (contorno nominal)
function tabsAlongBottom(p, axis, edge) {
  const pts = p.nominal.filter(q => Math.abs(q[axis === 'x' ? 1 : 0] - edge) < 1e-6).map(q => q[axis === 'x' ? 0 : 1]).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i + 1 < pts.length; i += 2) out.push([pts[i], pts[i + 1]]);
  return out;
}
const winSpans = p => p.holes.filter(h => h.pts).map(h => {
  const xs = h.pts.map(q => q[0]), ys = h.pts.map(q => q[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...ys), z1: Math.max(...ys) };
}).sort((a, b) => a.x0 - b.x0);

test('fundo apoiado: cada dente do fundo tem uma janela na parede, nas mesmas posições', () => {
  const c = cfg({ fit: 0.2 }), res = G.build(c), t = c.t, fit = c.fit;
  const bottom = panel(res, 'bottom');
  const sides = { front: ['x', 0], back: ['x', c.D], left: ['y', 0], right: ['y', c.W] };
  for (const [name, [axis, edge]] of Object.entries(sides)) {
    const tabs = tabsAlongBottom(bottom, axis, edge);
    const wins = winSpans(panel(res, name));
    assert.ok(tabs.length >= 3, name + ': deve haver dentes');
    assert.strictEqual(wins.length, tabs.length, name + ': uma janela por dente');
    tabs.forEach(([a, b], i) => {
      near((a + b) / 2, (wins[i].x0 + wins[i].x1) / 2, name + ' centro');
      near((b - a) - (wins[i].x1 - wins[i].x0), fit, name + ': dente − janela = fit (aperto lateral)');
    });
    // altura da janela: t − windowFit (folga de 0,1), centrada na espessura do fundo (z = saia)
    for (const w of wins) { near(w.z1 - w.z0, t + 0.1, name + ' altura'); near((w.z0 + w.z1) / 2, t + t / 2, name + ' centro z'); }
  }
});

test('fundo apoiado: o fundo sobe até a saia e a parede continua inteira até z = 0', () => {
  const res = G.build(cfg({ bottomSkirt: 9 }));
  assert.strictEqual(res.dims.bottomZ, 9);
  const front = panel(res, 'front');
  const ys = front.nominal.map(q => q[1]);
  near(Math.min(...ys), 0, 'parede começa em 0');
  // aresta de baixo reta: só os cantos em y = 0
  assert.strictEqual(front.nominal.filter(q => Math.abs(q[1]) < 1e-9).length, 2);
});

test('fundo apoiado: saia padrão (0) = espessura; menor que a espessura é erro', () => {
  assert.strictEqual(G.build(cfg({ bottomSkirt: 0 })).dims.bottomZ, 6);
  assert.throws(() => G.build(cfg({ bottomSkirt: 5 })), e => e.keys.includes('bottomSkirt'));
  assert.throws(() => G.build(cfg({ H: 40, bottomSkirt: 30 })), /Altura insuficiente/);
});

test('fundo apoiado: aperto na altura da janela (windowFit positivo) e kerf reduzem a janela', () => {
  const tight = winSpans(panel(G.build(cfg({ windowFit: 0.2 })), 'front'))[0];
  near(tight.z1 - tight.z0, 6 - 0.2, 'altura com aperto');
  const kerf = winSpans(panel(G.build(cfg({ kerf: 0.2, kerfComp: true, windowFit: 0 })), 'front'))[0];
  near(kerf.z1 - kerf.z0, 6 - 0.2, 'o corte da janela encolhe o kerf');
});

test('fundo apoiado: medidas internas somam a saia; modos antigos não mudam', () => {
  const d = G.outerDims(H.boxCfg({ dimMode: 'inner', bottomMode: 'plateWindows', bottomSkirt: 8, lidEnabled: false }));
  assert.strictEqual(d.H, 200 + 6 + 8);
  for (const m of ['wallTabs', 'plateTabs']) {
    const r = G.build(H.boxCfg({ bottomMode: m }));
    assert.strictEqual(r.dims.bottomZ, 0);
    assert.ok(r.panels.every(p => p.holes.length === 0), m + ': sem janelas');
  }
});

test('fundo apoiado: o plano de corte e os arquivos SVG e DXF levam as janelas, também com a peça girada', () => {
  const res = G.build(cfg({ kerf: 0.1, kerfComp: true }));
  const conf = { sheetW: 1000, sheetH: 800, gap: 2, margin: 5, grain: 'none', optMode: 'fast', qty: 1 };
  const plan = G.layout(res, conf);
  const lay = G.combineSheets(plan.sheets);
  const nWin = res.panels.reduce((a, p) => a + p.holes.length, 0);
  assert.ok(nWin > 0);
  assert.strictEqual(lay.items.reduce((a, it) => a + it.holes.length, 0), nWin);
  for (const it of lay.items) {
    const bb = H.bboxOf(it.poly);
    for (const h of it.holes) for (const q of h.pts) {
      assert.ok(q[0] > bb.x && q[0] < bb.x + bb.w && q[1] > bb.y && q[1] < bb.y + bb.h, it.name + ': janela dentro do contorno');
    }
  }
  const svg = G.toSVG(lay), dxf = G.toDXF(lay);
  const frontItem = lay.items.find(it => it.piece === 'front');
  assert.ok(svg.includes('id="' + frontItem.name));
  assert.strictEqual((dxf.match(/POLYLINE/g) || []).length, lay.items.length + lay.frames.length + nWin);
});
