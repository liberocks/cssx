import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/cli.ts', 'src/agent-cli.ts', 'src/migrate.ts', 'src/migrate-cli.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  minify: true,
  shims: true,
  clean: true,
});
