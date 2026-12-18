import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    // During local work, API calls go to the server (port 3000 unless API_PORT says otherwise).
    proxy: { '/api': `http://localhost:${process.env.API_PORT ?? 3000}` },
  },
});
