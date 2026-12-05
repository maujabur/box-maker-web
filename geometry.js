/*
 * Geometria da caixa com encaixes de dentes (finger joints).
 * Sem dependências. Funciona no navegador (window.BoxGeom) e no Node (module.exports).
 *
 * Sistema de coordenadas: mm, Y para cima (igual ao DXF). O SVG é gerado com
 * uma transformação que inverte o eixo Y.
 *
 * Caixa (dimensões externas): X = comprimento (W), Y = largura (D), Z = altura (H).
 *   - Paredes frente/trás (Y=0 e Y=D): largura total W, "fêmeas" nas arestas verticais.
 *   - Paredes esquerda/direita (X=0 e X=W): largura D-2t, com dentes nas arestas verticais.
 *   - Fundo e tampa: placas W x D (ou menores, conforme o tipo de encaixe).
 */
(function (root) {
  'use strict';

  const EPS = 1e-7;

  // ---------- utilidades ----------

  // Número ímpar (>= 3) de divisões iguais de L, próximo de L / tooth.
  // Dentes ficam nas divisões ímpares (1, 3, ...); as duas pontas são trechos lisos
  // (cantos), o que mantém o padrão simétrico e evita geometria impossível nos cantos.
  function oddCount(L, tooth) {
    if (!(tooth > 0) || !(L > 0)) return 3;
    const raw = L / tooth;
    let lo = Math.floor(raw);
    if (lo % 2 === 0) lo -= 1;
    if (lo < 3) lo = 3;
    const hi = lo + 2;
    return Math.abs(raw - lo) <= Math.abs(hi - raw) ? lo : hi;
  }

  /*
   * Divisões de uma aresta de comprimento TOTAL L (da quina à quina, incluindo a espessura
   * das peças vizinhas) com dente de largura m.
   * n ímpar (>= 3): canto liso, (n-1)/2 dentes separados por intervalos, canto liso.
   * Dentes e intervalos do miolo medem exatamente m; os dois cantos absorvem a sobra:
   *   c = (L - (n-2) * m) / 2
   * n é o ímpar mais próximo de L/m, reduzido se o canto ficar menor que minCorner.
   * minCorner = zona da peça vizinha (t, ou t + recuo na tampa) + ponte de material (t).
   * Se nem com n = 3 couber, usa m = L/3 (adj = true).
   */
  function toothLayout(L, m, minCorner) {
    const minC = minCorner > 0 ? minCorner : 0;
    let n = oddCount(L, m);
    let c = (L - (n - 2) * m) / 2;
    while (c < minC && n > 3) { n -= 2; c = (L - (n - 2) * m) / 2; }
    if (c < minC || !(m > 0)) { return { n: 3, m: L / 3, c: L / 3, adj: true }; }
    return { n, m, c, adj: false };
  }

  function signedArea(p) {
    let a = 0;
    for (let i = 0; i < p.length; i++) {
      const q = p[(i + 1) % p.length];
      a += p[i][0] * q[1] - q[0] * p[i][1];
    }
    return a / 2;
  }

  function cleanPoly(pts) {
    const p = [];
    for (const q of pts) {
      const l = p[p.length - 1];
      if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) > EPS) p.push(q);
    }
    if (p.length > 1 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < EPS) p.pop();
    let changed = true;
    while (changed && p.length > 3) {
      changed = false;
      for (let i = 0; i < p.length; i++) {
        const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
        const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if (Math.abs(cr) < 1e-9) { p.splice(i, 1); changed = true; break; }
      }
    }
    if (signedArea(p) < 0) p.reverse();
    return p;
  }

  // Offset de polígono anti-horário por d (positivo = para fora), cantos em mitra.
  function offsetPoly(poly, d) {
    if (!d) return poly.map(p => [p[0], p[1]]);
    const n = poly.length;
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = poly[(i + n - 1) % n], b = poly[i], c = poly[(i + 1) % n];
      let e1x = b[0] - a[0], e1y = b[1] - a[1];
      let e2x = c[0] - b[0], e2y = c[1] - b[1];
      const l1 = Math.hypot(e1x, e1y), l2 = Math.hypot(e2x, e2y);
      e1x /= l1; e1y /= l1; e2x /= l2; e2y /= l2;
      const n1x = e1y, n1y = -e1x, n2x = e2y, n2y = -e2x;
      const den = 1 + n1x * n2x + n1y * n2y;
      if (den < 1e-6) { out.push([b[0] + d * n2x, b[1] + d * n2y]); continue; }
      out.push([b[0] + d * (n1x + n2x) / den, b[1] + d * (n1y + n2y) / den]);
    }
    return out;
  }

  /*
   * Arredonda cantos de um polígono anti-horário com concordância de raio r (arco tangente às duas arestas).
   * corners: pontos [x, y] que identificam os vértices a arredondar (comparados por coordenada).
   * O raio é reduzido quando a aresta vizinha é curta demais para a tangência (o arco nunca passa do vértice
   * seguinte). O arco vira uma sequência de segmentos com flecha de no máximo 0,005 mm, de modo que SVG, DXF,
   * offset de kerf e visualização 3D tratam o contorno como qualquer outra polilinha.
   * Devolve { poly, radius }: radius = menor raio realmente aplicado (r se nenhum foi reduzido; r se não houve canto).
   */
  function roundCorners(poly, corners, r) {
    if (!(r > 0)) return { poly: poly.map(p => [p[0], p[1]]), radius: r };
    const n = poly.length;
    const isCorner = p => corners.some(c => Math.abs(c[0] - p[0]) < 1e-6 && Math.abs(c[1] - p[1]) < 1e-6);
    const out = [];
    let used = r;
    for (let i = 0; i < n; i++) {
      const V = poly[i];
      if (!isCorner(V)) { out.push([V[0], V[1]]); continue; }
      const A = poly[(i + n - 1) % n], C = poly[(i + 1) % n];
      const l1 = Math.hypot(A[0] - V[0], A[1] - V[1]), l2 = Math.hypot(C[0] - V[0], C[1] - V[1]);
      const u1 = [(A[0] - V[0]) / l1, (A[1] - V[1]) / l1], u2 = [(C[0] - V[0]) / l2, (C[1] - V[1]) / l2];
      const cosA = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1]));
      const ang = Math.acos(cosA); // ângulo interno do canto
      if (!(ang > 1e-3) || !(ang < Math.PI - 1e-3)) { out.push([V[0], V[1]]); continue; }
      const tn = Math.tan(ang / 2);
      const re = Math.min(r, Math.min(l1, l2) * tn);
      used = Math.min(used, re);
      const d = re / tn; // distância do vértice aos pontos de tangência
      const T1 = [V[0] + u1[0] * d, V[1] + u1[1] * d], T2 = [V[0] + u2[0] * d, V[1] + u2[1] * d];
      const bx = u1[0] + u2[0], by = u1[1] + u2[1], bl = Math.hypot(bx, by);
      const k = re / Math.sin(ang / 2) / bl;
      const cx = V[0] + bx * k, cy = V[1] + by * k;
      const a1 = Math.atan2(T1[1] - cy, T1[0] - cx);
      let sweep = Math.atan2(T2[1] - cy, T2[0] - cx) - a1;
      while (sweep > Math.PI) sweep -= 2 * Math.PI;
      while (sweep <= -Math.PI) sweep += 2 * Math.PI;
      const step = 2 * Math.acos(Math.max(0, 1 - 0.005 / re)); // flecha máxima de 0,005 mm
      const segs = Math.max(4, Math.min(90, Math.ceil(Math.abs(sweep) / Math.max(step, 1e-3))));
      out.push(T1);
      for (let s = 1; s < segs; s++) {
        const a = a1 + (sweep * s) / segs;
        out.push([cx + re * Math.cos(a), cy + re * Math.sin(a)]);
      }
      out.push(T2);
    }
    return { poly: cleanPoly(out), radius: used };
  }

  // ---------- arestas com dentes ----------

  /*
   * edge: null (reta) ou { mode:'tab'|'slot', a, b, tooth, chamfer, fit }
   * a..b: intervalo (coordenada absoluta ao longo do eixo da aresta) onde há dentes.
   * Retorna pontos em ordem crescente do eixo, sem os cantos da base.
   * horizontal: o eixo é X e a base é y=base; senão o eixo é Y e a base é x=base.
   * ns: sinal da normal externa (+1 ou -1).
   * fit: diferença TOTAL de largura da junção (dente - rasgo), dividida meio a meio entre as duas peças:
   *   positivo (aperto) alarga o dente em fit/2 e estreita o rasgo em fit/2 (fit/4 por lado em cada um);
   *   negativo (folga) faz o contrário. As duas peças da junção devem receber o mesmo fit.
   */
  function edgePoints(edge, t, base, horizontal, ns) {
    const pts = [];
    if (!edge) return pts;
    const L = edge.b - edge.a;
    const fullA = edge.fullA != null ? edge.fullA : edge.a;
    const lay = toothLayout(edge.fullB != null ? edge.fullB - fullA : L, edge.tooth, edge.minC != null ? edge.minC : 2 * t);
    const n = lay.n, w = lay.m;
    const P = (axis, off) => (horizontal ? [axis, base + ns * off] : [base + ns * off, axis]);
    for (let i = 1; i < n - 1; i += 2) {
      const a = fullA + lay.c + (i - 1) * w, b = a + w;
      if (edge.mode === 'tab') {
        const d = edge.depth != null ? edge.depth : t; // profundidade (pode ser menor que t = recuo)
        // fit no dente: positivo alarga (aperto), negativo estreita (folga); metade do fit total, fit/4 por lado
        const g = (edge.fit || 0) / 4;
        const eg = Math.max(-(w / 2 - 0.05), Math.min(g, w / 2 - 0.05));
        const ta = a - eg, tb = b + eg;
        const c = Math.max(0, Math.min(edge.chamfer || 0, d, (tb - ta) / 2 - 0.01));
        pts.push(P(ta, 0), P(ta, d - c), P(ta + c, d), P(tb - c, d), P(tb, d - c), P(tb, 0));
      } else {
        // fit no rasgo: positivo estreita (aperto), negativo alarga (folga); metade do fit total, fit/4 por lado
        const fitQ = (edge.fit || 0) / 4;
        const e = fitQ >= 0 ? Math.min(fitQ, w / 2 - 0.05) : Math.max(fitQ, -(w / 2 - 0.05));
        // chanfro nos cantos do material na boca do rasgo (ponta do dente "fêmea")
        const d = edge.depth != null ? edge.depth : t;
        const c = Math.max(0, Math.min(edge.chamfer || 0, d, w / 2 - Math.abs(e) - 0.01));
        pts.push(P(a + e - c, 0), P(a + e, -c), P(a + e, -d), P(b - e, -d), P(b - e, -c), P(b - e + c, 0));
      }
    }
    return pts;
  }

  function buildOutline(rect, edges, t) {
    const { x0, y0, x1, y1 } = rect;
    const e = edges || {};
    const pts = [[x0, y0]];
    pts.push(...edgePoints(e.bottom, t, y0, true, -1));
    pts.push([x1, y0]);
    pts.push(...edgePoints(e.right, t, x1, false, +1));
    pts.push([x1, y1]);
    pts.push(...edgePoints(e.top, t, y1, true, +1).reverse());
    pts.push([x0, y1]);
    pts.push(...edgePoints(e.left, t, x0, false, -1).reverse());
    return cleanPoly(pts);
  }

  // ---------- furos oblongos ----------

  // Vértices de um oblongo (stadium): A,B,C,D + raio. Arcos B->C e D->A (anti-horários).
  function slotGeom(s) {
    const r = s.wid / 2, h = (s.len - s.wid) / 2;
    const th = (s.ang * Math.PI) / 180, c = Math.cos(th), si = Math.sin(th);
    const T = (x, y) => [s.cx + x * c - y * si, s.cy + x * si + y * c];
    return { A: T(-h, -r), B: T(h, -r), C: T(h, r), D: T(-h, r), r, h };
  }

  // ---------- avisos e erros ----------
  // Erro de configuração: `keys` lista os campos (data-k) que o causam, para a interface destacá-los.
  function fail(msg, keys) { const e = new Error(msg); e.keys = keys || []; return e; }

  // ---------- montagem das peças ----------

  // Estado da tampa a partir das opções (ou do antigo lidMode).
  function lidState(cfg) {
    if (cfg.lidEnabled === undefined) return cfg.lidMode;
    if (!cfg.lidEnabled) return 'none';
    const outer = cfg.lidPos !== 'inner';
    if (cfg.lidTeeth !== false) return outer ? 'wallTabs' : 'plateTabs';
    return outer ? 'overlay' : 'inset';
  }

  // Modo do fundo: 'wallTabs' (por fora), 'plateTabs' (por dentro) ou 'plateWindows' (por dentro, apoiado).
  function bottomState(cfg) {
    return cfg.bottomMode === 'plateWindows' ? 'plateWindows' : cfg.bottomMode === 'plateTabs' ? 'plateTabs' : 'wallTabs';
  }
  // Empilhável (só com o fundo apoiado): dentes de altura e no topo das paredes e entalhes de profundidade
  // e + folga na base da saia. e = 0 ou vazio: a espessura. Fora do fundo apoiado a opção é ignorada.
  function stackOf(cfg) {
    if (!cfg.stackable || bottomState(cfg) !== 'plateWindows') return { on: false, e: 0, gap: 0, notch: 0 };
    const e = +cfg.stackHeight > 0 ? +cfg.stackHeight : +cfg.t;
    const gap = +cfg.stackGap > 0 ? +cfg.stackGap : 0;
    return { on: true, e, gap, notch: e + gap };
  }
  // Saia (fundo apoiado): parede abaixo do fundo, ponte de material sob a janela. Vazio/0 = a espessura;
  // empilhável: a saia também abriga os entalhes, então o padrão é entalhe + ponte de uma espessura sob a janela.
  function skirtOf(cfg) {
    if (+cfg.bottomSkirt > 0) return +cfg.bottomSkirt;
    const st = stackOf(cfg), wf = isFinite(+cfg.windowFit) ? +cfg.windowFit : 0;
    return st.on ? st.notch + (+cfg.t) + Math.max(0, -wf / 2) : +cfg.t;
  }

  // Sentido do deslocamento horizontal (+ = direita), visto de fora, de pé diante do lado.
  const SIDE_SU = { front: 1, back: -1, left: -1, right: 1 };
  const SIDES = ['front', 'back', 'left', 'right'];
  const SIDE_NAME = { front: 'frente', back: 'trás', left: 'esquerdo', right: 'direito' };
  const FACE_NAME = { front: 'Frente', back: 'Trás', left: 'Esquerda', right: 'Direita', bottom: 'Fundo', lid: 'Tampa' };

  function build(cfgIn) {
    const cfg = cfgIn;
    const t = +cfg.t;
    const kerf = +cfg.kerf || 0;
    const fit = Math.max(0, +cfg.fit || 0);
    // ajuste da tampa: valor próprio (positivo = aperto, negativo = folga) da junção da tampa,
    // independente da interferência geral; com lidFitSame a tampa segue a interferência geral.
    const fitLid = cfg.lidFitSame ? fit : (+cfg.lidFit || 0);
    const comp = cfg.kerfComp ? kerf / 2 : 0;
    let W = +cfg.W, D = +cfg.D, H = +cfg.H;
    const lid = lidState(cfg);
    const botMode = bottomState(cfg);
    const windows = botMode === 'plateWindows';
    const bot = windows ? 'plateTabs' : botMode; // o fundo apoiado usa os dentes do "por dentro"; as paredes ganham janelas
    const skirt = windows ? skirtOf(cfg) : 0;
    const st = stackOf(cfg), stE = st.e;
    // ajuste da altura da janela (positivo = aperto, negativo = folga), independente do aperto lateral
    const winFit = windows ? (isFinite(+cfg.windowFit) ? +cfg.windowFit : 0) : 0;
    // Recuo da tampa: desloca para dentro o retângulo-guia (fundo dos recessos / base dos dentes)
    // da tampa. guia = medida - 2*(t + recuo). Recuo 0 = antiga tampa lisa por dentro.
    // O tamanho da tampa (ponta dos dentes) não muda. Não pode ser negativo (erro abaixo).
    const cl = +cfg.lidClearance || 0;
    const lg = t + cl;
    const hasLid = lid !== 'none';
    if (cfg.dimMode === 'inner') { W += 2 * t; D += 2 * t; H += t + skirt + stE + (hasLid ? t : 0); }
    if (!(t > 0)) throw fail('Espessura inválida.', ['t']);
    if (W < 4 * t || D < 4 * t || H < 4 * t) {
      throw fail('Dimensões muito pequenas para a espessura.', ['t'].concat(W < 4 * t ? ['W'] : [], D < 4 * t ? ['D'] : [], H < 4 * t ? ['H'] : []));
    }

    // largura alvo dos dentes por eixo (X = comprimento, Y = largura, Z = altura)
    const pick = (a, b) => (+a > 0 ? +a : +b);
    const tv = pick(cfg.toothVert, 20);
    const tbx = pick(cfg.toothBaseX, cfg.toothBase), tby = pick(cfg.toothBaseY, cfg.toothBase);
    const tlx = pick(cfg.toothLidX, cfg.toothLid), tly = pick(cfg.toothLidY, cfg.toothLid);
    // avisos: { level: 'info' | 'warn', text, keys: [campos], face?, hole? }
    //   info = o desenho foi adaptado automaticamente; warn = há um problema real no resultado.
    const warnings = [];
    const warn = (level, text, ref) => warnings.push(Object.assign({ level, text }, ref));
    const info = [];
    const zlo = bot === 'wallTabs' ? t : 0;
    if (st.on && hasLid && lid !== 'wallTabs') throw fail('Empilhável com tampa só funciona com a tampa por fora e com dentes (os dentes atravessam a tampa).', ['stackable', 'lidPos', 'lidTeeth']);
    if (cfg.stackable && windows && +cfg.stackGap < 0) throw fail('A folga do empilhamento não pode ser negativa.', ['stackGap']);
    const zhi = ((lid === 'wallTabs' || lid === 'overlay') ? H - t : H) - stE;
    if (hasLid && cl < 0) throw fail('Recuo da tampa não pode ser negativo.', ['lidClearance']);
    // raio dos cantos da tampa (0 ou ausente = cantos vivos; o padrão de 2 mm é do app, ver app.js)
    const rLid = +cfg.lidRadius || 0;
    if (hasLid && rLid < 0) throw fail('Raio dos cantos da tampa não pode ser negativo.', ['lidRadius']);
    if (lid !== 'none' && lid !== 'overlay') {
      if (W - 2 * lg <= 0 || D - 2 * lg <= 0) throw fail('Recuo da tampa grande demais: o retângulo-guia da tampa não tem tamanho.', ['lidClearance', 'W', 'D', 't']);
    }
    if (zhi - zlo < 2 * t) throw fail('Altura insuficiente para os dentes verticais.', ['H', 't', 'bottomMode', 'lidPos']);
    if (windows) {
      if (skirt < t - 1e-9) throw fail('A saia do fundo apoiado não pode ser menor que a espessura (ponte de material sob a janela).', ['bottomSkirt', 't']);
      if (st.on && skirt + winFit / 2 - st.notch < t - 1e-9) throw fail('Saia pequena para o empilhável: entre o entalhe da base e a janela deve sobrar pelo menos uma espessura de parede.', ['bottomSkirt', 'stackHeight', 'stackGap', 't']);
      if (zhi - (skirt + t) < 2 * t) throw fail('Altura insuficiente para o fundo apoiado: sobra menos de duas espessuras acima do fundo.', ['H', 't', 'bottomSkirt']);
    }

    const cMain = +cfg.chamfer || 0, cLid = +cfg.chamferLid || 0;

    // divisões (número ímpar, pontas lisas) e largura real, por eixo
    const minC = 2 * t;                       // canto mínimo geral: zona da peça vizinha + ponte
    const minCL = 2 * t + Math.max(cl, 0);    // arestas da tampa: o recuo aprofunda a zona
    const minCv = Math.max(minC, H - zhi + t); // arestas verticais: os dentes não podem chegar à zona dos dentes do topo
    const mkDiv = (L, tooth, mc, nome, keys) => {
      const d = toothLayout(L, tooth, mc);
      if (d.adj) warn('warn', `${nome}: dente de ${tooth} mm não cabe em ${L.toFixed(1)} mm com canto mínimo de ${mc.toFixed(1)} mm; usando ${d.m.toFixed(2)} mm.`, { keys });
      else if (d.n < oddCount(L, tooth)) warn('info', `${nome}: o canto mínimo de ${mc.toFixed(1)} mm reduziu as divisões de ${oddCount(L, tooth)} para ${d.n} (dente de ${tooth} mm em ${L.toFixed(1)} mm).`, { keys });
      return { n: d.n, L, w: d.m, c: d.c };
    };
    const divs = {
      vert: mkDiv(H, tv, minCv, 'Arestas verticais', ['toothVert', 'H', 't']),
      baseX: mkDiv(W, tbx, minC, 'Fundo X', ['toothBaseX', 'W', 't']), baseY: mkDiv(D, tby, minC, 'Fundo Y', ['toothBaseY', 'D', 't']),
      lidX: null, lidY: null,
    };
    const lidNm = hasLid ? 'Tampa' : 'Empilhar';
    if (lid === 'wallTabs' || lid === 'plateTabs' || st.on) { divs.lidX = mkDiv(W, tlx, minCL, lidNm + ' X', ['toothLidX', 'W', 't', 'lidClearance']); divs.lidY = mkDiv(D, tly, minCL, lidNm + ' Y', ['toothLidY', 'D', 't', 'lidClearance']); }
    const fmt = (nm, d) => `${nm}: ${d.n} divisões, ${(d.n - 1) / 2} dentes de ${d.w.toFixed(2)} mm, cantos de ${d.c.toFixed(2)} mm`;
    info.push(fmt('Arestas verticais (Z)', divs.vert));
    info.push(fmt('Fundo X', divs.baseX) + '; ' + fmt('Y', divs.baseY));
    if (windows) info.push(`Fundo apoiado: saia de ${skirt.toFixed(2)} mm sob o fundo; janelas de ${(t - winFit).toFixed(2)} mm de altura nas paredes.`);
    if (st.on) info.push(`Empilhável: dentes de ${stE.toFixed(2)} mm acima das paredes${hasLid ? ' e da tampa' : ''}, entalhes de ${st.notch.toFixed(2)} mm na base; passo de empilhamento ${(H - stE).toFixed(2)} mm.`);
    if (divs.lidX) info.push(fmt(lidNm + ' X', divs.lidX) + '; ' + fmt('Y', divs.lidY));
    // chanfro maior que o possível: o desenho usa o limite (profundidade do encaixe e metade do dente,
    // descontada a folga/aperto), o valor digitado não muda; aqui só avisamos.
    const chkChamfer = (nome, c, d, w, e, keys) => {
      const lim = Math.max(0, Math.min(d, w / 2 - Math.abs(e) - 0.01));
      if (c > lim + 1e-9) warn('info', `${nome}: chanfro de ${c} mm não cabe; desenhado com ${lim.toFixed(2)} mm (dente de ${w.toFixed(2)} mm, profundidade ${d.toFixed(2)} mm).`, { keys });
    };
    chkChamfer('Chanfro geral (arestas verticais)', cMain, t, divs.vert.w, fit / 4, ['chamfer', 'toothVert', 'fit']);
    chkChamfer('Chanfro geral (fundo X)', cMain, t, divs.baseX.w, fit / 4, ['chamfer', 'toothBaseX', 'fit']);
    chkChamfer('Chanfro geral (fundo Y)', cMain, t, divs.baseY.w, fit / 4, ['chamfer', 'toothBaseY', 'fit']);
    if (divs.lidX) {
      const dLid = hasLid ? Math.min(t, lg) : stE;
      chkChamfer(`Chanfro ${hasLid ? 'da tampa' : 'do encaixe de empilhar'} X`, cLid, dLid, divs.lidX.w, fitLid / 4, ['chamferLid', 'toothLidX', 'lidFit']);
      chkChamfer(`Chanfro ${hasLid ? 'da tampa' : 'do encaixe de empilhar'} Y`, cLid, dLid, divs.lidY.w, fitLid / 4, ['chamferLid', 'toothLidY', 'lidFit']);
    }
    // aresta horizontal de uma parede (junção com fundo ou tampa)
    const wallEdge = (state, len, tooth, chamfer, mc, fitHere, depth) => {
      const full = { fullA: 0, fullB: len, minC: mc };
      if (depth != null) full.depth = depth;
      if (state === 'wallTabs') return Object.assign({ mode: 'tab', a: t, b: len - t, tooth, chamfer, fit: fitHere }, full);
      if (state === 'plateTabs') return Object.assign({ mode: 'slot', a: t, b: len - t, tooth, chamfer, fit: fitHere }, full);
      return null;
    };
    const plate = (state, tx, ty, chamfer, clearance, mc, fitHere) => {
      const g = t + clearance; // guia
      if (state === 'wallTabs') {
        const s = (a, b, tooth) => ({ mode: 'slot', a, b, tooth, chamfer, fit: fitHere, depth: g, fullA: 0, fullB: b + t, minC: mc });
        return { rect: { x0: 0, y0: 0, x1: W, y1: D }, edges: { bottom: s(t, W - t, tx), top: s(t, W - t, tx), left: s(t, D - t, ty), right: s(t, D - t, ty) } };
      }
      if (state === 'plateTabs') {
        const s = (a, b, tooth) => ({ mode: 'tab', a, b, tooth, chamfer, fit: fitHere, depth: g, fullA: 0, fullB: b + t, minC: mc });
        return { rect: { x0: g, y0: g, x1: W - g, y1: D - g }, edges: { bottom: s(t, W - t, tx), top: s(t, W - t, tx), left: s(t, D - t, ty), right: s(t, D - t, ty) } };
      }
      if (state === 'inset') {
        return { rect: { x0: g, y0: g, x1: W - g, y1: D - g }, edges: {} };
      }
      return { rect: { x0: 0, y0: 0, x1: W, y1: D }, edges: {} };
    };

    // base da parede: fundo apoiado = reta (o encaixe é por janelas) ou, empilhável, com entalhes para os dentes da caixa de baixo
    const botEdge = (len, tooth, toothS) => (windows
      ? (st.on ? wallEdge('plateTabs', len, toothS, cLid, minCL, fitLid, st.notch) : null)
      : wallEdge(bot, len, tooth, cMain, minC, fit));
    // topo da parede: dentes da tampa (mais longos se empilhável) ou, sem tampa, só os dentes de empilhar
    const topEdge = (len, tooth) => (hasLid
      ? wallEdge(lid, len, tooth, cLid, minCL, fitLid, st.on ? t + stE : undefined)
      : (st.on ? wallEdge('wallTabs', len, tooth, cLid, minCL, fitLid, stE) : null));
    // Janelas do fundo apoiado (coordenadas locais da parede, x ao longo da peça e y = altura): uma por dente do
    // fundo, nas mesmas posições. Largura = dente − fit/2 (aperto lateral); altura = t − windowFit, centrada na
    // espessura do fundo (que fica em z = saia).
    const winRects = (div) => {
      const out = [];
      const fq = fit / 4;
      const e = Math.min(fq, div.w / 2 - 0.05);
      const z0 = skirt + winFit / 2, z1 = skirt + t - winFit / 2;
      for (let i = 1; i < div.n - 1; i += 2) {
        const a = div.c + (i - 1) * div.w, b = a + div.w;
        out.push([[a + e, z0], [b - e, z0], [b - e, z1], [a + e, z1]]);
      }
      return out;
    };
    const specs = [];
    const yWall = (name) => ({
      name, w: W, h: H,
      rect: { x0: 0, y0: zlo, x1: W, y1: zhi },
      edges: {
        bottom: botEdge(W, tbx, tlx),
        top: topEdge(W, tlx),
        left: { mode: 'slot', a: zlo, b: zhi, tooth: tv, chamfer: cMain, fit, fullA: 0, fullB: H, minC: minCv },
        right: { mode: 'slot', a: zlo, b: zhi, tooth: tv, chamfer: cMain, fit, fullA: 0, fullB: H, minC: minCv },
      },
    });
    const xWall = (name) => ({
      name, w: D, h: H,
      rect: { x0: t, y0: zlo, x1: D - t, y1: zhi },
      edges: {
        bottom: botEdge(D, tby, tly),
        top: topEdge(D, tly),
        left: { mode: 'tab', a: zlo, b: zhi, tooth: tv, chamfer: cMain, fit, fullA: 0, fullB: H, minC: minCv },
        right: { mode: 'tab', a: zlo, b: zhi, tooth: tv, chamfer: cMain, fit, fullA: 0, fullB: H, minC: minCv },
      },
    });
    const withWin = (sp, div) => { if (windows) sp.windows = winRects(div); return sp; };
    specs.push(withWin(yWall('front'), divs.baseX), withWin(yWall('back'), divs.baseX), withWin(xWall('left'), divs.baseY), withWin(xWall('right'), divs.baseY));
    const pb = plate(bot, tbx, tby, cMain, 0, minC, fit);
    specs.push({ name: 'bottom', w: W, h: D, rect: pb.rect, edges: pb.edges });
    if (hasLid) {
      const pl = plate(lid, tlx, tly, cLid, cl, minCL, fitLid);
      specs.push({ name: 'lid', w: W, h: D, rect: pl.rect, edges: pl.edges });
    }

    let lidInfo = '';
    const guide = `${(W - 2 * lg).toFixed(2)} × ${(D - 2 * lg).toFixed(2)} mm`;
    if (lid === 'inset') {
      lidInfo = `Tampa por dentro, lisa: tamanho real ${guide} (recuo ${cl} mm por lado).`;
    } else if (lid === 'plateTabs') {
      lidInfo = `Tampa por dentro, com dentes: ${W} × ${D} mm na ponta dos dentes; retângulo-guia (base dos dentes) ${guide}.`;
    } else if (lid === 'wallTabs') {
      lidInfo = `Tampa por fora, com dentes: ${W} × ${D} mm; retângulo-guia (fundo dos rasgos) ${guide}.`;
    }

    // sugestão de ajuste por furo ('face:índice' -> { length, width, y }): reduz comprimento e largura na
    // mesma proporção, mantendo o centro, até o furo caber na área útil (fora da faixa de encaixe).
    const holeFixes = {};
    const panels = specs.map(sp => {
      let nominal = buildOutline(sp.rect, sp.edges, t);
      if (sp.name === 'lid' && rLid > 0) {
        // cantos externos da tampa arredondados; o kerf entra depois, sobre o contorno já arredondado
        const { x0, y0, x1, y1 } = sp.rect;
        const rr = roundCorners(nominal, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], rLid);
        nominal = rr.poly;
        if (rr.radius < rLid - 1e-9) warn('info', `Cantos da tampa: raio de ${rLid} mm não cabe ao lado dos dentes; desenhado com ${rr.radius.toFixed(2)} mm.`, { keys: ['lidRadius'] });
      }
      const poly = offsetPoly(nominal, comp);
      // janelas do fundo apoiado: o contorno de corte encolhe o kerf/2 por lado (como nos furos oblongos)
      const holes = (sp.windows || []).map(r => ({ pts: offsetPoly(r, -comp) }));
      const isWall = SIDES.indexOf(sp.name) >= 0;
      // Paredes: um conjunto de furos. Tampa/fundo: um conjunto por lado.
      const entries = isWall ? [{ key: sp.name, side: sp.name }] : SIDES.map(sd => ({ key: sp.name + '_' + sd, side: sd }));
      for (const en of entries) {
        const face = cfg.faces && cfg.faces[en.key];
        if (!face || !face.enabled) continue;
        const su = SIDE_SU[en.side];
        const tag = isWall ? FACE_NAME[sp.name] : `${FACE_NAME[sp.name]}, lado ${SIDE_NAME[en.side]}`;
        // faixa de encaixe junto à borda da peça (a referência dos furos é a borda da caixa).
        // Na tampa (exceto lisa por fora), a faixa é espessura + recuo.
        const zone = (sp.name === 'lid' && lid !== 'overlay') ? lg : t;
        // paredes com fundo apoiado: a faixa de baixo cobre a saia e a janela
        const zoneLo = (isWall && windows) ? skirt + t - winFit / 2 : zone;
        const zoneHi = isWall ? Math.max(zone, H - zhi) : zone; // empilhável: o corpo da parede termina abaixo dos dentes do topo
        let hi = -1;
        for (const h of face.holes || []) {
          hi++;
          const wid = +h.width || 0;
          const len = Math.max(+h.length || 0, wid);
          if (!(wid > 0)) continue;
          const x = +h.x || 0, y = +h.y || 0;
          const xs = (h.mirror === 'x' && Math.abs(x) > 1e-6) ? [x, -x] : [x];
          let fixK = 1, fixable = true;
          for (const xx of xs) {
            // x: deslocamento horizontal a partir do centro do lado; y: distância da borda do lado
            // até a borda mais próxima do furo (furo sempre paralelo ao lado).
            let cx, cy, ang = 0;
            if (isWall) { cx = sp.w / 2 + su * xx; cy = sp.h - y - wid / 2; }
            else if (en.side === 'front') { cx = sp.w / 2 + su * xx; cy = y + wid / 2; }
            else if (en.side === 'back') { cx = sp.w / 2 + su * xx; cy = sp.h - y - wid / 2; }
            else if (en.side === 'left') { cx = y + wid / 2; cy = sp.h / 2 + su * xx; ang = 90; }
            else { cx = sp.w - y - wid / 2; cy = sp.h / 2 + su * xx; ang = 90; }
            const th = (ang * Math.PI) / 180;
            const hx = ((len - wid) / 2) * Math.abs(Math.cos(th)) + wid / 2;
            const hy = ((len - wid) / 2) * Math.abs(Math.sin(th)) + wid / 2;
            const pos = `horizontal ${xx.toFixed(0)}, vertical ${y.toFixed(0)}`;
            if (cx - hx < -EPS || cx + hx > sp.w + EPS || cy - hy < -EPS || cy + hy > sp.h + EPS) {
              warn('warn', `${tag}: furo (${pos}) é maior que a peça ou sai dela; o desenho não foi corrigido.`, { face: en.key, hole: hi });
            } else if (cx - hx < zone - EPS || cx + hx > sp.w - zone + EPS || cy - hy < zoneLo - EPS || cy + hy > sp.h - zoneHi + EPS) {
              warn('warn', `${tag}: furo (${pos}) invade a faixa de encaixe (${zone} mm da borda${zoneLo !== zone ? `, ${+zoneLo.toFixed(2)} mm embaixo, por causa da saia e da janela` : ""}).`, { face: en.key, hole: hi });
            }
            // escala que faz caber na área útil com o mesmo centro (só possível se o centro estiver nela)
            const ax = Math.min(cx - zone, sp.w - zone - cx), ay = Math.min(cy - zoneLo, sp.h - zoneHi - cy);
            if (ax <= 0 || ay <= 0) fixable = false;
            else fixK = Math.min(fixK, ax / hx, ay / hy);
            const L2 = Math.max(len - (cfg.kerfComp ? kerf : 0), 0.1);
            const W2 = Math.max(wid - (cfg.kerfComp ? kerf : 0), 0.1);
            holes.push({ cx, cy, len: L2, wid: Math.min(W2, L2), ang });
          }
          if (!fixable || fixK < 1 - 1e-9) {
            const fkey = en.key + ':' + hi;
            if (!fixable) holeFixes[fkey] = null; // o centro está na faixa de encaixe ou fora: só movendo o furo
            else {
              const fl = v => Math.floor(v * 10 + 1e-6) / 10; // arredonda para baixo, 0,1 mm
              const w2 = Math.max(0.1, fl(wid * fixK)), l2 = Math.max(w2, fl(len * fixK));
              // y é medido até a borda do furo: com o centro fixo, cresce metade do que a largura encolheu
              holeFixes[fkey] = { length: l2, width: w2, y: Math.round((y + (wid - w2) / 2) * 1000) / 1000 };
            }
          }
        }
      }
      return { name: sp.name, label: FACE_NAME[sp.name], w: sp.w, h: sp.h, nominal, poly, holes };
    });

    return { panels, warnings, info, lidInfo, divs, holeFixes, dims: { W, D, H, t, bottomZ: skirt, lidZ: H - t - stE, stackE: stE } };
  }

  // ---------- layout na chapa ----------

  function bbox(poly) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of poly) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    return { x0, y0, x1, y1 };
  }

  const rot90 = p => [-p[1], p[0]];

  // Furos de uma peça: oblongo { cx, cy, len, wid, ang } ou polígono { pts: [[x, y], ...] } (janelas do fundo apoiado).
  const rotHole = h => {
    if (h.pts) return { pts: h.pts.map(rot90) };
    const c = rot90([h.cx, h.cy]);
    return Object.assign({}, h, { cx: c[0], cy: c[1], ang: h.ang + 90 });
  };
  const moveHole = (h, dx, dy) => (h.pts
    ? { pts: h.pts.map(q => [q[0] + dx, q[1] + dy]) }
    : Object.assign({}, h, { cx: h.cx + dx, cy: h.cy + dy }));

  /*
   * Plano de corte. A otimização fica nos módulos packing/*.js (motor, estratégias, busca); aqui só se
   * prepara o problema (peças com as cópias, chapa, veio) e se monta o plano final (contornos posicionados).
   *
   * Entrada: `res` (resultado de build(), com cfg.qty cópias e cfg.pieceGrain) ou { jobs: [...] }, uma lista
   *   de caixas: { res, qty, name, pieceGrain }. Todas as caixas de uma chamada vão para as mesmas chapas
   *   (mesma espessura: separar por espessura é responsabilidade de quem chama).
   * planSetup(entrada, cfg) -> { problem, liteProblem, opts, materialize(solução, info) }
   *   problem      itens com referência às peças (cálculo na própria página);
   *   liteProblem  só números (para enviar ao Web Worker);
   *   materialize  aceita solução completa ou leve ({ id, x, y... }), confere de novo a validade e monta o plano.
   * layoutSteps(res, cfg): gerador; cada etapa traz o andamento (pass, passes, strategy, evals...).
   * cfg.optMode: 'fast' | 'balanced' (padrão) | 'intensive'; cfg.optTime: limite do intensivo, s.
   */
  function planSetup(res, cfg) {
    const ctx = planContext(res, cfg);
    const BP = packing();
    const opts = { mode: BP.plan.MODES.includes(cfg.optMode) || cfg.optMode === 'legacy' ? cfg.optMode : 'balanced', timeLimit: +cfg.optTime || BP.plan.DEFAULT_TIME };
    if (cfg.optSeed != null) opts.seed = cfg.optSeed;
    if (cfg.optEvals) opts.maxEvals = cfg.optEvals;
    const liteProblem = Object.assign({}, ctx.problem, { items: BP.plan.liteItems(ctx.problem.items) });
    const materialize = (solution, info) => {
      let sol = solution || null;
      if (sol && sol.sheets.some(sh => sh.rects.some(q => q.item == null))) sol = BP.plan.fromLite(sol, ctx.problem.items);
      if (!sol) throw new Error('Nenhuma solução válida no plano de corte.');
      const errs = BP.engine.validate(sol, ctx.problem);
      if (errs.length) throw new Error('Plano de corte inválido: ' + errs[0]);
      const metrics = BP.ranking.evaluate(sol, ctx.problem);
      return ctx.materialize({ solution: sol, metrics, strategy: (info && info.strategy) || sol.name || '' }, info);
    };
    return { problem: ctx.problem, liteProblem, opts, materialize };
  }

  function* layoutSteps(res, cfg) {
    const setup = planSetup(res, cfg);
    const out = yield* packing().plan.steps(setup.problem, setup.opts);
    if (!out.best) throw new Error('Nenhuma solução válida no plano de corte' + (out.rejected.length ? ': ' + out.rejected[0].errors[0] : '.'));
    return setup.materialize(out.best.solution, { strategy: out.best.strategy, candidates: out.report.length, mode: out.mode, stopped: out.stopped });
  }

  // módulos do motor (packing/*.js): globais no navegador, require no Node
  function packing() {
    let ns = root.BoxPack;
    if (!(ns && ns.plan) && typeof require === 'function') {
      for (const m of ['rects', 'ranking', 'engine', 'strategies', 'refine', 'legacy', 'exact', 'search', 'plan']) require('./packing/' + m + '.js');
      ns = root.BoxPack;
    }
    if (!(ns && ns.plan)) throw new Error('Motor de empacotamento (packing/*.js) não carregado.');
    return ns;
  }

  // Assinatura da geometria de uma peça (contorno e furos, arredondados a 0,01 mm): peças com a mesma
  // assinatura e a mesma restrição de orientação são intercambiáveis.
  function shapeSig(p) {
    const f = v => Math.round(v * 100);
    return p.poly.map(q => f(q[0]) + ',' + f(q[1])).join(';') + '|' +
      (p.holes || []).map(h => (h.pts ? 'p' + h.pts.map(q => f(q[0]) + ',' + f(q[1])).join(' ') : [h.cx, h.cy, h.len, h.wid, h.ang].map(f).join(','))).join(';');
  }

  // lista de caixas da entrada (ver planSetup)
  // excl: { nomeDaPeça: n } = unidades de cada peça que não entram no plano (já produzidas ou adiadas)
  function exclOf(j) {
    const o = {};
    if (j && j.excl) for (const k of Object.keys(j.excl)) { const n = Math.round(+j.excl[k]); if (n > 0) o[k] = n; }
    return o;
  }
  // quantidade a cortar de uma peça: a da caixa menos as excluídas (mínimo 0)
  const pieceQty = (qty, excl, name) => Math.max(0, qty - ((excl && excl[name]) || 0));
  function jobsOf(input, cfg) {
    if (input && Array.isArray(input.jobs)) {
      return input.jobs.map(j => ({ id: j.id == null ? null : j.id, res: j.res, qty: Math.min(999, Math.max(0, Math.round(+j.qty || 0))), name: j.name || '', pieceGrain: j.pieceGrain || {}, excl: exclOf(j) }))
        .filter(j => j.qty > 0);
    }
    return [{ res: input, qty: Math.min(999, Math.max(1, Math.round(+cfg.qty || 1))), name: '', pieceGrain: cfg.pieceGrain || {}, excl: {} }];
  }
  const slug = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'caixa';

  // dados comuns aos métodos: peças (com as cópias), chapa, veio, montagem dos itens finais
  function planContext(input, cfg) {
    const SW = Math.max(50, +cfg.sheetW || 1000), SH = Math.max(50, +cfg.sheetH || 800);
    const gap = Math.max(0, +cfg.gap || 0), margin = Math.max(0, +cfg.margin || 0);
    const grain = cfg.grain === 'h' || cfg.grain === 'v' ? cfg.grain : 'none';
    const jobs = jobsOf(input, cfg);
    const qty = jobs.reduce((a, j) => a + j.qty, 0);
    const named = jobs.length > 1; // várias caixas diferentes: o rótulo leva o nome da caixa
    const aw = SW - 2 * margin + gap, ah = SH - 2 * margin + gap;
    const everyPiece = [];
    const sigs = new Map(); // assinatura calculada uma vez por painel (as cópias dividem o resultado)
    jobs.forEach((job, ji) => {
      // veio: o eixo de veio da peça (u = x local, v = y local) deve ficar paralelo ao veio da chapa
      const pg = job.pieceGrain;
      const grainOf = p => (pg[p.name] === 'u' || pg[p.name] === 'v' ? pg[p.name] : 'none');
      for (let c = 1; c <= job.qty; c++) {
        const copy = job.qty > 1 ? c : 0;
        for (const p of job.res.panels) {
          if (c > pieceQty(job.qty, job.excl, p.name)) continue; // cópia excluída do plano
          const b = bbox(p.poly);
          const g = grainOf(p);
          let fixed = -1;
          if (grain !== 'none' && g !== 'none') fixed = grain === 'h' ? (g === 'u' ? 0 : 1) : (g === 'u' ? 1 : 0);
          if (!sigs.has(p)) sigs.set(p, shapeSig(p));
          const label = named ? `${job.name}${copy ? ' #' + copy : ''} · ${p.label}` : p.label + (copy ? ' ' + copy : '');
          const name = (named ? slug(job.name) + '_' : '') + p.name + (copy ? '_' + copy : '');
          // pc é também o item do motor: { id, w, h, fixed, shape } + dados para montar a peça final
          everyPiece.push({ id: everyPiece.length, p, job: ji, box: copy, label, name, w: b.x1 - b.x0, h: b.y1 - b.y0, g, fixed, shape: sigs.get(p) + '#' + fixed });
        }
      }
    });
    // peça que não cabe numa chapa vazia (em nenhuma orientação permitida)
    const fitsEmpty = pc => (pc.fixed === -1 ? [0, 1] : [pc.fixed]).some(r => (r ? pc.h : pc.w) + gap <= aw + 1e-9 && (r ? pc.w : pc.h) + gap <= ah + 1e-9);
    const pieces = everyPiece.filter(fitsEmpty), tooBig = everyPiece.filter(pc => !fitsEmpty(pc));
    const mkItem = (pc, rot, ox, oy) => {
      let poly = pc.p.poly.map(q => [q[0], q[1]]);
      let holes = pc.p.holes;
      if (rot) {
        poly = poly.map(rot90);
        holes = holes.map(rotHole);
      }
      const b = bbox(poly);
      const dx = ox - b.x0, dy = oy - b.y0;
      return {
        // entry/piece: de que linha da lista e que peça da caixa é (para "marcar como cortada")
        name: pc.name, label: pc.label, box: pc.box, job: pc.job, entry: jobs[pc.job].id, piece: pc.p.name,
        rotated: !!rot, grained: grain !== 'none' && pc.g !== 'none',
        poly: poly.map(q => [q[0] + dx, q[1] + dy]),
        holes: holes.map(h => moveHole(h, dx, dy)),
        cx: ox + (b.x1 - b.x0) / 2, cy: oy + (b.y1 - b.y0) / 2, w: pc.p.w, h: pc.p.h,
      };
    };
    // chapa ampliada para uma peça maior que a chapa, com aviso (um por tipo de peça)
    const oversize = (pc, warnings) => {
      const key = pc.job + ':' + pc.p.name;
      if (!warnings.some(w => w.piece === key)) {
        warnings.push({ level: 'warn', piece: key, text: `${named ? jobs[pc.job].name + ' · ' : ''}${pc.p.label} (${pc.w.toFixed(0)} × ${pc.h.toFixed(0)} mm) não cabe na chapa de ${SW} × ${SH} mm (com margem de ${margin} mm).`, keys: ['sheetW', 'sheetH', 'margin'] });
      }
      return { items: [mkItem(pc, pc.fixed === 1 ? 1 : 0, margin, margin)], width: Math.max(SW, pc.w + 2 * margin), height: Math.max(SH, pc.h + 2 * margin), oversize: true, grain, usage: (pc.w * pc.h) / (Math.max(SW, pc.w + 2 * margin) * Math.max(SH, pc.h + 2 * margin)), leftover: null };
    };
    // menor lado de uma sobra aproveitável (mm): entra na classificação e na lista de sobras de cada chapa
    const minUseful = cfg.minLeftover != null && isFinite(+cfg.minLeftover) ? Math.max(0, +cfg.minLeftover) : 50;
    const problem = { items: pieces, width: SW - 2 * margin, height: SH - 2 * margin, gap, minUseful };

    // Solução escolhida -> plano final (peças com contornos posicionados, uso e sobras de cada chapa).
    // Chapas mais cheias primeiro; a ampliada para peça grande vai ao fim.
    const materialize = (best, out) => {
      const warnings = [];
      const per = best.metrics.get('perSheet');
      const usable = problem.width * problem.height;
      const sheets = best.solution.sheets.map((sh, i) => {
        const items = sh.rects.map(q => mkItem(q.item, q.rot, margin + q.x, margin + q.y));
        const off = r => (r ? { x: r.x + margin, y: r.y + margin, w: r.w, h: r.h } : null);
        return {
          items, width: SW, height: SH, grain, usage: per[i].used / (SW * SH), usageUsable: per[i].used / usable,
          leftover: { big: off(per[i].big), useful: per[i].useful.map(off) },
        };
      });
      sheets.sort((a, b) => b.usage - a.usage);
      for (const pc of tooBig) sheets.push(oversize(pc, warnings));
      const used = per.reduce((a, s) => a + s.used, 0);
      const big = sheets.reduce((m, sh, i) => (sh.leftover && sh.leftover.big && (!m || sh.leftover.big.w * sh.leftover.big.h > m.w * m.h) ? Object.assign({ sheet: i }, sh.leftover.big) : m), null);
      const stats = {
        strategy: best.strategy, candidates: out ? out.candidates : 0, mode: out && out.mode, stopped: !!(out && out.stopped), sheets: sheets.length,
        usage: per.length ? used / (per.length * SW * SH) : 0, big, usefulArea: best.metrics.get('usefulArea'), usefulCount: best.metrics.get('usefulCount'),
      };
      return { sheets, warnings, qty, stats };
    };
    return { SW, SH, gap, margin, grain, qty, aw, ah, pieces, problem, materialize };
  }

  // Plano de corte completo, de uma vez (sem etapas). Os avisos do plano vão para res.warnings.
  function layout(res, cfg) {
    const it = layoutSteps(res, cfg);
    let r = it.next();
    while (!r.done) r = it.next();
    if (res.warnings) res.warnings.push(...r.value.warnings);
    return r.value;
  }

  // Junta as chapas em um desenho só, empilhadas na vertical (chapa 1 em cima), cada uma com seu
  // retângulo de contorno (apenas de referência, não é linha de corte).
  function combineSheets(sheets, spacing) {
    const sp = spacing != null ? spacing : 50;
    const width = Math.max(...sheets.map(sh => sh.width));
    const height = sheets.reduce((a, sh) => a + sh.height, 0) + sp * Math.max(sheets.length - 1, 0);
    const items = [], frames = [];
    let cum = 0;
    sheets.forEach((sh, si) => {
      const y0 = height - cum - sh.height;
      frames.push({ x: 0, y: y0, w: sh.width, h: sh.height, id: `chapa${si + 1}` });
      for (const it of sh.items) {
        items.push(Object.assign({}, it, {
          poly: it.poly.map(q => [q[0], q[1] + y0]),
          holes: it.holes.map(h => moveHole(h, 0, y0)),
          cy: it.cy + y0,
        }));
      }
      cum += sh.height + sp;
    });
    return { items, frames, width, height, grain: null };
  }

  // ---------- exportação ----------

  const f = v => String(Math.round(v * 10000) / 10000);

  function polyPath(poly) {
    return 'M' + poly.map(p => f(p[0]) + ' ' + f(p[1])).join(' L') + ' Z';
  }
  function holePath(h) {
    if (h.pts) return polyPath(h.pts);
    if (h.len - h.wid < 0.01) {
      const r = h.wid / 2;
      return `M${f(h.cx - r)} ${f(h.cy)} A${f(r)} ${f(r)} 0 1 1 ${f(h.cx + r)} ${f(h.cy)} A${f(r)} ${f(r)} 0 1 1 ${f(h.cx - r)} ${f(h.cy)} Z`;
    }
    const g = slotGeom(h), r = f(g.r);
    return `M${f(g.A[0])} ${f(g.A[1])} L${f(g.B[0])} ${f(g.B[1])} A${r} ${r} 0 0 1 ${f(g.C[0])} ${f(g.C[1])} ` +
      `L${f(g.D[0])} ${f(g.D[1])} A${r} ${r} 0 0 1 ${f(g.A[0])} ${f(g.A[1])} Z`;
  }

  let svgSeq = 0; // ids únicos de clipPath entre os SVGs do preview

  // opts.preview: com preenchimento e rótulos, largura 100%.
  function toSVG(lay, opts) {
    const o = opts || {};
    const W = f(lay.width), H = f(lay.height);
    let s = '<?xml version="1.0" encoding="UTF-8"?>\n';
    s += `<svg xmlns="http://www.w3.org/2000/svg" ${o.preview ? 'width="100%"' : `width="${W}mm" height="${H}mm"`} viewBox="0 0 ${W} ${H}">\n`;
    if (o.preview) {
      s += `<rect x="0.5" y="0.5" width="${f(lay.width - 1)}" height="${f(lay.height - 1)}" fill="#fff" stroke="#9aa6b8" stroke-width="1" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>\n`;
      s += `<g transform="matrix(1 0 0 -1 0 ${H})" fill="#f1e2c4" fill-rule="evenodd" stroke="#c00" stroke-width="1.2" vector-effect="non-scaling-stroke" stroke-linejoin="round">\n`;
      const seq = ++svgSeq;
      lay.items.forEach((it, idx) => {
        const d = [polyPath(it.poly)].concat(it.holes.map(holePath)).join(' ');
        s += `<path d="${d}" vector-effect="non-scaling-stroke"/>\n`;
        if (it.grained && (lay.grain === 'h' || lay.grain === 'v')) {
          // riscos do veio, paralelos ao veio da chapa, recortados pelo contorno e pelos furos
          const bb = bbox(it.poly), id = `gr${seq}_${idx}`, step = 8;
          let lines = '';
          if (lay.grain === 'h') for (let y = Math.ceil(bb.y0 / step) * step; y < bb.y1; y += step) lines += `M${f(bb.x0)} ${f(y)}H${f(bb.x1)}`;
          else for (let x = Math.ceil(bb.x0 / step) * step; x < bb.x1; x += step) lines += `M${f(x)} ${f(bb.y0)}V${f(bb.y1)}`;
          s += `<clipPath id="${id}"><path d="${d}" clip-rule="evenodd"/></clipPath>`;
          s += `<path d="${lines}" clip-path="url(#${id})" fill="none" stroke="#8a6a3a" stroke-opacity=".35" stroke-width="0.8" vector-effect="non-scaling-stroke"/>\n`;
        }
      });
      s += '</g>\n';
      const fs = Math.max(6, Math.min(lay.width, lay.height) / 40);
      for (const it of lay.items) {
        s += `<text x="${f(it.cx)}" y="${f(lay.height - it.cy)}" font-family="sans-serif" font-size="${f(fs)}" text-anchor="middle" fill="#555">${it.label}</text>\n`;
        s += `<text x="${f(it.cx)}" y="${f(lay.height - it.cy + fs * 1.2)}" font-family="sans-serif" font-size="${f(fs * 0.75)}" text-anchor="middle" fill="#888">${f(it.w)} × ${f(it.h)}</text>\n`;
      }
      // sobras úteis (só na visualização; nunca nos arquivos de corte): retângulos livres sem sobreposição,
      // com os dois lados >= 50 mm, do maior para o menor. O maior fica mais forte; os demais, mais claros.
      const lo = o.leftover && lay.leftover;
      const rects = lo ? (lo.useful && lo.useful.length ? lo.useful : lo.big ? [lo.big] : []) : [];
      rects.forEach((r, k) => {
        if (!(r.w > 1 && r.h > 1)) return;
        const y = lay.height - r.y - r.h;
        const main = k === 0;
        s += `<rect x="${f(r.x)}" y="${f(y)}" width="${f(r.w)}" height="${f(r.h)}" fill="rgba(47,111,220,${main ? '.12' : '.06'})" stroke="#2f6fdc" stroke-opacity="${main ? 1 : 0.6}" stroke-width="${main ? 1.5 : 1}" stroke-dasharray="${main ? '8 5' : '4 4'}" vector-effect="non-scaling-stroke"/>\n`;
        const label = `${main ? 'Maior sobra ' : ''}${f(Math.round(r.w))} × ${f(Math.round(r.h))}`;
        // texto na horizontal ou, em faixa vertical estreita, girado; sem caber, fica sem rótulo
        const vertical = r.h > r.w * 1.5;
        const along = vertical ? r.h : r.w, across = vertical ? r.w : r.h;
        const ls = Math.min(fs * (main ? 0.9 : 0.75), across * 0.6, (along * 0.9) / (label.length * 0.55));
        if (ls < 5) return;
        const cx = r.x + r.w / 2, cy = y + r.h / 2;
        const rot = vertical ? ` transform="rotate(-90 ${f(cx)} ${f(cy)})"` : '';
        s += `<text x="${f(cx)}" y="${f(cy + ls / 3)}"${rot} font-family="sans-serif" font-size="${f(ls)}" text-anchor="middle" fill="#2f6fdc" fill-opacity="${main ? 1 : 0.8}">${label}</text>\n`;
      });
    } else {
      // preenchimento claro só para facilitar a visualização (não é parte do corte)
      s += `<g transform="matrix(1 0 0 -1 0 ${H})" fill="#f6ead0" fill-rule="evenodd" stroke="#ff0000" stroke-width="0.1">\n`;
      // retângulos das chapas (azul), só de referência, não é linha de corte
      (lay.frames || []).forEach((fr, i) => {
        s += `<rect id="chapa${i + 1}" x="${f(fr.x)}" y="${f(fr.y)}" width="${f(fr.w)}" height="${f(fr.h)}" fill="none" stroke="#0000ff"/>\n`;
      });
      lay.items.forEach((it, i) => {
        const d = [polyPath(it.poly)].concat(it.holes.map(holePath)).join(' ');
        s += `<path id="${it.name}_${i}" d="${d}"/>\n`;
      });
      s += '</g>\n';
    }
    return s + '</svg>\n';
  }

  function toDXF(lay) {
    const L = [];
    const add = (c, v) => { L.push(String(c)); L.push(String(v)); };
    add(0, 'SECTION'); add(2, 'HEADER'); add(9, '$ACADVER'); add(1, 'AC1009'); add(9, '$INSUNITS'); add(70, 4); add(0, 'ENDSEC');
    add(0, 'SECTION'); add(2, 'TABLES'); add(0, 'TABLE'); add(2, 'LAYER'); add(70, 2);
    add(0, 'LAYER'); add(2, 'CUT'); add(70, 0); add(62, 1); add(6, 'CONTINUOUS');
    add(0, 'LAYER'); add(2, 'CHAPA'); add(70, 0); add(62, 5); add(6, 'CONTINUOUS'); add(0, 'ENDTAB'); add(0, 'ENDSEC');
    add(0, 'SECTION'); add(2, 'ENTITIES');
    const poly = (verts, layer) => {
      const ly = layer || 'CUT';
      add(0, 'POLYLINE'); add(8, ly); add(66, 1); add(70, 1); add(10, 0); add(20, 0); add(30, 0);
      for (const v of verts) {
        add(0, 'VERTEX'); add(8, ly); add(10, f(v[0])); add(20, f(v[1])); add(30, 0);
        if (v[2]) add(42, v[2]);
      }
      add(0, 'SEQEND'); add(8, ly);
    };
    // retângulos das chapas, em camada própria (azul), só de referência
    for (const fr of lay.frames || []) {
      poly([[fr.x, fr.y, 0], [fr.x + fr.w, fr.y, 0], [fr.x + fr.w, fr.y + fr.h, 0], [fr.x, fr.y + fr.h, 0]], 'CHAPA');
    }
    for (const it of lay.items) {
      poly(it.poly.map(p => [p[0], p[1], 0]));
      for (const h of it.holes) {
        if (h.pts) {
          poly(h.pts.map(q => [q[0], q[1], 0]));
        } else if (h.len - h.wid < 0.01) {
          add(0, 'CIRCLE'); add(8, 'CUT'); add(10, f(h.cx)); add(20, f(h.cy)); add(30, 0); add(40, f(h.wid / 2));
        } else {
          const g = slotGeom(h);
          poly([[g.A[0], g.A[1], 0], [g.B[0], g.B[1], 1], [g.C[0], g.C[1], 0], [g.D[0], g.D[1], 1]]);
        }
      }
    }
    add(0, 'ENDSEC'); add(0, 'EOF');
    return L.join('\n') + '\n';
  }

  /*
   * CSV no formato "sheet/panel" do optiCutter (www.opticutter.com/public/doc/import), para organizar
   * o corte de várias caixas de uma vez. Cada peça entra pelo retângulo que a envolve (sem furos nem
   * dentes, que esse formato não representa); o encaixe fino continua sendo feito pelo SVG/DXF.
   */
  function csvRow(cells) {
    return cells.map(c => {
      c = c == null ? '' : String(c);
      return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
    }).join(',') + '\r\n';
  }
  // toCSV(res, cfg, qty) para uma caixa, ou toCSV({ jobs: [{ res, qty, name, pieceGrain, t, kerf }] }, cfg, título)
  // para uma lista (mesma espessura). Cada caixa vira um grupo; a quantidade é a de cada caixa.
  function toCSV(input, cfg, qtyOrTitle) {
    const multi = input && Array.isArray(input.jobs);
    const jobs = multi ? input.jobs.filter(j => j.qty > 0)
      : [{ res: input, qty: Math.max(1, Math.round(+qtyOrTitle || 1)), name: '', pieceGrain: cfg.pieceGrain || {}, t: cfg.t, kerf: cfg.kerf }];
    const grain = cfg.grain === 'h' || cfg.grain === 'v' ? cfg.grain : '';
    const t = jobs.length ? jobs[0].t : cfg.t;
    const kerf = jobs.length ? jobs[0].kerf : cfg.kerf;
    let s = '';
    s += csvRow(['@', 'Key', 'Valores']);
    s += csvRow(['N', multi ? (qtyOrTitle || 'Caixas') : `Caixa ${cfg.W}x${cfg.D}x${cfg.H}mm`]);
    s += csvRow(['M', `MDF ${t}mm`]);
    s += csvRow(['K', +kerf || 0]);
    s += csvRow(['S', +cfg.sheetW || 1000, +cfg.sheetH || 800, '', grain, '', '', '']);
    s += csvRow(['@', 'Comprimento', 'Largura', 'Qtde', 'Veio', 'Rótulo', 'Grupo']);
    for (const job of jobs) {
      const pg = job.pieceGrain || {};
      const excl = exclOf(job);
      for (const p of job.res.panels) {
        const q = pieceQty(job.qty, excl, p.name);
        if (q <= 0) continue; // peça totalmente excluída
        const b = bbox(p.poly);
        const w = b.x1 - b.x0, h = b.y1 - b.y0;
        const g = pg[p.name] === 'u' ? 'h' : pg[p.name] === 'v' ? 'v' : '';
        s += csvRow(['P', w.toFixed(2), h.toFixed(2), q, g, (multi ? job.name + ' · ' : '') + p.label, multi ? job.name : p.name]);
      }
    }
    return s;
  }

  // Dimensões externas da caixa conforme as opções (considera medidas internas).
  function outerDims(cfg) {
    const t = +cfg.t;
    let W = +cfg.W, D = +cfg.D, H = +cfg.H;
    if (cfg.dimMode === 'inner') { W += 2 * t; D += 2 * t; H += t + (bottomState(cfg) === 'plateWindows' ? skirtOf(cfg) + stackOf(cfg).e : 0) + (lidState(cfg) !== 'none' ? t : 0); }
    return { W, D, H };
  }

  const api = { pieceQty, combineSheets, toCSV, toothLayout, outerDims, build, layout, layoutSteps, planSetup, toSVG, toDXF, oddCount, offsetPoly, roundCorners, buildOutline, FACE_NAME };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BoxGeom = api;
})(typeof window !== 'undefined' ? window : globalThis);
