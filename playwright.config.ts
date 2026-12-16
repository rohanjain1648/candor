import { defineConfig, devices } from '@playwright/test';

const PORT = 3201;

// End-to-end tests run against a production build (`pnpm build` first) in mock mode: no API
// key is used and no credits are spent. They drive the installed Chrome with a fake camera.
export default defineConfig({
  testDir: './tests/e2e',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    permissions: ['camera'],
  },
  projects: [
    {
      name: 'chrome',
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chrome',
        launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
      },
    },
  ],
  webServer: {
    command: `pnpm next start --port ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { CLOTHSY_MODE: 'mock', MOCK_RENDER_MS: '1200' },
  },
});
