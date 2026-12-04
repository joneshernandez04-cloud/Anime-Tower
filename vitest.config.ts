import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'src/game/*.ts',
        'src/hooks/*.ts',
        'src/server/**/*.ts',
        'src/services/*.ts',
        'src/audio/*.ts',
      ],
      exclude: [
        'src/game/rules.test.ts',
        'src/game/types.ts',
        'src/game/roomTypes.ts',
        'src/audio/types.ts',
      ],
    },
  },
});
