import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Stamps the service worker's cache name with a hash of this build, so a new release replaces cached files. */
function swBuildId(): Plugin {
  return {
    name: 'sw-build-id',
    apply: 'build',
    closeBundle() {
      const dist = 'dist';
      const sw = join(dist, 'sw.js');
      if (!existsSync(sw)) return;
      const hash = createHash('sha256');
      for (const f of readdirSync(join(dist, 'assets')).sort()) hash.update(f);
      hash.update(readFileSync(join(dist, 'index.html')));
      writeFileSync(sw, readFileSync(sw, 'utf8').replaceAll('__BUILD_ID__', hash.digest('hex').slice(0, 12)));
    },
  };
}

export default defineConfig({
  // '/' locally; the GitHub Pages build sets BASE_PATH=/<repo>/ because the app lives under that folder.
  base: process.env.BASE_PATH || '/',
  plugins: [swBuildId()],
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
