'use strict';
/*
 * Modelo 3D da caixa para CAD: gera sólidos (STEP) ou malhas (STL, 3MF) a partir do projeto salvo.
 * Usa a mesma geometria da tela (BoxGeom.build), com as peças no tamanho nominal (sem kerf).
 * Sem dependências. Funciona no navegador (window.BoxModel3D) e no Node (module.exports).
 *
 * Sistema de coordenadas: mm, X comprimento, Y largura, Z altura (Z para cima), como em view3d.js.
 * Uso: const { solids } = BoxModel3D.solids(box); const r = BoxModel3D.encode('step', solids, 'caixa');
 */
(function (root) {
  const G = (typeof module !== 'undefined' && module.exports) ? require('./geometry.js') : root.BoxGeom;

  const EPS = 1e-9;

  // ---------- projeto salvo -> caixa ----------
  // Mesmos padrões de defaults()/normalize() do app.js (só as chaves da caixa). Se o app ganhar um campo
  // novo da caixa, ele precisa entrar aqui também.
  const WALLS = ['front', 'back', 'left', 'right'];
  const FACE_KEYS = WALLS.concat(['lid', 'bottom'].reduce((a, p) => a.concat(WALLS.map(s => p + '_' + s)), []));
  const newHole = () => ({ x: 0, y: 30, length: 120, width: 35, mirror: 'none' });
  const defaultFaces = () => {
    const f = {};
    for (const k of FACE_KEYS) if (k !== 'lid' && k !== 'bottom') f[k] = { enabled: !k.startsWith('bottom_'), holes: [newHole()] };
    return f;
  };
  const boxDefaults = () => ({
    dimMode: 'outer', W: 500, D: 300, H: 200, t: 6, kerf: 0.1, kerfComp: true, fit: 0.1,
    toothVert: 20, toothBaseX: 20, toothBaseY: 20, toothLidX: 100, toothLidY: 100, chamfer: 0.5, chamferLid: 1,
    bottomMode: 'wallTabs', bottomSkirt: 0, windowFit: -0.1, stackable: false, stackHeight: 0, stackGap: 0.2,
    lidEnabled: true, lidPos: 'outer', lidTeeth: true, lidClearance: 0, lidRadius: 2, lidFitSame: false, lidFit: -0.1,
    faces: defaultFaces(),
  });

  function normalizeBox(src) {
    const c = Object.assign(boxDefaults(), src || {});
    if (src && src.lidEnabled === undefined && src.lidMode) {
      const m = src.lidMode;
      c.lidEnabled = m !== 'none';
      c.lidPos = (m === 'plateTabs' || m === 'inset') ? 'inner' : 'outer';
      c.lidTeeth = m === 'wallTabs' || m === 'plateTabs';
    }
    if (src && src.toothBaseX === undefined && src.toothBase > 0) c.toothBaseX = c.toothBaseY = src.toothBase;
    if (src && src.toothLidX === undefined && src.toothLid > 0) c.toothLidX = c.toothLidY = src.toothLid;
    delete c.lidMode;
    if (c.bottomMode !== 'plateTabs' && c.bottomMode !== 'plateWindows') c.bottomMode = 'wallTabs';
    const nonNeg = (v, d) => { v = +v; return v >= 0 && isFinite(v) ? v : d; };
    c.bottomSkirt = nonNeg(c.bottomSkirt, 0);
    c.stackHeight = nonNeg(c.stackHeight, 0);
    c.stackGap = nonNeg(c.stackGap, 0.2);
    c.stackable = !!c.stackable;
    c.windowFit = isFinite(+c.windowFit) ? +c.windowFit : -0.1;
    c.lidFit = isFinite(+c.lidFit) ? +c.lidFit : -0.1;
    c.lidFitSame = !!c.lidFitSame;
    c.lidRadius = isFinite(+c.lidRadius) ? +c.lidRadius : 2;
    // furos: formato antigo é descartado e volta ao padrão (igual ao app)
    const sf = src && src.faces;
    const oldFmt = !sf || ('lid' in sf) || ('bottom' in sf) ||
      Object.keys(sf).some(k => ((sf[k] && sf[k].holes) || []).some(h => 'u' in h || 'v' in h));
    const faces = defaultFaces();
    if (!oldFmt) {
      for (const k of Object.keys(faces)) {
        const fc = sf[k];
        if (!fc) continue;
        faces[k] = {
          enabled: !!fc.enabled,
          holes: Array.isArray(fc.holes) ? fc.holes.map(h => ({
            x: +h.x || 0, y: +h.y || 0, length: +h.length || 0, width: +h.width || 0, mirror: h.mirror === 'x' ? 'x' : 'none',
          })) : [],
        };
      }
    }
    c.faces = faces;
    return c;
  }

  // Cores das peças (as mesmas da aba 3D). O projeto salvo guarda a cor em view[peça].color.
  const PIECE_COLORS = { front: '#e8cf9f', back: '#e8cf9f', left: '#dcbd86', right: '#dcbd86', bottom: '#c9a46a', lid: '#f2e2bf' };
  function viewColors(proj) {
    const out = {};
    for (const k of Object.keys(PIECE_COLORS)) {
      const c = proj && proj.view && proj.view[k] && proj.view[k].color;
      out[k] = /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : PIECE_COLORS[k];
    }
    return out;
  }
  const rgb01 = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

  // Caixas de um arquivo de projeto: a do painel e as da lista de corte.
  // Aceita também uma caixa solta (como a de uma linha da lista).
  function projectBoxes(proj) {
    const out = [{ name: 'painel', box: normalizeBox(proj), panel: true }];
    const list = Array.isArray(proj && proj.cutList) ? proj.cutList : [];
    list.forEach((e, i) => {
      if (!e || !e.box) return;
      out.push({ name: String(e.name || 'caixa' + (i + 1)), box: normalizeBox(e.box), index: i + 1, qty: e.qty });
    });
    return out;
  }

  // ---------- geometria 2D ----------
  const area2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  function polyArea(p) {
    let s = 0;
    for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += p[i][0] * q[1] - q[0] * p[i][1]; }
    return s / 2;
  }
  const ccw = p => (polyArea(p) < 0 ? p.slice().reverse() : p.slice());

  // tira pontos repetidos e pontos no meio de uma reta (não mudam a forma, só geram triângulos inúteis)
  function cleanLoop(p) {
    const q = p.map(v => [v[0], v[1]]);
    let changed = true;
    while (changed && q.length > 3) {
      changed = false;
      for (let i = 0; i < q.length && q.length > 3; i++) {
        const a = q[(i - 1 + q.length) % q.length], b = q[i], c = q[(i + 1) % q.length];
        const dx1 = b[0] - a[0], dy1 = b[1] - a[1], dx2 = c[0] - b[0], dy2 = c[1] - b[1];
        const l1 = Math.hypot(dx1, dy1), l2 = Math.hypot(dx2, dy2);
        if (l1 < 1e-7 || (Math.abs(dx1 * dy2 - dy1 * dx2) < 1e-9 * l1 * l2 && dx1 * dx2 + dy1 * dy2 > 0)) {
          q.splice(i, 1); changed = true; i--;
        }
      }
    }
    return q;
  }

  // os segmentos se tocam ou se cruzam?
  function segInter(a, b, c, d) {
    const o1 = area2(a, b, c), o2 = area2(a, b, d), o3 = area2(c, d, a), o4 = area2(c, d, b);
    if (((o1 > EPS && o2 < -EPS) || (o1 < -EPS && o2 > EPS)) && ((o3 > EPS && o4 < -EPS) || (o3 < -EPS && o4 > EPS))) return true;
    const on = (p, q, r) => Math.abs(area2(p, q, r)) <= EPS &&
      Math.min(p[0], q[0]) - EPS <= r[0] && r[0] <= Math.max(p[0], q[0]) + EPS &&
      Math.min(p[1], q[1]) - EPS <= r[1] && r[1] <= Math.max(p[1], q[1]) + EPS;
    return on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b);
  }

  function inPoly(pt, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }

  // O furo cabe na peça? Dentro do contorno, sem tocar nele nem nos outros furos.
  function holeFits(h, outer, holes) {
    if (!h.every(p => inPoly(p, outer))) return false;
    const crosses = other => {
      for (let i = 0; i < h.length; i++) {
        for (let j = 0; j < other.length; j++) {
          if (segInter(h[i], h[(i + 1) % h.length], other[j], other[(j + 1) % other.length])) return true;
        }
      }
      return false;
    };
    if (crosses(outer)) return false;
    for (const o of holes) if (crosses(o) || inPoly(h[0], o) || inPoly(o[0], h)) return false;
    return true;
  }

  // Triangulação por ear clipping, com furos ligados ao contorno por pontes.
  // loops[0] = contorno anti-horário; os demais = furos horários. Devolve triângulos [i, j, k] (anti-horários)
  // com índices na concatenação dos loops, ou null se algum furo não puder ser ligado.
  function triangulate2D(loops) {
    const pts = [], edges = [], offs = [];
    loops.forEach(l => {
      const s = pts.length; offs.push(s);
      l.forEach(p => pts.push(p));
      for (let j = 0; j < l.length; j++) edges.push([s + j, s + ((j + 1) % l.length)]);
    });
    const all = edges.slice();
    const insideDomain = pt => {
      let ins = false;
      for (const [i, j] of all) {
        const a = pts[i], b = pts[j];
        if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) ins = !ins;
      }
      return ins;
    };
    const ring = [];
    for (let i = 0; i < loops[0].length; i++) ring.push(i);

    // furos da direita para a esquerda
    const order = loops.slice(1).map((l, k) => ({ k: k + 1, mx: Math.max(...l.map(p => p[0])) })).sort((a, b) => b.mx - a.mx);
    for (const { k } of order) {
      const hs = offs[k], hn = loops[k].length;
      const count = new Map();
      for (const id of ring) count.set(id, (count.get(id) || 0) + 1);
      const cands = [];
      for (let a = 0; a < hn; a++) {
        for (const r of ring) {
          if (count.get(r) !== 1) continue;
          const dx = pts[hs + a][0] - pts[r][0], dy = pts[hs + a][1] - pts[r][1];
          cands.push([dx * dx + dy * dy, hs + a, r]);
        }
      }
      cands.sort((x, y) => x[0] - y[0]);
      let done = false;
      for (const [, hv, rv] of cands) {
        let ok = true;
        for (const [i, j] of all) {
          if (i === hv || j === hv || i === rv || j === rv) continue;
          if (segInter(pts[hv], pts[rv], pts[i], pts[j])) { ok = false; break; }
        }
        if (!ok) continue;
        const mid = [(pts[hv][0] + pts[rv][0]) / 2, (pts[hv][1] + pts[rv][1]) / 2];
        if (!insideDomain(mid)) continue;
        const seq = [];
        for (let q = 0; q < hn; q++) seq.push(hs + (((hv - hs) + q) % hn));
        ring.splice(ring.indexOf(rv) + 1, 0, ...seq, hv, rv);
        all.push([hv, rv]);
        done = true;
        break;
      }
      if (!done) return null;
    }

    const same = (p, q) => Math.abs(p[0] - q[0]) < 1e-12 && Math.abs(p[1] - q[1]) < 1e-12;
    const tris = [];
    let i = 0, fails = 0;
    while (ring.length > 3) {
      const mm = ring.length;
      i %= mm;
      const ia = ring[(i - 1 + mm) % mm], ib = ring[i], ic = ring[(i + 1) % mm];
      const a = pts[ia], b = pts[ib], c = pts[ic];
      let ear = area2(a, b, c) > EPS;
      if (ear) {
        for (const r of ring) {
          if (r === ia || r === ib || r === ic) continue;
          const p = pts[r];
          if (same(p, a) || same(p, b) || same(p, c)) continue;
          if (area2(a, b, p) >= -EPS && area2(b, c, p) >= -EPS && area2(c, a, p) >= -EPS) { ear = false; break; }
        }
      }
      if (ear) {
        tris.push([ia, ib, ic]);
        ring.splice(i, 1);
        fails = 0;
        continue;
      }
      i++; fails++;
      if (fails >= mm) {
        // geometria degenerada: corta a ponta mais aberta para terminar (o chamador confere a área)
        let best = 0, bestA = -Infinity;
        for (let q = 0; q < mm; q++) {
          const ar = area2(pts[ring[(q - 1 + mm) % mm]], pts[ring[q]], pts[ring[(q + 1) % mm]]);
          if (ar > bestA) { bestA = ar; best = q; }
        }
        tris.push([ring[(best - 1 + mm) % mm], ring[best], ring[(best + 1) % mm]]);
        ring.splice(best, 1);
        fails = 0;
      }
    }
    if (ring.length === 3) tris.push([ring[0], ring[1], ring[2]]);
    return tris;
  }

  // ---------- peças no espaço ----------
  // Igual a placement() de view3d.js: eixos locais (a, b), extrusão (k) e origem, no sistema da caixa.
  function placement(name, W, D, H, t, bz, lz) {
    switch (name) {
      case 'front':  return { a: [1, 0, 0], b: [0, 0, 1], k: [0, 1, 0], o: [0, 0, 0] };
      case 'back':   return { a: [1, 0, 0], b: [0, 0, 1], k: [0, 1, 0], o: [0, D - t, 0] };
      case 'left':   return { a: [0, 1, 0], b: [0, 0, 1], k: [1, 0, 0], o: [0, 0, 0] };
      case 'right':  return { a: [0, 1, 0], b: [0, 0, 1], k: [1, 0, 0], o: [W - t, 0, 0] };
      case 'bottom': return { a: [1, 0, 0], b: [0, 1, 0], k: [0, 0, 1], o: [0, 0, bz || 0] };
      case 'lid':    return { a: [1, 0, 0], b: [0, 1, 0], k: [0, 0, 1], o: [0, 0, lz != null ? lz : H - t] };
    }
    return null;
  }
  const OUT = { front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0], bottom: [0, 0, -1], lid: [0, 0, 1] };

  // furo oblongo (como holePoints de view3d.js), anti-horário
  function slotPoly(cx, cy, len, wid, angDeg) {
    const r = wid / 2, half = Math.max((len - wid) / 2, 0);
    const th = (angDeg * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th);
    const pts = [];
    const N = 20;
    const put = (x, y) => pts.push([cx + x * c - y * s, cy + x * s + y * c]);
    for (let i = 0; i <= N; i++) { const a = -Math.PI / 2 + (Math.PI * i) / N; put(half + r * Math.cos(a), r * Math.sin(a)); }
    for (let i = 0; i <= N; i++) { const a = Math.PI / 2 + (Math.PI * i) / N; put(-half + r * Math.cos(a), r * Math.sin(a)); }
    return pts;
  }

  /*
   * Sólido de cada peça: { key, name, verts: [[x,y,z]], tris: [[i,j,k]], faces: [{ loops: [[id]] }], volume }.
   * Os triângulos e os laços das faces apontam para fora. faces[].loops[0] é o contorno; os demais, furos.
   * Opções: explode = afastamento (mm) de cada peça para fora; colors = { peça: '#rrggbb' } (ver viewColors).
   * Cada sólido traz `color` ('#rrggbb'); STEP e 3MF a gravam, STL não tem onde guardar cor.
   * Devolve { solids, skipped, warnings }. Lança Error se a configuração for inválida (como G.build).
   */
  function solids(box, opts) {
    const away = +(opts && opts.explode) || 0;
    const res = G.build(box);
    const { W, D, H, t, bottomZ, lidZ } = res.dims;
    const kerfC = box.kerfComp ? (+box.kerf || 0) : 0;
    const skipped = [];
    const list = [];

    for (const p of res.panels) {
      const pl = placement(p.name, W, D, H, t, bottomZ, lidZ);
      if (!pl) continue;
      const outer = cleanLoop(ccw(p.nominal));
      const holes = [];
      p.holes.forEach((h, idx) => {
        // o contorno de corte de cada furo foi ajustado pelo kerf; o modelo usa a medida nominal
        const poly = cleanLoop(h.pts ? G.offsetPoly(ccw(h.pts), kerfC / 2) : slotPoly(h.cx, h.cy, h.len + kerfC, h.wid + kerfC, h.ang));
        if (poly.length < 3 || !holeFits(poly, outer, holes)) {
          skipped.push(`${p.label}: furo ${idx + 1} sai da peça, invade os dentes ou encosta em outro furo; omitido no modelo.`);
          return;
        }
        holes.push(poly);
      });
      const loops = [outer].concat(holes.map(h => h.slice().reverse())); // furos horários
      const flat = [].concat(...loops);
      const n = flat.length;
      const tri2 = triangulate2D(loops);
      if (!tri2) throw new Error(`${p.label}: não foi possível triangular a peça (furos mal posicionados).`);

      const out = OUT[p.name];
      const o = [0, 1, 2].map(i => pl.o[i] + out[i] * away);
      const at = (q, z) => [0, 1, 2].map(i => o[i] + pl.a[i] * q[0] + pl.b[i] * q[1] + pl.k[i] * z);
      const verts = flat.map(q => at(q, 0)).concat(flat.map(q => at(q, t)));
      // eixos locais (a, b, k) canhotos espelham a peça: inverte o sentido de tudo para continuar apontando para fora
      const cross = [pl.a[1] * pl.b[2] - pl.a[2] * pl.b[1], pl.a[2] * pl.b[0] - pl.a[0] * pl.b[2], pl.a[0] * pl.b[1] - pl.a[1] * pl.b[0]];
      const flip = cross[0] * pl.k[0] + cross[1] * pl.k[1] + cross[2] * pl.k[2] < 0;
      const fix = arr => (flip ? arr.slice().reverse() : arr);

      const tris = [], faces = [];
      for (const [i, j, k] of tri2) {
        tris.push(fix([n + i, n + j, n + k]));  // tampa de cima (+k)
        tris.push(fix([i, k, j]));               // tampa de baixo (-k)
      }
      faces.push({ loops: loops.map((l, li) => fix(l.map((_, q) => n + offsetOf(loops, li) + q))) });
      faces.push({ loops: loops.map((l, li) => fix(l.map((_, q) => offsetOf(loops, li) + q).reverse())) });
      loops.forEach((l, li) => {
        const s = offsetOf(loops, li), m = l.length;
        for (let q = 0; q < m; q++) {
          const i0 = s + q, i1 = s + ((q + 1) % m);
          const quad = [i0, i1, n + i1, n + i0];
          tris.push(fix([quad[0], quad[1], quad[2]]));
          tris.push(fix([quad[0], quad[2], quad[3]]));
          faces.push({ loops: [fix(quad)] });
        }
      });
      const color = (opts && opts.colors && opts.colors[p.name]) || PIECE_COLORS[p.name];
      list.push({ key: p.name, name: p.label, color, verts, tris, faces, volume: volume(verts, tris) });
    }
    return { solids: list, skipped, warnings: res.warnings.filter(w => w.level === 'warn').map(w => w.text) };
  }
  const offsetOf = (loops, li) => { let s = 0; for (let i = 0; i < li; i++) s += loops[i].length; return s; };

  function volume(verts, tris) {
    let v = 0;
    for (const [i, j, k] of tris) {
      const a = verts[i], b = verts[j], c = verts[k];
      v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    return v;
  }

  // ---------- STL (binário) ----------
  function toSTL(list) {
    const total = list.reduce((s, o) => s + o.tris.length, 0);
    const buf = new ArrayBuffer(84 + total * 50);
    const dv = new DataView(buf);
    const head = new TextEncoder().encode('Box Maker - modelo 3D (mm)');
    new Uint8Array(buf).set(head.subarray(0, 80), 0);
    dv.setUint32(80, total, true);
    let p = 84;
    for (const o of list) {
      for (const [i, j, k] of o.tris) {
        const a = o.verts[i], b = o.verts[j], c = o.verts[k];
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let nx = u[1] * w[2] - u[2] * w[1], ny = u[2] * w[0] - u[0] * w[2], nz = u[0] * w[1] - u[1] * w[0];
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        for (const x of [nx, ny, nz, ...a, ...b, ...c]) { dv.setFloat32(p, x, true); p += 4; }
        dv.setUint16(p, 0, true); p += 2;
      }
    }
    return new Uint8Array(buf);
  }

  // ---------- 3MF (zip sem compressão) ----------
  const crcTable = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(data) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zip(files) {
    const enc = new TextEncoder();
    const items = files.map(f => ({ name: enc.encode(f.name), data: f.data, crc: crc32(f.data) }));
    let size = 22;
    for (const it of items) size += 30 + it.name.length + it.data.length + 46 + it.name.length;
    const out = new Uint8Array(size), dv = new DataView(out.buffer);
    let p = 0;
    const offs = [];
    for (const it of items) {
      offs.push(p);
      dv.setUint32(p, 0x04034b50, true); dv.setUint16(p + 4, 20, true); dv.setUint16(p + 6, 0x0800, true);
      dv.setUint16(p + 8, 0, true); dv.setUint16(p + 10, 0, true); dv.setUint16(p + 12, 0x21, true);
      dv.setUint32(p + 14, it.crc, true); dv.setUint32(p + 18, it.data.length, true); dv.setUint32(p + 22, it.data.length, true);
      dv.setUint16(p + 26, it.name.length, true); dv.setUint16(p + 28, 0, true);
      p += 30; out.set(it.name, p); p += it.name.length; out.set(it.data, p); p += it.data.length;
    }
    const cdStart = p;
    items.forEach((it, i) => {
      dv.setUint32(p, 0x02014b50, true); dv.setUint16(p + 4, 20, true); dv.setUint16(p + 6, 20, true); dv.setUint16(p + 8, 0x0800, true);
      dv.setUint16(p + 10, 0, true); dv.setUint16(p + 12, 0, true); dv.setUint16(p + 14, 0x21, true);
      dv.setUint32(p + 16, it.crc, true); dv.setUint32(p + 20, it.data.length, true); dv.setUint32(p + 24, it.data.length, true);
      dv.setUint16(p + 28, it.name.length, true); dv.setUint16(p + 30, 0, true); dv.setUint16(p + 32, 0, true);
      dv.setUint16(p + 34, 0, true); dv.setUint16(p + 36, 0, true); dv.setUint32(p + 38, 0, true); dv.setUint32(p + 42, offs[i], true);
      p += 46; out.set(it.name, p); p += it.name.length;
    });
    dv.setUint32(p, 0x06054b50, true); dv.setUint16(p + 8, items.length, true); dv.setUint16(p + 10, items.length, true);
    dv.setUint32(p + 12, p - cdStart, true); dv.setUint32(p + 16, cdStart, true);
    return out;
  }
  const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const num6 = v => String(Math.round(v * 1e6) / 1e6);

  function to3MF(list, title) {
    const enc = new TextEncoder();
    const parts = [];
    const items = [];
    // uma cor por peça: materiais base (o id não pode repetir o dos objetos)
    const matId = list.length + 1;
    const mats = `<basematerials id="${matId}">` +
      list.map(o => `<base name="${xml(o.name)}" displaycolor="${(o.color || '#cccccc').toUpperCase()}FF"/>`).join('') + '</basematerials>';
    list.forEach((o, i) => {
      const id = i + 1;
      parts.push(`<object id="${id}" name="${xml(o.name)}" type="model" pid="${matId}" pindex="${i}"><mesh><vertices>`);
      parts.push(o.verts.map(v => `<vertex x="${num6(v[0])}" y="${num6(v[1])}" z="${num6(v[2])}"/>`).join(''));
      parts.push('</vertices><triangles>');
      parts.push(o.tris.map(t => `<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`).join(''));
      parts.push('</triangles></mesh></object>');
      items.push(`<item objectid="${id}"/>`);
    });
    const model = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<model unit="millimeter" xml:lang="pt-BR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">' +
      `<metadata name="Title">${xml(title || 'Caixa')}</metadata><metadata name="Application">Box Maker</metadata>` +
      `<resources>${mats}${parts.join('')}</resources><build>${items.join('')}</build></model>`;
    const types = '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>';
    const rels = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
    return zip([
      { name: '[Content_Types].xml', data: enc.encode(types) },
      { name: '_rels/.rels', data: enc.encode(rels) },
      { name: '3D/3dmodel.model', data: enc.encode(model) },
    ]);
  }

  // ---------- STEP (sólidos B-rep, faces planas) ----------
  const ascii = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 _.-]/g, '_');
  const fx = v => { const s = v.toFixed(6); return s === '-0.000000' ? '0.000000' : s; };
  const fd = v => { const s = v.toFixed(9); return s === '-0.000000000' ? '0.000000000' : s; };
  const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

  function toSTEP(list, title, fileName) {
    const L = [];
    let n = 0;
    const add = s => { L.push('#' + (++n) + '=' + s + ';'); return n; };
    const refs = ids => '(' + ids.map(i => '#' + i).join(',') + ')';
    const name = ascii(title || 'Caixa');

    const origin = add(`CARTESIAN_POINT('',(0.,0.,0.))`);
    const dz = add(`DIRECTION('',(0.,0.,1.))`), dx = add(`DIRECTION('',(1.,0.,0.))`);
    const world = add(`AXIS2_PLACEMENT_3D('',#${origin},#${dz},#${dx})`);
    const solidIds = [];

    for (const s of list) {
      const pt = s.verts.map(v => add(`CARTESIAN_POINT('',(${fx(v[0])},${fx(v[1])},${fx(v[2])}))`));
      const vx = pt.map(id => add(`VERTEX_POINT('',#${id})`));
      const edges = new Map();
      const edgeRef = (a, b) => {
        const f = edges.get(a + ',' + b);
        if (f) return { id: f, fwd: true };
        const r = edges.get(b + ',' + a);
        if (r) return { id: r, fwd: false };
        const va = s.verts[a], vb = s.verts[b];
        const d = [vb[0] - va[0], vb[1] - va[1], vb[2] - va[2]], len = Math.hypot(d[0], d[1], d[2]), u = unit(d);
        const dir = add(`DIRECTION('',(${fd(u[0])},${fd(u[1])},${fd(u[2])}))`);
        const vec = add(`VECTOR('',#${dir},${fx(len)})`);
        const line = add(`LINE('',#${pt[a]},#${vec})`);
        const ec = add(`EDGE_CURVE('',#${vx[a]},#${vx[b]},#${line},.T.)`);
        edges.set(a + ',' + b, ec);
        return { id: ec, fwd: true };
      };
      const faceIds = s.faces.map(f => {
        const outer = f.loops[0];
        // normal de Newell do contorno (aponta para fora, pois o laço é anti-horário visto de fora)
        let nx = 0, ny = 0, nz = 0;
        for (let i = 0; i < outer.length; i++) {
          const a = s.verts[outer[i]], b = s.verts[outer[(i + 1) % outer.length]];
          nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
        }
        const nv = unit([nx, ny, nz]);
        const p0 = s.verts[outer[0]], p1 = s.verts[outer[1]];
        let e = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
        const dot = e[0] * nv[0] + e[1] * nv[1] + e[2] * nv[2];
        e = unit([e[0] - nv[0] * dot, e[1] - nv[1] * dot, e[2] - nv[2] * dot]);
        const dn = add(`DIRECTION('',(${fd(nv[0])},${fd(nv[1])},${fd(nv[2])}))`);
        const dr = add(`DIRECTION('',(${fd(e[0])},${fd(e[1])},${fd(e[2])}))`);
        const ax = add(`AXIS2_PLACEMENT_3D('',#${pt[outer[0]]},#${dn},#${dr})`);
        const plane = add(`PLANE('',#${ax})`);
        const bounds = f.loops.map((loop, li) => {
          const oes = loop.map((a, q) => {
            const b = loop[(q + 1) % loop.length];
            const r = edgeRef(a, b);
            return add(`ORIENTED_EDGE('',*,*,#${r.id},${r.fwd ? '.T.' : '.F.'})`);
          });
          const el = add(`EDGE_LOOP('',${refs(oes)})`);
          return add(li === 0 ? `FACE_OUTER_BOUND('',#${el},.T.)` : `FACE_BOUND('',#${el},.T.)`);
        });
        return add(`ADVANCED_FACE('',${refs(bounds)},#${plane},.T.)`);
      });
      const shell = add(`CLOSED_SHELL('',${refs(faceIds)})`);
      solidIds.push(add(`MANIFOLD_SOLID_BREP('${ascii(s.name)}',#${shell})`));
    }

    const lenU = add(`( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.) )`);
    const angU = add(`( NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.) )`);
    const solU = add(`( NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT() )`);
    const unc = add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-05),#${lenU},'distance_accuracy_value','confusion accuracy')`);
    const ctx = add(`( GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc})) GLOBAL_UNIT_ASSIGNED_CONTEXT((#${lenU},#${angU},#${solU})) REPRESENTATION_CONTEXT('Context','3D') )`);
    const rep = add(`ADVANCED_BREP_SHAPE_REPRESENTATION('',${refs(solidIds.concat([world]))},#${ctx})`);
    // cor de cada sólido (estilo de superfície, como os CADs gravam)
    const styled = list.map((s, i) => {
      const [r, g, b] = rgb01(s.color || '#cccccc');
      const col = add(`COLOUR_RGB('',${fd(r)},${fd(g)},${fd(b)})`);
      const fasc = add(`FILL_AREA_STYLE_COLOUR('',#${col})`);
      const fas = add(`FILL_AREA_STYLE('',(#${fasc}))`);
      const ssfa = add(`SURFACE_STYLE_FILL_AREA(#${fas})`);
      const sss = add(`SURFACE_SIDE_STYLE('',(#${ssfa}))`);
      const ssu = add(`SURFACE_STYLE_USAGE(.BOTH.,#${sss})`);
      const psa = add(`PRESENTATION_STYLE_ASSIGNMENT((#${ssu}))`);
      return add(`STYLED_ITEM('color',(#${psa}),#${solidIds[i]})`);
    });
    if (styled.length) add(`MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',${refs(styled)},#${ctx})`);
    const appCtx = add(`APPLICATION_CONTEXT('core data for automotive mechanical design processes')`);
    add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#${appCtx})`);
    const pdc = add(`PRODUCT_DEFINITION_CONTEXT('part definition',#${appCtx},'design')`);
    const pc = add(`PRODUCT_CONTEXT('',#${appCtx},'mechanical')`);
    const prod = add(`PRODUCT('${name}','${name}','',(#${pc}))`);
    add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part','',(#${prod}))`);
    const pdf = add(`PRODUCT_DEFINITION_FORMATION('','',#${prod})`);
    const pd = add(`PRODUCT_DEFINITION('design','',#${pdf},#${pdc})`);
    const pds = add(`PRODUCT_DEFINITION_SHAPE('','',#${pd})`);
    add(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${rep})`);

    return 'ISO-10303-21;\nHEADER;\n' +
      `FILE_DESCRIPTION(('${name}'),'2;1');\n` +
      `FILE_NAME('${ascii(fileName || name)}.step','${new Date().toISOString().slice(0, 19)}',('Box Maker'),(''),'Box Maker','Box Maker','');\n` +
      `FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));\nENDSEC;\nDATA;\n` +
      L.join('\n') + '\nENDSEC;\nEND-ISO-10303-21;\n';
  }

  // ---------- saída ----------
  const FORMATS = {
    step: { ext: 'step', mime: 'model/step' },
    stl: { ext: 'stl', mime: 'model/stl' },
    '3mf': { ext: '3mf', mime: 'model/3mf' },
  };
  // format: 'step' | 'stl' | '3mf'. Devolve { ext, mime, data: Uint8Array }.
  function encode(format, list, title) {
    const f = FORMATS[format];
    if (!f) throw new Error('Formato desconhecido: ' + format + ' (use step, stl ou 3mf).');
    let data;
    if (format === 'stl') data = toSTL(list);
    else if (format === '3mf') data = to3MF(list, title);
    else data = new TextEncoder().encode(toSTEP(list, title));
    return { ext: f.ext, mime: f.mime, data };
  }

  const api = { normalizeBox, projectBoxes, viewColors, solids, encode, toSTL, to3MF, toSTEP, triangulate2D, FORMATS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BoxModel3D = api;
})(typeof window !== 'undefined' ? window : globalThis);
