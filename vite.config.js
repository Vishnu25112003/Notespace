import { cpSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Drawing fonts, so drawing works offline. Without the 13 MB Chinese one: such text shows in the phone's own font.
const drawingFonts = {
  name: 'drawing-fonts',
  apply: 'build',
  writeBundle({ dir }) {
    cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts', `${dir}/fonts`, { recursive: true, filter: f => !f.includes('Xiaolai') });
  },
};

export default defineConfig({ plugins: [react(), tailwindcss(), drawingFonts] });
