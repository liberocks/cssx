import { expect, test } from '@playwright/test';

import { frameworkVisualSuite } from '../shared/framework-visual';

frameworkVisualSuite('vite');

test('renders the migrated shadcn-compatible Button with CSSX styles and state', async ({ page }) => {
  await page.goto('/');

  const button = page.getByRole('button', { name: 'count is 0' });
  await expect(button).toHaveAttribute('data-cssx-probe', 'sx');
  await expect(button).toHaveCSS('background-color', 'rgb(24, 24, 27)');
  await expect(button).toHaveCSS('color', 'rgb(250, 250, 250)');
  await expect(button).toHaveCSS('height', '36px');

  await button.click();
  await expect(page.getByRole('button', { name: 'count is 1' })).toHaveCSS('scale', '1.05');
});
