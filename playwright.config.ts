import { defineConfig, devices } from '@playwright/test';

// E2E tests run against the PRODUCTION build (vite preview).
// NOTE: "mobile" projects are Chromium device emulations (viewport, touch, DPR, UA) –
// they are NOT tests on real phones/tablets.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off',
    launchOptions: { args: ['--use-gl=angle', '--ignore-gpu-blocklist'] },
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
  projects: [
    { name: 'desktop-chromium', use: { viewport: { width: 1280, height: 720 } }, testIgnore: /mobile\.spec\.ts/ },
    {
      name: 'emulated-iphone-landscape',
      use: { ...devices['iPhone 13 landscape'], browserName: 'chromium' },
      testMatch: /mobile\.spec\.ts/,
    },
    {
      name: 'emulated-ipad-landscape',
      use: { ...devices['iPad (gen 7) landscape'], browserName: 'chromium' },
      testMatch: /mobile\.spec\.ts/,
    },
    {
      name: 'emulated-android-landscape',
      use: { ...devices['Pixel 7 landscape'], browserName: 'chromium' },
      testMatch: /mobile\.spec\.ts/,
    },
  ],
});
