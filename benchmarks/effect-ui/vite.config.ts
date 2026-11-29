import cssx from '@cssxio/unplugin/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [cssx({ cssFileName: 'cssx.css', sourceMap: false })],
  build: { manifest: true, sourcemap: false },
});
