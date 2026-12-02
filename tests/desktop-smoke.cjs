const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { expect } = require('@playwright/test');
const { _electron: electron } = require('playwright');

const executablePath = resolve(process.argv[2]);
const profile = mkdtempSync(join(tmpdir(), 'amazing-pet-desktop-'));

async function launch() {
  const app = await electron.launch({ executablePath, args: ['--user-data-dir=' + profile], timeout: 45_000 });
  try {
    await app.evaluate(({ app }, directory) => app.setPath('userData', directory), profile);
    return app;
  } catch (error) {
    await app.close();
    throw error;
  }
}

async function openEncyclopedia(app, pet) {
  // Choose the real right-click menu item without OS-specific menu automation.
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function () {
      Menu.prototype.popup = popup;
      const entry = this.items.find(item => item.label === '非遗百科');
      if (!entry) throw new Error('Encyclopedia menu item is missing');
      entry.click();
    };
  });
  const opened = app.waitForEvent('window', { timeout: 20_000 });
  await pet.locator('#pet').dispatchEvent('contextmenu');
  return opened;
}

async function firstRun(app) {
  const pet = await app.firstWindow();
  const image = pet.locator('#pet-image');
  await expect(image).toBeVisible();
  await image.evaluate(node => node.decode());
  const packed = await app.evaluate(({ app }) => {
    const { createHash } = process.getBuiltinModule('node:crypto');
    const { readFileSync } = process.getBuiltinModule('node:fs');
    const { join } = process.getBuiltinModule('node:path');
    return createHash('sha256').update(readFileSync(join(app.getAppPath(), 'pet.png'))).digest('hex');
  });
  assert.equal(packed, createHash('sha256').update(readFileSync('pet.png')).digest('hex'));
  const library = await openEncyclopedia(app, pet);
  await expect(library.locator('.card')).toHaveCount(10);
  await expect(library.locator('#progress-text')).toHaveText('0 / 10');
  await library.locator('.card img').first().evaluate(node => node.decode());
  await library.locator('#category').selectOption('传统技艺');
  await expect(library.locator('.card')).toHaveCount(3);
  await library.locator('#search').fill('南通');
  await expect(library.locator('.card')).toHaveCount(1);
  await library.locator('#search').fill('没有这个非遗');
  await expect(library.locator('#list-status')).toContainText('没找到');
  await library.locator('#category').selectOption('传统美术');
  await library.locator('#search').fill('剪纸');
  await library.locator('[data-item="paper-cut"]').click();
  await expect(library.getByRole('heading', { name: '中国剪纸' })).toBeVisible();
  await expect(library.getByRole('heading', { name: '知识来源' })).toBeVisible();
  await expect(library.locator('fieldset')).toHaveCount(3);

  async function answer(choices) {
    for (const [i, choice] of choices.entries()) {
      await library.locator('fieldset').nth(i).getByRole('radio').nth(choice).check();
    }
    await library.getByRole('button', { name: '提交答案' }).click();
  }
  await answer([0, 0, 2]);
  await expect(library.locator('.result')).toContainText('2 / 3');
  await expect(library.locator('.feedback').first()).toContainText('正确答案：纸');
  await library.getByRole('button', { name: '再做一次' }).click();
  await pet.evaluate(() => {
    const character = document.querySelector('#pet');
    new MutationObserver(() => {
      if (character.dataset.state === 'happy') character.dataset.testHappy = 'true';
    }).observe(character, { attributes: true, attributeFilter: ['data-state'] });
  });
  await answer([1, 0, 2]);
  await expect(library.locator('.result')).toContainText('这项非遗学习已完成');
  await expect(pet.locator('#pet')).toHaveAttribute('data-test-happy', 'true');
  await library.getByRole('button', { name: /返回知识卡片/ }).click();
  await expect(library.locator('#progress-text')).toHaveText('1 / 10');
  await expect(library.locator('.card')).toContainText('已完成');
}

async function main() {
  let app = await launch();
  try {
    await firstRun(app);
  } finally {
    await app.close();
  }

  app = await launch();
  try {
    const library = await openEncyclopedia(app, await app.firstWindow());
    await expect(library.locator('#progress-text')).toHaveText('1 / 10');
    await library.locator('[data-item="paper-cut"]').click();
    await expect(library.getByText('已完成 · 已答 2 次 · 最近一次 3 / 3')).toBeVisible();
    console.log('Packaged app passed: original pet, menu, covers, search, quiz, celebration and persistent progress.');
  } finally {
    await app.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => rmSync(profile, { recursive: true, force: true }));
