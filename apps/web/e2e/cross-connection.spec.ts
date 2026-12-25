import { expect, test, type Page } from '@playwright/test';

// The values of a cabinet's sheet on their own page (ADR-089). The mock API
// (mock-cross-connection.ts) has one cabinet, CAB-1, with 13 boxes: 1–3 recorded, 4–13 not.

const PROJECT = '0f8fad5b-d9cb-469f-a165-70867728950e';

async function login(page: Page) {
  await page.goto('/ar/login');
  await page.getByLabel('البريد الإلكتروني').fill('pm@example.com');
  await page.getByLabel('كلمة المرور').fill('correct-password');
  await page.getByRole('button', { name: 'دخول' }).click();
  await expect(page).toHaveURL(/\/ar$/);
}

/** The page never scrolls sideways: only the box table scrolls, inside its own box. */
async function expectNoPageOverflow(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

test('a cabinet sheet opens from the cross-connection list and fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.goto(`/ar/projects/${PROJECT}/cross-connection`);
  await page.getByRole('link', { name: 'عرض الشيت CAB-1' }).click();

  await expect(page).toHaveURL(/\/cross-connection\/[0-9a-f-]{36}\?cabinet=CAB-1$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('شيت الكابينة CAB-1');
  await expect(page.getByRole('heading', { level: 2, name: 'بيانات الكابينة' })).toBeVisible();
  await expect(page.getByText('11 ناقص')).toBeVisible();

  const ports = page.getByRole('table', { name: 'البوكسات – البورتات' });
  await expect(ports.getByRole('rowheader')).toHaveCount(13);
  await expectNoPageOverflow(page);

  await page.getByRole('button', { name: 'البوكس', exact: true }).click();
  const box = page.getByRole('table', { name: 'البوكسات – البوكس' });
  await expect(box.getByRole('row', { name: /Box 1 \(CAB-1\/1\)/ })).toContainText(
    'شارع التجربة 1',
  );
  await expectNoPageOverflow(page);

  await page.getByRole('button', { name: 'الكابل والباندل' }).click();
  await expect(page.getByRole('table', { name: 'البوكسات – الكابل والباندل' })).toBeVisible();
  await expectNoPageOverflow(page);

  await page.getByRole('link', { name: /الرجوع للكروس كونكشن/ }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${PROJECT}/cross-connection$`));
});
