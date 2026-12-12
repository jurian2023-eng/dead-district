import { defineConfig, devices } from '@playwright/test';

/**
 * Two servers:
 *  - :4173  dist-e2e/  (npm run build:e2e) – production build WITH the window.__DD__ test hook
 *  - :4174  dist/      (npm run build)     – the PUBLIC build, served under /dead-district/ exactly
 *                                            like GitHub Pages, without any debug hook
 *
 * Test categories (reported separately, never mixed up):
 *  - "chromium-*":          Chromium; "emulated-*" = Chromium device emulation (viewport/touch/DPR/UA)
 *  - "webkit-*":            Playwright WebKit (Linux build of the Safari engine) – NOT iOS Safari
 *  - real devices:          not automated (manual smartphone test, see README)
 */
const SUB = 'http://localhost:4174/dead-district/';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', trace: 'off' },
  webServer: [
    { command: 'node scripts/serve-static.mjs dist-e2e 4173 /', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 30_000 },
    { command: 'node scripts/serve-static.mjs dist 4174 /dead-district/', url: SUB, reuseExistingServer: true, timeout: 30_000 },
  ],
  projects: [
    {
      name: 'chromium-desktop',
      use: { browserName: 'chromium', viewport: { width: 1280, height: 720 }, launchOptions: { args: ['--use-gl=angle', '--ignore-gpu-blocklist'] } },
      testMatch: /(desktop|screenshots|occlusion|phase02)\.spec\.ts/,
    },
    { name: 'chromium-public-build', use: { browserName: 'chromium', baseURL: SUB, viewport: { width: 1280, height: 720 } }, testMatch: /public\.spec\.ts/ },
    { name: 'emulated-iphone-landscape', use: { ...devices['iPhone 13 landscape'], browserName: 'chromium' }, testMatch: /(mobile|occlusion|phase02-touch)\.spec\.ts/ },
    { name: 'emulated-ipad-landscape', use: { ...devices['iPad (gen 7) landscape'], browserName: 'chromium' }, testMatch: /mobile\.spec\.ts/ },
    { name: 'emulated-android-landscape', use: { ...devices['Pixel 7 landscape'], browserName: 'chromium' }, testMatch: /mobile\.spec\.ts/ },
    { name: 'webkit-desktop', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 720 } }, testMatch: /(webkit|phase02)\.spec\.ts/ },
    { name: 'webkit-iphone-landscape', use: { ...devices['iPhone 13 landscape'] }, testMatch: /(webkit|occlusion|phase02-touch)\.spec\.ts/ },
    { name: 'webkit-public-build', use: { ...devices['iPhone 13 landscape'], baseURL: SUB }, testMatch: /public\.spec\.ts/ },
  ],
});
