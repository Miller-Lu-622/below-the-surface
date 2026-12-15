import { defineConfig } from 'tsup';

// Inline the workspace package (TypeScript source); every npm dependency stays external.
export default defineConfig({
  entry: ['src/index.ts', 'src/seed.ts'],
  format: 'esm',
  target: 'node22',
  platform: 'node',
  clean: true,
  splitting: false,
  noExternal: [/^@bts\//],
  external: [/^(?!@bts\/)[a-z@]/],
});
