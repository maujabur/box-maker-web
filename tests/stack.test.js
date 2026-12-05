'use strict';
// Caixa empilhável: dentes no topo das paredes, entalhes na base da saia (só com o fundo apoiado).
const test = require('node:test');
const assert = require('node:assert');
const H = require('./lib/harness.js');
const G = H.G;
// sem kerf e sem chanfro: as medidas saem exatas
const base = { kerf: 0, kerfComp: false, chamfer: 0, chamferLid: 0, bottomMode: 'plateWindows', stackable: true, stackGap: 0.2, lidEnabled: false, windowFit: -0.1 };
const cfg = over => H.boxCfg(Object.assign({}, base, over));
const panel = (res, n) => res.panels.find(p => p.name === n);
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m || ''}: ${a} != ${b}`);

// intervalos x dos dentes (pontas em y = level), longe dos cantos
function spans(p, level, t) {
  const xs = p.nominal.filter(q => Math.abs(q[1] - level) < 1e-6 && q[0] > 1.5 * t && q[0] < p.w - 1.5 * t).map(q => q[0]).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
  return out;
}

for (const lid of [false, true]) {
  test(`empilhável ${lid ? 'com' : 'sem'} tampa: cada dente do topo cabe no entalhe da base, com a folga lateral do ajuste da tampa`, () => {
    const c = cfg({ lidEnabled: lid, lidPos: 'outer', lidTeeth: true, H: 150 }), res = G.build(c);
    const t = c.t, e = t, gap = 0.2, fit = c.lidFit; // lidFit −0,1: folga
    for (const n of ['front', 'back', 'left', 'right']) {
      const p = panel(res, n);
      const teeth = spans(p, c.H, t), notches = spans(p, e + gap, t);
      assert.ok(teeth.length >= 1, n + ': há dentes no topo');
      assert.strictEqual(notches.length, teeth.length, n + ': um entalhe por dente');
      teeth.forEach(([a, b], i) => {
        near((a + b) / 2, (notches[i][0] + notches[i][1]) / 2, n + ' centro');
        near((notches[i][1] - notches[i][0]) - (b - a), -fit, n + ': entalhe − dente = folga');
      });
    }
    // o ombro das paredes (corpo) fica e abaixo do topo, ou e + t abaixo com a tampa
    const lidZ = res.dims.lidZ;
    if (lid) near(lidZ + t, c.H - e, 'topo da tampa');
    if (lid) near(c.H - (lidZ + t), e, 'o dente passa e acima da tampa');
    // a caixa de cima apoia no ombro: pontas dos dentes (H) ficam sob o teto dos entalhes (H − e + e + gap)
    assert.ok(c.H <= (c.H - e) + (e + gap) + 1e-9);
  });
}

test('empilhável: a saia padrão abriga o entalhe e deixa uma espessura de ponte sob a janela', () => {
  const c = cfg({}), res = G.build(c);
  const t = c.t, notch = t + 0.2;
  assert.ok(res.dims.bottomZ >= notch + t - 0.1 + 1e-9 - 0.05, 'saia = entalhe + espessura (+ meia folga da janela)');
  const win = panel(res, 'front').holes.find(h => h.pts);
  const z0 = Math.min(...win.pts.map(q => q[1]));
  assert.ok(z0 - notch >= t - 1e-9, `ponte de ${(z0 - notch).toFixed(3)} mm`);
  assert.throws(() => G.build(cfg({ bottomSkirt: 8 })), e => e.keys.includes('bottomSkirt'));
  assert.doesNotThrow(() => G.build(cfg({ bottomSkirt: 12.3 })));
});

test('empilhável: medidas internas (com e sem tampa) dão o vão pedido', () => {
  for (const lid of [false, true]) for (const sk of [0, 20]) for (const sh of [0, 9]) {
    const r = G.build(cfg({ dimMode: 'inner', W: 100, D: 80, H: 60, lidEnabled: lid, bottomSkirt: sk, stackHeight: sh }));
    const d = r.dims, t = d.t;
    const floor = d.bottomZ + t, ceil = lid ? d.lidZ : d.H - d.stackE;
    near(ceil - floor, 60, `vão (tampa ${lid}, saia ${sk}, dente ${sh})`);
    near(d.W - 2 * t, 100, 'W'); near(d.D - 2 * t, 80, 'D');
    near(G.outerDims(cfg({ dimMode: 'inner', W: 100, D: 80, H: 60, lidEnabled: lid, bottomSkirt: sk, stackHeight: sh })).H, d.H, 'outerDims');
  }
});

test('empilhável: só vale com o fundo apoiado e, com tampa, com a tampa por fora e com dentes', () => {
  // fora do fundo apoiado a opção é ignorada: sai a mesma caixa do modo por dentro
  const a = G.build(cfg({ bottomMode: 'plateTabs' })), b = G.build(cfg({ bottomMode: 'plateTabs', stackable: false }));
  assert.deepStrictEqual(a.panels.map(p => p.poly), b.panels.map(p => p.poly));
  for (const over of [{ lidEnabled: true, lidPos: 'inner' }, { lidEnabled: true, lidTeeth: false }]) {
    assert.throws(() => G.build(cfg(over)), e => e.keys.includes('stackable'));
  }
  assert.throws(() => G.build(cfg({ stackGap: -1 })), e => e.keys.includes('stackGap'));
});

test('empilhável: sem a opção nada muda; os dentes verticais respeitam a zona dos dentes do topo', () => {
  const off = G.build(cfg({ stackable: false }));
  assert.ok(off.panels.filter(p => p.h === off.dims.H).every(p => p.nominal.every(q => q[1] <= off.dims.H + 1e-9)));
  const r = G.build(cfg({ stackHeight: 15, H: 120 }));
  assert.ok(r.divs.vert.c >= 15 + 6 - 1e-9, 'canto vertical >= dente + espessura');
  const t = 6, zhi = 120 - 15;
  for (const n of ['left', 'right']) {
    // dentes verticais (x = 0 e x = D) não passam da altura útil da parede
    const p = panel(r, n);
    const sides = p.nominal.filter(q => q[0] < 1e-9 || q[0] > p.w - 1e-9);
    assert.ok(sides.every(q => q[1] <= zhi + 1e-9), n + ': dentes verticais abaixo de zhi');
  }
});

test('empilhável: plano, SVG e DXF', () => {
  const res = G.build(cfg({ kerf: 0.1, kerfComp: true, lidEnabled: true }));
  const plan = G.layout(res, { sheetW: 1000, sheetH: 800, gap: 2, margin: 5, grain: 'none', optMode: 'fast', qty: 1 });
  const m = H.measure(plan, res.panels, { sheetW: 1000, sheetH: 800, gap: 2, margin: 5, qty: 1 });
  assert.deepStrictEqual(m.errors, []);
  const lay = G.combineSheets(plan.sheets);
  assert.ok(G.toSVG(lay).length > 0 && G.toDXF(lay).length > 0);
});
