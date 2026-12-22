import { devices } from '@playwright/test';
import { withGuidepup } from '@guidepup/playwright';

export default withGuidepup({
  testDir: '.', timeout: 6 * 60 * 1000, retries: 1, reporter: 'list',
  projects: [{ name: 'chrome', use: { ...devices['Desktop Chrome'], headless: false } }],
});
