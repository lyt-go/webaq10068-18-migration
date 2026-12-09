// 旧版编辑台（desk.html）使用的渲染入口。白名单清洗逻辑已抽到 bulletin-safe.js，
// 新版编辑台与审读入口共用同一套清洗规则；本文件保留旧函数签名不变。
import { sanitizeBulletin } from './bulletin-safe.js';

export function renderBulletin(article, text) {
  const doc = article.ownerDocument;
  article.replaceChildren(sanitizeBulletin(doc, text));
}

export { sanitizeBulletin };
