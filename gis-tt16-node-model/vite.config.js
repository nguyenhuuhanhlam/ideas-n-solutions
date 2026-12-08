import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Base ghi cố định trong config để bản GitHub Pages luôn nhận đúng asset.
export default defineConfig({
  plugins: [react()],
  base: '/ideas-n-solutions/gis-tt16-node-model/',
})
