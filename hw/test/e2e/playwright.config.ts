import { defineConfig, devices } from '@playwright/test';

// ทุก test ใช้ฐานข้อมูลเดียวกัน → รันตามลำดับใน worker เดียว
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts$/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['json', { outputFile: 'test-results/results.json' }]],
  use: {
    baseURL: process.env.BASE_URL ?? 'http://127.0.0.1:3430',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
});
