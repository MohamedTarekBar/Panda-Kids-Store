import { defineConfig, devices } from '@playwright/test';

// Runs against a started server (docker compose up, or the CI job): BASE_URL defaults to http://localhost:4000.
export default defineConfig({
  testDir: './tests',
  timeout: 45_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  projects: [
    { name: 'mobile', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], browserName: 'chromium' } },
  ],
  use: {
    baseURL: process.env.BASE_URL || 'http://localhost:4000',
    locale: 'ar-EG',
    screenshot: 'only-on-failure',
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
});
