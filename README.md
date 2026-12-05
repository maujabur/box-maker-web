# Box Maker
Gerador de caixas com encaixe de dentes (finger joints) para corte a laser.
Roda inteiramente no navegador: configure a caixa, veja a montagem em 3D e exporte SVG, DXF ou CSV. Nada é enviado a servidor algum.
Por Mauricio Jabur – MauMaker. Built with Kiro.

## Como abrir
- **Local:** abra `index.html` com duplo clique no navegador. Não precisa de servidor, build ou internet.
- **GitHub Pages:** publique estes arquivos na raiz da branch (Settings → Pages → Deploy from a branch).

## Como usar
1. No painel da esquerda, informe as medidas da caixa e o material (seção 1) e ajuste fundo, tampa, dentes e furos nas seções seguintes.
2. Na aba **Montagem 3D**, confira a caixa montada.
3. Na aba **Peças para corte**, veja as peças organizadas nas chapas. Na seção 6 do painel, informe o tamanho da chapa.
4. Baixe o resultado: **Baixar SVG** ou **Baixar DXF** (botões do topo) para cortar, **Baixar CSV** para organizar o corte em outro programa.
5. Para várias caixas no mesmo plano, use **Adicionar ao corte** (veja "Plano de corte e lista de corte").

O botão **Tour**, no topo, faz uma visita guiada pela interface (driver.js, embutido em `vendor/`). Ela abre sozinha na primeira visita e pode ser refeita pelo botão.

O projeto fica salvo automaticamente no navegador (localStorage). Use **Salvar projeto** / **Abrir projeto** para guardar em arquivo (JSON).

## O que dá para configurar
1. **Dimensões e material** — comprimento, largura, altura (externas ou internas), espessura, kerf e interferência geral.
2. **Fundo e tampa** — por fora (cobre as paredes), por dentro (entre as paredes) ou fundo apoiado (por dentro, com os dentes do fundo em janelas fechadas nas paredes, sobre uma saia de parede que segura o peso), com ou sem dentes; opção de caixa empilhável (só no fundo apoiado): dentes no topo das paredes e entalhes na base, com ou sem tampa, para encaixar caixas com os mesmos dentes de tampa; recuo, ajuste (aperto ou folga) e raio dos cantos (padrão 2 mm; 0 = cantos vivos) específicos da tampa.
3. **Dentes de encaixe** — largura (ou número de divisões) por eixo, independente para arestas verticais, fundo (X/Y) e tampa (X/Y); chanfro nos dois lados do encaixe.
4. **Furos oblongos** — por parede, e por lado (frente/trás/esquerda/direita) na tampa e no fundo; espelhamento e centralização automática.
5. **Veio das peças** — direção do veio de cada peça (é da caixa: vai junto para a lista de corte).
6. **Chapa e organização** — tamanho da chapa, espaço mínimo entre peças (padrão 0), margem e veio da chapa.

## Plano de corte e lista de corte
O plano organiza as peças em chapas. Critério: menos chapas; depois a maior sobra retangular; depois mais área em sobras aproveitáveis, em menos pedaços e sem vãos presos entre peças.

- **Quando é calculado:** ao abrir a aba "Peças para corte", pelo botão ou ao baixar. Com a aba aberta, atualiza sozinho (modo rápido) enquanto você edita.
- **Otimização:** o botão **Otimização** (acima das chapas) tem o modo, o tempo máximo da busca intensiva, o menor lado de sobra aproveitável e o destaque das sobras na tela.
  - **Rápida**: atualiza enquanto você edita.
  - **Equilibrada** (padrão): sempre o mesmo resultado para o mesmo projeto.
  - **Intensiva**: busca até o tempo máximo, mostra a melhor solução encontrada e pode ser interrompida.
- **Indicadores:** chapas, aproveitamento de cada chapa e do trabalho, material restante, maior sobra de cada chapa e do trabalho. Na tela, as sobras aproveitáveis aparecem destacadas com as dimensões (nunca nos arquivos de corte).
- **Lista de corte:** "Adicionar ao corte" (no topo) guarda a caixa do painel. Na aba "Peças para corte", o botão "Lista de corte" abre a lista, com nome e quantidade de cada caixa (0 = guardada, fora do plano) e as ações editar, atualizar, duplicar e remover. Com a lista vazia, o plano usa a caixa do painel.
- **Excluir peças do plano:** em cada linha da lista, tira unidades de uma peça específica (já produzidas ou adiadas). Exemplo: com 3 caixas e uma lateral esquerda já pronta, exclua 1 da Esquerda e o plano e o CSV passam a ter 2 laterais esquerdas e 3 de cada outra peça.
- **Marcar como cortada:** botão no cabeçalho de cada chapa, para o improviso da operação. Depois de cortar uma chapa, ele coloca todas as peças dela em "Excluir" da lista (pede confirmação) e o plano das que restam é refeito, e aí dá para mudar o tamanho da chapa. Só vale com o plano em dia. Com a lista vazia, a caixa do painel entra na lista para guardar o que já foi cortado. Para desfazer, use "Excluir peças do plano" na linha da lista.
- **Espessuras diferentes** vão para chapas separadas (um arquivo por espessura).
- **Zoom** das chapas: acima delas (inteira, largura ou %).

Detalhes do motor em [docs/motor.md](docs/motor.md); números em [docs/benchmarks.md](docs/benchmarks.md).

## Exportação
- **SVG / DXF** (botões do topo): um arquivo com todas as chapas do plano de corte, empilhadas, cada uma com um contorno de referência em azul (camada `CHAPA` no DXF). As peças individuais de cada chapa também podem ser baixadas separadamente, na aba "Peças para corte".
- **CSV**: lista de peças (sem furos/dentes) da caixa do painel ou de todas as caixas da lista de corte, com as quantidades, no formato de importação do [Cutlist Optimizer](https://www.opticutter.com/cut-list-optimizer/import/csv) (opticutter.com), para organizar o corte de várias caixas de uma vez.
- **JSON**: salva/abre a configuração completa do projeto.
- **Modelo 3D (STEP, STL, 3MF)**: para Fusion, SolidWorks, FreeCAD, Tinkercad etc. Não há botão na interface, de propósito. Há duas formas de baixar, partindo do projeto salvo:
  - **Linha de comando** (Node 18+): `node tools/box3d.js projeto.json` gera `projeto.step`. Opções: `-f step|stl|3mf|all`, `-o pasta`, `--box painel|lista|N|nome` (a caixa do painel ou as da lista de corte), `--partes` (um arquivo por peça), `--explodir mm`, `--list` (mostra as caixas do arquivo).
  - **Página não divulgada** `modelo3d.html` (sem link na interface): escolhe o projeto aberto no navegador ou um arquivo `.json`. O link `modelo3d.html?f=step` baixa na hora o projeto do navegador (também `f=stl|3mf`, `box=N`, `parts=1`, `explode=mm`).
  - **STEP** traz cada peça como sólido (o melhor para CAD); **3MF** e **STL** são malhas, e o 3MF guarda o nome de cada peça.
  - **Cores:** STEP e 3MF levam a cor de cada peça escolhida na aba "Montagem 3D" (lida do projeto salvo). O STL não tem onde guardar cor. Transparente/sólida e "explodir" da tela não entram; use `--explodir` se quiser a vista explodida. Unidade: mm; X = comprimento, Y = largura, Z = altura (para cima). As peças saem montadas, no tamanho nominal (sem kerf), com dentes e furos; os furos oblongos e os cantos da tampa são polígonos de muitos lados, não arcos. Um furo que sai da peça é omitido do modelo (com aviso), como na tela.

## Notas técnicas
- **Kerf**: com "Compensar kerf" ligado, contornos externos crescem kerf/2 e furos diminuem kerf/2, para a peça sair na medida nominal depois do corte.
- **Interferência** (seção 1): diferença total de largura entre dente e rasgo em todas as junções (exceto a tampa, se ela tiver ajuste próprio), para um press-fit mais justo. Dividida meio a meio: o dente cresce metade e o rasgo encolhe metade (como o kerf, nas duas peças).
- **Ajuste da tampa** (seção 2): valor próprio da junção da tampa, independente da interferência geral e também dividido entre dente e rasgo. Positivo = aperto, zero = nominal, negativo = folga (padrão −0,1 mm). Com "Ajuste da tampa igual à interferência geral" marcado, a tampa segue o valor da seção 1.
- **Espaço entre peças**: distância mínima entre os contornos já compensados (kerf e interferência). Com 0 (padrão), as peças podem encostar, mas nunca se sobrepõem; as linhas coincidentes continuam no arquivo (a fusão de linhas fica com o software da cortadora). A margem da chapa é descarte e não conta como sobra.
- **Cantos**: o número de divisões por aresta é sempre ímpar; as duas pontas são cantos lisos, dimensionados para nunca ficarem menores que duas espessuras de material (evita geometria frágil ou impossível no canto).

## Visualização 3D
A aba "Montagem 3D" mostra a caixa montada (arraste para girar, Shift ou botão direito para mover, roda para zoom, duplo clique recentraliza).
Cada peça pode ser sólida ou transparente (só as arestas), ter cor própria, e ser "explodida" individualmente com um
afastamento comum controlado por um slider.
A biblioteca three.js está em `vendor/` (licença MIT), embutida localmente — tudo funciona sem internet.

## Licença
[MIT](LICENSE). Você pode usar, copiar, modificar e distribuir à vontade, inclusive para fins comerciais, desde que mantenha o aviso de autoria (Mauricio Jabur – MauMaker) e a indicação da origem do projeto: <https://github.com/maujabur/box-maker-web>. O software é fornecido como está, sem garantias.

## Para desenvolvedores
Estrutura do projeto:
- `index.html`, `style.css` — interface.
- `app.js` — estado da configuração, ligação dos controles, exportação de arquivos.
- `cutlist.js` — regras da lista de corte (normalização, peças excluídas, o que entra no plano). Sem dependências, testável em Node.
- `geometry.js` — toda a geometria (dentes, furos), preparação do plano de corte e exportação SVG/DXF/CSV. Sem dependências.
- `model3d.js` — modelo 3D para CAD (sólidos STEP, malhas STL e 3MF) a partir do projeto salvo. Usa `geometry.js`, sem outras dependências, no navegador e no Node. Tem uma cópia dos padrões da caixa de `app.js` (`boxDefaults`); campo novo da caixa entra nos dois.
- `tools/box3d.js` — linha de comando que usa o `model3d.js`; `modelo3d.html` — página não divulgada com a mesma função.
- `packing/` — motor do plano de corte (estratégias, classificação, busca, Web Worker). Sem dependências; ver [docs/motor.md](docs/motor.md).
- `view3d.js` — visualização 3D (usa `vendor/three.min.js`).
- `tour.js` — tour guiado (usa `vendor/driver.js.iife.js`). Abre sozinho na primeira visita; para desligar, troque `AUTO_FIRST_VISIT` para `false` no início do arquivo.
- `vendor/` — three.js e driver.js (MIT), embutido para funcionar offline/GitHub Pages.
- `tests/` — testes e benchmarks (Node 18+, sem dependências): `node --test tests/` e `node tests/bench.js`.
- `docs/` — documentação técnica do motor, benchmarks, [estratégia de testes](docs/testes.md) e [planejamento de materiais e chapas](docs/evolucao-materiais.md).
