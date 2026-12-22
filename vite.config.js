import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 打包成单个 HTML：双击即可离线运行，也便于直接发布。
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: { target: 'es2022', assetsInlineLimit: 1e8, chunkSizeWarningLimit: 4000 },
});
