import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    env: { SQLITE_PATH: ':memory:', DATABASE_URL: '', KERNOVA_APP_KEY: 'kn_app_test', KERNOVA_MESSAGES_URL: 'https://kernova.test/messages', SESSION_SECRET: 'test-secret-test-secret-test-secret' },
  },
});
