import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The React dev server runs on :5173 and forwards API + image requests to the
// Node server on :4000, so the browser only ever talks to one origin.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
      '/uploads': 'http://localhost:4000',
    },
  },
});
