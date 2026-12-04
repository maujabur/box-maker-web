// Tour guiado da interface (driver.js, embutido em vendor/). Disparado pelo botão "Tour" do topo.
(function () {
  'use strict';

  // Abre o tour sozinho na primeira visita (troque para false para só abrir pelo botão).
  const AUTO_FIRST_VISIT = true;
  const SEEN_KEY = 'boxmaker.tourSeen';

  const lib = window.driver && window.driver.js;
  const btn = document.getElementById('tour-btn');
  if (!lib || !lib.driver) { if (btn) btn.hidden = true; return; }

  const sec = n => `#panel details:nth-of-type(${n})`;

  // tab: aba que precisa estar ativa para o elemento existir ('3d' ou '2d').
  const STEPS = [
    { element: '#panel', side: 'right', align: 'center',
      title: 'Bem-vindo ao Box Maker',
      text: 'Aqui ficam todos os parâmetros da caixa. Preencha de cima para baixo; a visualização ao lado atualiza na hora.' },
    { element: sec(1), side: 'right',
      title: '1. Caixa e material',
      text: 'Comece pelas medidas (externas ou internas), a espessura do material e o kerf do seu laser. Use o botão <b>?</b> de cada seção para ver os detalhes.' },
    { element: sec(2), side: 'right',
      title: '2. Fundo e tampa',
      text: 'Escolha se o fundo e a tampa cobrem as paredes ou ficam entre elas, e se a tampa tem dentes de encaixe.' },
    { element: sec(3), side: 'right',
      title: '3. Dentes de encaixe',
      text: 'Defina a largura dos dentes por aresta, ou o número de divisões. Há também chanfro para facilitar a montagem.' },
    { element: sec(4), side: 'right',
      title: '4. Furos oblongos',
      text: 'Adicione furos (para alças ou ventilação) por parede, tampa e fundo. O botão <b>Centralizar</b> calcula o deslocamento que deixa o furo no meio.' },
    { element: sec(5) + ' > summary', side: 'right',
      title: '5. Veio das peças',
      text: 'Defina a direção do veio de cada peça. Só tem efeito se a chapa tiver veio (seção 6). Esta seção começa recolhida; clique no título para abrir.' },
    { element: sec(6) + ' > summary', side: 'right',
      title: '6. Chapa e organização',
      text: 'Informe o tamanho da chapa, o espaço entre peças e o veio. Esta seção começa recolhida; clique no título para abrir.' },
    { tab: '3d', element: '#stage', side: 'top', align: 'center',
      title: 'Montagem 3D',
      text: 'Confira a caixa montada. Arraste para girar, use a roda para zoom e o painel <b>Peças</b> para explodir, colorir ou deixar peças transparentes.' },
    { tab: '2d', element: '.viewbar .tabs', side: 'bottom',
      title: 'Peças para corte',
      text: 'Nesta aba as peças são organizadas nas chapas. O plano é calculado ao abrir a aba e atualiza enquanto você edita.' },
    { tab: '2d', element: '#opt-wrap', side: 'bottom', align: 'end',
      title: 'Otimização',
      text: 'Escolha entre os modos Rápida, Equilibrada ou Intensiva e defina o menor tamanho de sobra aproveitável.' },
    { tab: '2d', element: '#plan-tools', side: 'bottom',
      title: 'Lista de corte e zoom',
      text: 'Abra a <b>Lista de corte</b> para planejar várias caixas na mesma chapa e use o zoom para inspecionar as peças.' },
    { element: '#dl-svg', side: 'bottom', align: 'start',
      title: 'Baixar para cortar',
      text: '<b>Baixar SVG</b> e <b>Baixar DXF</b> geram um único arquivo com todas as chapas do plano, prontas para a cortadora.' },
    { element: '#add-cut', side: 'bottom',
      title: 'Várias caixas',
      text: '<b>Adicionar ao corte</b> guarda a caixa atual na lista de corte. <b>Baixar CSV</b> exporta a lista de peças com as quantidades.' },
    { element: '#save-json', side: 'bottom',
      title: 'Salvar projeto',
      text: 'O projeto já fica salvo no navegador. Use <b>Salvar projeto</b> e <b>Abrir projeto</b> para guardar em arquivo ou levar para outro computador.' },
    { element: '#tour-btn', side: 'bottom',
      title: 'Pronto!',
      text: 'Você pode refazer este tour quando quiser. Para detalhes de cada recurso, abra a <b>Ajuda (README)</b>.' },
  ];

  function ensureTab(tab) {
    if (!tab) return;
    const b = document.querySelector(`.tab[data-tab="${tab}"]`);
    if (b && !b.classList.contains('active')) b.click();
  }

  function start() {
    const original = (document.querySelector('.tab.active') || {}).dataset;
    const originalTab = original && original.tab;

    const go = (d, dir) => {
      const j = d.getActiveIndex() + dir;
      if (j < 0) return;
      if (j >= STEPS.length) { d.destroy(); return; }
      ensureTab(STEPS[j].tab);
      // espera o layout da aba trocada antes de medir o elemento
      requestAnimationFrame(() => d.moveTo(j));
    };

    const d = lib.driver({
      showProgress: true,
      progressText: '{{current}} de {{total}}',
      nextBtnText: 'Próximo',
      prevBtnText: 'Anterior',
      doneBtnText: 'Concluir',
      closeBtnLabel: 'Fechar',
      popoverClass: 'tour-pop',
      overlayOpacity: 0.65,
      stagePadding: 6,
      disableActiveInteraction: true,
      onNextClick: () => go(d, 1),
      onPrevClick: () => go(d, -1),
      onDestroyed: () => {
        try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) { /* ignora */ }
        ensureTab(originalTab);
      },
      steps: STEPS.map(s => ({
        element: s.element,
        popover: { title: s.title, description: s.text, side: s.side, align: s.align || 'start' },
      })),
    });
    ensureTab(STEPS[0].tab);
    d.drive();
  }

  if (btn) btn.onclick = start;

  if (AUTO_FIRST_VISIT) {
    let seen = false;
    try { seen = !!localStorage.getItem(SEEN_KEY); } catch (e) { /* ignora */ }
    if (!seen) setTimeout(start, 600);
  }
})();
