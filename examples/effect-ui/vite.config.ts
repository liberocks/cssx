import cssx from '@cssxio/unplugin/vite';
import { defineConfig } from 'vite';

const theme = '@theme reference { --color-brand: #2c4f7c; }';

export default defineConfig({
  plugins: [cssx({ cssFileName: 'cssx.css', theme })],
});
