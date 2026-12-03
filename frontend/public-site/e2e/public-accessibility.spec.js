/* Playwright browser checks for public navigation, responsive layouts, inquiry states, approved map content and keyboard accessibility. */
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';

const screenshots = resolve('node_modules/.cache/public-accessibility-screenshots');

test.beforeAll(async () => mkdir(screenshots, { recursive: true }));

// Collects requests that leave the expected test origin.
async function recordExternalRequests(page, origin) {
  const external = [];
  page.on('request', (request) => {
    if (new URL(request.url()).origin !== origin) external.push(request.url());
  });
  return external;
}

// Sets the deterministic inquiry fixture outcome before a browser case.
async function resetMock(page, outcome) {
  const response = await page.request.get(`http://127.0.0.1:4186/__fixture/reset?outcome=${outcome}`);
  expect(response.ok()).toBeTruthy();
}

// Fills a fictional inquiry and grants the explicit contact checkbox required for submission.
async function fillValidInquiry(page, email) {
  await page.getByLabel('Your name').fill('Fictional Browser Visitor');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('What would you like us to know?').fill('This is a local fictional browser acceptance check.');
  await page.getByLabel(/may contact me about this inquiry/).check();
}

test('desktop: skip link, keyboard order and visible focus; no external requests or overflow', async ({ page }) => {
  const external = await recordExternalRequests(page, 'http://127.0.0.1:4185');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page).toHaveTitle(/Solomon Rise & Care Association/);
  await expect(page.getByText(/LOCAL REVIEW SAMPLE/)).toHaveCount(0);

  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement.className)).toBe('skip-link');
  expect(await page.evaluate(() => getComputedStyle(document.activeElement).top)).toBe('12px');
  expect(await page.evaluate(() => document.activeElement.matches(':focus-visible'))).toBeTruthy();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();

  await page.reload();
  const expectedOrder = ['Skip to content', 'SR&C home', 'About', 'Our work', 'Impact', 'Contact', 'Offer support', 'Staff sign in'];
  await page.locator('.skip-link').focus();
  const actualOrder = ['Skip to content'];
  for (let index = 1; index < expectedOrder.length; index += 1) {
    await page.keyboard.press('Tab');
    actualOrder.push(await page.evaluate(() => {
      const element = document.activeElement;
      return element.getAttribute('aria-label') || element.innerText.trim().replaceAll('↗', '').replace(/\s+/g, ' ').trim();
    }));
  }
  expect(actualOrder).toEqual(expectedOrder);
  expect(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle)).not.toBe('none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.screenshot({ path: resolve(screenshots, 'desktop-home-1440.png'), fullPage: true });
  expect(external).toEqual([]);
});

test('wide desktop: homepage work, support, and footer labels retain readable width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  const dimensions = await page.evaluate(() => {
    const width = (selector) => document.querySelector(selector)?.getBoundingClientRect().width ?? 0;
    return {
      pillars: [...document.querySelectorAll('.home-program-card')].map((card) => {
        const { top, width } = card.getBoundingClientRect();
        return { top, width };
      }),
      support: width('.support-path'),
      staff: width('.site-footer nav a[href="/staff/sign-in"]'),
    };
  });
  expect(dimensions.pillars).toHaveLength(3);
  for (const pillar of dimensions.pillars) {
    expect(pillar.top).toBe(dimensions.pillars[0].top);
    expect(pillar.width).toBeGreaterThan(300);
  }
  expect(dimensions.support).toBeGreaterThan(500);
  expect(dimensions.staff).toBeGreaterThan(50);
  await expect(page.locator('.site-footer nav a[href="/staff/sign-in"]')).toHaveCSS('white-space', 'nowrap');
});

test('mobile: menu announces state, closes with stable focus and selected link reaches main', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.screenshot({ path: resolve(screenshots, 'mobile-home-390.png'), fullPage: true });
  const menu = page.locator('.menu-toggle');
  const nav = page.locator('#primary-nav');
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByRole('link', { name: 'About' })).toBeHidden();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(menu).toBeFocused();
  await menu.press('Space');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByRole('link', { name: 'About' })).toBeVisible();
  await page.screenshot({ path: resolve(screenshots, 'mobile-menu-open-390.png'), fullPage: false });

  await nav.getByRole('link', { name: 'Our work' }).press('Enter');
  await expect(page).toHaveURL(/\/work$/);
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#main')).toBeFocused();
  await expect(nav.getByRole('link', { name: 'About' })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();

  await menu.focus();
  await menu.press('Space');
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await menu.press('Space');
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Tab');
  expect(await page.locator('#primary-nav a:focus').count()).toBe(0);
});

test('support links open the three correctly prefilled inquiry paths', async ({ page }) => {
  await page.goto('/');
  for (const [kind, interest] of [['donor', 'donation'], ['university', 'university'], ['business', 'business']]) {
    const link = page.locator(`a[href="/inquire?type=${kind}"]`).first();
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/inquire\\?type=${kind}$`));
    await expect(page.locator(`#interest-${interest}`)).toBeChecked();
    await page.goto('/');
  }
});

test('staff link reaches the unified sign-in route without login attempt', async ({ page }) => {
  await page.route('**/*', (route) => new URL(route.request().url()).origin === 'http://127.0.0.1:3088'
    ? route.continue()
    : route.abort());
  await page.goto('http://127.0.0.1:3088/');
  const signIn = page.locator('.site-header').getByRole('link', { name: 'Staff sign in' });
  await expect(signIn).toHaveAttribute('href', '/staff/sign-in');
  await signIn.click();
  await expect(page).toHaveURL('http://127.0.0.1:3088/staff/sign-in');
  await expect(page.locator('form')).toBeVisible();
});

test('mobile inquiry layout has no horizontal overflow and unset endpoint never posts', async ({ page }) => {
  const external = await recordExternalRequests(page, 'http://127.0.0.1:4185');
  const postRequests = [];
  page.on('request', (request) => { if (request.method() === 'POST') postRequests.push(request.url()); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/inquire?type=donor');
  await expect(page.getByRole('status')).toContainText('will not send or save your information');
  await expect(page.locator('#interest-donation')).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await fillValidInquiry(page, 'visitor@example.invalid');
  await page.getByRole('button', { name: 'Submission unavailable' }).click();
  await expect(page.getByRole('alert')).toContainText('has not been sent');
  await expect(page.locator('#inquiry-name')).toHaveValue('Fictional Browser Visitor');
  await expect(page.locator('#inquiry-email')).toHaveValue('visitor@example.invalid');
  await expect(page.getByRole('heading', { name: 'Thank you for reaching out.' })).toHaveCount(0);
  expect(postRequests).toEqual([]);
  expect(external).toEqual([]);
  await page.screenshot({ path: resolve(screenshots, 'mobile-inquiry-unconfigured-390.png'), fullPage: true });
});

test('required inquiry errors are connected to their controls', async ({ page }) => {
  await resetMock(page, 'success');
  await page.goto('http://127.0.0.1:4186/inquire');
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  const associations = [
    ['#inquiry-name', 'error-name'],
    ['#inquiry-email', 'error-email'],
    ['#interest-donation', 'error-supportInterests'],
    ['#inquiry-message', 'error-message'],
    ['#consentToContact', 'error-consentToContact'],
  ];
  for (const [selector, errorId] of associations) {
    const control = page.locator(selector);
    await expect(control).toHaveAttribute('aria-invalid', 'true');
    await expect(control).toHaveAttribute('aria-describedby', errorId);
    await expect(page.locator(`#${errorId}`)).toBeVisible();
  }
  await expect(page.locator('#inquiry-name')).toHaveAttribute('required', '');
  await expect(page.locator('#inquiry-email')).toHaveAttribute('required', '');
  await expect(page.locator('#inquiry-message')).toHaveAttribute('required', '');
  await expect(page.getByRole('group', { name: /Select at least one option/ })).toBeVisible();
  await expect(page.locator('#consentToContact')).toHaveAttribute('required', '');
  await expect(page.getByRole('status')).toContainText('Please check the fields marked above');
});

test('local fixture failure preserves values and never shows saved success', async ({ page }) => {
  await resetMock(page, 'failure');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:4186/inquire?type=business');
  await fillValidInquiry(page, 'failure@example.invalid');
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByRole('alert')).toContainText('We could not confirm your inquiry');
  await expect(page.locator('#inquiry-name')).toHaveValue('Fictional Browser Visitor');
  await expect(page.locator('#inquiry-email')).toHaveValue('failure@example.invalid');
  await expect(page.locator('#interest-business')).toBeChecked();
  await expect(page.getByRole('heading', { name: 'Thank you for reaching out.' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  const fixtureState = await (await page.request.get('http://127.0.0.1:4186/__fixture/status')).json();
  expect(fixtureState).toEqual({ outcome: 'failure', postCount: 1 });
  await page.screenshot({ path: resolve(screenshots, 'desktop-inquiry-failure-1440.png'), fullPage: true });
});

test('local fixture success is isolated and only illustrates the frontend response state', async ({ page }) => {
  await resetMock(page, 'success');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('http://127.0.0.1:4186/inquire?type=university');
  await fillValidInquiry(page, 'success@example.invalid');
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByRole('heading', { name: 'Thank you for reaching out.' })).toBeVisible();
  const fixtureState = await (await page.request.get('http://127.0.0.1:4186/__fixture/status')).json();
  expect(fixtureState).toEqual({ outcome: 'success', postCount: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.screenshot({ path: resolve(screenshots, 'mobile-inquiry-local-success-390.png'), fullPage: true });
});

test('production impact map loads the default feed and stays keyboard-usable at both widths', async ({ page }) => {
  await page.route('**/api/public/impact', route => route.fulfill({ json: { items: [] } }));
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    const feed = page.waitForResponse(response => response.url() === 'http://127.0.0.1:4185/api/public/impact');
    await page.goto('/impact');
    expect((await feed).ok()).toBeTruthy();
    await expect(page.getByRole('heading', { name: 'A closer look at where work is happening.' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('No locations have been approved for public sharing yet');
    await expect(page.locator('.impact-map__leaflet')).toBeVisible();
    await expect(page.locator('.impact-map__marker, .impact-map__location')).toHaveCount(0);
    await expect(page.getByText(/LOCAL QA ONLY|PRIVATE QA RECORD|fictional/i)).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(page.locator('.skip-link')).toBeFocused();
    if (viewport.width === 390) {
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(page.locator('.menu-toggle')).toBeFocused();
      await page.locator('.menu-toggle').press('Space');
      await expect(page.locator('.menu-toggle')).toHaveAttribute('aria-expanded', 'true');
    } else {
      await page.keyboard.press('Enter');
      await expect(page.locator('#main')).toBeFocused();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  }
});

test('local impact fixture filters to valid public items and keeps map, list, detail and links aligned', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:4187/impact');
  const map = page.locator('.impact-map');
  await expect(map.getByRole('heading', { name: 'LOCAL QA ONLY: Education support' })).toBeVisible();
  await expect(map.getByRole('heading', { name: 'LOCAL QA ONLY: Community garden' })).toHaveCount(0);
  await expect(map.locator('.impact-map__marker')).toHaveCount(2);
  await expect(map.locator('.impact-map__location')).toHaveCount(2);
  await expect(map.getByText(/PRIVATE QA RECORD|UNAPPROVED QA RECORD|OUTSIDE QA RECORD|UNKNOWN QA RECORD|DUPLICATE QA RECORD/)).toHaveCount(0);
  await expect(map.locator('.impact-map__detail a')).toHaveAttribute('href', '/work/education');

  await map.getByRole('button', { name: /Education support.*Generalized island test area.*Project/ }).press('Enter');
  await expect(map.locator('.leaflet-popup')).toContainText('LOCAL QA ONLY: Education support');
  await map.locator('.impact-map__marker').nth(1).focus();
  await map.locator('.impact-map__marker').nth(1).press('Space');
  await expect(map.getByRole('heading', { name: 'LOCAL QA ONLY: Community garden' })).toBeVisible();
  await expect(map.locator('.impact-map__detail img')).toHaveAttribute('alt', 'Fictional illustration used to verify the local map image slot.');
  await expect(map.locator('.impact-map__detail img')).toHaveAttribute('src', '/__fixture/local-illustration.svg');
  await expect(map.locator('.impact-map__marker').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(map.locator('.leaflet-popup').filter({ hasText: 'LOCAL QA ONLY: Community garden' })).toBeVisible();
  await map.getByRole('button', { name: 'Projects' }).click();
  await expect(map.locator('.impact-map__marker')).toHaveCount(1);
  await expect(map.locator('.impact-map__location')).toHaveCount(1);
  await expect(map.getByRole('heading', { name: 'LOCAL QA ONLY: Education support' })).toBeVisible();
  await map.getByRole('button', { name: 'Businesses' }).click();
  await expect(map.locator('.impact-map__marker')).toHaveCount(1);
  await expect(map.getByRole('heading', { name: 'LOCAL QA ONLY: Community garden' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.screenshot({ path: resolve(screenshots, 'impact-fixture-desktop-1440.png'), fullPage: true });
  await page.reload();
  await expect(map.getByRole('heading', { name: 'LOCAL QA ONLY: Education support' })).toBeVisible();
  await expect(map.locator('.impact-map__marker')).toHaveCount(2);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.screenshot({ path: resolve(screenshots, 'impact-fixture-mobile-390.png'), fullPage: true });
});

test('impact map separates empty-feed state from failed and malformed feed states without fallback', async ({ page }) => {
  for (const [outcome, state, message] of [
    ['empty', 'status', 'No locations have been approved for public sharing yet'],
    ['error', 'alert', 'temporarily unavailable'],
    ['malformed', 'alert', 'temporarily unavailable'],
  ]) {
    const configured = await page.request.get(`http://127.0.0.1:4187/__fixture/set?outcome=${outcome}`);
    expect(configured.ok()).toBeTruthy();
    await page.goto('http://127.0.0.1:4187/impact');
    const announcement = page.getByRole(state);
    await expect(announcement).toContainText(message);
    await expect(page.locator('.impact-map__marker, .impact-map__location')).toHaveCount(0);
    await expect(page.getByText(/LOCAL QA ONLY|PRIVATE QA RECORD|fictional/i)).toHaveCount(0);
  }
});


test('reviewed section headings and paragraphs appear on every existing public page', async ({ page }) => {
  const catalog = JSON.parse(await readFile(resolve('../../public-page-sections.json'), 'utf8'));
  const pages = catalog.pages.map(item => ({...item,sections:item.sections.map(section =>
    section.key === (item.key === 'home' ? 'hero' : 'intro')
      ? {...section,title:item.key + ' reviewed heading',body:'Reviewed paragraph for ' + item.key}
      : section)}));
  await page.route('**/api/public/site-content', route => route.fulfill({json:{pages}}));
  await page.route('**/api/public/stories', route => route.fulfill({json:{items:[]}}));
  for (const item of catalog.pages) {
    await page.goto(item.path);
    await expect(page.getByRole('heading',{level:1,name:item.key + ' reviewed heading',exact:true})).toBeVisible();
    await expect(page.getByText('Reviewed paragraph for ' + item.key,{exact:true})).toBeVisible();
  }
});

test('Our Work lists public stories and distinguishes empty, unavailable and malformed feeds', async ({ page }) => {
  let mode = 'ready';
  await page.route('**/api/public/stories', route => {
    if (mode === 'error') return route.fulfill({status:503,json:{error:'Unavailable'}});
    if (mode === 'malformed') return route.fulfill({json:{unexpected:[]}});
    return route.fulfill({json:{items:mode === 'empty' ? [] : [{
      id:'reviewed-story',title:'Fictional reviewed community story',body:'The story was reviewed before public sharing.',
      projectId:'fictional-project',projectName:'Fictional project',pillar:'EDU',privateEvidence:'PRIVATE EVIDENCE MUST NOT RENDER',
    }]}});
  });
  await page.goto('/work');
  await expect(page.getByRole('heading',{name:'Fictional reviewed community story'})).toBeVisible();
  await expect(page.getByText('The story was reviewed before public sharing.',{exact:true})).toBeVisible();
  await expect(page.getByText('PRIVATE EVIDENCE MUST NOT RENDER')).toHaveCount(0);
  mode = 'empty';
  await page.reload();
  await expect(page.getByText('No stories are ready to share yet.',{exact:true})).toBeVisible();
  for (mode of ['error','malformed']) {
    await page.reload();
    await expect(page.getByText('Stories could not be loaded. Please try again later.',{exact:true})).toBeVisible();
    await expect(page.getByText('No stories are ready to share yet.',{exact:true})).toHaveCount(0);
  }
});
