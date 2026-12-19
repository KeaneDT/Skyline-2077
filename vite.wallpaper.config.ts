import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function makeFileProtocolSafe(): Plugin {
  return {
    name: 'skyline-wallpaper-file-protocol-safe',
    enforce: 'post',
    transformIndexHtml(html) {
      return html
        .replace(
          /<script\s+type="module"\s+crossorigin\s+src="([^"]+)"><\/script>/g,
          '<script defer src="$1"></script>',
        )
        .replace(
          /<script\s+type="module"\s+src="([^"]+)"><\/script>/g,
          '<script defer src="$1"></script>',
        )
        .replace(/\s+crossorigin(?:\s*=\s*"[^"]*")?/g, '');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), makeFileProtocolSafe()],
  define: {
    'import.meta.env.VITE_WALLPAPER': JSON.stringify('1'),
  },
  build: {
    outDir: 'dist-wallpaper',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: 'assets/skyline-wallpaper.js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
