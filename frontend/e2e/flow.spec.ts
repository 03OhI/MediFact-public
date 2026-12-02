import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const sentence = '규칙적인 운동은 혈압 개선에 도움을 줄 수 있다.';
const article = `🙂 건강 소식입니다.\n${sentence}\n충분한 수면은 당뇨병 예방에 도움이 된다.`;
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test('article confirmation, real extraction, source highlight and session reload', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let posts = 0;
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().endsWith('/api/analyses')) posts += 1; });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('건강뉴스');
  await noOverflow(page);
  await page.screenshot({ path: info.outputPath('input.png'), fullPage: true });
  await page.screenshot({ path: info.outputPath('input-viewport.png') });
  await page.getByRole('textbox', { name: '기사 본문', exact: true }).fill(article);
  await page.getByRole('textbox', { name: '기사 제목 선택' }).fill('생활 습관과 건강에 관한 소식');
  await page.getByRole('button', { name: '입력 내용 확인' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('이 내용으로 시작할까요?');
  expect(posts).toBe(0);
  await page.getByRole('button', { name: '주장 후보 찾기' }).click();
  await expect(page.getByRole('checkbox', { name: '주장 1 선택' })).toBeVisible();
  expect(posts).toBe(1);
  const first = page.getByRole('checkbox', { name: '주장 1 선택' });
  await expect(first).not.toBeChecked();
  await first.check();
  await expect(page.getByText('1개 선택됨')).toBeVisible();
  await page.getByRole('button', { name: '원문 보기' }).first().click();
  await expect(page.locator('[data-testid="source-text"] mark')).toHaveText(sentence);
  await expect(page.locator('[data-testid="source-text"] mark')).toBeInViewport();
  await expect(page.getByTestId('source-text')).toHaveText(article);
  await expect(page.getByRole('button', { name: '문헌 검증 준비 중' })).toBeDisabled();
  await noOverflow(page);
  await page.screenshot({ path: info.outputPath('result.png'), fullPage: true });
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });
  const url = page.url();
  await page.reload();
  await expect(first).toBeVisible();
  await expect(first).not.toBeChecked();
  expect(page.url()).toBe(url);
  await page.getByRole('button', { name: '새 입력', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '기사 본문', exact: true })).toBeVisible();
  await page.goBack();
  await expect(first).toBeVisible();
  expect(errors).toEqual([]);
});

test('direct claim and zero-candidate article have distinct real API states', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('radio', { name: '주장 한 문장' }).check();
  await page.getByRole('textbox', { name: '확인할 주장' }).fill(sentence);
  await page.getByRole('button', { name: '입력 내용 확인' }).click();
  await page.getByRole('button', { name: '주장 확인하기' }).click();
  await expect(page.getByRole('heading', { name: '입력한 주장', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(page.getByText('적용 안 함', { exact: true })).toHaveCount(3);
  await page.reload();
  await expect(page.getByRole('listitem').filter({ hasText: '주장 확인' })).toHaveAttribute('aria-current', 'step');
  await page.getByRole('button', { name: '새 입력', exact: true }).click();
  await page.getByRole('radio', { name: '기사 본문', exact: true }).check();
  await page.getByRole('textbox', { name: '기사 본문', exact: true }).fill('오늘은 동네 도서관에서 책을 읽었습니다.');
  await page.getByRole('button', { name: '입력 내용 확인' }).click();
  await page.getByRole('button', { name: '주장 후보 찾기' }).click();
  await expect(page.getByRole('heading', { name: '검증할 주장 후보를 찾지 못했어요.' })).toBeVisible();
});

test('URL fallback preserves source, validation is editable, dialog supports keyboard', async ({ page }) => {
  await page.goto('/');
  const opener = page.getByRole('button', { name: '입력·데이터 처리 안내' });
  await opener.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(opener).toBeFocused();
  await page.getByRole('button', { name: '기사 URL', exact: true }).click();
  await expect(page.getByText('기사 가져오기는 준비 중이에요.')).toBeVisible();
  await page.getByRole('textbox', { name: '기사 주소' }).fill('https://example.org/news');
  await page.getByRole('button', { name: '본문 직접 입력하기' }).click();
  await expect(page.getByRole('textbox', { name: '출처 URL 선택' })).toHaveValue('https://example.org/news');
  await page.getByRole('button', { name: '입력 내용 확인' }).click();
  await expect(page.getByText('기사 본문을 입력해 주세요.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: '기사 본문', exact: true })).toBeFocused();
  await page.getByRole('textbox', { name: '기사 본문', exact: true }).fill(article);
  await page.getByRole('button', { name: '입력 내용 확인' }).click();
  await page.getByRole('textbox', { name: '기사 본문', exact: true }).fill(sentence);
  await page.getByRole('button', { name: '주장 후보 찾기' }).click();
  await expect(page.getByTestId('source-text')).toHaveText(sentence);
  await expect(page.getByRole('link', { name: '입력한 출처 열기' })).toHaveAttribute('href', 'https://example.org/news');
});

test('unavailable session and narrow viewport recovery', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#analysis=11111111-1111-4111-8111-111111111111');
  await expect(page.getByRole('heading', { name: '이 결과를 불러올 수 없어요' })).toBeVisible();
  await noOverflow(page);
  await page.getByRole('button', { name: '새로 입력하기' }).click();
  await expect(page.getByRole('textbox', { name: '기사 본문', exact: true })).toBeVisible();
  await noOverflow(page);
});

test('mobile menu returns dialog focus and starts input without losing the draft', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  const menu = page.getByRole('navigation', { name: '모바일 메뉴' });
  const help = menu.getByRole('button', { name: '이용 안내' });
  await help.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.screenshot({ path: info.outputPath('guide-sheet.png') });
  await page.keyboard.press('Escape');
  await expect(help).toBeFocused();
  await page.getByRole('button', { name: '주장 한 문장 입력', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '확인할 주장' })).toBeFocused();
  await page.getByRole('textbox', { name: '확인할 주장' }).fill(sentence);
  await page.getByRole('button', { name: '입력 내용 확인' }).click();
  await menu.getByRole('button', { name: '새 분석' }).click();
  await expect(page.getByRole('textbox', { name: '확인할 주장' })).toHaveValue(sentence);
  await expect(page.getByRole('textbox', { name: '확인할 주장' })).toBeFocused();
  await noOverflow(page);
});

test('keyboard focus keeps input above the mobile navigation', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  for (let index = 0; index < 16; index += 1) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.activeElement?.id === 'field-text')) break;
  }
  const field = page.getByRole('textbox', { name: '기사 본문', exact: true });
  await expect(field).toBeFocused();
  const inputBox = await field.boundingBox();
  const menuBox = await page.getByRole('navigation', { name: '모바일 메뉴' }).boundingBox();
  expect(inputBox!.y + 48).toBeLessThan(menuBox!.y);
});
