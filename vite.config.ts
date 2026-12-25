import { defineConfig } from 'vite';

// three pages: the front page (index), the simulator (lab) and the guide (learn)
export default defineConfig({
  base: './', // relative asset paths: the build works under any subpath (GitHub Pages serves it at /<repo>/)
  build: { rollupOptions: { input: { index: 'index.html', lab: 'lab.html', learn: 'learn.html' } }, chunkSizeWarningLimit: 750 }, // 750 kB: the lazy 3D chunk is three.js itself (~690 kB with its add-ons), nothing of ours to split
  test: { include: ['test/**/*.test.ts'], testTimeout: 30000 }, // not the copies in .claude/worktrees; the physics tests are CPU-heavy (5 s tripped on a busy machine and would on a CI runner)
});
