import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // base tuong doi de chay duoi subpath GitHub Pages cua ideas-n-solutions
  base: './',
})