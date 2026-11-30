import { defineConfig, devices } from '@playwright/test'

const chromiumLibPath = process.env.PLAYWRIGHT_LD_LIBRARY_PATH
// 本环境无法访问 Playwright 官方 CDN 时，可指向自备的 Chromium/Chrome 可执行文件。
const chromiumExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1500, height: 1100 },
        launchOptions: {
          ...(chromiumLibPath ? { env: { ...process.env, LD_LIBRARY_PATH: chromiumLibPath } } : {}),
          ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}),
        },
      },
    },
  ],
  webServer: process.env.E2E_NO_SERVER
    ? undefined
    : {
        command: 'npm run dev',
        url: 'http://127.0.0.1:5173',
        reuseExistingServer: true,
        timeout: 60_000,
      },
})
