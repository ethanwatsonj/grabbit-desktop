import { resolve } from 'path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

function webPreviewHtmlPlugin(): Plugin {
  return {
    name: 'grabbit-web-preview-html',
    enforce: 'pre',
    transformIndexHtml(html) {
      return html
        .replace(/<meta\s+http-equiv=["']Content-Security-Policy["'][\s\S]*?\/>/i, '')
        .replace('./src/main.tsx', './src/web/main.web.tsx')
    }
  }
}

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  resolve: {
    alias: {
      '@renderer': resolve(__dirname, 'src/renderer/src'),
      '@shared': resolve(__dirname, 'src/shared')
    }
  },
  server: {
    port: 5173,
    strictPort: false,
    fs: {
      allow: [__dirname]
    }
  },
  plugins: [webPreviewHtmlPlugin(), react()]
})
