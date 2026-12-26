import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ["dist/**","public/preview/design-reference/**","wiki-worker-output/**","public/assets/wrapped/vendor/**","background-backups/**",".wrangler/**","**/*.cjs","public/assets/skinview3d.js"] },
  js.configs.recommended,
  { languageOptions: { ecmaVersion: 2022, sourceType: 'module' } },
  {
    files: ["public/**/*.js", "tools/**/*.js"],
    languageOptions: { globals: { ...globals.browser } }
  },
  {
    files: ["public/assets/wrapped/wrapped-story.js"],
    languageOptions: { globals: { skinview3d: 'readonly' } }
  },
  {
    files: ["functions/**/*.js", "cloudflare/competition-jobs/**/*.js", "cloudflare/community-sync/**/*.js"],
    languageOptions: { globals: { ...globals.worker, AbortController: 'readonly', structuredClone: 'readonly' } }
  },
  {
    files: ["scripts/**/*.mjs", "tests/**/*.mjs", "wiki-worker/**/*.mjs", "cloudflare/market-api/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, WebSocket: 'readonly' } }
  },
  {
    files: ["wiki-worker/*.js"],
    languageOptions: { globals: { ...globals.browser, mw: 'readonly' } }
  },
  {
    files: ["functions/lib/appeal-attachments.js", "functions/lib/appeal-content.js", "functions/lib/gallery.js"],
    rules: {"no-control-regex":"off"}
  },
  {
    files: ["wiki-worker/validate-live-mobile-sidebar-webkit.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } }
  },
  {
    files: ["cloudflare/market-alerts/*.js"],
    languageOptions: { globals: { ...globals.worker } }
  },
];
