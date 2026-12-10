import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4777',
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (
              id.includes('globe.gl') ||
              id.includes('three-globe') ||
              id.includes('three-render-objects') ||
              id.includes('world-atlas') ||
              id.includes('topojson') ||
              id.includes('d3-')
            ) {
              return 'globe-vendor';
            }
            if (id.includes('/node_modules/three/') || id.includes('\\node_modules\\three\\')) {
              return 'three-vendor';
            }
            if (
              id.includes('react') ||
              id.includes('number-flow') ||
              id.includes('motion') ||
              id.includes('framer-motion') ||
              id.includes('lucide-react')
            ) {
              return 'ui-vendor';
            }
          }
          return undefined;
        }
      }
    }
  }
});
