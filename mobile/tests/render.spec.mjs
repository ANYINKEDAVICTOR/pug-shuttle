import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';

const appUrl = process.env.PUG_SHUTTLE_URL ?? 'http://localhost:8081';
const chromePath = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const verificationDirectory = path.resolve(import.meta.dirname, '..', '..', 'verification');
const screenRoutes = {
  Home: '/',
  Map: '/map',
  Stops: '/stops',
  History: '/history',
  Profile: '/profile',
};

async function setScrollPosition(page, position) {
  await page.evaluate((ratio) => {
    const scrollable = [...document.querySelectorAll('*')]
      .filter((element) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0
          && element.scrollHeight > element.clientHeight + 20
          && ['auto', 'scroll'].includes(style.overflowY);
      })
      .sort((left, right) => left.clientHeight - right.clientHeight)[0] ?? document.scrollingElement;
    if (scrollable) scrollable.scrollTop = Math.max(0, scrollable.scrollHeight - scrollable.clientHeight) * ratio;
  }, position);
  await page.waitForTimeout(150);
}

test('student core screens render at 390 by 844 in light and dark themes', async () => {
  await mkdir(verificationDirectory, { recursive: true });
  const browser = await chromium.launch({ executablePath: chromePath, headless: true });

  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${appUrl}/login`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Quick demo sign-in/ }).click();
    await page.getByRole('button', { name: 'Quick sign-in as Student' }).click();
    await page.waitForTimeout(2500);
    assert.ok(!new URL(page.url()).pathname.endsWith('/login'), await page.locator('body').innerText());

    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      for (const screen of ['Home', 'Map', 'Stops', 'History', 'Profile']) {
        await page.goto(`${appUrl}${screenRoutes[screen]}`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(500);
        assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight]), [390, 844]);

        for (const [step, position] of [['top', 0], ['middle', 0.5], ['bottom', 1]]) {
          await setScrollPosition(page, position);
          if (screen === 'Home' && step === 'middle') {
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'Home has no horizontal overflow at 390px');
          }
          await page.screenshot({
            path: path.join(verificationDirectory, `${screen.toLowerCase()}-${colorScheme}-${step}.png`),
          });
        }
      }
    }

    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(`${appUrl}${screenRoutes.Stops}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    const toCampus = page.getByRole('button', { name: 'To Main Campus' });
    const unselectedStyle = await toCampus.evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, color: getComputedStyle(element.querySelector('div')).color };
    });
    await toCampus.click({ force: true });
    const selectedStyle = await toCampus.evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, color: getComputedStyle(element.querySelector('div')).color };
    });
    assert.notEqual(selectedStyle.background, unselectedStyle.background);
    assert.notEqual(selectedStyle.color, unselectedStyle.color);
    assert.ok(await toCampus.locator('svg').count() > 0, 'selected direction chip includes a check icon');

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`${appUrl}${screenRoutes.Stops}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    const darkDirection = page.getByRole('button', { name: 'To Main Campus' });
    await darkDirection.click({ force: true });
    const darkSelectedStyle = await darkDirection.evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, color: getComputedStyle(element.querySelector('div')).color };
    });
    assert.equal(darkSelectedStyle.color, 'rgb(255, 255, 255)', 'selected dark-theme chips use white text');

    await page.goto(`${appUrl}${screenRoutes.Home}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    const sosButton = page.getByRole('button', { name: 'Hold for SOS' });
    const sosBox = await sosButton.boundingBox();
    assert.ok(sosBox?.height >= 44, 'SOS has a touch target of at least 44px');
    assert.ok(await page.getByText('Shares your live location with the Transport Office').isVisible());
    const progressRing = sosButton.locator('circle').nth(1);
    const initialOffset = await progressRing.getAttribute('stroke-dashoffset');
    await page.mouse.move(sosBox.x + sosBox.width / 2, sosBox.y + sosBox.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1000);
    const progressOffset = await progressRing.getAttribute('stroke-dashoffset');
    await page.mouse.up();
    assert.notEqual(progressOffset, initialOffset, 'SOS hold ring shows progress before activation');
    const homeText = await page.locator('body').innerText();
    assert.ok(homeText.includes('Set Home stop') && homeText.includes('Set Class stop'));
    const timeParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Accra',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date());
    const minutesInAccra = Number(timeParts.find((part) => part.type === 'hour')?.value) * 60
      + Number(timeParts.find((part) => part.type === 'minute')?.value);
    if (minutesInAccra < 420 || minutesInAccra >= 1200) {
      assert.doesNotMatch(homeText, /LIVE UPDATES|Live · \d+ min/);
      const nextShuttle = await page.getByText(/Next shuttle 7:00 AM, in/).first().boundingBox();
      const tabBar = await page.locator('[role="tablist"]').boundingBox();
      assert.ok(nextShuttle && tabBar && nextShuttle.y + nextShuttle.height < tabBar.y, 'next-shuttle card is visible above bottom navigation');
    }
    await page.getByRole('button', { name: 'Set Home stop', exact: true }).click({ force: true });
    await page.getByRole('button', { name: 'Set Home stop to University Hostel (Boarding Point 1)' }).click({ force: true });
    await page.waitForTimeout(300);
    assert.equal(await page.getByText('Choose a campus stop').count(), 0, 'choosing a shortcut closes its picker');
    assert.ok((await page.locator('body').innerText()).includes('University Hostel (Boarding Point 1)'));
    await page.screenshot({ path: path.join(verificationDirectory, 'home-light-shortcut-filled.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(verificationDirectory, 'home-dark-shortcut-filled.png') });

    await page.route('**/api/profile?userId=*', (route) => route.abort());
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto(`${appUrl}${screenRoutes.Stops}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(700);
    let stopsBody = await page.locator('body').innerText();
    assert.doesNotMatch(stopsBody, /Unable to load arrival alert preferences|Failed to fetch/);
    assert.match(stopsBody, /Get notified when your bus is 5 minutes away/);
    await page.screenshot({ path: path.join(verificationDirectory, 'stops-light-arrival-fallback.png') });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(700);
    stopsBody = await page.locator('body').innerText();
    assert.doesNotMatch(stopsBody, /Unable to load arrival alert preferences|Failed to fetch/);
    assert.match(stopsBody, /Get notified when your bus is 5 minutes away/);
    await page.screenshot({ path: path.join(verificationDirectory, 'stops-dark-arrival-fallback.png') });
  } finally {
    await browser.close();
  }
});
