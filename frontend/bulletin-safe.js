// 现场简报共享核心：白名单正文清洗、草稿/发布分离存储、旧版存稿迁移与旧页保存追回。
// desk.html（旧版编辑台）、editor.html（新版编辑台）、bulletin.html（审读入口）共用。

// 审读页只允许这些排版标签：段落、强调、加粗、换行。
export const ALLOWED_TAGS = new Set(['P', 'EM', 'STRONG', 'BR']);

// 整节点剔除：<aside> 是编辑批注，<script>/<style> 等内容不是正文，
// 连标签带文字都不进入发布正文（批注不能靠剥壳漏出文字）。
const DROP_TAGS = new Set(['ASIDE', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);

const LEGACY_KEY = 'field-bulletin';
const DRAFTS_KEY = 'field-bulletin:drafts';
const PUBLISHED_KEY = 'field-bulletin:published';
const MIGRATED_KEY = 'field-bulletin:migrated-v1';
const SEEN_LEGACY_KEY = 'field-bulletin:seen-legacy';

// 白名单清洗：允许的标签整体保留（新建元素因此不带任何属性）；
// DROP_TAGS 里的批注/脚本节点整段剔除；其余未知标签剥壳保留可读文本。
export function sanitizeBulletin(doc, text) {
  const source = String(text ?? '');
  const input = doc.createElement('template');
  input.innerHTML = source;

  const copy = (node) => {
    if (node.nodeType === doc.TEXT_NODE) {
      return doc.createTextNode(node.data);
    }
    if (node.nodeType !== doc.ELEMENT_NODE) {
      return null; // 注释等非文本节点一律不进正文
    }
    if (DROP_TAGS.has(node.nodeName)) {
      return null;
    }
    const target = ALLOWED_TAGS.has(node.nodeName)
      ? doc.createElement(node.nodeName.toLowerCase())
      : doc.createDocumentFragment();
    for (const child of Array.from(node.childNodes)) {
      const copied = copy(child);
      if (copied !== null) target.append(copied);
    }
    return target;
  };

  const fragment = doc.createDocumentFragment();
  for (const child of Array.from(input.content.childNodes)) {
    const copied = copy(child);
    if (copied !== null) fragment.append(copied);
  }
  return fragment;
}

export function sanitizeBulletinHtml(doc, text) {
  const holder = doc.createElement('div');
  holder.append(sanitizeBulletin(doc, text));
  return holder.innerHTML;
}

function parseJson(raw, fallback) {
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function readDrafts(storage) {
  const rows = parseJson(storage.getItem(DRAFTS_KEY), []);
  return Array.isArray(rows) ? rows : [];
}

export function writeDrafts(storage, drafts) {
  storage.setItem(DRAFTS_KEY, JSON.stringify(drafts));
}

// 发布位独立于草稿：null 表示从未确认发布过。
export function readPublished(storage) {
  return storage.getItem(PUBLISHED_KEY);
}

export function writePublished(storage, html) {
  storage.setItem(PUBLISHED_KEY, html);
}

function makeId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function nowStamp() {
  return new Date().toISOString();
}

// 草稿保存原始 HTML：<aside> 批注原样留在草稿里，供编辑回看核对。
export function createDraft(storage, title, content) {
  const drafts = readDrafts(storage);
  const stamp = nowStamp();
  const draft = {
    id: makeId(),
    title: title || '未命名简报',
    content: String(content ?? ''),
    createdAt: stamp,
    updatedAt: stamp,
  };
  drafts.unshift(draft);
  writeDrafts(storage, drafts);
  return draft;
}

export function updateDraft(storage, id, patch) {
  const drafts = readDrafts(storage);
  const index = drafts.findIndex((draft) => draft.id === id);
  if (index === -1) return null;
  drafts[index] = { ...drafts[index], ...patch, updatedAt: nowStamp() };
  writeDrafts(storage, drafts);
  return drafts[index];
}

// 确认发布：只把白名单清洗后的正文写进发布位，草稿原文（含批注）保持不动。
export function publishDraft(storage, doc, id) {
  const draft = readDrafts(storage).find((item) => item.id === id);
  if (!draft) return null;
  const html = sanitizeBulletinHtml(doc, draft.content);
  writePublished(storage, html);
  updateDraft(storage, id, { lastPublishedAt: nowStamp() });
  return html;
}

// 追回旧版编辑台的保存：升级前打开的旧标签页只会写 field-bulletin。
// 按内容去重，把新出现的旧版存稿收编成草稿；已发布正文完全不受影响。
export function recoverLegacySaves(storage) {
  const legacy = storage.getItem(LEGACY_KEY);
  if (legacy === null) return [];
  const seen = parseJson(storage.getItem(SEEN_LEGACY_KEY), []);
  const seenSet = new Set(Array.isArray(seen) ? seen : []);
  if (seenSet.has(legacy)) return [];

  const draft = createDraft(storage, '旧版编辑台追回稿', legacy);
  seenSet.add(legacy);
  storage.setItem(SEEN_LEGACY_KEY, JSON.stringify(Array.from(seenSet)));
  return [draft];
}

// 一次性迁移：把旧版存稿搬进新版草稿列表（原文保留，段落与强调不丢），
// 同时把其可读的白名单正文作为首版已发布正文，保证升级前后审读入口内容一致、不空白。
// 迁移只执行一次，之后旧键的变化由 recoverLegacySaves 按追回处理。
export function migrateLegacyBulletin(storage, doc) {
  if (storage.getItem(MIGRATED_KEY) === '1') {
    return { migrated: false };
  }
  storage.setItem(MIGRATED_KEY, '1');

  const legacy = storage.getItem(LEGACY_KEY);
  storage.setItem(SEEN_LEGACY_KEY, JSON.stringify(legacy === null ? [] : [legacy]));
  if (legacy === null) {
    return { migrated: true, legacy: null, draft: null };
  }

  const draft = createDraft(storage, '旧版迁移简报', legacy);
  if (readPublished(storage) === null) {
    writePublished(storage, sanitizeBulletinHtml(doc, legacy));
  }
  return { migrated: true, legacy, draft };
}
