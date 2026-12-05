# Fundo apoiado e caixa empilhável

Documento de planejamento. **As duas fases estão implementadas** (falta o corpo de prova físico do empilhável). Duas melhorias, implementadas nesta ordem:
1. **Fundo apoiado** (dentes do fundo em janelas fechadas nas paredes).
2. **Caixa empilhável** (topo das paredes encaixa na base da caixa de cima).

## 1. Decisões

| # | Decisão |
|---|---------|
| F1 | Novo valor `bottomMode: 'plateWindows'`, rótulo "Fundo apoiado". É uma variante do "por dentro" (`plateTabs`). |
| F2 | O problema que resolve: no `plateTabs` o rasgo da parede é um entalhe aberto, e o fundo só é retido por atrito. Na janela fechada, a ponte de material abaixo dela suporta o peso. O "por fora" (`wallTabs`) não ganha nada com isso. |
| F3 | Os dentes do fundo e o layout (`toothLayout`) são os de `plateTabs`. As janelas usam as mesmas posições, calculadas pelo mesmo layout. |
| F4 | Largura: o aperto lateral continua o `fit` geral (dente +`fit/2`, janela −`fit/2`). |
| F5 | Espessura: a altura da janela tem ajuste próprio, `windowFit`, com a convenção da tampa (positivo = aperto, negativo = folga). Padrão −0,1 mm. |
| F6 | A parede ganha uma **saia** de altura `b` abaixo do fundo. A janela fica entre `b` e `b + t + folga`. O fundo sobe para `z = b`. Padrão `b = t`, que também é o mínimo (ponte de material). |
| F7 | A altura externa `H` inclui a saia. Em `dimMode: 'inner'`, a altura interna soma `b`. |
| F8 | Corte a laser. Os cantos da janela ficam vivos. CNC será tratado depois (cantos internos precisarão de alívio). |
| F9 | Empilhável só vale com `plateWindows`. A saia é a região livre da parede onde ficam os entalhes, sem cortar a ponte da janela. |
| F10 | Empilhável **com ou sem tampa**. Sem tampa, os dentes do topo têm altura `e`. Com tampa, atravessam a tampa e sobram `e` acima dela (profundidade `t + e`), e a caixa de cima apoia na tampa. As duas são configurações diferentes da mesma caixa. Uma caixa feita para tampa, usada sem ela, fica com um vão de `t` entre as caixas. |

## 2. Fase 1: fundo apoiado (implementada)

Campos: `bottomMode: 'plateWindows'`, `bottomSkirt` (0 = espessura) e `windowFit` (padrão −0,1). Os furos de uma peça passam a poder ser polígonos (`{ pts }`) além de oblongos, em `build`, no plano, no SVG, no DXF e no 3D. Testes em `tests/windows.test.js`. Operação confirmada em teste físico; interface e projetos antigos conferidos no navegador (primeiras impressões).

Planejamento original:

**Geometria (`geometry.js`, `build`).**
- Aceitar o novo valor em `bot`. A aresta inferior das paredes passa a ser reta.
- Gerar as janelas a partir de `toothLayout`, com `fit` na largura e `windowFit` na altura, e o kerf reduzindo o contorno.
- `zlo` continua 0. Os dentes verticais seguem de 0 a `zhi`.
- `dims` ganha o deslocamento do fundo (`b`).
- Erros e avisos: `b < t`, janela que não cabe, `H` insuficiente.

**Furos retangulares.** `holes` só aceita oblongos hoje (`cx, cy, len, wid, ang`). Passar a aceitar polígono em `build`, `view3d.js` (`holePoints`, `holeInside`) e nas exportações SVG e DXF (a conferir). A faixa de encaixe dos furos decorativos (`zone = t`) cresce na borda inferior das paredes para cobrir saia e janela.

**Interface e normalização.**
- Opção em `index.html` (seção 2), campos `windowFit` e saia, e `applyRelevance`.
- `app.js:93` hoje força `wallTabs` para qualquer valor diferente de `plateTabs`. Precisa aceitar o novo valor.
- `placement('bottom')` em `view3d.js` com o deslocamento `b`.
- Texto de ajuda e README.

**Testes.**
- Cada dente do fundo cai dentro da sua janela, com a largura e a folga esperadas.
- Caixas dos modos antigos saem idênticas.
- Projeto antigo é normalizado e a normalização é idempotente.
- Janela e furo decorativo não se sobrepõem.
- Plano de corte válido com o novo modo.

**Corpo de prova físico.** Montagem prevista: frente, fundo, trás (movendo em Y) e por último esquerda e direita (movendo em X), que fecham o anel prendendo os dentes do fundo e os dedos verticais ao mesmo tempo. Confirmar a força de montagem e os padrões de `fit` e `windowFit`.

## 3. Fase 2: empilhável (implementada)

Campos: `stackable`, `stackHeight` (altura `e` do dente, 0 = espessura) e `stackGap` (padrão 0,2 mm, somada à profundidade dos entalhes para a caixa de cima apoiar nos ombros das paredes, não nas pontas dos dentes). Testes em `tests/stack.test.js`.

- Só vale com `plateWindows`; fora dele a opção é ignorada. Com tampa, exige tampa por fora e com dentes (senão, erro).
- Dentes do topo e entalhes da base usam a largura de dente e o ajuste da tampa (`toothLid*`, `lidFit`, `chamferLid`) e o mesmo layout, então coincidem.
- Sem tampa: o corpo da parede termina em `H − e` e os dentes chegam a `H`. Com tampa: o corpo termina em `H − t − e`, os dentes atravessam a tampa (profundidade `t + e`) e a tampa sobe para `H − e − t` (`dims.lidZ`). O passo de empilhamento é `H − e`.
- Saia padrão (0) = entalhe + espessura (+ meia folga da janela). Um valor explícito precisa deixar uma espessura de ponte entre o entalhe e a janela.
- Os dentes verticais respeitam a zona dos dentes do topo (`minCv`), e os furos decorativos também.
- Medidas internas somam a saia e o dente (`dims.stackE`).

Planejamento original:

- Topo das paredes: dentes de altura `e` (`stackHeight`), com o passo e o ajuste do encaixe da tampa. Os dois eixos (paredes em X e em Y) travam a caixa de cima em X e em Y.
- Base da saia: entalhes de profundidade `e`, com folga, nas mesmas posições. Exige `b ≥ e + t`.
- Com tampa: profundidade dos dentes `t + e` e `zhi = H − t − e`. Sem tampa: profundidade `e` e `zhi = H − e`.
- Validar a combinação com `lidPos` e `lidTeeth`, com o recuo e com o canto mínimo `2t`.
- Testes: dente de uma caixa cai no entalhe da outra do mesmo modelo, com e sem tampa. O retângulo envolvente das paredes cresce, e o motor de corte não muda.

## 4. Em aberto

- Encaixe entre modelos diferentes: hoje só vale entre caixas com os mesmos dentes de tampa (largura de dente, ajuste e layout). Ideia futura, a título de estudo: uma caixa de meia largura encaixar sobre uma de largura inteira.
- Corpo de prova físico do empilhável (folga de altura 0,2 mm, ajuste lateral −0,1 mm, saia automática).
- Alívio de cantos para CNC.
