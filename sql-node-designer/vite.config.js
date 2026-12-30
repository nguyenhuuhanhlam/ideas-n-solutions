import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' is fixed in config so a plain build works under the Pages subpath
export default defineConfig({
  base: './',
  plugins: [react()],
});
