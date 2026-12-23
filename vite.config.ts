import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// The app is served from https://<user>.github.io/<repo>/. Change this if the repo is renamed.
const BASE = '/poker-sessions/';

// Content Security Policy, added to the built page only (the dev server needs inline scripts and websockets).
// Scripts come only from the app itself. Network access is limited to the GitHub API (backup) and Frankfurter
// (public exchange rates), so a stolen token could not be sent to a server of an attacker's choice.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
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
    transformIndexHtml: (html) =>
      html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      ),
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
