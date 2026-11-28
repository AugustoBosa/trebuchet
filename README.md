# Laboratório de Trebuchets: simulador de trebuchet online

> **In English:** Free online trebuchet simulator and calculator. 14 machine types (fixed and hinged counterweight, floating arm, MURLIN, F2K, FAKA, Fiffer and more), custom rigid-body physics in 2D and 3D, sling with mass, range optimizer and structural check with real materials. Validated against published measurements. Runs in the browser, no server. Interface in Brazilian Portuguese.

Simulador de trebuchets no navegador (Vite + TypeScript, sem servidor): 14 tipos de máquina, solver de corpos rígidos próprio em 2D e 3D, otimizador, editor livre e verificação estrutural com materiais brasileiros.

**Online:** https://augustobosa.github.io/trebuchet/ (GitHub Pages; cada push na `main` roda os testes, faz o build e publica, via `.github/workflows/deploy.yml`).

```bash
npm install
npm run dev      # laboratório em http://localhost:5173 (a página `learn.html` explica a física)
npm test         # vitest
npm run build    # tsc + vite build
```

Precisa de Node 20.19+ ou 22.12+ (exigência do Vite 8; o CI usa o 22). No Windows, `atalhos/abrir.vbs` sobe o servidor escondido na porta 5190 (com `--host`, para abrir no celular na mesma rede) e abre o navegador com um duplo clique; `atalhos/parar-servidor.vbs` desliga.

## O que tem

- **14 tipos:** contrapeso fixo, articulado, floating arm, tração humana, whipper, walking arm, MURLIN, roda, F2K, FET, King Arthur, FAKA, mola e Fiffer. Mais um editor livre (corpos, juntas, cames, molas, roletes, espinhos).
- **Solver próprio** com restrições, contatos unilaterais (cordas que afrouxam, pés que descolam, rodas que pousam), atrito de mancal, arrasto, vento e funda com massa (bolsa + cordas, que ficam na funda na soltura). A versão 3D dá dispersão (elipses de 1σ/2σ), desvio lateral e exportação glb/stl.
- **Otimizador** (Nelder–Mead de 8 partidas em paralelo): alcance, eficiência, distância-alvo (e contrapeso mínimo para ela), desvio lateral e alcance robusto; braço de comprimento total fixo; varredura de material × bitola; fronteira alcance × força no eixo; teto de força na funda (projétil frágil); "What If" que compara a varredura com o melhor ângulo de soltura.
- **Estrutura:** as peças quebram durante o tiro (ruptura ou critério de projeto NBR 8800 / madeira), com 27 madeiras (24 do IPT, mais Ipê e Cumaru do CIRAD e Maçaranduba pela EN 408), aços, alumínios e cordas.
- **Compartilhar:** "Copiar link" põe o design inteiro no fragmento da URL (nada vai para servidor). Também há JSON e CSV.

## Validação

A física foi conferida contra fontes externas, e os testes guardam os números (veja `CHANGELOG.md`):

| Máquina | Fonte | Resultado |
|---|---|---|
| Articulado instrumentado (Aarhus) | Horsdal et al., arXiv:2502.19442, tabela 1 | aceleração inicial, ponto de soltura e alcance sem atrito dentro de 2%; atrito dos mancais pela eq. (8) do artigo (`test/horsdal.test.ts`) |
| Três máquinas otimizadas (viga uniforme) | Horsdal et al., tabela 4 | alcance dentro de 1%, energia dentro de 1% e eficiência dentro de 1 ponto; escala ×2 dá alcance ×2 (`test/horsdal.test.ts`) |
| Fiffer (First in Fright) | simulador dos próprios inventores (treygreer/treb) | soltura em 0,6780 s contra 0,6783 s (`test/fiffer.test.ts`) |

Limite conhecido: com atrito e ar e funda sem massa, o corpo rígido fica 13–18% acima dos tiros de campo de Horsdal, a mesma diferença que o artigo encontra no próprio cálculo ab initio. Cavalete flexível, incerteza da inércia e flexão da viga foram testados e não explicam (todos < 3%). A diferença está na velocidade de soltura; uma bolsa + cordas de ~85 g (massa não publicada) fecha 4 das 5 medições, mas os testes continuam sem ela. Nada foi ajustado para fechar a diferença.

Gap conhecido: só o articulado e o Fiffer têm validação externa. Para os outros 12 tipos não foi encontrada nenhuma máquina medida e publicada (com massas, geometria e alcance); eles se apoiam na conservação de energia, na igualdade 2D = 3D e em testes de consistência. O walking arm, o VLR, o Merlin e o BAKA foram pesquisados e fechados como não validáveis (veja `CHANGELOG.md`).

## Estrutura

`src/physics` (solver plano) · `src/physics3d` (solver 3D) · `src/presets.ts` (os tipos) · `src/optimize.ts` (otimizador) · `src/structure.ts`, `src/parts.ts`, `src/materials.ts` (peças e verificação) · `src/main.ts` (interface) · `test/` (testes).

O histórico de decisões e o que ficou de fora e por quê estão em `CHANGELOG.md`.
