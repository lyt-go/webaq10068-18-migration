import { migrateLegacyBulletin, readPublished, sanitizeBulletin } from './bulletin-safe.js';

const storage = window.localStorage;
const article = document.querySelector('#published');
const stampEl = document.querySelector('#published-stamp');

function render() {
  const html = readPublished(storage);
  if (html === null) {
    article.replaceChildren();
    stampEl.textContent = '暂无已确认发布的现场简报。';
    return;
  }
  // 审读入口只渲染发布位内容，再经白名单清洗：只显示已确认正文和允许的排版。
  article.replaceChildren(sanitizeBulletin(document, html));
  stampEl.textContent = '以下为编辑确认发布的正文，批注及其它非白名单标签不会显示。';
}

function init() {
  // 与编辑台共用同一套一次性迁移，保证升级前的旧存稿也有可读的已发布正文。
  migrateLegacyBulletin(storage, document);
  render();
}

// 编辑在另一标签页确认发布后，这里切回或收到 storage 事件即刷新。
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) render();
});
window.addEventListener('focus', render);
window.addEventListener('storage', (event) => {
  if (event.key === 'field-bulletin:published') render();
});

init();
