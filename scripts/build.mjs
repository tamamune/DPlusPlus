import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

const isWatch = process.argv.includes('--watch');

/**
 * manifest.json および静的アイコンを dist へコピーする
 */
function copyStaticAssets() {
  fs.mkdirSync(distDir, { recursive: true });
  fs.copyFileSync(
    path.join(rootDir, 'src', 'manifest.json'),
    path.join(distDir, 'manifest.json')
  );

  const srcIcons = path.join(rootDir, 'public', 'icons');
  const distIcons = path.join(distDir, 'icons');
  if (fs.existsSync(srcIcons)) {
    fs.mkdirSync(distIcons, { recursive: true });
    for (const file of fs.readdirSync(srcIcons)) {
      if (file.endsWith('.png')) {
        fs.copyFileSync(path.join(srcIcons, file), path.join(distIcons, file));
      }
    }
  }
}

/**
 * 拡張機能の全エントリ（UI / Background / Content Script）を順にビルドする
 */
async function runBuild() {
  console.log('[build] 1/3 Popup / Side Panel UI をビルド中...');
  await build({
    root: rootDir,
    base: './',
    plugins: [react()],
    build: {
      outDir: distDir,
      emptyOutDir: true,
      sourcemap: false,
      minify: 'esbuild',
      rollupOptions: {
        input: {
          popup: path.join(rootDir, 'popup.html'),
          sidepanel: path.join(rootDir, 'sidepanel.html'),
        },
        output: {
          entryFileNames: 'assets/[name]-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
    configFile: false,
  });

  console.log('[build] 2/3 Background Service Worker をビルド中...');
  await build({
    root: rootDir,
    plugins: [],
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      lib: {
        entry: path.join(rootDir, 'src', 'background', 'index.ts'),
        formats: ['es'],
        fileName: () => 'background.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    configFile: false,
  });

  console.log('[build] 3/3 Content Script (IIFE) をビルド中...');
  await build({
    root: rootDir,
    plugins: [react()],
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      lib: {
        entry: path.join(rootDir, 'src', 'content', 'index.ts'),
        name: 'DPlusContentScript',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    configFile: false,
  });

  copyStaticAssets();
  console.log('[build] 完了: dist/ に拡張機能を出力しました。');
}

async function main() {
  await runBuild();
  if (isWatch) {
    console.log('[watch] src/ の変更を監視しています...');
    let timer = null;
    let building = false;
    fs.watch(path.join(rootDir, 'src'), { recursive: true }, (_event, filename) => {
      if (!filename || building) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        building = true;
        console.log(`[watch] 変更検知 (${filename}) -> 再ビルド開始`);
        try {
          await runBuild();
        } catch (err) {
          console.error('[watch] ビルドエラー:', err);
        } finally {
          building = false;
        }
      }, 300);
    });
  }
}

main().catch((err) => {
  console.error('[build] 失敗:', err);
  process.exit(1);
});
