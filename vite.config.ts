import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// The app is served from https://<user>.github.io/<repo>/. Change this if the repo is renamed.
const BASE = '/poker-sessions/';

// Content Security Policy, added to the built page only (the dev server needs inline scripts and websockets).
// What it does: only the app's own script and style files are used (nothing inline, no eval), and the page loads
// from and talks to no other server than the GitHub API (backup) and Frankfurter (public exchange rates).
// What it does not do: guarantee that a token cannot leave. A script that did run in the page could still post it
// to the GitHub API under another account, or navigate away with it. The protection is that no such script gets
// in. A policy in a <meta> tag also cannot forbid framing (that needs a response header, which GitHub Pages does
// not let a site set).
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://api.github.com https://api.frankfurter.dev",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function csp(): Plugin {
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml(html) {
      const after = '<meta charset="UTF-8" />';
      // Without this line the build would go on without a policy, and nothing would show that it is missing.
      if (!html.includes(after)) throw new Error(`index.html has no ${after} line to put the Content Security Policy after`);
      return html.replace(after, `${after}\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`);
    },
  };
}

const VERSION = [
  process.env.npm_package_version ?? 'dev',
  process.env.GITHUB_SHA?.slice(0, 7) ?? 'local',
  new Date().toISOString().slice(0, 10),
].join(' · ');

export default defineConfig({
  base: BASE,
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  plugins: [
    preact(),
    csp(),
    VitePWA({
      registerType: 'prompt', // never reload by itself: a form may be half filled in at the table
      injectRegister: false, // registered from src/main.tsx (no inline script, so the CSP holds)
      includeAssets: ['icons/apple-touch-icon.png'],
      manifest: {
        name: 'Poker Sessions',
        short_name: 'Sessions',
        description: 'Live cash-game session tracker',
        lang: 'en',
        display: 'standalone',
        orientation: 'portrait',
        start_url: BASE,
        scope: BASE,
        background_color: '#0b1712',
        theme_color: '#0b1712',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'],
        navigateFallback: 'index.html',
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
