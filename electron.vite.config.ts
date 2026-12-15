import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const debug = !!process.env.OPENRIG_DEBUG_BUILD // unminified, development React for diagnosing

export default defineConfig({
  main: { define: {
    'process.env.OPENRIG_MODELS_PACK_URL': JSON.stringify(process.env.OPENRIG_MODELS_PACK_URL ?? ''),
    'process.env.OPENRIG_DROPBOX_APP_KEY': JSON.stringify(process.env.OPENRIG_DROPBOX_APP_KEY ?? ''),
  } },
  preload: {},
  renderer: {
    plugins: [react()],
    ...(debug ? { mode: 'development', define: { 'process.env.NODE_ENV': '"development"' }, build: { minify: false } } : {})
  }
})
