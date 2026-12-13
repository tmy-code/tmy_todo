import { defineConfig } from 'vitest/config';

// The security rules tests need the Firestore emulator: run them with `npm run test:rules`.
export default defineConfig({
  envDir: 'test/rules',
  test: {
    // Both suites reset the same emulator database.
    fileParallelism: false,
    include: ['test/rules/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20000,
  },
});
