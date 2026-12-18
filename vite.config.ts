import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync, realpathSync } from 'node:fs';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const dependencyRoot = realpathSync(new URL('./node_modules', import.meta.url));
const appVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version as string;

export default defineConfig({
  plugins: [react()],
  define: { __NOTE_APP_VERSION__: JSON.stringify(appVersion) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  clearScreen: false,
  cacheDir: '.vite-cache',
  // Only crawl the app entry. Without this, the dependency scanner also walks every
  // HTML file under Resources/ (the bundled Draw.io engine) and dist/, which made
  // the first dev-server request take minutes.
  optimizeDeps: { entries: ['index.html'] },
  server: {
    port: 1420, strictPort: true, host: '127.0.0.1',
    fs: { allow: [projectRoot, dependencyRoot] },
    // Keep the dev watcher away from build output, Rust artifacts and the bundled
    // Draw.io engine (thousands of files) so the dev server starts instantly.
    watch: { ignored: ['**/target/**', '**/dist/**', '**/Resources/**', '**/.vite-cache/**', '**/*.log'] },
    proxy: {
      '/__note_rpc': 'http://127.0.0.1:14731',
      '/__note_drawio': 'http://127.0.0.1:14731',
    },
  },
  envPrefix: ['VITE_', 'TAURI_'],
  build: {
    outDir: 'dist/app',
    target: 'es2022',
    sourcemap: process.env.NOTE_BUILD_SOURCEMAPS === '1',
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (id.startsWith('\0') || id.includes('?') || !/\.[cm]?[jt]sx?$/.test(id)) return undefined;
          if (!id.includes('/node_modules/')) {
            const source = id.split('/src/').at(-1) ?? '';
            if (/^(api|store|styles|components\/common)\//.test(source)) return 'app-foundation';
            if (source.startsWith('components/editor/')) return 'note-editor';
            if (source.startsWith('components/workspace/')) return 'pages';
            if (source.startsWith('components/pad/')) return 'pad';
            if (source.startsWith('components/map/')) return 'map';
            return undefined;
          }
          const dependency = id.split('/node_modules/').at(-1) ?? '';
          if (/^(react|react-dom|scheduler)\//.test(dependency)) return 'react';
          if (/^(@tiptap\/|prosemirror-|linkifyjs\/)/.test(dependency)) return 'editor';
          if (dependency.startsWith('katex/')) return 'math';
          if (dependency.startsWith('@floating-ui/')) return 'floating';
          if (dependency.startsWith('@tauri-apps/')) return 'native';
          if (dependency.startsWith('lucide-react/')) return 'icons';
          return undefined;
        },
      },
    },
  },
});
