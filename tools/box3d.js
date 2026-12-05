#!/usr/bin/env node
'use strict';
/*
 * Converte um projeto salvo (JSON do botão "Salvar projeto") em modelo 3D: STEP, STL ou 3MF.
 * Node 18+, sem dependências. Usa a mesma geometria da tela (geometry.js), em mm.
 *
 *   node tools/box3d.js projeto.json                    -> projeto.step (a caixa do painel)
 *   node tools/box3d.js projeto.json -f all             -> .step, .stl e .3mf
 *   node tools/box3d.js projeto.json -f 3mf --box lista -> uma caixa por linha da lista de corte
 *   node tools/box3d.js projeto.json --list             -> mostra as caixas do arquivo
 */
const fs = require('fs');
const path = require('path');
const M = require('../model3d.js');

const USAGE = `Uso: node tools/box3d.js <projeto.json> [opções]

  -f, --formato step|stl|3mf|all   formato (padrão: step)
  -o, --saida <pasta>              pasta de saída (padrão: a do projeto)
      --box <painel|lista|N|nome>  caixa a exportar (padrão: painel); "lista" = todas da lista de corte
      --partes                     um arquivo por peça, em vez de um arquivo com a caixa montada
      --explodir <mm>              afasta cada peça para fora (vista explodida)
      --list                       mostra as caixas do arquivo e sai
  -h, --help                       esta ajuda

STEP traz sólidos (use no Fusion, SolidWorks, FreeCAD); STL e 3MF são malhas (3MF guarda o nome de cada peça).`;

function parseArgs(argv) {
  const o = { formato: 'step', box: 'painel', partes: false, explodir: 0, list: false, file: null, saida: null };
  const need = (i, name) => { if (i + 1 >= argv.length) throw new Error(`Falta o valor de ${name}.`); return argv[i + 1]; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { o.help = true; }
    else if (a === '-f' || a === '--formato') o.formato = need(i++, a).toLowerCase();
    else if (a === '-o' || a === '--saida') o.saida = need(i++, a);
    else if (a === '--box') o.box = need(i++, a);
    else if (a === '--partes') o.partes = true;
    else if (a === '--explodir') o.explodir = +need(i++, a);
    else if (a === '--list') o.list = true;
    else if (a.startsWith('-')) throw new Error(`Opção desconhecida: ${a}`);
    else if (!o.file) o.file = a;
    else throw new Error(`Argumento a mais: ${a}`);
  }
  if (!(o.explodir >= 0)) throw new Error('--explodir precisa de um número em mm (0 ou mais).');
  return o;
}

const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'caixa';

function pick(boxes, sel) {
  if (sel === 'painel') return [boxes[0]];
  if (sel === 'lista') {
    if (boxes.length < 2) throw new Error('A lista de corte deste projeto está vazia.');
    return boxes.slice(1);
  }
  if (/^\d+$/.test(sel)) {
    const b = boxes.find(x => x.index === +sel);
    if (!b) throw new Error(`Não há a caixa ${sel} na lista de corte (use --list).`);
    return [b];
  }
  const b = boxes.filter(x => !x.panel && x.name === sel);
  if (!b.length) throw new Error(`Não há caixa chamada "${sel}" na lista de corte (use --list).`);
  return b;
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help || !o.file) { console.log(USAGE); process.exit(o.help ? 0 : 1); }
  const formats = o.formato === 'all' ? ['step', 'stl', '3mf'] : [o.formato];
  for (const f of formats) if (!M.FORMATS[f]) throw new Error(`Formato desconhecido: ${f} (use step, stl, 3mf ou all).`);

  let proj;
  try { proj = JSON.parse(fs.readFileSync(o.file, 'utf8')); }
  catch (e) { throw new Error(`Não consegui ler ${o.file}: ${e.message}`); }
  const boxes = M.projectBoxes(proj);

  if (o.list) {
    boxes.forEach(b => {
      const x = b.box;
      console.log(`${b.panel ? 'painel' : String(b.index).padStart(2) + ' ' + b.name}\t${+x.W} × ${+x.D} × ${+x.H} mm (${x.dimMode === 'inner' ? 'internas' : 'externas'}), espessura ${+x.t} mm${b.qty != null ? ', qtd ' + b.qty : ''}`);
    });
    return;
  }

  const outDir = o.saida || path.dirname(path.resolve(o.file));
  fs.mkdirSync(outDir, { recursive: true });
  const base = slug(path.basename(o.file).replace(/\.json$/i, ''));
  const chosen = pick(boxes, o.box);
  let count = 0;
  for (const b of chosen) {
    const r = M.solids(b.box, { explode: o.explodir, colors: M.viewColors(proj) });
    const label = chosen.length > 1 || !b.panel ? `${base}_${slug(b.name)}` : base;
    for (const w of r.warnings) console.error(`aviso (${b.name}): ${w}`);
    for (const w of r.skipped) console.error(`aviso (${b.name}): ${w}`);
    const groups = o.partes ? r.solids.map(s => ({ suffix: '_' + slug(s.name), list: [s] })) : [{ suffix: '', list: r.solids }];
    for (const f of formats) {
      for (const g of groups) {
        const e = M.encode(f, g.list, `${label}${g.suffix}`);
        const file = path.join(outDir, `${label}${g.suffix}.${e.ext}`);
        fs.writeFileSync(file, e.data);
        console.log(`${file}  (${g.list.length} ${g.list.length === 1 ? 'peça' : 'peças'}, ${(e.data.length / 1024).toFixed(0)} KB)`);
        count++;
      }
    }
  }
  if (!count) throw new Error('Nada foi gerado.');
}

try { main(); }
catch (e) { console.error('Erro: ' + e.message); process.exit(1); }
