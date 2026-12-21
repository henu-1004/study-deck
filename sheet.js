// Study Deck — AI panel/sheet controller (desktop split panel vs mobile bottom sheet)
let panel = null;
let fab = null;
let expandBtn = null;
let isOpen = false;
let expanded = false;
let mediaDesktop = null;

function applyState() {
  if (!panel) return;
  panel.hidden = !isOpen;
  document.body.classList.toggle('ai-open', isOpen);
  if (expandBtn) {
    expandBtn.textContent = expanded ? '축소' : '확대';
    expandBtn.setAttribute('aria-label', expanded ? '시트 축소' : '시트 확대');
  }
  panel.classList.toggle('sheet-full', expanded && !isDesktop());
}

function isDesktop() {
  return !!(mediaDesktop && mediaDesktop.matches);
}

export function initSheet() {
  panel = document.getElementById('ai-panel');
  fab = document.getElementById('ai-fab');
  expandBtn = document.getElementById('ai-expand-btn');
  mediaDesktop = window.matchMedia('(min-width: 1100px)');
  applyState();

  if (expandBtn) {
    expandBtn.addEventListener('click', function () {
      expanded = !expanded;
      applyState();
    });
  }
  const onChange = function () {
    if (isDesktop()) expanded = false;
    applyState();
  };
  if (mediaDesktop.addEventListener) mediaDesktop.addEventListener('change', onChange);
  else if (mediaDesktop.addListener) mediaDesktop.addListener(onChange);
}

export function openPanel() {
  isOpen = true;
  expanded = false;
  applyState();
}

export function closePanel() {
  isOpen = false;
  expanded = false;
  applyState();
}

export function togglePanel() {
  if (isOpen) closePanel(); else openPanel();
}

export function isPanelOpen() {
  return isOpen;
}

export function isDesktopView() {
  return isDesktop();
}
