import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // During local work, API calls go to the server on port 3000.
    proxy: { '/api': 'http://localhost:3000' },
  },
});
