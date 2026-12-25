// The optimizer's static markup (behavior in ../optimizer-ui.ts).
import { tr } from '../i18n';

const help = () => `<details id="opt-help">
  <summary>${tr('Como usar o otimizador', 'How to use the optimizer')}</summary>
  <h3>${tr('O que ele faz', 'What it does')}</h3>
  <p>${tr('Procura, entre as variáveis que você liberar, os valores que dão o melhor resultado no objetivo escolhido. Cada tentativa é uma simulação completa do disparo. A busca (método Nelder–Mead) parte de <b>8 pontos em paralelo</b>: o projeto atual e 7 pontos espalhados pela faixa permitida. O que você não liberar fica fixo.', 'It searches, among the variables you free, for the values that do best on the chosen goal. Each try is a full simulation of the shot. The search (Nelder–Mead method) starts from <b>8 points in parallel</b>: the current design and 7 points spread over the allowed range. Whatever you do not free stays fixed.')}</p>
  <h3>${tr('Passo a passo', 'Step by step')}</h3>
  <ol>
    <li>${tr('<b>Monte o projeto base</b> no modo Modelar. Ele é a linha <i>atual</i> da tabela, o ponto de comparação.', '<b>Build the base design</b> in Model mode. It is the <i>current</i> row of the table, the point of comparison.')}</li>
    <li>${tr('<b>Escolha o objetivo.</b> <i>Alcance</i> maximiza a distância; <i>Eficiência</i>, a parte da energia que o projétil leva na soltura; <i>Distância-alvo</i> procura os valores que fazem o tiro cair onde você digitar (a tabela mostra o erro em metros).', '<b>Choose the goal.</b> <i>Range</i> maximizes distance; <i>Efficiency</i>, the share of energy the projectile carries at release; <i>Target distance</i> looks for the values that land the shot where you type (the table shows the miss in meters).')}</li>
    <li>${tr('<b>Com a vista 3D ligada</b>, tudo roda no motor 3D, com o seu vento e pino, e valem mais dois objetivos. <i>Desvio lateral mínimo</i> acerta a linha do alvo: libere <i>Pino fora do centro</i> ou, para vento forte, <i>Mira</i>. <i>Alcance robusto</i> é a média menos o desvio-padrão de 5 tiros (nominal, soltura ±2°, rajada de ±3 m/s) e prefere projetos que perdem pouco quando algo varia; custa 5 simulações por tentativa.', '<b>With the 3D view on</b>, everything runs on the 3D engine, with your wind and pin, and two more goals are available. <i>Minimum sideways drift</i> hits the target line: free <i>Pin off center</i> or, for strong wind, <i>Aim</i>. <i>Robust range</i> is the mean minus the standard deviation of 5 shots (nominal, release ±2°, gust of ±3 m/s) and prefers designs that lose little when something varies; it costs 5 simulations per try.')}</li>
    <li>${tr('<b>Marque as variáveis livres.</b> Comece com 2 ou 3: quanto mais variáveis, mais simulações e mais chance de parar num ótimo local. Ar e atrito não aparecem porque são condições, não escolhas de projeto.', '<b>Check the free variables.</b> Start with 2 or 3: more variables mean more simulations and more chance of stopping at a local optimum. Air and friction are not listed because they are conditions, not design choices.')}</li>
    <li>${tr('<b>(Opcional) Fixe o comprimento do braço.</b> <i>Distribuir o braço</i> mantém longo + curto = total, como uma viga que você vai cortar, e procura a melhor posição do eixo.', '<b>(Optional) Fix the arm length.</b> <i>Split the arm</i> keeps long + short = total, like a beam you are about to cut, and looks for the best axle position.')}</li>
    <li>${tr('<b>Clique em Otimizar e leia a tabela.</b> <i>melhor</i>, #2, #3… são ótimos locais diferentes. <i>achado</i> diz em quantas partidas a busca chegou ali: quanto maior, mais confiável. <i>Aplicar</i> copia os valores para o projeto.', '<b>Click Optimize and read the table.</b> <i>best</i>, #2, #3… are different local optima. <i>found</i> tells how many starts ended there: the higher, the more reliable. <i>Apply</i> copies the values to the design.')}</li>
  </ol>
  <h3>${tr('Como interpretar', 'How to read the result')}</h3>
  <ul>
    <li>${tr('Um único ótimo, achado por quase todas as partidas, é provavelmente o melhor da faixa. Vários pedem comparação: o maior número pode ser o mais sensível a erros de construção.', 'A single optimum, found by almost every start, is probably the best in the range. Several call for comparison: the largest number may be the most sensitive to building errors.')}</li>
    <li>${tr('Um valor encostado no limite do controle quer dizer que a busca queria ir além: libere outra variável ou aumente o braço.', 'A value against the limit of its control means the search wanted to go further: free another variable or lengthen the arm.')}</li>
    <li>${tr('Proporções extremas, ou um contrapeso que raspa o chão, podem não ser construíveis. Confira na animação.', 'Extreme proportions, or a counterweight scraping the ground, may not be buildable. Check the animation.')}</li>
  </ul>
  <h3>${tr('Outras buscas', 'Other searches')}</h3>
  <ul>
    <li>${tr('<b>Contrapeso mínimo para o alvo</b>: o menor contrapeso que chega à distância-alvo, com o resto do projeto como está.', '<b>Minimum counterweight for the target</b>: the smallest counterweight that reaches the target distance, with the rest of the design as it is.')}</li>
    <li>${tr('<b>Teto de força na funda</b>: limita a força sobre o projétil, útil para projéteis frágeis. Só no motor plano.', '<b>Sling force cap</b>: limits the force on the projectile, useful for fragile ones. Planar engine only.')}</li>
    <li>${tr('<b>Fronteira alcance × força no eixo</b>: repete a busca com tetos de 85, 70, 55, 40 e 30% da força no eixo e mostra quantos metros custa poupá-lo. Só no motor plano.', '<b>Range × axle force front</b>: repeats the search with caps of 85, 70, 55, 40 and 30% of the axle force and shows how many meters it costs to spare it. Planar engine only.')}</li>
    <li>${tr('<b>Varredura</b>: desenha o terreno em vez de procurar. Com dois eixos, um mapa de 16 × 12 pontos; com um, uma curva de 40. A faixa vai de 40% a 160% do valor atual; clique num ponto para aplicá-lo.', '<b>Sweep</b>: draws the terrain instead of searching. With two axes, a map of 16 × 12 points; with one, a curve of 40. The range goes from 40% to 160% of the current value; click a point to apply it.')}</li>
  </ul>
  <h3>${tr('Sem quebrar', 'Without breaking')}</h3>
  <p>${tr('Com <b>As peças não podem quebrar</b>, a busca respeita os materiais das fichas e para na borda do que aguenta. Para escolher também o material do braço, use <b>varrer</b> em Material e seção: cada material × bitola passa por uma triagem, os mais leves que aguentam são otimizados e a tabela lista os melhores. Se você tem uma peça de comprimento fixo, marque também <b>Distribuir o braço</b>.', 'With <b>Parts must not break</b>, the search respects the materials in the part cards and stops at the edge of what holds. To choose the arm material too, use <b>sweep</b> in Material and section: every material × size is screened, the lightest ones that hold are optimized and the table lists the best. If you have a piece of fixed length, also check <b>Split the arm</b>.')}</p>
</details>`;

const opts = (list: [string, string][]) => list.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');

export const optimizerPane = () => `<h2>${tr('Otimizar', 'Optimize')}</h2>${help()}
<fieldset id="opt" aria-label="${tr('Otimizar', 'Optimize')}">
  <label>${tr('Objetivo', 'Goal')}<select id="objective">${opts([['range', tr('Alcance', 'Range')], ['efficiency', tr('Eficiência', 'Efficiency')], ['target', tr('Distância-alvo', 'Target distance')], ['lateral', tr('Desvio lateral mínimo (3D)', 'Minimum sideways drift (3D)')], ['robust', tr('Alcance robusto (3D)', 'Robust range (3D)')]])}</select></label>
  <label id="opt-target-box">${tr('Distância-alvo (m)', 'Target distance (m)')}<input type="number" id="opt-target" value="100" min="1" step="1"></label>
  <label>${tr('Teto de força na funda, kN (opcional)', 'Sling force cap, kN (optional)')}<input type="number" id="opt-slingcap" min="0" step="0.5" placeholder="${tr('sem teto', 'no cap')}"></label>
  <h2>${tr('Variáveis livres', 'Free variables')}</h2>
  <div id="opt-vars"></div>
  <div id="opt-arm-box" class="group">
    <label class="chk"><input type="checkbox" id="opt-arm"> ${tr('Distribuir o braço entre longo e curto', 'Split the arm between long and short')}</label>
    <label>${tr('Comprimento total do braço (m)', 'Total arm length (m)')}<input type="number" id="opt-arm-total" step="0.05" min="0.3" max="27" disabled aria-describedby="opt-arm-hint"></label>
    <p class="muted" id="opt-arm-hint"></p>
  </div>
  <div id="opt-struct-box" class="group">
    <label class="chk"><input type="checkbox" id="opt-struct"> ${tr('As peças não podem quebrar', 'Parts must not break')}</label>
    <div class="row">
      <select id="opt-struct-mode" aria-label="${tr('Critério de quebra do otimizador', "Optimizer's failure criterion")}">${opts([['rupture', tr('critério de ruptura', 'rupture criterion')], ['design', tr('critério de projeto (NBR)', 'design criterion (NBR)')]])}</select>
      <label>${tr('FS mínimo', 'Minimum SF')}<input type="number" id="opt-fs" value="1" min="1" max="10" step="0.1"></label>
    </div>
    <label>${tr('Material e seção do braço', 'Arm material and section')}<select id="opt-mat">${opts([['', tr('os da ficha do braço', "those on the arm's card")], ['all', tr('varrer todos os materiais e bitolas comerciais', 'sweep all materials and stock sizes')], ['wood', tr('varrer só madeiras', 'sweep woods only')], ['metal', tr('varrer só metais', 'sweep metals only')]])}</select></label>
    <label>${tr('Bitolas otimizadas por material', 'Sizes optimized per material')}<input type="number" id="opt-keep" value="2" min="1" max="6" step="1"></label>
  </div>
  <div class="row"><button type="button" id="opt-run">${tr('Otimizar', 'Optimize')}</button><button type="button" class="ghost" id="opt-stop" hidden>${tr('Parar', 'Stop')}</button></div>
  <div class="row"><button type="button" class="ghost" id="opt-mincw">${tr('Contrapeso mínimo para o alvo', 'Minimum counterweight for the target')}</button><button type="button" class="ghost" id="opt-pareto">${tr('Fronteira alcance × força no eixo', 'Range × axle force front')}</button></div>
  <progress id="opt-progress" max="1" value="0" hidden aria-label="${tr('Progresso da otimização', 'Optimization progress')}"></progress>
  <p id="opt-status" class="muted" role="status" aria-live="polite"></p>
  <div id="opt-result"></div>
</fieldset>
<div class="group" id="sw-box">
  <h2>${tr('Varredura', 'Sweep')}</h2>
  <label>${tr('Eixo X', 'X axis')}<select id="sw-x"></select></label>
  <label>${tr('Eixo Y', 'Y axis')}<select id="sw-y"></select></label>
  <label class="chk"><input type="checkbox" id="sw-whatif"> ${tr('Comparar com o melhor caso (curva 1D): reotimiza o ângulo de soltura em cada ponto', 'Compare with the best case (1D curve): re-optimizes the release angle at each point')}</label>
  <div class="row"><button type="button" class="ghost" id="sw-run">${tr('Varrer', 'Sweep')}</button></div>
  <canvas id="sweep" role="img" aria-label="${tr('Mapa da varredura de parâmetros', 'Map of the parameter sweep')}" height="300" hidden></canvas>
</div>`;
