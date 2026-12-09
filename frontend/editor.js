import {
  createDraft,
  migrateLegacyBulletin,
  publishDraft,
  readDrafts,
  readPublished,
  recoverLegacySaves,
  sanitizeBulletin,
  updateDraft,
} from './bulletin-safe.js';

const storage = window.localStorage;

const draftListEl = document.querySelector('#draft-list');
const draftIdEl = document.querySelector('#draft-id');
const titleEl = document.querySelector('#draft-title');
const contentEl = document.querySelector('#draft-content');
const noteEl = document.querySelector('#editor-note');
const previewEl = document.querySelector('#clean-preview');
const recoverBtn = document.querySelector('#recover');
const saveBtn = document.querySelector('#save');
const publishBtn = document.querySelector('#publish');
const newBtn = document.querySelector('#new-draft');

function currentId() {
  return draftIdEl.value || null;
}

function refreshPreview() {
  previewEl.replaceChildren(sanitizeBulletin(document, contentEl.value));
}

function renderDraftList() {
  const drafts = readDrafts(storage);
  draftListEl.replaceChildren();
  if (drafts.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = '暂无草稿';
    draftListEl.append(empty);
    return;
  }
  for (const draft of drafts) {
    const item = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'draft-link';
    btn.textContent = draft.title;
    btn.addEventListener('click', () => loadDraft(draft.id));
    item.append(btn);
    if (draft.content.includes('<aside')) {
      const flag = document.createElement('span');
      flag.className = 'aside-flag';
      flag.textContent = '含编辑批注';
      item.append(flag);
    }
    if (currentId() === draft.id) item.classList.add('active');
    draftListEl.append(item);
  }
}

function loadDraft(id) {
  const draft = readDrafts(storage).find((item) => item.id === id);
  if (!draft) return;
  draftIdEl.value = draft.id;
  titleEl.value = draft.title;
  contentEl.value = draft.content;
  refreshPreview();
  renderDraftList();
}

function resetEditor() {
  draftIdEl.value = '';
  titleEl.value = '';
  contentEl.value = '';
  noteEl.textContent = '';
  refreshPreview();
  renderDraftList();
  titleEl.focus();
}

function checkRecoverable() {
  const recovered = recoverLegacySaves(storage);
  if (recovered.length > 0) {
    noteEl.textContent = `已从旧版编辑台追回 ${recovered.length} 份保存：${recovered
      .map((draft) => draft.title)
      .join('、')}。可在左侧草稿列表打开核对。`;
  }
  renderDraftList();
}

function init() {
  // 首次进入新版：把旧版唯一存稿迁移成草稿，并给出一份已发布正文（仅含允许排版）。
  migrateLegacyBulletin(storage, document);
  renderDraftList();
  checkRecoverable();
  if (readPublished(storage) !== null) {
    noteEl.textContent = noteEl.textContent || '已发布正文以审读入口为准，批注不会出现在审读页。';
  }
}

saveBtn.addEventListener('click', () => {
  const id = currentId();
  if (id) {
    updateDraft(storage, id, { title: titleEl.value, content: contentEl.value });
  } else {
    const draft = createDraft(storage, titleEl.value, contentEl.value);
    draftIdEl.value = draft.id;
  }
  refreshPreview();
  renderDraftList();
  noteEl.textContent = '草稿已保存，原文（含 <aside> 批注）只留在草稿列表，未确认前不影响审读入口。';
});

publishBtn.addEventListener('click', () => {
  let id = currentId();
  if (!id) {
    const draft = createDraft(storage, titleEl.value, contentEl.value);
    id = draft.id;
    draftIdEl.value = id;
  } else {
    updateDraft(storage, id, { title: titleEl.value, content: contentEl.value });
  }
  publishDraft(storage, document, id);
  refreshPreview();
  renderDraftList();
  noteEl.textContent = '已确认发布：审读入口现在只显示这份正文的允许排版（批注与其它标签均已剔除）。';
});

newBtn.addEventListener('click', resetEditor);
recoverBtn.addEventListener('click', checkRecoverable);
contentEl.addEventListener('input', refreshPreview);

// 切回这个标签页时再查一次：旧版标签页可能在后台又保存了晚班稿。
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkRecoverable();
});
window.addEventListener('focus', checkRecoverable);
// 同一浏览器其它标签页写 localStorage 时也会收到事件。
window.addEventListener('storage', (event) => {
  if (event.key === 'field-bulletin') checkRecoverable();
});

init();
