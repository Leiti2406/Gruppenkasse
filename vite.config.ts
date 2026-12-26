import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

// Die fertige Seite darf nur mit sich selbst und mit Supabase sprechen
const csp = (api: string): Plugin => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta',
    injectTo: 'head-prepend',
    attrs: {
      'http-equiv': 'Content-Security-Policy',
      content: `default-src 'self'; connect-src ${api}; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'`,
    },
  }],
})

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), csp(loadEnv(mode, '.').VITE_SUPABASE_URL ?? 'https://*.supabase.co')],
  test: { testTimeout: 30_000 },
}) as object)
