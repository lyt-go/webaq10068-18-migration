// 现场简报草稿/发布分离全流程测试（jsdom + node:test）。
// 用多个 JSDOM 窗口模拟同一浏览器里的「旧版标签页 / 新版编辑台 / 审读入口」：
// localStorage 背后共用同一个存储对象，并按浏览器语义跨窗口派发 storage 事件。
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const MORNING = '<p>北岭步道<em>开放</em>，请沿主步道行进。</p>';
const GUIDE =
  '<p>现场指引：北岭步道<em>开放</em>。</p><p><strong>请听从岗哨指挥</strong>，勿入未开放区域。</p>';
const NIGHT =
  '<p>晚班：北岭步道<strong>关闭</strong>。</p><aside>仅供编辑核对：明早六点再开放</aside><p>夜间巡逻走东线。</p>';

const DESK_HTML = `<!doctype html><body><textarea id="draft"></textarea><button id="save"></button><article id="published"></article></body>`;
const EDITOR_HTML = `<!doctype html><body>
  <ul id="draft-list"></ul><input id="draft-id" type="hidden"/><input id="draft-title"/>
  <textarea id="draft-content"></textarea><article id="clean-preview"></article><p id="editor-note"></p>
  <button id="save"></button><button id="publish"></button><button id="new-draft"></button><button id="recover"></button>
</body>`;
const BULLETIN_HTML = `<!doctype html><body><article id="published"></article><p id="published-stamp"></p></body>`;

// 一个 Browser 代表同一浏览器：同源多标签页共享 localStorage，并派发跨页 storage 事件。
function createBrowser() {
  const sharedStore = new Map();
  const windows = [];

  function openTab(path, bodyHtml) {
    const dom = new JSDOM(bodyHtml, { url: `http://127.0.0.1:5173${path}`, runScripts: 'outside-only' });
    const win = dom.window;

    const sharedLocalStorage = {
      getItem: (key) => (sharedStore.has(key) ? sharedStore.get(key) : null),
      setItem(key, value) {
        const oldValue = sharedStore.has(key) ? sharedStore.get(key) : null;
        const next = String(value);
        sharedStore.set(key, next);
        for (const peer of windows) {
          if (peer === win) continue;
          peer.dispatchEvent(
            new peer.StorageEvent('storage', {
              key,
              oldValue,
              newValue: next,
            }),
          );
        }
      },
      removeItem(key) {
        const oldValue = sharedStore.has(key) ? sharedStore.get(key) : null;
        sharedStore.delete(key);
        for (const peer of windows) {
          if (peer === win) continue;
          peer.dispatchEvent(
            new peer.StorageEvent('storage', { key, oldValue, newValue: null }),
          );
        }
      },
      clear() {
        sharedStore.clear();
      },
    };
    Object.defineProperty(win, 'localStorage', { value: sharedLocalStorage, configurable: true });
    windows.push(win);
    return win;
  }

  // 页面模块用的是浏览器全局；Node import 前把当前窗口的全局装上，模块内即取到该窗口。
  async function openModule(win, modulePath) {
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    globalThis.Node = win.Node;
    globalThis.Event = win.Event;
    globalThis.StorageEvent = win.StorageEvent;
    return import(`${modulePath}?tab=${encodeURIComponent(win.location.pathname)}&t=${Date.now()}-${Math.random()}`);
  }

  return { openTab, openModule, store: sharedStore };
}

function click(win, selector) {
  win.document.querySelector(selector).dispatchEvent(new win.Event('click', { bubbles: true }));
}

function setValue(win, selector, value) {
  const el = win.document.querySelector(selector);
  el.value = value;
  el.dispatchEvent(new win.Event('input', { bubbles: true }));
}

test('迁移、发布、旧页追回、确认发布、刷新全流程', async () => {
  const browser = createBrowser();

  // 1) 旧版阶段：只有 field-bulletin，先存一份步道开放（早班）。
  const oldTab = browser.openTab('/desk.html', DESK_HTML);
  await browser.openModule(oldTab, '/workspace/frontend/desk.js');
  setValue(oldTab, '#draft', MORNING);
  click(oldTab, '#save');
  assert.equal(browser.store.get('field-bulletin'), MORNING);
  assert.match(oldTab.document.querySelector('#published').innerHTML, /<em>开放<\/em>/);

  // 2) 升级后第一次打开新版：旧存稿迁移成草稿（原文保留），审读入口立刻有可读已发布正文。
  const editor = browser.openTab('/editor.html', EDITOR_HTML);
  const review = browser.openTab('/bulletin.html', BULLETIN_HTML);
  await browser.openModule(editor, '/workspace/frontend/editor.js');
  await browser.openModule(review, '/workspace/frontend/bulletin-page.js');

  const draftsAfterMigration = JSON.parse(browser.store.get('field-bulletin:drafts'));
  assert.equal(draftsAfterMigration.length, 1);
  assert.equal(draftsAfterMigration[0].content, MORNING); // 段落与强调原样保留
  const reviewAfterMigration = review.document.querySelector('#published').innerHTML;
  assert.match(reviewAfterMigration, /北岭步道/);
  assert.match(reviewAfterMigration, /<em>开放<\/em>/);

  // 3) 新版编辑并确认发布一份「现场指引」。
  click(editor, '#new-draft');
  setValue(editor, '#draft-title', '步道开放现场指引');
  setValue(editor, '#draft-content', GUIDE);
  click(editor, '#publish');
  assert.equal(JSON.parse(browser.store.get('field-bulletin:drafts')).length, 2);

  // storage 事件已驱动审读入口刷新为现场指引。
  const guideHtml = review.document.querySelector('#published').innerHTML;
  assert.match(guideHtml, /现场指引/);
  assert.match(guideHtml, /<strong>请听从岗哨指挥<\/strong>/);

  // 4) 升级前打开的旧标签页此时保存「晚班关闭」（含 aside 批注）。
  setValue(oldTab, '#draft', NIGHT);
  click(oldTab, '#save');
  assert.equal(browser.store.get('field-bulletin'), NIGHT);

  // 旧页保存经 storage 事件被新版编辑台追回为草稿；未确认发布前审读入口仍是现场指引。
  const draftsAfterRecover = JSON.parse(browser.store.get('field-bulletin:drafts'));
  const recovered = draftsAfterRecover.find((d) => d.title === '旧版编辑台追回稿');
  assert.ok(recovered, '旧页保存应被追回成草稿');
  assert.equal(recovered.content, NIGHT);
  assert.match(recovered.content, /<aside>仅供编辑核对/); // 批注原样保留在草稿里
  assert.match(editor.document.querySelector('#editor-note').textContent, /追回/);
  assert.match(review.document.querySelector('#published').innerHTML, /现场指引/);
  assert.ok(!review.document.querySelector('#published').innerHTML.includes('晚班'));

  // 在草稿列表回看晚班稿：内容与「含编辑批注」标记都在。
  Array.from(editor.document.querySelectorAll('#draft-list .draft-link'))
    .find((btn) => btn.textContent === '旧版编辑台追回稿')
    .click();
  assert.equal(editor.document.querySelector('#draft-content').value, NIGHT);
  assert.ok(
    Array.from(editor.document.querySelectorAll('#draft-list .aside-flag')).some((el) =>
      el.textContent.includes('编辑批注'),
    ),
  );

  // 5) 编辑重新核对并确认发布晚班稿后，审读入口才显示晚班正文。
  click(editor, '#publish');
  const reviewHtmlAfterPublish = review.document.querySelector('#published').innerHTML;
  assert.match(reviewHtmlAfterPublish, /晚班/);
  assert.match(reviewHtmlAfterPublish, /<strong>关闭<\/strong>/);
  assert.ok(!reviewHtmlAfterPublish.includes('<aside'), '审读页不得出现 aside 标签');
  assert.ok(!reviewHtmlAfterPublish.includes('仅供编辑核对'), '批注文字不得进入审读页');
  assert.ok(!reviewHtmlAfterPublish.includes('<script'), '非白名单标签不得进入审读页');

  // 草稿原文中的批注仍然还在。
  const draftsFinal = JSON.parse(browser.store.get('field-bulletin:drafts'));
  assert.ok(draftsFinal.some((d) => d.content.includes('<aside>仅供编辑核对')));

  // 6) 刷新审读入口（重新初始化）：只显示已确认正文与允许排版。
  const refreshed = browser.openTab('/bulletin.html', BULLETIN_HTML);
  await browser.openModule(refreshed, '/workspace/frontend/bulletin-page.js');
  const refreshedHtml = refreshed.document.querySelector('#published').innerHTML;
  assert.match(refreshedHtml, /晚班/);
  assert.ok(!refreshedHtml.includes('<aside'));
  assert.ok(!refreshedHtml.includes('仅供编辑核对'));
  assert.ok(!/script/i.test(refreshedHtml));
  assert.match(refreshedHtml, /<p>/);
  assert.match(refreshedHtml, /<strong>关闭<\/strong>/);

  // 刷新编辑台：草稿列表仍在，迁移只执行一次，不会重复生成迁移稿。
  const refreshedEditor = browser.openTab('/editor.html', EDITOR_HTML);
  await browser.openModule(refreshedEditor, '/workspace/frontend/editor.js');
  assert.equal(
    JSON.parse(browser.store.get('field-bulletin:drafts')).length,
    draftsFinal.length,
  );
});

test('白名单清洗只保留 p/em/strong/br，aside 与脚本整节点剔除', async () => {
  const browser = createBrowser();
  const win = browser.openTab('/sanity.html', '<body></body>');
  const safe = await browser.openModule(win, '/workspace/frontend/bulletin-safe.js');
  const dirty =
    '<p>段落一 <em>强调</em></p><aside>批注</aside><img src="x" onerror="alert(1)"/><script>alert(2)</script><br/><strong>粗</strong><a href="javascript:alert(3)">链接</a>';
  const clean = safe.sanitizeBulletinHtml(win.document, dirty);
  assert.match(clean, /<p>段落一 <em>强调<\/em><\/p>/);
  assert.match(clean, /<br>/);
  assert.match(clean, /<strong>粗<\/strong>/);
  assert.ok(!clean.includes('<aside'));
  assert.ok(!clean.includes('批注'));
  assert.ok(!clean.includes('<img'));
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('alert'));
  assert.ok(!clean.includes('<a'));
  assert.ok(!clean.includes('javascript:'));
  assert.match(clean, /链接/); // 非危险未知标签剥壳后文字仍可读

  // 旧入口 renderBulletin 与共享清洗行为一致
  const legacy = await browser.openModule(win, '/workspace/frontend/bulletin.js');
  const article = win.document.createElement('article');
  legacy.renderBulletin(article, dirty);
  assert.ok(!article.innerHTML.includes('<aside'));
  assert.ok(!article.innerHTML.includes('批注'));
  assert.match(article.innerHTML, /<em>强调<\/em>/);
});

test('相同旧稿不重复追回，迁移后旧键的新保存可持续追回且不覆盖发布位', async () => {
  const browser = createBrowser();
  const editor = browser.openTab('/editor.html', EDITOR_HTML);
  browser.store.set('field-bulletin', '<p>早班开放</p>');
  await browser.openModule(editor, '/workspace/frontend/editor.js');
  const countAfterMigration = JSON.parse(browser.store.get('field-bulletin:drafts')).length;
  assert.match(browser.store.get('field-bulletin:published'), /早班开放/);

  // 旧页重复保存相同内容：不新增追回稿。
  browser.store.set('field-bulletin', '<p>早班开放</p>');
  click(editor, '#recover');
  assert.equal(JSON.parse(browser.store.get('field-bulletin:drafts')).length, countAfterMigration);

  // 旧页保存新内容：追回一份，发布位仍保持迁移时的早班内容。
  browser.store.set('field-bulletin', '<p>晚班关闭</p>');
  click(editor, '#recover');
  assert.equal(
    JSON.parse(browser.store.get('field-bulletin:drafts')).length,
    countAfterMigration + 1,
  );
  assert.match(browser.store.get('field-bulletin:published'), /早班开放/);
});
