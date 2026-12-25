# Trebuchet Lab: documentação técnica
[![en](https://img.shields.io/badge/lang-en-red.svg)](TECHNICAL.md) [![pt-br](https://img.shields.io/badge/lang-pt--br-green.svg)](TECHNICAL.pt-br.md)

[Voltar ao README](../README.pt-br.md)

Simulador de trebuchets no navegador (Vite + TypeScript, sem servidor): 14 tipos de máquina, solver de corpos rígidos próprio em 2D e 3D, otimizador, editor livre e verificação estrutural com materiais brasileiros. Interface e guia em 6 idiomas: português, inglês, espanhol, francês, alemão e italiano.

**Online:** https://augustobosa.github.io/trebuchet/ (GitHub Pages; cada push na `main` roda os testes, faz o build e publica, via `.github/workflows/deploy.yml`).

```bash
npm install
npm run dev      # http://localhost:5173: início; `lab.html` é o simulador e `learn.html`, o guia
npm test         # vitest
npm run build    # tsc + vite build
```

Precisa de Node 20.19+ ou 22.12+ (exigência do Vite 8; o CI usa o 22).

## O que tem

- **14 tipos:** contrapeso fixo, articulado, floating arm, tração humana, whipper, walking arm, MURLIN, roda, F2K, FET, King Arthur, FAKA, mola e Fiffer. Mais um editor livre (corpos, juntas, cames, molas, roletes, espinhos).
- **Solver próprio** com restrições, contatos unilaterais (cordas que afrouxam, pés que descolam, rodas que pousam), atrito de mancal, arrasto, vento e funda com massa (bolsa + cordas, que ficam na funda na soltura). A versão 3D dá dispersão (elipses de 1σ/2σ), desvio lateral e exportação glb/stl.
- **Otimizador** (Nelder–Mead de 8 partidas em paralelo): alcance, eficiência, distância-alvo (e contrapeso mínimo para ela), desvio lateral e alcance robusto; braço de comprimento total fixo; varredura de material × bitola; fronteira alcance × força no eixo; teto de força na funda (projétil frágil); "What If" que compara a varredura com o melhor ângulo de soltura.
- **Estrutura:** toda peça é verificada, com mapa de tensões e gráficos N, V e M; as peças quebram durante o tiro e os pedaços seguem (ruptura ou critério de projeto NBR 8800 / madeira), com 27 madeiras (24 do IPT, mais Ipê e Cumaru do CIRAD e Maçaranduba pela EN 408), aços, alumínios e cordas.
- **Máquinas prontas:** toda peça das 14 aguenta pelo menos o dobro do que o próprio tiro exige, no critério de ruptura (`test/presets-hold.test.ts`); o critério de projeto é mais exigente, e a maioria não o atende.
- **Prancha A4/A3:** três vistas em escala, cotas, lista de materiais e carimbo, em SVG ou PDF pela impressão do navegador.
- **DXF:** desenho de corte de cada barra em milímetros, com os furos dos pinos.
- **Comparar projetos:** dois projetos lado a lado, com números e trajetórias.
- **Analisar peça:** elementos finitos 3D de uma barra, com o furo do eixo e as forças do pior instante do tiro.
- **Tela de projeto:** modos Modelar, Simular e Otimizar; árvore de peças, ficha da peça selecionada, linha do tempo do tiro e busca de comandos (Ctrl+K).
- **Montagem:** barras, massas e cordas a mais em qualquer máquina pronta, pórtico com abertura ajustável, ocultar e isolar, materiais próprios e lista de materiais com preço e CSV.
- **Compartilhar:** "Copiar link" põe o design inteiro no fragmento da URL (nada vai para servidor). Também há JSON e CSV.

## Validação

A física foi conferida contra fontes externas, e os testes guardam os números:

| Máquina | Fonte | Resultado |
|---|---|---|
| Articulado instrumentado (Aarhus) | Horsdal et al., arXiv:2502.19442, tabela 1 | aceleração inicial, ponto de soltura e alcance sem atrito dentro de 2%; atrito dos mancais pela eq. (8) do artigo (`test/horsdal.test.ts`) |
| Três máquinas otimizadas (viga uniforme) | Horsdal et al., tabela 4 | alcance dentro de 1%, energia dentro de 1% e eficiência dentro de 1 ponto; escala ×2 dá alcance ×2 (`test/horsdal.test.ts`) |
| Fiffer (First in Fright) | simulador dos próprios inventores (treygreer/treb) | soltura em 0,6780 s contra 0,6783 s (`test/fiffer.test.ts`) |

Limite conhecido: com atrito e ar e funda sem massa, o corpo rígido fica 13–18% acima dos tiros de campo de Horsdal, a mesma diferença que o artigo encontra no próprio cálculo ab initio. Cavalete flexível, incerteza da inércia e flexão da viga foram testados e não explicam (todos < 3%). A diferença está na velocidade de soltura; uma bolsa + cordas de ~85 g (massa não publicada) fecha 4 das 5 medições, mas os testes continuam sem ela. Nada foi ajustado para fechar a diferença.

Gap conhecido: só o articulado e o Fiffer têm validação externa. Para os outros 12 tipos não foi encontrada nenhuma máquina medida e publicada (com massas, geometria e alcance); eles se apoiam na conservação de energia, na igualdade 2D = 3D e em testes de consistência. O walking arm, o VLR, o Merlin e o BAKA foram pesquisados e fechados como não validáveis.

## Estrutura

`src/physics` (solver plano) · `src/physics3d` (solver 3D) · `src/presets.ts` (os tipos) · `src/optimize.ts` (otimizador) · `src/structure.ts`, `src/parts.ts`, `src/materials.ts` (peças e verificação) · `src/assembly.ts` (peças a mais) · `src/frame.ts` (pórtico) · `src/fea/` (elementos finitos) · `src/bom.ts`, `src/sheet.ts`, `src/dxf.ts` (lista de materiais, prancha, DXF) · `src/solids.ts` (forma das peças) · `src/render.ts` (2D) · `src/render3d.ts`, `src/stage3d.ts`, `src/materials3d.ts` (3D) · `src/main.ts`, `src/app/` (interface) · `src/i18n.ts`, `src/locales/` (idiomas) · `test/` (testes).

## Situação e ideias para o futuro

Finalizado em 25 de dezembro de 2026. O site continua no ar; não há data para o que segue.

- **Não conferido fora do navegador:** o DXF num programa de CAD, a prancha impressa em PDF, o glb/stl em outro programa 3D e a interface num celular de verdade (só no tamanho de celular, no computador).
- **Validação:** achar máquinas medidas e publicadas para os 12 tipos que não têm nenhuma.
- **Critério de projeto:** máquinas prontas que atendam também às normas de madeira e aço, não só à ruptura.
- **Traduções:** revisão por falantes nativos (es, fr, de, it).
- **Fora de propósito:** exportar STEP e IFC (pedem um núcleo CAD de vários MB), flexão de todas as peças durante o movimento e contato entre peças nos elementos finitos.
