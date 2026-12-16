import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Component tests opt into a DOM with a `// @vitest-environment jsdom` comment at the top.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/unit/**/*.test.{ts,tsx}', 'tests/integration/**/*.test.ts'],
  },
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
});
