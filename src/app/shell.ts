// The workstation's frame: top bar, part tree, drawing, properties, results dock and time bar. Static markup in the
// page's language, plus what belongs to the frame itself: resizing, collapsing and the phone tabs.
// Buttons with data-cmd run a command from commands.ts (the same list Ctrl+K searches), which also writes their tooltip.
import { mountLang } from '../lang';
import { tr } from '../i18n';
import { icon, SYMBOLS } from './icons';
import { optimizerPane } from './optimizer-pane';

const cmd = (id: string, body: string, cls = 'ghost', extra = '') => `<button type="button" class="${cls}" data-cmd="${id}" ${extra}>${body}</button>`;
const sep = (id: string, side: string, label: string) => `<div class="sep ${side}" id="${id}" role="separator" tabindex="0" aria-orientation="${side === 'd' ? 'horizontal' : 'vertical'}" aria-label="${label}"></div>`;

export const DOCK_TABS = ['results', 'charts', 'energy', 'structure', 'bom'] as const;
export type DockTab = (typeof DOCK_TABS)[number];

const tools3d = () => ([
  ['move', tr('Mover', 'Move'), tr('Gira a vista e move os nós (setas)', 'Turns the view and moves the nodes (arrows)')],
  ['rod', tr('Barra', 'Bar'), tr('Dois cliques: as pontas da barra', 'Two clicks: the ends of the bar')],
  ['disk', tr('Massa', 'Mass'), tr('Clique: o centro da massa', "Click: the mass's center")],
  ['projectile', tr('Projétil', 'Projectile'), tr('Clique: o projétil (perto do chão, fica no chão)', 'Click: the projectile (near the ground, it sits on it)')],
  ['cw', tr('Contrapeso', 'Counterweight'), tr('Clique: o contrapeso', 'Click: the counterweight')],
  ['pin', tr('Pino', 'Pin'), tr('Clique sobre peças: pino entre as duas de cima, ou ao chão se houver uma só', 'Click over parts: pins the top two together, or to the ground if there is only one')],
  ['weld', tr('Solda', 'Weld'), tr('Clique sobre duas peças: solda', 'Click over two parts: welds them')],
  ['rope', tr('Corda', 'Rope'), tr('Dois cliques: as pontas da corda (sobre peças ou no chão)', 'Two clicks: the ends of the rope (over parts or on the ground)')],
  ['delete', tr('Apagar', 'Delete'), tr('Clique: apaga a junta ali, ou a peça de cima', 'Click: deletes the joint there, or the top part')],
]).map(([k, l, h]) => `<button type="button" class="ghost${k === 'move' ? ' on' : ''}" data-t3="${k}" title="${h}">${l}</button>`).join('')
  + `<label title="${tr('Profundidade do plano onde os cliques caem (a grade laranja)', 'Depth of the plane the clicks land on (the orange grid)')}"><span>${tr('Plano z (m)', 'Plane z (m)')}</span><input type="number" id="z3d" value="0" step="0.05"></label>`;

const html = () => `
<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(SYMBOLS).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 16 16">${v}</symbol>`).join('')}</svg>
<header class="top">
  <h1><a class="logo" href="./" title="${tr('Página inicial', 'Home page')}">Trebuchets</a></h1>
  <select id="kind" aria-label="${tr('Tipo de trebuchet', 'Trebuchet type')}"></select>
  <div class="seg" id="modes" role="group" aria-label="${tr('Modo', 'Mode')}">
    ${cmd('mode.model', tr('Modelar', 'Model'), '', 'data-mode="model"')}${cmd('mode.sim', tr('Simular', 'Simulate'), '', 'data-mode="sim"')}${cmd('mode.opt', tr('Otimizar', 'Optimize'), '', 'data-mode="opt"')}
  </div>
  <div class="grp">${cmd('undo', icon('undo'), 'ghost icon-btn', 'id="undo" disabled')}${cmd('redo', icon('redo'), 'ghost icon-btn', 'id="redo" disabled')}</div>
  <button type="button" class="ghost icon-btn find" data-cmd="palette">${icon('search')}</button>
  <button type="button" class="ghost" id="file-btn" popovertarget="file-menu">${icon('file')} <span>${tr('Projeto', 'Project')}</span></button>
  <a class="btn" href="./learn.html">${tr('Guia', 'Guide')}</a>
  <span id="lang"></span>
</header>

<div id="file-menu" popover>
  <h2>${tr('Salvar neste navegador', 'Save in this browser')}</h2>
  <div class="row"><input type="text" id="name" placeholder="${tr('Nome do projeto', 'Project name')}" autocomplete="off" name="design-name" spellcheck="false" aria-label="${tr('Nome do projeto', 'Project name')}">${cmd('save', tr('Salvar', 'Save'), '')}</div>
  <div class="row"><select id="saved" aria-label="${tr('Projetos salvos', 'Saved projects')}"></select><button type="button" class="ghost" id="delete">${tr('Apagar', 'Delete')}</button></div>
  <h2>${tr('Levar para fora', 'Take it elsewhere')}</h2>
  <div class="row">${cmd('share', tr('Copiar link', 'Copy link'))}${cmd('export', tr('Exportar JSON', 'Export JSON'))}<label class="file">${tr('Importar JSON', 'Import JSON')}<input type="file" id="import" accept=".json,application/json"></label></div>
  <div class="row">${cmd('csv', tr('Dados do tiro (CSV)', 'Shot data (CSV)'))}${cmd('glb', tr('Modelo 3D (.glb)', '3D model (.glb)'))}${cmd('stl', tr('Modelo 3D (.stl)', '3D model (.stl)'))}</div>
  <h2>${tr('Documentação', 'Documentation')}</h2>
  <div class="row">${cmd('sheet', tr('Prancha A4/A3', 'A4/A3 sheet'))}${cmd('dxf', tr('Peças em DXF', 'Parts in DXF'))}${cmd('compare', tr('Comparar projetos', 'Compare designs'))}</div>
  <p class="muted">${tr('O link leva o projeto inteiro dentro dele; nada passa por um servidor.', 'The link carries the whole project inside it; nothing goes through a server.')}</p>
</div>

<main id="ws">
  <aside id="left" aria-label="${tr('Peças', 'Parts')}">
    <div id="free-panel" hidden>
      <div id="tools" role="toolbar" aria-label="${tr('Ferramentas do editor livre', 'Free editor tools')}"></div>
    </div>
    <h2>${tr('Peças', 'Parts')}</h2>
    <div id="tree"></div>
    <div class="panel-foot" id="tree-foot">
      <div id="add-tools" role="group" aria-label="${tr('Acrescentar peça', 'Add a part')}"><span>${tr('Acrescentar', 'Add')}</span>${cmd('add.bar', tr('Barra', 'Bar'))}${cmd('add.mass', tr('Massa', 'Mass'))}${cmd('add.rope', tr('Corda', 'Rope'))}${cmd('add.load', tr('Carga', 'Load'))}</div>
      ${cmd('show-all', tr('Mostrar todas', 'Show all'), 'ghost', 'hidden')}${cmd('restore', tr('Devolver peças retiradas', 'Put removed parts back'), 'ghost', 'hidden')}${cmd('to-free', tr('Copiar para o editor livre', 'Copy to the free editor'))}${cmd('new-sketch', tr('Novo esboço vazio', 'New empty sketch'))}${cmd('dock.bom', tr('Lista de materiais', 'Parts list'))}</div>
  </aside>
  ${sep('sep-l', 'l', tr('Largura do painel de peças', 'Width of the parts panel'))}

  <section id="stage" aria-label="${tr('Desenho', 'Drawing')}">
    <canvas id="machine" class="fill" role="img" aria-label="${tr('Desenho da máquina e animação do disparo. Clique numa peça para abrir a ficha dela. Clique numa cota para mudar a medida; roda para aproximar, arraste o fundo para mover.', 'Drawing of the machine and animation of the shot. Click a part to open its card. Click a dimension to change it; wheel to zoom, drag the background to pan.')}"></canvas>
    <canvas id="machine3d" class="fill" role="img" aria-label="${tr('Vista 3D da máquina e do disparo. Mouse: arraste para girar, roda para aproximar. Teclado: setas deslocam a câmera, Shift mais setas giram, mais e menos aproximam, 0 recentraliza; no modo Modelar, N escolhe o próximo nó, setas e PageUp ou PageDown o movem (Shift: passo fino), Enter confirma, Esc solta. Clique numa peça (sem arrastar) para abrir a ficha dela.', '3D view of the machine and the shot. Mouse: drag to turn, wheel to zoom. Keyboard: arrows pan the camera, Shift plus arrows turn it, plus and minus zoom, 0 recenters; in Model mode, N picks the next node, arrows and PageUp or PageDown move it (Shift: fine step), Enter confirms, Esc lets go. Click a part (without dragging) to open its card.')}" hidden></canvas>
    <div id="tags" aria-hidden="true"></div>
    <input type="number" id="dim-in" hidden>
    <div id="viewbar">
      <div class="seg" role="group" aria-label="${tr('Vista', 'View')}">${cmd('view.2d', '2D', '', 'data-view="2d"')}${cmd('view.3d', '3D', '', 'data-view="3d"')}</div>
      ${cmd('fit', icon('fit'), 'ghost icon-btn', 'id="fit"')}
      <button type="button" class="ghost" id="look-btn" popovertarget="look">${icon('cube')} <span>${tr('Exibição', 'Display')}</span></button>
      <span id="tools3d" role="toolbar" aria-label="${tr('Ferramentas de construção em 3D', '3D building tools')}" hidden>${tools3d()}</span>
    </div>
    <div id="look" popover aria-label="${tr('Exibição', 'Display')}">
      <h2>${tr('Cores do esforço', 'Load colors')}</h2>
      <select id="stress" aria-label="${tr('Mapa de tensões', 'Stress map')}"><option value="part" selected>${tr('Só na peça escolhida', 'Only on the chosen part')}</option><option value="now">${tr('Tensões no instante', 'Stresses at this instant')}</option><option value="max">${tr('Maiores tensões do tiro', 'Highest stresses of the shot')}</option><option value="cocked">${tr('Tensões com a máquina armada', 'Stresses with the machine cocked')}</option><option value="">${tr('Sem mapa de tensões', 'No stress map')}</option></select>
      <h2>${tr('Painéis', 'Panels')}</h2>
      <div class="row">${cmd('panel.left', tr('Peças', 'Parts'), 'ghost', 'aria-controls="left"')}${cmd('panel.right', tr('Propriedades', 'Properties'), 'ghost', 'aria-controls="right"')}</div>
      <div id="look3d" hidden>
      <h2>${tr('Olhar de', 'Look from')}</h2>
      <div class="seg" role="group">${cmd('look.side', tr('Lado', 'Side'), '')}${cmd('look.front', tr('Frente', 'Front'), '')}${cmd('look.top', tr('Topo', 'Top'), '')}${cmd('look.iso', tr('Isométrica', 'Isometric'), '')}</div>
      <h2>${tr('Projeção', 'Projection')}</h2>
      <div class="seg" role="group">${cmd('proj.persp', tr('Com perspectiva', 'Perspective'), '', 'data-proj="persp" aria-pressed="true"')}${cmd('proj.ortho', tr('Sem perspectiva', 'Parallel'), '', 'data-proj="ortho" aria-pressed="false"')}</div>
      <h2>${tr('Estilo', 'Style')}</h2>
      <div class="seg" role="group">${cmd('style.real', tr('Realista', 'Realistic'), '', 'data-style="real" aria-pressed="true"')}${cmd('style.tech', tr('Técnico', 'Technical'), '', 'data-style="tech" aria-pressed="false"')}</div>
      <h2>${tr('Corte', 'Section cut')}</h2>
      <div class="row"><select id="cut" aria-label="${tr('Plano de corte', 'Cut plane')}"><option value="">${tr('Sem corte', 'No cut')}</option><option value="z">${tr('Ao longo do tiro', 'Along the shot')}</option><option value="x">${tr('Através do tiro', 'Across the shot')}</option><option value="y">${tr('Horizontal', 'Horizontal')}</option></select><input type="range" id="cut-at" min="0" max="100" value="50" disabled aria-label="${tr('Posição do corte', 'Position of the cut')}"></div>
      <h2>${tr('Dispersão', 'Dispersion')}</h2>
      ${cmd('dispersion', tr('Dispersão de 40 tiros', 'Dispersion of 40 shots'), 'ghost', 'id="disp3d"')}
      </div>
    </div>
    <dl id="block" aria-label="${tr('Resultado do tiro', 'Shot result')}" aria-live="polite"></dl>
    <div id="corner"><div id="notes"><p id="err" role="alert"></p><p id="node3d" aria-live="polite"></p><p id="free-status" aria-live="polite" hidden></p></div>
      <div id="legend" class="heat" hidden><span id="legend-of"></span><i aria-hidden="true"></i><div aria-hidden="true"><b>0</b><b>${tr('metade', 'half')}</b><b>${tr('limite', 'limit')}</b></div></div></div>
  </section>
  <canvas id="flight" class="fill" role="img" title="${tr('Arraste sobre o voo para escolher o instante', 'Drag along the flight to pick the moment')}" aria-label="${tr('Trajetória do projétil no voo', 'Path of the projectile in flight')}"></canvas>

  ${sep('sep-d', 'd', tr('Altura do painel de resultados', 'Height of the results panel'))}
  <section id="dock" aria-label="${tr('Resultados do tiro', 'Shot results')}">
    <div class="dock-bar"><div role="tablist" id="dock-tabs" aria-label="${tr('Resultados do tiro', 'Shot results')}">
    ${([['results', tr('Resultados', 'Results')], ['charts', tr('Gráficos', 'Charts')], ['energy', tr('Energia', 'Energy')], ['structure', tr('Estrutura', 'Structure')], ['bom', tr('Materiais', 'Materials')]] as const).map(([k, l]) => `<button type="button" role="tab" id="tab-${k}" data-dock="${k}" aria-controls="pane-${k}" aria-selected="false">${l}</button>`).join('')}</div><button type="button" class="ghost icon-btn" id="dock-close" aria-label="${tr('Fechar', 'Close')}">${icon('x')}</button></div>
    <div role="tabpanel" id="pane-results" aria-labelledby="tab-results"><div id="stats"></div></div>
    <div role="tabpanel" id="pane-charts" aria-labelledby="tab-charts" hidden>
      <div class="charts">
        <canvas id="chart-speed" role="img" aria-label="${tr('Gráfico da velocidade do projétil', 'Chart of the projectile speed')}" height="190"></canvas>
        <canvas id="chart-force" role="img" aria-label="${tr('Gráfico das forças de reação', 'Chart of the reaction forces')}" height="190"></canvas>
      </div>
      <details id="data-table" hidden><summary>${tr('Ver dados dos gráficos (tabela)', 'See the chart data (table)')}</summary><div class="scroll"></div></details>
    </div>
    <div role="tabpanel" id="pane-energy" aria-labelledby="tab-energy" hidden><div class="energy"><div id="physics"></div><canvas id="chart-energy" role="img" aria-label="${tr('Gráfico de energia cinética ao longo do tempo', 'Chart of kinetic energy over time')}" height="190"></canvas></div></div>
    <div role="tabpanel" id="pane-structure" aria-labelledby="tab-structure" hidden><div id="structure"></div>
      <h2 id="forces-of"></h2>
      <div class="charts">
        <canvas id="chart-n" role="img" aria-label="${tr('Gráfico da força normal ao longo da barra', 'Chart of the axial force along the bar')}" height="190"></canvas>
        <canvas id="chart-v" role="img" aria-label="${tr('Gráfico da força cortante ao longo da barra', 'Chart of the shear force along the bar')}" height="190"></canvas>
        <canvas id="chart-m" role="img" aria-label="${tr('Gráfico do momento fletor ao longo da barra', 'Chart of the bending moment along the bar')}" height="190"></canvas>
      </div></div>
    <div role="tabpanel" id="pane-bom" aria-labelledby="tab-bom" hidden><div class="bom-head"><h2>${tr('Lista de materiais', 'Parts list')}</h2>${cmd('bom.csv', tr('Baixar CSV', 'Download CSV'))}${cmd('dxf', tr('Peças em DXF', 'Parts in DXF'))}${cmd('sheet', tr('Prancha A4/A3', 'A4/A3 sheet'))}${cmd('materials', tr('Meus materiais', 'My materials'))}</div><div id="bom"></div></div>
  </section>
  ${sep('sep-r', 'r', tr('Largura do painel de propriedades', 'Width of the properties panel'))}

  <aside id="right" aria-label="${tr('Propriedades', 'Properties')}">
    <div id="pane-props">
      <div id="result"><h2>${tr('Resultado', 'Result')}</h2><dl id="nums" class="nums"></dl><div id="warn" role="status"></div><div id="sim-part"></div>${cmd('dock.charts', tr('Gráficos e energia', 'Charts and energy'))}</div>
      <div id="inspector" hidden></div>
      <details id="general" open>
        <summary>${tr('Tiro, ar e quebra', 'Shot, air and breaking')}</summary>
        <p class="muted" id="general-tip">${tr('Clique numa peça, no desenho ou na lista, para mudar medidas e material. No modo Modelar, os círculos laranja se arrastam.', 'Click a part, in the drawing or in the list, to change its dimensions and material. In Model mode, the orange circles can be dragged.')}</p>
        <form id="params" onsubmit="return false"></form>
        <div class="group"><h2>${tr('Ruptura', 'Failure')}</h2>
          <select id="break" aria-label="${tr('Quebra das peças', 'Part failure')}"><option value="">${tr('Peças nunca quebram', 'Parts never break')}</option><option value="rupture">${tr('Quebram na ruptura (valores médios)', 'Break at rupture (mean values)')}</option><option value="design">${tr('Quebram no limite de projeto (NBR)', 'Break at the design limit (NBR)')}</option></select>
          <p class="muted">${tr('Uma peça que passa da resistência quebra e o tiro segue com os pedaços: até 5 quebras, e o alcance é o que a pedra fizer. Projeto: NBR 7190 / NBR 8800, cargas × 1,4.', 'A part that exceeds its strength breaks and the shot goes on with the pieces: up to 5 breaks, and the range is what the stone really does. Design: NBR 7190 / NBR 8800, loads × 1.4.')}</p>
        </div>
        <div class="group" id="opts3d" hidden><h2>${tr('Condições da vista 3D', '3D view conditions')}</h2>
          <label title="${tr('Vento soprando de lado (positivo = para a direita de quem olha o alvo). Empurra o projétil no voo e durante o giro.', 'Wind blowing sideways (positive = to the right when facing the target). It pushes the projectile in flight and during the swing.')}"><span>${tr('Vento lateral (m/s)', 'Crosswind (m/s)')}</span><input type="number" id="wind" value="0" step="1" min="-20" max="20"></label>
          <label title="${tr('Pino de soltura montado fora da linha central do braço: a funda puxa a pedra de lado e o tiro desvia.', "Release pin mounted off the arm's center line: the sling pulls the stone sideways and the shot drifts.")}"><span>${tr('Pino fora do centro (cm)', 'Pin off center (cm)')}</span><input type="number" id="pin" value="0" step="1" min="-50" max="50"></label>
          <label title="${tr('Gira a máquina inteira em torno da vertical (positivo = para a esquerda de quem olha o alvo): é como a equipe corrige o vento. O alcance e o desvio são medidos na linha do alvo.', 'Turns the whole machine about the vertical (positive = to the left when facing the target): it is how a crew corrects for wind. Range and drift are measured along the target line.')}"><span>${tr('Mira (°)', 'Aim (°)')}</span><input type="number" id="aim" value="0" step="0.5" min="-15" max="15"></label>
        </div>
        <div id="free-props"></div>
        ${cmd('about', tr('Como esta máquina funciona', 'How this machine works'), 'ghost', 'style="margin-top:12px"')}
      </details>
    </div>
    <div id="pane-opt" hidden>${optimizerPane()}</div>
  </aside>
</main>

<footer class="bar">
  ${cmd('play', tr('Disparar', 'Fire'), '', 'id="run"')}
  <div id="timeline"><div id="marks"></div><input type="range" id="time" min="0" max="1" step="0.001" value="0" aria-label="${tr('Instante do tiro', 'Moment of the shot')}"></div>
  <output id="clock" for="time">0 s</output>
  <select id="speed" aria-label="${tr('Velocidade da animação', 'Animation speed')}"><option value="1">${tr('Tempo real', 'Real time')}</option><option value="0.25" selected>${tr('Câmera lenta', 'Slow motion')}</option><option value="0.1">${tr('Bem devagar', 'Very slow')}</option></select>
</footer>
<nav id="phone" aria-label="${tr('Painéis', 'Panels')}">
  ${([['left', tr('Peças', 'Parts')], ['right', tr('Propriedades', 'Properties')], ['dock', tr('Gráficos', 'Charts')]] as const).map(([k, l]) => `<button type="button" data-phone="${k}">${l}</button>`).join('')}
</nav>

<dialog id="info-dlg" aria-labelledby="info-title"><form method="dialog"><button class="ghost close icon-btn" aria-label="${tr('Fechar', 'Close')}">${icon('x')}</button><h2 id="info-title"></h2><p id="info"></p></form></dialog>
<dialog id="mat-dlg" aria-labelledby="mat-title"><form method="dialog"><button class="ghost close icon-btn" formnovalidate aria-label="${tr('Fechar', 'Close')}">${icon('x')}</button><h2 id="mat-title">${tr('Meus materiais', 'My materials')}</h2><div id="mat-body"></div></form></dialog>
<dialog id="sheet-dlg" class="wide" aria-labelledby="sheet-title"><form method="dialog"><button class="ghost close icon-btn" aria-label="${tr('Fechar', 'Close')}">${icon('x')}</button><h2 id="sheet-title">${tr('Prancha', 'Drawing sheet')}</h2></form>
  <div class="doc-bar"><label>${tr('Papel', 'Paper')} <select id="sheet-paper"><option>A3</option><option>A4</option></select></label><label>${tr('Autor', 'Author')} <input type="text" id="sheet-author" maxlength="60" autocomplete="off"></label>
    <button type="button" id="sheet-print">${tr('Imprimir ou salvar PDF', 'Print or save PDF')}</button><button type="button" class="ghost" id="sheet-svg">${tr('Baixar SVG', 'Download SVG')}</button></div>
  <div class="scroll"><img id="sheet-img" alt=""></div><p class="muted">${tr('Para a escala valer no papel, imprima em 100 %, sem "ajustar à página".', 'For the scale to hold on paper, print at 100 %, without "fit to page".')}</p></dialog>
<dialog id="cmp-dlg" class="wide" aria-labelledby="cmp-title"><form method="dialog"><button class="ghost close icon-btn" aria-label="${tr('Fechar', 'Close')}">${icon('x')}</button><h2 id="cmp-title">${tr('Comparar projetos', 'Compare designs')}</h2></form>
  <div class="cmp">${['a', 'b'].map((k, i) => `<div><label><i class="key k${i}"></i><span class="sr">${i ? tr('Segundo projeto', 'Second design') : tr('Primeiro projeto', 'First design')}</span><select id="cmp-${k}"></select></label><canvas id="cmp-m${i}" height="220" role="img" aria-label="${tr('Máquina armada', 'Cocked machine')}"></canvas></div>`).join('')}</div>
  <div id="cmp-out" aria-live="polite"></div></dialog>
<dialog id="fea-dlg" aria-labelledby="fea-title"><form method="dialog"><button class="ghost close icon-btn" aria-label="${tr('Fechar', 'Close')}">${icon('x')}</button></form><h2 id="fea-title"></h2>
  <div class="fea"><div><div class="stage"><canvas id="fea-canvas" class="fill" role="img" aria-label="${tr('Peça em 3D, colorida pela carga', 'Part in 3D, colored by its load')}"></canvas></div>
    <div class="fea-bar"><button type="button" class="ghost" id="fea-whole">${tr('Peça inteira', 'Whole part')}</button><button type="button" class="ghost" id="fea-spot">${tr('Ponto mais fraco', 'Weakest point')}</button>
    <label>${tr('Deformação', 'Deflection')} <input type="range" id="fea-bend" min="0" max="100" value="50"> <output id="fea-factor" for="fea-bend"></output></label></div>
    <div class="heat"><span>${tr('Carga ÷ resistência', 'Load ÷ strength')}</span><i></i><div><span>0</span><span>½</span><span>1</span><span>&gt; 1</span></div></div></div>
  <div id="fea-info" aria-live="polite"></div></div></dialog>
<dialog id="palette" aria-label="${tr('Buscar comando ou medida', 'Find a command or value')}"><input type="text" id="palette-q" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" placeholder="${tr('Digite: funda, 3D, salvar…', 'Type: sling, 3D, save…')}" autocomplete="off" spellcheck="false"><ul id="palette-list" role="listbox"></ul></dialog>
<p id="tip" role="status" aria-live="polite" hidden></p>`;

// --- frame state: panel sizes and what is folded, kept between visits
const KEY = 'trebuchet.layout2';
interface Layout { l: number; r: number; d: number; left: boolean; right: boolean; dock: boolean; tab: DockTab }
const LIMITS = { l: [150, 420], r: [220, 560], d: [120, 560] } as const;
const layout: Layout = { l: 224, r: 356, d: 300, left: true, right: true, dock: false, tab: 'results' };
try {
  const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
  for (const k of ['l', 'r', 'd'] as const) if (typeof raw[k] === 'number' && Number.isFinite(raw[k])) layout[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], raw[k] as number));
  for (const k of ['left', 'right'] as const) if (typeof raw[k] === 'boolean') layout[k] = raw[k] as boolean;
} catch { /* no storage: defaults */ }

const $ = (id: string) => document.getElementById(id)!;
let onLayout = () => {};

function applyLayout() {
  const ws = $('ws');
  for (const k of ['l', 'r', 'd'] as const) ws.style.setProperty(`--size-${k}`, `${layout[k]}px`), $(`sep-${k}`).setAttribute('aria-valuenow', String(layout[k]));
  for (const k of ['left', 'right', 'dock'] as const) ws.toggleAttribute(`data-no-${k}`, !layout[k]);
  document.querySelectorAll<HTMLElement>('[data-dock]').forEach((b) => {
    const on = b.dataset.dock === layout.tab;
    b.setAttribute('aria-selected', String(on));
    b.setAttribute('aria-expanded', String(on && layout.dock));
    b.tabIndex = on ? 0 : -1;
    $(`pane-${b.dataset.dock}`).hidden = !on;
  });
  document.querySelector('[data-cmd="panel.left"]')?.setAttribute('aria-expanded', String(layout.left));
  document.querySelector('[data-cmd="panel.right"]')?.setAttribute('aria-expanded', String(layout.right));
  try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch { /* sizes last for this visit */ }
  onLayout();
}
export const togglePanel = (k: 'left' | 'right' | 'dock', on = !layout[k]) => ((layout[k] = on), applyLayout());
export const openDock = (tab: DockTab) => ((layout.tab = tab), (layout.dock = true), phoneTab('dock'), applyLayout());
export const phoneTab = (k: 'left' | 'right' | 'dock') => {
  $('ws').dataset.phone = k;
  document.querySelectorAll<HTMLElement>('[data-phone]:not(main)').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.phone === k)));
};

export function mountShell() {
  document.title = tr('Laboratório de Trebuchets', 'Trebuchet Lab');
  document.body.insertAdjacentHTML('afterbegin', html());
  mountLang($('lang'));
  phoneTab('right');

  for (const k of ['l', 'r', 'd'] as const) {
    const el = $(`sep-${k}`), [lo, hi] = LIMITS[k];
    el.setAttribute('aria-valuemin', String(lo));
    el.setAttribute('aria-valuemax', String(hi));
    const set = (v: number) => ((layout[k] = Math.round(Math.min(hi, Math.max(lo, v)))), applyLayout());
    let from: { p: number; v: number } | undefined;
    const at = (e: PointerEvent) => (k === 'd' ? e.clientY : e.clientX);
    el.addEventListener('pointerdown', (e) => (el.setPointerCapture(e.pointerId), (from = { p: at(e), v: layout[k] })));
    el.addEventListener('pointermove', (e) => from && set(from.v + (k === 'l' ? 1 : -1) * (at(e) - from.p)));
    for (const ev of ['pointerup', 'pointercancel']) el.addEventListener(ev, () => (from = undefined));
    el.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (d) e.preventDefault(), set(layout[k] + 16 * d * (k === 'l' ? 1 : -1));
    });
  }
  // a click on the open tab folds the dock away: more room for the drawing
  $('dock-tabs').addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).dataset.dock as DockTab | undefined;
    if (!t) return;
    if (layout.dock && layout.tab === t) togglePanel('dock', false);
    else openDock(t);
  });
  $('dock-close').addEventListener('click', () => togglePanel('dock', false));
  $('dock-tabs').addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (d) openDock(DOCK_TABS[(DOCK_TABS.indexOf(layout.tab) + d + DOCK_TABS.length) % DOCK_TABS.length]), $(`tab-${layout.tab}`).focus();
  });
  $('phone').addEventListener('click', (e) => {
    const k = (e.target as HTMLElement).dataset.phone as 'left' | 'right' | 'dock' | undefined;
    if (k) phoneTab(k), onLayout();
  });
  applyLayout();
}
// called when a panel opens, folds or changes size (the drawing follows its own box)
export const setLayoutListener = (f: () => void) => (onLayout = f);
