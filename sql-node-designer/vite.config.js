import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' ghi cố định trong config để build trần, chạy đúng ở subpath Pages
export default defineConfig({
  base: './',
  plugins: [react()],
});
