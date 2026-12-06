import { defineConfig } from 'vite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// COOP/COEP are required by @zama-fhe/sdk for multi-threaded encryption (GDD §9.4).
const crossOriginIsolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig(({ mode }) => {
  const input: Record<string, string> = { main: resolve(__dirname, 'index.html') };
  const sandbox = resolve(__dirname, 'scene-sandbox.html');
  // Sandbox (owned by the scene workstream) ships only in non-production builds.
  if (mode !== 'production' && existsSync(sandbox)) input.sandbox = sandbox;
  return {
  server: { headers: crossOriginIsolation },
  preview: { headers: crossOriginIsolation },
  build: { target: 'es2022', rollupOptions: { input } },
  };
});
