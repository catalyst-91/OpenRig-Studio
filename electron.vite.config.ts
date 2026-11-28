import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const debug = !!process.env.OPENRIG_DEBUG_BUILD // unminified, development React for diagnosing

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react()],
    ...(debug ? { mode: 'development', define: { 'process.env.NODE_ENV': '"development"' }, build: { minify: false } } : {})
  }
})
