import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// No backend. The app talks to OpenRouter directly from the browser.
export default defineConfig({
  plugins: [react(), tailwindcss()],
});
