# Trebuchet Lab: technical documentation
[![en](https://img.shields.io/badge/lang-en-red.svg)](TECHNICAL.md) [![pt-br](https://img.shields.io/badge/lang-pt--br-green.svg)](TECHNICAL.pt-br.md)

[Back to README](../README.md)

Trebuchet simulator in the browser (Vite + TypeScript, no server): 14 machine types, custom rigid-body solver in 2D and 3D, optimizer, free-form editor and structural check with real materials. Interface and guide in 6 languages: English, Portuguese, Spanish, French, German and Italian.

**Online:** https://augustobosa.github.io/trebuchet/ (GitHub Pages; every push to `main` runs the tests, builds and deploys via `.github/workflows/deploy.yml`).

```bash
npm install
npm run dev      # http://localhost:5173: home page; `lab.html` is the simulator, `learn.html` the guide
npm test         # vitest
npm run build    # tsc + vite build
```

Requires Node 20.19+ or 22.12+ (Vite 8 requirement; CI uses 22).

## What's inside

- **14 types:** fixed counterweight, hinged counterweight, floating arm, traction, whipper, walking arm, MURLIN, wheel, F2K, FET, King Arthur, FAKA, spring and Fiffer. Plus a free-form editor (bodies, joints, cams, springs, rollers, pins).
- **Custom solver** with constraints, unilateral contacts (ropes that go slack, feet that lift off, wheels that land), bearing friction, drag, wind and a sling with mass (pouch + ropes, which stay with the sling at release). The 3D version gives dispersion (1σ/2σ ellipses), lateral deviation and glb/stl export.
- **Optimizer** (Nelder–Mead, 8 parallel starts): range, efficiency, target distance (and minimum counterweight for it), lateral deviation and robust range; fixed total arm length; material × gauge sweep; range × axle force frontier; sling force ceiling (fragile projectile); "What If" comparing the sweep with the best release angle.
- **Structure:** every part is checked, with a stress map and N, V and M diagrams; parts break during the shot and the pieces keep moving (ultimate strength or NBR 8800 / timber design criteria), with 27 woods (24 from IPT, plus Ipê and Cumaru from CIRAD and Maçaranduba per EN 408), steels, aluminums and ropes.
- **Ready-made machines:** every part of the 14 holds at least twice what its own shot asks, by the ultimate strength criterion (`test/presets-hold.test.ts`); the design criterion is stricter, and most of them do not meet it.
- **A4/A3 drawing sheet:** three views to scale, dimensions, parts list and title block, as SVG or as PDF through the browser's print dialog.
- **DXF:** cutting drawing of each bar in millimeters, with the pin holes.
- **Compare projects:** two projects side by side, with numbers and trajectories.
- **Analyze a part:** 3D finite elements on one bar, with the axle hole and the forces of the shot's worst instant.
- **Design workspace:** Model, Simulate and Optimize modes; parts tree, properties of the selected part, shot timeline and command search (Ctrl+K).
- **Assembly:** extra bars, masses and ropes on any ready-made machine, frame with adjustable spread, hide and isolate, custom materials, and a parts list with prices and CSV.
- **Share:** "Copy link" puts the whole design in the URL fragment (nothing goes to a server). JSON and CSV too.

## Validation

The physics was checked against external sources, and the tests lock in the numbers:

| Machine | Source | Result |
|---|---|---|
| Instrumented hinged counterweight (Aarhus) | Horsdal et al., arXiv:2502.19442, table 1 | initial acceleration, release point and frictionless range within 2%; bearing friction per eq. (8) of the paper (`test/horsdal.test.ts`) |
| Three optimized machines (uniform beam) | Horsdal et al., table 4 | range within 1%, energy within 1% and efficiency within 1 point; ×2 scale gives ×2 range (`test/horsdal.test.ts`) |
| Fiffer (First in Fright) | the inventors' own simulator (treygreer/treb) | release at 0.6780 s vs 0.6783 s (`test/fiffer.test.ts`) |

Known limit: with friction and air and a massless sling, the rigid body lands 13–18% above Horsdal's field shots, the same gap the paper finds in its own ab initio calculation. Flexible frame, inertia uncertainty and beam bending were tested and do not explain it (all < 3%). The gap is in release speed; a pouch + ropes of ~85 g (mass not published) closes 4 of the 5 measurements, but the tests stay without it. Nothing was tuned to close the gap.

Known gap: only the hinged counterweight and the Fiffer have external validation. For the other 12 types no measured, published machine (with masses, geometry and range) was found; they rely on energy conservation, 2D = 3D equality and consistency tests. The walking arm, VLR, Merlin and BAKA were researched and closed as not validatable.

## Structure

`src/physics` (planar solver) · `src/physics3d` (3D solver) · `src/presets.ts` (the types) · `src/optimize.ts` (optimizer) · `src/structure.ts`, `src/parts.ts`, `src/materials.ts` (parts and checks) · `src/assembly.ts` (extra parts) · `src/frame.ts` (frame) · `src/fea/` (finite elements) · `src/bom.ts`, `src/sheet.ts`, `src/dxf.ts` (parts list, drawing sheet, DXF) · `src/solids.ts` (part shapes) · `src/render.ts` (2D) · `src/render3d.ts`, `src/stage3d.ts`, `src/materials3d.ts` (3D) · `src/main.ts`, `src/app/` (interface) · `src/i18n.ts`, `src/locales/` (languages) · `test/` (tests).

## Status and ideas for the future

Finished on 25 December 2026. The site stays online; there is no date for what follows.

- **Not checked outside the browser:** the DXF in a CAD program, the drawing sheet printed to PDF, the glb/stl in another 3D program, and the interface on a physical phone (only at phone size on a computer).
- **Validation:** find measured and published machines for the 12 types that have none.
- **Design criterion:** ready-made machines that also meet the timber and steel design codes, not only the ultimate strength.
- **Translations:** a review by native speakers (es, fr, de, it).
- **Left out on purpose:** STEP and IFC export (they need a CAD kernel of several MB), bending of every part during the motion, and contact between parts in the finite element analysis.
