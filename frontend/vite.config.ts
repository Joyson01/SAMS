import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), ...(process.env.DEV_HTTPS === 'true' ? [basicSsl()] : [])],
  server: {
    port: 5173,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        ws: true,
        target: `http://127.0.0.1:${process.env.BACKEND_PORT || '8000'}`,
        changeOrigin: true,
        secure: false,
      },
      '/outputs': {
        target: `http://127.0.0.1:${process.env.BACKEND_PORT || '8000'}`,
        changeOrigin: true,
        secure: false,
      },
      '/uploads': {
        target: `http://127.0.0.1:${process.env.BACKEND_PORT || '8000'}`,
        changeOrigin: true,
        secure: false,
      },
      '/processed': {
        target: `http://127.0.0.1:${process.env.BACKEND_PORT || '8000'}`,
        changeOrigin: true,
        secure: false,
      },
      '/ws': {
        target: `ws://127.0.0.1:${process.env.BACKEND_PORT || '8000'}`,
        ws: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    // Keep the avatar library out of the initial JavaScript download.
    assetsInlineLimit: (path) => path.includes('/student-avatars/') ? false : undefined,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'lucide-icons': ['lucide-react'],
          'qrcode-vendor': ['qrcode'],
        },
      },
    },
  },
});
