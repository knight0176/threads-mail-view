(() => {
  'use strict';

  const root = document.documentElement;
  const defaults = { enabled: true, collapseMedia: true };
  // Name, tab title and logo come from brand.js (see brand.public.js).
  const branding = {
    name: '郵件', tabTitle: '收件匣 (24) - 郵件', avatar: 'A',
    logoSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="3" y="7" width="26" height="19" rx="3" fill="#0b57d0"/></svg>',
    ...(self.TEC_BRAND || {})
  };
  const tabTitle = branding.tabTitle;
  const logoUrl = 'data:image/svg+xml,' + encodeURIComponent(branding.logoSvg);
  root.style.setProperty('--i-logo', 'url("' + logoUrl + '")');
  const threadsLayoutSelector = '#barcelona-page-layout';
  const layoutSelector = threadsLayoutSelector + ', main, [role="main"], [role="feed"]';
  const regionSelector = '[role="feed"], [role="region"][tabindex]';
  const rowSelector = 'article, [role="article"], [data-pressable-container="true"]';
  const postAnchor = 'a[href*="/post/"], a[href*="/t/"]';
  const buttonSelector = 'button, [role="button"]';
  const dialogSelector = '[role="dialog"], dialog';
  const editorSelector = '[role="textbox"][contenteditable]:not([contenteditable="false"]), textarea';
  const replyHeading = /^(?:reply|write (?:a|your) reply|回复|回覆|回復|返信|답글|répondre|responder|antworten)$/i;
  const interactive = 'a[href], button, [role="button"], [role="link"], input, textarea, select, [contenteditable="true"], video';
  const assetSelector = 'img, video, svg[role="img"], [role="img"][aria-label]';
  const mediaFrameSelector = 'a[href*="/media"], figure, [role="figure"], button, [role="button"]';
  const playbackText = /^(?:\d+\s*\/\s*\d+|[\d:]+|play|pause|mute|unmute|muted|播放|暂停|暫停|(?:已)?[静靜]音)$/i;
  const avatarName = /profile (?:picture|photo|image)|\bavatar\b|头[像貼贴]|大頭貼|個人檔案(?:相片|照片)|个人主页(?:照片|头像)|プロフィール写真|프로필 사진|photo de profil|foto de perfil|profilbild/i;
  const verifiedName = /^(?:verified(?: account| badge)?|已認證|已认证|认证标记|認證標記|認証済み|인증됨|vérifié|verificado)$/i;

  const composerPrompt = /^(?:有什麼新鮮事|有什么新鲜事|what'?s new)[?？]?$/i;
  const rowStates = new WeakMap();
  const attachmentEntries = new WeakMap();
  const pendingRows = new Set();
  const navSources = new Map();
  const originalIcons = new Map();
  const resetLayout = new Set();
  let preferences = { ...defaults };
  let ready = false;
  let masked = false;
  let originalTitle;
  let scope;
  let scopeDirty = true;
  let route = location.pathname + location.search;
  let nextRow = 1;
  let routeVersion = 0;
  let frame = 0;
  let layoutDirty = true;
  let navDirty = true;
  let activeRow;
  let preview;
  let maskedFocus;

  const navigation = [
    ['Home', '/'], ['Following', '/following/'], ['Search', '/search'],
    ['Activity', '/activity'], ['Profile', '']
  ];
  // Mail folder names shown for each Threads destination (keys above stay in English for matching).
  const folderLabels = {
    Home: ['收件匣', 'inbox', '586'], Following: ['已加星號', 'star', ''], Profile: ['寄件備份', 'sent', ''],
    Activity: ['社群網路', 'social', '689'], Search: ['最新快訊', 'info', '469']
  };
  const actionNames = [
    [/^(?:unlike|liked|取消(?:表示)?(?:点赞|點讚|讚|心动|心動)|收回(?:讚|心动|心動)|已(?:点赞|點讚|讚|心动|心動)|いいね！を取り消す|좋아요 취소|je n’aime plus|ya no me gusta|gefällt mir nicht mehr)/i, 'Unlike'],
    [/^(?:like|点赞|點讚|讚好|讚|表示心[动動]|いいね|좋아요|j’aime|me gusta|gefällt mir)/i, 'Like'],
    [/^(?:reply|回复|回覆|回復|返信|답글|répondre|responder|antworten)/i, 'Reply'],
    [/^(?:undo repost|remove repost|reposted|取消[转轉]发|取消轉發|收回轉發)/i, 'Undo repost'],
    [/^(?:repost|[转轉][发發]|轉貼|轉載|再投稿|리포스트|republier|republicar|erneut posten)/i, 'Repost'],
    [/^(?:share|分享|シェア|공유|partager|compartir|teilen)/i, 'Share'],
    [/^(?:unsave|saved|取消收藏|取消儲存|取消保存)/i, 'Unsave'],
    [/^(?:save|收藏|儲存|保存|저장|enregistrer|guardar|speichern)/i, 'Save'],
    [/^(?:more|更多|その他|더 보기|plus|más|mehr)$/i, 'More']
  ];

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function owned(node) {
    node.dataset.tecOwned = '';
    return node;
  }

  function button(className, text) {
    const node = element('button', className, text);
    node.type = 'button';
    return node;
  }

  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function iconLabel(node) {
    return node.getAttribute('aria-label') || node.querySelector('svg title')?.textContent?.trim() || '';
  }

  function normalizedPath(href) {
    try {
      return new URL(href, location.href).pathname.replace(/\/+$/, '') || '/';
    } catch {
      return '';
    }
  }

  function isThreadDetail() {
    return /\/(?:post|t)\//.test(location.pathname);
  }

  function folderRow(className, icon, label, count) {
    const node = element(className === 'link' ? 'a' : 'span', 'tec-folder tec-folder-' + icon);
    node.append(element('span', 'tec-folder-icon'), element('span', 'tec-folder-name', label),
      element('span', 'tec-folder-count', count || ''));
    return node;
  }

  function createShell() {
    const shell = owned(element('header', 'tec-ui'));
    shell.id = 'tec-shell';

    const top = element('div', 'tec-topbar');
    const menu = element('span', 'tec-icon tec-menu');
    menu.setAttribute('aria-hidden', 'true');
    const brand = element('div', 'tec-brand');
    brand.append(element('span', 'tec-logo'), element('span', 'tec-brand-name', branding.name));
    const search = element('label', 'tec-search');
    const input = element('input', 'tec-search-input');
    input.type = 'search';
    input.placeholder = '搜尋郵件';
    input.setAttribute('aria-label', '搜尋郵件');
    search.append(element('span', 'tec-icon tec-search-icon'), input, element('span', 'tec-icon tec-tune'));
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      const query = input.value.trim();
      if (!query) return;
      event.preventDefault();
      location.assign('/search?q=' + encodeURIComponent(query) + '&serp_type=default');
    });
    const status = element('span', 'tec-status-pill');
    status.append(element('span', 'tec-dot'), element('span', '', '線上'), element('span', 'tec-icon tec-caret'));
    const account = element('div', 'tec-account');
    account.append(status, element('span', 'tec-icon tec-help'), element('span', 'tec-icon tec-gear'),
      element('span', 'tec-icon tec-apps'), element('span', 'tec-avatar', branding.avatar));
    top.append(menu, brand, search, account);

    // Left app rail (Mail / Chat / Meet).
    const rail = element('div', 'tec-rail');
    for (const [label, icon, badge] of [['Mail', 'all', '99+'], ['Chat', 'chat', '1'], ['Meet', 'meet', '']]) {
      const item = element('span', 'tec-rail-item' + (label === 'Mail' ? ' tec-rail-active' : ''));
      const pill = element('span', 'tec-rail-pill');
      pill.append(element('span', 'tec-icon tec-folder-' + icon));
      if (badge) pill.append(element('span', 'tec-badge', badge));
      item.append(pill, element('span', 'tec-rail-label', label));
      rail.append(item);
    }

    const side = element('nav', 'tec-side');
    side.setAttribute('aria-label', '郵件資料夾');
    const compose = element('span', 'tec-compose', '撰寫');
    side.append(compose);
    const linkByName = new Map();
    const links = navigation.map(([name, href]) => {
      const [label, icon, count] = folderLabels[name];
      const link = folderRow('link', icon, label, count);
      if (href) link.href = href;
      link.addEventListener('click', event => {
        if (!plainClick(event)) return;
        const original = navSources.get(name);
        if (!original?.isConnected) return;
        event.preventDefault();
        original.click();
      });
      linkByName.set(name, link);
      return link;
    });
    const category = folderRow('span', 'label', '類別');
    category.classList.add('tec-folder-group');
    side.append(linkByName.get('Home'), linkByName.get('Following'), folderRow('span', 'snooze', '已延後'),
      linkByName.get('Profile'), folderRow('span', 'draft', '草稿'), category, folderRow('span', 'shop', '購物交易', '19'),
      linkByName.get('Activity'), linkByName.get('Search'), folderRow('span', 'forum', '論壇', '41'),
      folderRow('span', 'tag', '促銷內容', '60'), folderRow('span', 'caret', '更多'));
    for (const name of ['Activity', 'Search']) linkByName.get(name).classList.add('tec-folder-sub');
    for (const node of side.querySelectorAll('.tec-folder-shop, .tec-folder-forum, .tec-folder-tag')) node.classList.add('tec-folder-sub');
    const labels = element('div', 'tec-labels');
    labels.append(element('span', '', '標籤'), element('span', 'tec-icon tec-plus'));
    side.append(labels);

    const panelTop = element('div', 'tec-panel-top');
    const toolbar = element('div', 'tec-toolbar');
    const back = button('tec-back', '');
    back.setAttribute('aria-label', '返回收件匣');
    back.append(element('span', 'tec-icon tec-arrow-back'));
    back.addEventListener('click', () => history.back());
    const address = element('output', 'tec-selection', '');
    const check = element('span', 'tec-check-group');
    check.append(element('span', 'tec-check'), element('span', 'tec-icon tec-caret'));
    const pager = element('span', 'tec-pager');
    pager.append(element('span', 'tec-range', '1–50 列 (共 2,431 列)'), element('span', 'tec-icon tec-chev-left'),
      element('span', 'tec-icon tec-chev-right'));
    toolbar.append(back, check, element('span', 'tec-icon tec-refresh'), element('span', 'tec-icon tec-more'), address, pager);
    const tabs = element('div', 'tec-cats');
    for (const [label, icon, badge, hint, tone] of [
      ['主要', 'inbox', '', '', ''],
      ['促銷內容', 'tag', '', '', ''],
      ['社群網路', 'social', '1 個新對話', '最新動態通知', 'blue'],
      ['最新快訊', 'info', '2 個新對話', '帳單與訂閱通知', 'orange']
    ]) {
      const tab = element('span', 'tec-cat' + (label === '主要' ? ' tec-cat-active' : ''));
      const text = element('span', 'tec-cat-text');
      const head = element('span', 'tec-cat-head', label);
      if (badge) head.append(element('span', 'tec-cat-badge tec-' + tone, badge));
      text.append(head);
      if (hint) text.append(element('span', 'tec-cat-hint', hint));
      tab.append(element('span', 'tec-icon tec-folder-' + icon), text);
      tabs.append(tab);
    }
    const head = element('div', 'tec-thread-head');
    const title = element('h2', 'tec-thread-title', '');
    head.append(title, element('span', 'tec-thread-chip', '收件匣'));
    panelTop.append(toolbar, tabs, head);

    const apps = element('div', 'tec-apps-rail');
    for (const name of ['calendar', 'keep', 'tasks', 'contacts']) apps.append(element('span', 'tec-app tec-app-' + name, name === 'calendar' ? '31' : ''));
    apps.append(element('span', 'tec-app-sep'), element('span', 'tec-icon tec-plus'));

    shell.append(top, rail, side, panelTop, apps);
    document.body.append(shell);
    return { shell, links, address, input, title };
  }

  function createMask() {
    const dialog = owned(element('dialog', 'tec-ui'));
    dialog.id = 'tec-mask';
    dialog.setAttribute('aria-label', '收件匣');
    const top = element('div', 'tec-mask-top');
    top.append(element('span', 'tec-logo'), element('span', 'tec-brand-name', branding.name),
      element('span', 'tec-mask-search', '搜尋郵件'));
    const list = element('div', 'tec-mask-list');
    const mails = [
      ['人資部', '2027 年度員工健康檢查登記', '請於 1/15 前至系統完成登記，逾期將由人資統一安排時段…', '下午 2:14', true],
      ['陳經理', 'Re: Q1 專案時程確認', '時程表我看過了，第二階段的驗收日期要再跟客戶確認一次…', '上午 11:32', true],
      ['財務部', '十二月份請款單據繳交提醒', '各部門請於 12/20 前將本月請款單據送至財務部，電子發票請…', '上午 10:05', false],
      ['Jira', '[PROJ-482] 後台匯出報表欄位錯誤', '狀態已變更為「處理中」。指派給：你。優先順序：中…', '上午 9:48', false],
      ['資訊部', '系統維護通知：12/14（六）22:00 – 24:00', '維護期間內部系統將暫停服務，請提前儲存工作…', '昨天', false],
      ['林小姐', '會議記錄：網站改版需求討論', '附件為今天會議的記錄，有需要補充的地方再麻煩回覆…', '昨天', false],
      ['行政部', '尾牙報名表（請於本週五前回覆）', '今年尾牙訂在 1/17（五）晚上，地點與交通方式詳見表單…', '12月9日', false],
      ['GitLab', 'Pipeline #1284 has passed', 'main 分支的建置與測試已完成，共 214 項測試全部通過…', '12月9日', false],
      ['王工程師', 'Re: 主機憑證更新', '憑證已經更新完成，下次到期是明年 12 月，我已經設好提醒…', '12月8日', false],
      ['客服中心', '客戶回饋彙整（11 月）', '本月共收到 37 筆回饋，其中 5 筆需要工程端協助處理…', '12月6日', false]
    ];
    for (const [sender, subject, snippet, when, unread] of mails) {
      const row = element('div', 'tec-mask-row' + (unread ? ' tec-unread' : ''));
      const text = element('span', 'tec-mask-text');
      text.append(element('b', '', subject), element('span', '', ' - ' + snippet));
      row.append(element('span', 'tec-check'), element('span', 'tec-star'), element('span', 'tec-mask-sender', sender),
        text, element('span', 'tec-mask-when', when));
      list.append(row);
    }
    const exit = button('tec-close-mask', '返回');
    exit.title = 'Alt + B';
    exit.addEventListener('click', () => setMask(false));
    dialog.addEventListener('cancel', event => event.preventDefault());
    dialog.append(top, list, exit);
    document.body.append(dialog);
    return dialog;
  }

  const ui = createShell();
  const mask = createMask();
  const favicon = element('link');
  favicon.rel = 'icon';
  favicon.type = 'image/svg+xml';
  favicon.href = logoUrl;


  function syncHead() {
    if (preferences.enabled || masked) {
      if (document.title !== tabTitle) {
        originalTitle = document.title;
        document.title = tabTitle;
      }
      for (const icon of document.head.querySelectorAll('link[rel~="icon" i]')) {
        if (icon === favicon) continue;
        originalIcons.set(icon, icon.getAttribute('rel'));
        icon.setAttribute('rel', 'tec-original-icon');
      }
      for (const icon of originalIcons.keys()) {
        if (!icon.isConnected) originalIcons.delete(icon);
      }
      if (!favicon.isConnected) document.head.append(favicon);
    } else {
      favicon.remove();
      if (document.title === tabTitle && originalTitle !== undefined) document.title = originalTitle;
      originalTitle = undefined;
      for (const [icon, rel] of originalIcons) {
        if (icon.getAttribute('rel') === 'tec-original-icon') icon.setAttribute('rel', rel);
      }
      originalIcons.clear();
    }
  }

  const headObserver = new MutationObserver(() => {
    if (ready) syncHead();
  });
  headObserver.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['rel'] });

  function setMask(value) {
    if (masked === value) return;
    masked = value;
    if (masked) {
      maskedFocus = document.activeElement;
      closePreview(false);
      for (const video of document.querySelectorAll('video')) video.pause();
      root.dataset.tecMasked = 'true';
      mask.showModal();
    } else {
      mask.close();
      delete root.dataset.tecMasked;
      if (maskedFocus instanceof HTMLElement && maskedFocus.isConnected) {
        maskedFocus.focus({ preventScroll: true });
      }
      maskedFocus = undefined;
    }
    syncHead();
  }

  function plainClick(event) {
    return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
  }

  function syncNavigation() {
    navSources.clear();
    for (const nav of document.querySelectorAll('nav, [role="navigation"]')) {
      if (nav.closest('[data-tec-owned]')) continue;
      const links = [...nav.querySelectorAll('a[href]')];
      const primary = links.some(link => normalizedPath(link.href) === '/search') &&
        links.some(link => normalizedPath(link.href) === '/activity');
      if (!primary) continue;
      nav.dataset.tecNativeNav = '';
      for (const [name, href] of navigation) {
        if (navSources.has(name)) continue;
        const original = links.find(link => {
          if (name === 'Profile') return /^\/@[^/]+$/.test(normalizedPath(link.href));
          if (name === 'Home') {
            const logo = link.querySelector('svg[aria-label="Threads" i]');
            return !logo && ['/', '/for_you'].includes(normalizedPath(link.href));
          }
          return normalizedPath(link.href) === normalizedPath(href);
        });
        if (original) navSources.set(name, original);
      }
    }
    root.toggleAttribute('data-tec-detail', isThreadDetail());
    if (!isThreadDetail()) setText(ui.title, '');
    const query = new URLSearchParams(location.search).get('q');
    if (query && document.activeElement !== ui.input) ui.input.value = query;
    const path = normalizedPath(location.href);
    for (const [index, [name, fallback]] of navigation.entries()) {
      const link = ui.links[index];
      const href = navSources.get(name)?.href || fallback;
      if (href) link.href = href;
      else link.removeAttribute('href');
      const isHome = name === 'Home' && ['/', '/for_you'].includes(path);
      if (isHome || (href && path === normalizedPath(href))) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  function layoutMark(node, key) {
    if (!node) return;
    node.dataset[key] = '';
    resetLayout.add(node);
  }

  function syncLayout() {
    for (const node of resetLayout) {
      delete node.dataset.tecSheet;
      delete node.dataset.tecSheetPath;
      delete node.dataset.tecExtraColumn;
      delete node.dataset.tecNativeHeader;
      delete node.dataset.tecSheetTools;
      delete node.dataset.tecThreadDetail;
      delete node.dataset.tecComposer;
    }
    resetLayout.clear();
    if (!scope) return;
    if (isThreadDetail()) layoutMark(scope, 'tecThreadDetail');
    const feeds = [...scope.querySelectorAll(regionSelector)].filter(feed =>
      feed.getClientRects().length && (/^(?:feed|column body|列正文|欄正文|欄內容|列内容|直欄內文|直栏正文|columna|corps de la colonne)/i.test(
        feed.getAttribute('aria-label') || feed.getAttribute('role') || ''
      ) || feed.querySelector(rowSelector))
    );
    if (feeds.length === 0 && scope.querySelector(rowSelector)) feeds.push(scope);
    if (feeds.length !== 1) return;
    const [feed] = feeds;
    layoutMark(scope, 'tecSheet');
    // Gmail has no "What's new?" composer; hide the block that holds the prompt.
    const prompt = [...feed.querySelectorAll('span, div')].find(node =>
      !node.childElementCount && composerPrompt.test(node.textContent.trim()));
    if (prompt) {
      let block = prompt;
      while (block.parentElement && block.parentElement !== feed && !block.parentElement.querySelector(rowSelector)) {
        block = block.parentElement;
      }
      if (!block.querySelector(rowSelector)) layoutMark(block, 'tecComposer');
    }
    for (let node = feed; node && node !== scope; node = node.parentElement) {
      layoutMark(node, 'tecSheetPath');
      if (node.parentElement === scope && scope.matches(threadsLayoutSelector)) {
        for (const sibling of scope.children) {
          if (sibling !== node) layoutMark(sibling, 'tecExtraColumn');
        }
      }
    }
    for (const header of scope.querySelectorAll('#barcelona-header')) {
      let branch = header;
      while (branch.parentElement && !branch.parentElement.contains(feed)) branch = branch.parentElement;
      if (branch === scope || branch.contains(feed)) continue;
      const tools = branch.querySelector('input:not([type="hidden"]), [role="searchbox"], [role="tablist"]');
      layoutMark(branch, tools ? 'tecSheetTools' : 'tecNativeHeader');
    }
  }

  function closestRow(node) {
    return node.closest(rowSelector);
  }

  function insideRow(row, selector, quotes) {
    return [...row.querySelectorAll(selector)].filter(node => {
      if (node.closest('[data-tec-owned]')) return false;
      const owner = closestRow(node);
      return owner === row || quotes?.has(owner);
    });
  }

  function postLink(row) {
    const links = insideRow(row, postAnchor).filter(link => !/\/media(?:\/|$)/.test(normalizedPath(link.href)));
    return links.find(link => link.querySelector('time')) || links[0];
  }

  function enclosingPost(row) {
    const parent = row.parentElement?.closest(rowSelector);
    if (!parent) return null;
    const list = row.parentElement.closest('[role="feed"], [role="list"], ol, ul');
    if (list && parent !== list && parent.contains(list)) return null;
    return (rowStates.get(parent)?.permalink || postLink(parent)) ? parent : null;
  }

  function worksheetRow(node) {
    let row = closestRow(node);
    for (let parent = row && enclosingPost(row); parent; parent = enclosingPost(parent)) row = parent;
    return row;
  }

  function branchBelow(ancestor, node) {
    if (!node || node === ancestor || !ancestor.contains(node)) return null;
    while (node.parentElement !== ancestor) node = node.parentElement;
    return node;
  }

  function actionName(label) {
    return actionNames.find(([pattern]) => pattern.test(label))?.[1] || '';
  }

  function styleActions(row, marked, quotes) {
    const actions = [];
    for (const control of insideRow(row, buttonSelector, quotes)) {
      const rawText = control.textContent?.trim() || '';
      const label = iconLabel(control) || rawText;
      const kind = actionName(label);
      if (!kind) continue;
      const pressed = control.getAttribute('aria-pressed') === 'true';
      const name = pressed && kind === 'Like' ? 'Unlike' : kind;
      const countText = control.querySelector('[dir]')?.textContent?.trim() || rawText;
      const count = countText.match(/^[\d][\d.,\s]*[kmb万萬亿億]?$/i)?.[0] ||
        label.match(/\s([\d][\d.,\u00a0]*[kmb万萬亿億]?)$/i)?.[1];
      const value = count ? name + ' (' + count + ')' : name;
      if (control.dataset.tecAction !== value) control.dataset.tecAction = value;
      // Separate kind and count so the stylesheet can rename each action without matching the count.
      if (control.dataset.tecKind !== name) control.dataset.tecKind = name;
      const suffix = count ? ' (' + count + ')' : '';
      if (control.dataset.tecCount !== suffix) control.dataset.tecCount = suffix;
      marked.add(control);
      if (kind !== 'More' && closestRow(control) === row) actions.push(control);
    }
    return actions;
  }

  function styleActionBars(actions, state) {
    const controls = new Set(actions);
    const bars = new Set();
    for (const control of actions) {
      let bar = control.parentElement;
      if (bar.children.length === 1) bar = bar.parentElement;
      const slots = [...bar.children];
      if (slots.length < 2 || !slots.every(slot =>
        controls.has(slot) || (slot.children.length === 1 && controls.has(slot.firstElementChild))
      )) continue;
      bars.add(bar);
      bar.dataset.tecActions = '';
    }
    for (const bar of state.bars) {
      if (!bars.has(bar)) delete bar.dataset.tecActions;
    }
    state.bars = bars;
  }

  function isAvatar(node) {
    const label = node.getAttribute('alt') || iconLabel(node) ||
      node.querySelector('title')?.textContent || (node.parentElement && iconLabel(node.parentElement)) || '';
    return avatarName.test(label);
  }

  function avatarContainer(node, limit) {
    let target = node;
    while (target.parentElement && target.parentElement !== limit && !target.parentElement.matches(rowSelector)) {
      const parent = target.parentElement;
      const itsButton = parent.matches(buttonSelector + ',a[href]');
      const text = parent.textContent?.trim() || '';
      const glyphText = [...parent.querySelectorAll('svg title')].map(title => title.textContent.trim()).join('');
      const avatarOnly = parent.children.length === 1 || (itsButton && (!text || text === glyphText));
      if (!avatarOnly || parent.querySelector('time,input,textarea,[contenteditable="true"]')) break;
      target = parent;
      if (itsButton) {
        const slot = target.parentElement;
        if (slot && slot !== limit && slot.children.length === 1 && !slot.matches(rowSelector)) target = slot;
        break;
      }
    }
    return target;
  }

  function markVisualNoise(node, limit) {
    if (node.closest('[data-tec-owned]')) return;
    let target;
    if (isAvatar(node)) {
      target = avatarContainer(node, limit);
    } else if (verifiedName.test(node.getAttribute('alt') || iconLabel(node) || node.querySelector('title')?.textContent || '')) {
      target = avatarContainer(node, limit);
    }
    if (target) target.dataset.tecNoise = '';
    return target;
  }

  function mediaUrl(...values) {
    for (const value of values) {
      if (!value) continue;
      try {
        const url = new URL(value, location.href);
        if (['http:', 'https:', 'blob:'].includes(url.protocol) ||
            (url.protocol === 'data:' && /^data:(?:image|video)\//i.test(value))) return url.href;
      } catch {
        // A pending lazy-loading value can be invalid until React sets a source.
      }
    }
    return '';
  }

  function srcsetFirst(value) {
    if (!value || value.startsWith('data:')) return '';
    return value.trim().match(/^[^\s,]+/)?.[0] || '';
  }

  function extractMedia(node, cover) {
    const video = node instanceof HTMLVideoElement;
    const pictureSource = node.closest('picture')?.querySelector('source[srcset]');
    const poster = video ? mediaUrl(
      node.poster, node.getAttribute('data-poster'), cover?.currentSrc,
      cover?.getAttribute('src'), cover?.getAttribute('data-src')
    ) : '';
    const candidates = [...node.querySelectorAll('source[src]')];
    const explicitVideo = candidates.find(source => !source.type || node.canPlayType(source.type));
    const source = node.getAttribute('src');
    const deferred = node.getAttribute('data-src');
    const src = mediaUrl(
      deferred && (!source || source.startsWith('data:')) ? deferred : '',
      node.currentSrc,
      source,
      deferred,
      explicitVideo?.src,
      srcsetFirst(node.getAttribute('srcset')),
      srcsetFirst(pictureSource?.getAttribute('srcset')),
      srcsetFirst(node.getAttribute('data-srcset'))
    );
    if (src || poster) node.dataset.originSrc = video ? (poster || src) : src;
    else delete node.dataset.originSrc;
    return { node, video, src, poster, cover };
  }

  function isPostMedia(node) {
    if (node instanceof HTMLVideoElement) return true;
    if (isAvatar(node) || node.closest('[data-tec-noise]')) return false;
    if (node.closest('a[href*="/media"], [role="figure"], figure')) return true;
    const width = parseInt(node.getAttribute('width'), 10) || node.naturalWidth || node.clientWidth;
    const height = parseInt(node.getAttribute('height'), 10) || node.naturalHeight || node.clientHeight;
    return Math.max(width, height) >= 112 || Boolean(node.closest('picture') && !node.closest(buttonSelector));
  }

  function mediaHasCopy(parent, container) {
    // A player's SVG labels (such as "已静音") describe controls, not post text.
    const walker = document.createTreeWalker(parent, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node instanceof Element) {
          return node === container || node.matches('svg, picture, video, [aria-hidden="true"], [data-tec-owned]')
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_SKIP;
        }
        return node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    const text = [];
    while (walker.nextNode()) text.push(walker.currentNode.textContent.trim());
    return text.length > 0 && !playbackText.test(text.join(' '));
  }

  function isVideoCover(video, img) {
    const poster = mediaUrl(video.poster, video.getAttribute('data-poster'));
    const src = mediaUrl(img.currentSrc, img.getAttribute('src'), img.getAttribute('data-src'));
    if (poster && poster === src) return true;
    return img.getAttribute('aria-hidden') === 'true' &&
      img.closest(mediaFrameSelector) === video.closest(mediaFrameSelector);
  }

  function mediaContainer(row, node, boundary, player) {
    if (node === boundary) return node;
    const explicit = !player && node.closest('a[href*="/media"], figure, [role="figure"], picture');
    let container = explicit && explicit !== boundary && boundary.contains(explicit) ? explicit : node;
    while (container.parentElement && container.parentElement !== boundary && container.parentElement !== row) {
      const parent = container.parentElement;
      if (parent.matches(rowSelector) || parent.querySelector('time,[data-tec-action],[contenteditable="true"]')) break;
      if (player && (parent.querySelectorAll('video').length !== 1 ||
          [...parent.querySelectorAll('img')].some(img => !isVideoCover(player, img)))) break;
      const links = [...parent.querySelectorAll('a[href]')];
      if (links.some(link => !/\/media(?:\/|$)/.test(normalizedPath(link.href)) && !container.contains(link))) break;
      if (mediaHasCopy(parent, container)) break;
      container = parent;
    }
    return container;
  }

  const textSkip = 'button, [role="button"], [data-tec-action], [data-tec-source-time], time, svg, [data-tec-noise], [data-tec-media-box], [data-tec-owned], [data-tec-inline-quote]';

  // Plain text of one body fragment, without buttons, counters, translate links or quoted posts.
  function fragmentText(part) {
    const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return node.parentElement?.closest(textSkip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    let text = '';
    while (walker.nextNode()) text += walker.currentNode.textContent;
    return text.replace(/\s+/g, ' ').trim();
  }

  // Gmail-style date: time of day for today, "12月9日" this year, "2025/11/14" otherwise.
  function mailDate(time, fallback) {
    const value = time?.getAttribute('datetime');
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return fallback;
    const now = new Date();
    if (date.toDateString() === now.toDateString()) {
      return date.toLocaleTimeString('zh-TW', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '');
    }
    if (date.getFullYear() === now.getFullYear()) return (date.getMonth() + 1) + '月' + date.getDate() + '日';
    return date.getFullYear() + '/' + (date.getMonth() + 1) + '/' + date.getDate();
  }

  // Stable pseudo "unread" flag so the list mixes bold and read rows like a real inbox.
  function looksUnread(path) {
    let hash = 0;
    for (const char of path) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return hash % 3 === 0;
  }

  function newRowState(row) {
    const index = owned(button('tec-cell tec-row-index', ''));
    const status = owned(element('div', 'tec-cell tec-status'));
    const owner = owned(element('a', 'tec-cell tec-owner'));
    const attachment = owned(element('div', 'tec-cell tec-attachment'));
    const updated = owned(element('a', 'tec-cell tec-updated'));
    const line = owned(element('div', 'tec-cell tec-line'));
    // Gmail-style hover actions; each forwards the click to the matching native Threads control.
    const hover = owned(element('div', 'tec-cell tec-hover'));
    for (const [label, icon, kinds] of [
      ['封存', 'archive', ['Save', 'Unsave']], ['回覆', 'reply', ['Reply']],
      ['轉寄', 'forward', ['Repost', 'Undo repost']], ['分享', 'share', ['Share']]
    ]) {
      const action = button('tec-hover-btn', '');
      action.title = label;
      action.setAttribute('aria-label', label);
      action.append(element('span', 'tec-icon tec-act-' + icon));
      action.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        const native = [...row.querySelectorAll('[data-tec-kind]')].find(node =>
          kinds.includes(node.dataset.tecKind) && closestRow(node) === row);
        native?.click();
      });
      hover.append(action);
    }
    const subject = element('span', 'tec-subject');
    const snippet = element('span', 'tec-snippet');
    line.append(subject, snippet);
    for (const [link, key] of [[owner, 'profile'], [updated, 'permalink'], [line, 'permalink']]) {
      link.addEventListener('click', event => {
        const original = rowStates.get(row)?.[key];
        if (!plainClick(event) || !original?.isConnected) return;
        event.preventDefault();
        original.click();
      });
    }
    const state = {
      index, status, owner, attachment, updated, line, hover, subject, snippet, parts: [], quotes: new Set(), marked: new Set(), bars: new Set(),
      noise: new Set(), boxes: new Set(), buttons: new Map()
    };
    rowStates.set(row, state);
    return state;
  }

  function rowDepth(row, path) {
    const explicit = parseInt(row.getAttribute('aria-level'), 10);
    if (explicit > 1) return Math.min(explicit - 1, 3);
    let nested = 0;
    for (let parent = row.parentElement?.closest(rowSelector); parent; parent = parent.parentElement?.closest(rowSelector)) nested += 1;
    if (nested) return Math.min(nested, 3);
    if (!isThreadDetail() || path === normalizedPath(location.href)) return 0;
    // Threads adds a preceding connector branch to reply chains inside the detail view.
    const contentBranch = branchBelow(row, rowStates.get(row)?.permalink);
    return contentBranch && contentBranch.previousElementSibling &&
      !contentBranch.previousElementSibling.hasAttribute('data-tec-owned') ? 2 : 1;
  }

  function updateAttachments(row, state) {
    const assets = insideRow(row, 'img, video', state.quotes);
    const videos = new Map();
    const covers = new Set();
    const boundaryFor = node => {
      const owner = closestRow(node);
      if (owner && owner !== row) return owner;
      const part = branchBelow(state.layout, node);
      return part?.getAttribute('data-tec-part') === 'description' ? part : state.layout;
    };
    for (const node of assets) {
      if (!(node instanceof HTMLVideoElement)) continue;
      const frame = mediaContainer(row, node, boundaryFor(node), node);
      const images = [...frame.querySelectorAll('img')];
      for (const img of images) covers.add(img);
      videos.set(node, { ...extractMedia(node, images[0]), frame });
    }
    const records = assets.filter(node => !covers.has(node) && isPostMedia(node))
      .map(node => videos.get(node) || extractMedia(node));
    const boxes = new Set();
    const present = new Set();
    for (const [index, record] of records.entries()) {
      const { node, video } = record;
      record.box = mediaContainer(row, record.frame || node, boundaryFor(node));
      boxes.add(record.box);
      present.add(node);
      let entry = state.buttons.get(node);
      if (!entry) {
        const trigger = button('tec-file', '');
        trigger.setAttribute('aria-expanded', 'false');
        entry = { trigger };
        attachmentEntries.set(trigger, entry);
        state.buttons.set(node, entry);
      }
      entry.record = record;
      const number = String(index + 1).padStart(2, '0');
      const extension = video
        ? record.src.match(/\.(mp4|webm|ogv)(?:[?#]|$)/i)?.[1] || 'mp4'
        : record.src.match(/\.(png|jpe?g|gif|webp|avif|svg)(?:[?#]|$)/i)?.[1] || 'png';
      const name = (video ? 'MEDIA_' : 'IMG_') + number + '.' + extension.toLowerCase();
      setText(entry.trigger, name);
      entry.trigger.title = '預覽 ' + name;
      if (state.attachment.children[index] !== entry.trigger) {
        state.attachment.insertBefore(entry.trigger, state.attachment.children[index] || null);
      }
    }
    for (const [node, entry] of state.buttons) {
      if (present.has(node)) continue;
      if (preview?.entry === entry) closePreview(false);
      entry.trigger.remove();
      state.buttons.delete(node);
    }
    for (const box of state.boxes) {
      if (!boxes.has(box)) delete box.dataset.tecMediaBox;
    }
    for (const box of boxes) {
      if (!box.hasAttribute('data-tec-media-box') && box.isConnected && preferences.collapseMedia) {
        for (const video of box.matches('video') ? [box] : box.querySelectorAll('video')) {
          if (video !== preview?.player) video.pause();
        }
      }
      box.dataset.tecMediaBox = '';
    }
    state.boxes = boxes;
    state.attachment.dataset.tecEmpty = String(records.length === 0);
    // The inbox list shows three chips and a "+N" counter, like Gmail.
    if (records.length > 3) state.attachment.dataset.tecMore = '+' + (records.length - 3);
    else delete state.attachment.dataset.tecMore;
  }

  function fragmentHasContent(part) {
    const hidden = '[data-tec-noise], [data-tec-source-time], [data-tec-source-owner], [data-tec-action="More"], [aria-hidden="true"], svg';
    const visible = 'img, video, input, textarea, [contenteditable], [data-tec-action]';
    if (part.matches(hidden)) return false;
    if (part.matches(visible)) return true;
    const walker = document.createTreeWalker(part, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!(node instanceof Element)) return node.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        if (node.matches(hidden)) return NodeFilter.FILTER_REJECT;
        return node.matches(visible) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    return Boolean(walker.nextNode());
  }

  function placeRowParts(row, state, layout, head, content, nativeOwner, threadMain) {
    const parts = [...layout.children].filter(part => !part.hasAttribute('data-tec-owned'));
    const bodyIndex = parts.indexOf(content);
    const body = [];
    for (const node of state.parts) {
      delete node.dataset.tecPart;
      delete node.dataset.tecLastDescription;
    }
    if (state.layout && state.layout !== layout) {
      delete state.layout.dataset.tecGrid;
      state.layout.style.removeProperty('--tec-description-lines');
    }
    state.layout = layout;
    state.parts = parts;
    layout.dataset.tecGrid = '';
    for (const [index, part] of parts.entries()) {
      let name;
      if (nativeOwner && part === head) name = 'owner';
      else if (part !== content && !fragmentHasContent(part)) name = 'connector';
      else if (threadMain && bodyIndex >= 0 && index > bodyIndex) name = 'thread-tools';
      else {
        name = 'description';
        body.push(part);
      }
      part.dataset.tecPart = name;
    }
    if (body.length) body.at(-1).dataset.tecLastDescription = '';
    layout.style.setProperty('--tec-description-lines', Math.max(1, body.length));
    if (layout !== row) {
      for (const sibling of row.children) {
        if (sibling === layout || fragmentHasContent(sibling)) continue;
        sibling.dataset.tecPart = 'connector';
        state.parts.push(sibling);
      }
    }
    return body;
  }

  function updateRow(row) {
    if (enclosingPost(row)) {
      if (rowStates.has(row)) cleanRow(row);
      row.dataset.tecInlineQuote = '';
      return;
    }
    delete row.dataset.tecInlineQuote;
    const permalink = postLink(row);
    const semantic = row.matches('article,[role="article"]');
    if (!permalink && !semantic) {
      if (rowStates.has(row)) cleanRow(row);
      return;
    }
    if (row.closest('[role="dialog"], dialog, [data-tec-owned]')) return;
    const state = rowStates.get(row) || newRowState(row);
    const quotes = new Set([...row.querySelectorAll(rowSelector)].filter(quote => worksheetRow(quote) === row));
    for (const quote of state.quotes) {
      if (!quotes.has(quote)) delete quote.dataset.tecInlineQuote;
    }
    for (const quote of quotes) {
      if (rowStates.has(quote)) cleanRow(quote);
      quote.dataset.tecInlineQuote = '';
    }
    state.quotes = quotes;
    const path = permalink ? normalizedPath(permalink.href) : '';
    if (state.path !== path || state.version !== routeVersion) {
      if (activeRow === row) selectRow();
      if (preview && state.attachment.contains(preview.entry.trigger)) closePreview(false);
      state.path = path;
      state.version = routeVersion;
      state.number = nextRow++;
    }
    state.permalink = permalink;
    const profile = insideRow(row, 'a[href]').find(link =>
      /^\/@[^/]+$/.test(normalizedPath(link.href)) && link.textContent?.trim()
    );
    if (state.profile && state.profile !== profile) delete state.profile.dataset.tecProfileLink;
    state.profile = profile;
    if (profile) profile.dataset.tecProfileLink = '';
    const markedActions = new Set();
    const actions = styleActions(row, markedActions, quotes);
    for (const control of state.marked) {
      if (!markedActions.has(control)) {
        delete control.dataset.tecAction;
        delete control.dataset.tecKind;
        delete control.dataset.tecCount;
      }
    }
    state.marked = markedActions;
    styleActionBars(actions, state);

    // Keep the native post header and body in their original React tree.
    let layout = row;
    if (permalink && actions.length) {
      const first = branchBelow(row, permalink);
      if (first?.contains(actions[0])) layout = first;
    }
    const head = branchBelow(layout, permalink);
    const content = actions.map(control => branchBelow(layout, control)).find(branch => branch && branch !== head);
    const nativeOwner = Boolean(content && head && profile && head.contains(profile));
    const threadMain = Boolean(path && isThreadDetail() && path === normalizedPath(location.href));
    if (state.hiddenTime && state.hiddenTime !== permalink) delete state.hiddenTime.dataset.tecSourceTime;
    if (permalink) permalink.dataset.tecSourceTime = '';
    state.hiddenTime = permalink;
    if (state.hiddenOwner && state.hiddenOwner !== profile) delete state.hiddenOwner.dataset.tecSourceOwner;
    if (profile && !nativeOwner) profile.dataset.tecSourceOwner = '';
    else if (profile) delete profile.dataset.tecSourceOwner;
    state.hiddenOwner = nativeOwner ? null : profile;

    const noise = new Set();
    for (const asset of insideRow(row, assetSelector, quotes)) {
      const target = markVisualNoise(asset, closestRow(asset) === row ? layout : closestRow(asset));
      if (target) noise.add(target);
    }
    for (const target of state.noise) {
      if (!noise.has(target)) delete target.dataset.tecNoise;
    }
    state.noise = noise;
    const body = placeRowParts(row, state, layout, head, content, nativeOwner, threadMain);
    const depth = rowDepth(row, path);
    row.dataset.excelProcessed = '1';
    row.dataset.tecDepth = String(depth);
    if (depth) row.style.setProperty('--tec-indent', 5 + Math.min(depth, 3) * 6 + 'px');
    else row.style.removeProperty('--tec-indent');
    setText(state.index, String(state.number));
    state.index.setAttribute('aria-label', '選取第 ' + state.number + ' 封');
    setText(state.status, depth ? '回覆' : '');
    const ownerName = profile?.textContent?.trim() || '—';
    setText(state.owner, ownerName);
    state.index.dataset.initial = ownerName.replace(/^[^\p{L}\p{N}]+/u, '').charAt(0).toUpperCase() || '?';
    let hue = 0;
    for (const char of ownerName) hue = (hue * 31 + char.charCodeAt(0)) % 360;
    state.index.style.setProperty('--tec-avatar-hue', String(hue));
    if (profile) state.owner.href = profile.href;
    else state.owner.removeAttribute('href');
    const time = permalink?.querySelector('time');
    setText(state.updated, mailDate(time, time?.textContent?.trim() || permalink?.textContent?.trim() || '—'));
    if (permalink) state.updated.href = permalink.href;
    else state.updated.removeAttribute('href');
    state.updated.title = permalink?.querySelector('time')?.getAttribute('title') || '';

    if (nativeOwner) state.owner.remove();
    const texts = body.map(fragmentText).filter(Boolean);
    setText(state.subject, texts[0] || '(無主旨)');
    if (threadMain) setText(ui.title, texts[0] || '(無主旨)');
    setText(state.snippet, texts.length > 1 ? ' - ' + texts.slice(1).join(' ') : '');
    state.line.title = texts.join('\n');
    row.toggleAttribute('data-tec-unread', depth === 0 && looksUnread(path));
    for (const addon of [state.index, state.status, state.line, state.attachment, state.updated, state.hover, ...(nativeOwner ? [] : [state.owner])]) {
      if (addon.parentElement !== layout) layout.append(addon);
    }
    updateAttachments(row, state);
    state.text = insideRow(row,
      '[data-post-text], :is([dir="auto"], p):not(a *, button *, [role="button"] *, [data-tec-part="owner"] *)'
    ).find(node => body.some(part => part === node || part.contains(node)));
    if (activeRow === row) updateFormula(state);
  }

  function cleanRow(row) {
    const state = rowStates.get(row);
    if (activeRow === row) selectRow();
    for (const node of [state.index, state.status, state.owner, state.line, state.attachment, state.updated, state.hover]) node.remove();
    row.removeAttribute('data-tec-unread');
    for (const node of state.parts) {
      delete node.dataset.tecPart;
      delete node.dataset.tecLastDescription;
    }
    for (const quote of state.quotes) delete quote.dataset.tecInlineQuote;
    for (const node of state.boxes) delete node.dataset.tecMediaBox;
    for (const node of state.marked) {
      delete node.dataset.tecAction;
      delete node.dataset.tecKind;
      delete node.dataset.tecCount;
    }
    for (const bar of state.bars) delete bar.dataset.tecActions;
    for (const node of state.noise) delete node.dataset.tecNoise;
    if (state.profile) delete state.profile.dataset.tecProfileLink;
    if (state.hiddenTime) delete state.hiddenTime.dataset.tecSourceTime;
    if (state.hiddenOwner) delete state.hiddenOwner.dataset.tecSourceOwner;
    delete state.layout.dataset.tecGrid;
    state.layout.style.removeProperty('--tec-description-lines');
    delete row.dataset.excelProcessed;
    delete row.dataset.tecDepth;
    row.style.removeProperty('--tec-indent');
    rowStates.delete(row);
  }

  function updateFormula(state) {
    setText(ui.address, state ? '已選取 1 個會話群組' : '');
  }

  function selectRow(row) {
    if (activeRow) delete activeRow.dataset.tecSelected;
    activeRow = row;
    if (row) row.dataset.tecSelected = '';
    updateFormula(row && rowStates.get(row));
  }

  function closePreview(restoreFocus = true) {
    if (!preview) return;
    const { panel, entry, player, native, revealedBox, abort } = preview;
    preview = undefined;
    abort?.abort();
    if (native) restoreVideo(native);
    else if (player instanceof HTMLVideoElement) player.pause();
    if (!native?.surface) panel.remove();
    if (revealedBox) delete revealedBox.dataset.tecReveal;
    entry.trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus && entry.trigger.isConnected) entry.trigger.focus({ preventScroll: true });
  }

  function prepareVideo(node, poster) {
    const native = { node, controls: node.controls, muted: node.muted };
    if (poster && !node.poster) {
      node.poster = poster;
      native.addedPoster = poster;
    }
    node.controls = true;
    node.muted = true;
    return native;
  }

  function restoreVideo(native) {
    const { node, surface, bar, note, hosts, attributes, stopClick } = native;
    node.pause();
    node.controls = native.controls;
    node.muted = native.muted;
    if (native.addedPoster && node.poster === native.addedPoster) node.removeAttribute('poster');
    if (!surface) return;
    if (surface.matches(':popover-open')) surface.hidePopover();
    surface.removeEventListener('click', stopClick);
    for (const [name, value] of attributes) {
      if (value === null) surface.removeAttribute(name);
      else surface.setAttribute(name, value);
    }
    for (const host of hosts) delete host.dataset.tecPreviewHost;
    delete surface.dataset.tecVideoPreview;
    delete node.dataset.tecVideoPlayer;
    bar.remove();
    note.remove();
  }

  function dockVideo(native, record, bar, note) {
    const { node } = native;
    const surface = node.parentElement;
    if (!surface?.showPopover || surface.hasAttribute('popover') || !record.frame?.contains(surface)) return false;
    const hosts = [];
    for (let parent = surface.parentElement; parent && parent !== scope; parent = parent.parentElement) {
      if (!parent.hasAttribute('data-tec-media-box')) continue;
      parent.dataset.tecPreviewHost = '';
      hosts.push(parent);
    }
    const attributes = ['popover', 'role', 'aria-label'].map(name => [name, surface.getAttribute(name)]);
    const stopClick = event => event.stopPropagation();
    surface.addEventListener('click', stopClick);
    surface.setAttribute('popover', 'manual');
    surface.setAttribute('role', 'dialog');
    surface.setAttribute('aria-label', '影片預覽');
    surface.dataset.tecVideoPreview = '';
    node.dataset.tecVideoPlayer = '';
    surface.prepend(bar);
    surface.append(note);
    Object.assign(native, { surface, bar, note, hosts, attributes, stopClick });
    try {
      surface.showPopover();
      return node.getClientRects().length > 0;
    } catch {
      return false;
    }
  }

  function startVideoPreview(entry, record, bar, close, panel) {
    const { node, poster } = record;
    let native = prepareVideo(node, poster);
    const note = owned(element('p', 'tec-preview-note', '影片載入中…'));
    note.setAttribute('role', 'status');
    let revealedBox;
    if (dockVideo(native, entry.record, bar, note)) {
      panel = native.surface;
    } else {
      if (native.surface) {
        restoreVideo(native);
        native = prepareVideo(node, poster);
      }
      revealedBox = entry.record.box;
      revealedBox.dataset.tecReveal = '';
      setText(note, '正在郵件列中播放。');
      panel.append(bar, note);
      document.body.append(panel);
      node.scrollIntoView({ block: 'nearest' });
    }
    const abort = new AbortController();
    preview = { panel, entry, player: node, native, revealedBox, abort };
    note.hidden = Boolean(native.surface && node.readyState >= 2);
    node.addEventListener('loadeddata', () => { if (native.surface) note.hidden = true; }, { signal: abort.signal });
    node.addEventListener('error', () => {
      note.hidden = false;
      setText(note, '影片無法載入。');
    }, { signal: abort.signal });
    node.play()?.catch(() => {
      if (!abort.signal.aborted && node.error) {
        note.hidden = false;
        setText(note, '影片無法載入。');
      }
    });
    close.focus({ preventScroll: true });
  }

  function openPreview(entry) {
    if (preview?.entry === entry) {
      closePreview();
      return;
    }
    closePreview(false);
    const record = extractMedia(entry.record.node, entry.record.cover);
    const { node, video, src } = record;
    const box = entry.record.box;
    const panel = owned(element('section', 'tec-ui'));
    panel.id = 'tec-preview';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '附件預覽');
    const bar = owned(element('div', 'tec-preview-bar'));
    const close = button('tec-preview-close', '關閉');
    close.addEventListener('click', event => {
      event.stopPropagation();
      closePreview();
    });
    bar.append(element('strong', '', video ? '影片預覽' : '附件預覽'), close);
    entry.trigger.setAttribute('aria-expanded', 'true');
    if (video) {
      startVideoPreview(entry, record, bar, close, panel);
      return;
    }

    const fallback = button('tec-native-media', '在郵件中顯示原始附件');
    fallback.addEventListener('click', () => {
      preview.revealedBox = box;
      box.dataset.tecReveal = '';
      preview.player?.remove();
      setText(fallback, '已在郵件中顯示');
      fallback.disabled = true;
      node.scrollIntoView({ block: 'nearest' });
    });
    panel.append(bar);
    let player;
    if (src) {
      player = element('img', 'tec-preview-asset');
      player.alt = node.alt || '郵件附件';
      fallback.hidden = true;
      player.addEventListener('error', () => { fallback.hidden = false; });
      player.src = src;
    }
    if (player) panel.append(player);
    panel.append(fallback);
    document.body.append(panel);
    preview = { panel, entry, player };
    close.focus({ preventScroll: true });
  }

  function visit(node) {
    if (!(node instanceof Element) || node.closest('[data-tec-owned]')) return;
    const parentRow = worksheetRow(node);
    if (parentRow) pendingRows.add(parentRow);
    for (const row of node.querySelectorAll(rowSelector)) pendingRows.add(row);
    if (!parentRow && node.matches(assetSelector)) markVisualNoise(node, scope);
    if (!parentRow) {
      for (const asset of node.querySelectorAll(assetSelector)) {
        if (!closestRow(asset)) markVisualNoise(asset, scope);
      }
    }
  }

  function isOwnMutation(record) {
    if (record.target instanceof Element && record.target.closest('[data-tec-owned]')) return true;
    if (record.target.parentElement?.closest('[data-tec-owned]')) return true;
    if (record.type !== 'childList') return false;
    const changed = [...record.addedNodes, ...record.removedNodes];
    return changed.length > 0 && changed.every(node => node instanceof Element && node.hasAttribute('data-tec-owned'));
  }

  function schedule() {
    if (ready && preferences.enabled && !frame) frame = requestAnimationFrame(flush);
  }

  function findScope() {
    // Threads leaves old route trees mounted with the same layout ID.
    const layouts = [...document.querySelectorAll(threadsLayoutSelector)];
    const visible = node => node.getBoundingClientRect().width > 0;
    if (layouts.length) return layouts.findLast(visible);
    return [...document.querySelectorAll(layoutSelector)].find(visible);
  }

  function styleReplyDialog(dialog) {
    if (!dialog || dialog.hasAttribute('data-tec-owned')) return;
    const editor = dialog.querySelector(editorSelector);
    const heading = dialog.querySelector('h1, h2, [role="heading"]');
    if (!editor || !replyHeading.test(heading?.textContent.trim() || '')) return;
    const panel = branchBelow(dialog, editor);
    if (!panel || panel.hasAttribute('data-tec-reply-dialog')) return;
    panel.dataset.tecReplyDialog = '';
    for (const asset of panel.querySelectorAll(assetSelector)) markVisualNoise(asset, panel);
  }

  const feedObserver = new MutationObserver(records => {
    for (const record of records) {
      if (isOwnMutation(record)) continue;
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (!target) continue;
      const row = rowStates.has(target) ? target : worksheetRow(target);
      if (row) pendingRows.add(row);
      if (!row && record.type === 'attributes' && target.matches(assetSelector)) markVisualNoise(target, scope);
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches(regionSelector) || node.querySelector(regionSelector)) layoutDirty = true;
        visit(node);
      }
      for (const node of record.removedNodes) {
        if (node instanceof Element && (node.matches(regionSelector) || node.querySelector(regionSelector))) {
          layoutDirty = true;
          break;
        }
      }
    }
    schedule();
  });

  // Observe route containers outside the feed so a hidden SPA view can become active again.
  const pageObserver = new MutationObserver(records => {
    if (!scope?.isConnected) scopeDirty = true;
    for (const record of records) {
      if (isOwnMutation(record)) continue;
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (!target) continue;
      if (record.type === 'attributes') {
        if ((scope && target.contains(scope)) || target.matches(layoutSelector) ||
            (target.childElementCount && target.querySelector(layoutSelector))) scopeDirty = true;
        continue;
      }
      if (scope?.contains(target)) continue;
      const additions = [...record.addedNodes].filter(node => node instanceof Element);
      styleReplyDialog(target.closest(dialogSelector));
      for (const node of additions) {
        if (node.matches(dialogSelector)) styleReplyDialog(node);
        for (const dialog of node.querySelectorAll(dialogSelector)) styleReplyDialog(dialog);
      }
      if (additions.some(node => node.matches(layoutSelector) || node.querySelector(layoutSelector))) scopeDirty = true;
      if (target.closest('nav,[role="navigation"]') || additions.some(node =>
        node.matches('nav,[role="navigation"]') || node.querySelector('nav,[role="navigation"]')
      )) {
        navDirty = true;
      }
    }
    if (scopeDirty || navDirty) schedule();
  });

  function flush() {
    frame = 0;
    if (!preferences.enabled) return;
    const destination = location.pathname + location.search;
    const changedRoute = route !== destination;
    const found = changedRoute || scopeDirty || !scope?.isConnected ? findScope() : scope;
    scopeDirty = false;
    const changedScope = scope !== found;
    if (changedRoute || changedScope) {
      route = destination;
      routeVersion += 1;
      nextRow = 1;
      pendingRows.clear();
      closePreview(false);
      selectRow();
      layoutDirty = navDirty = true;
    }
    if (changedScope) {
      feedObserver.disconnect();
      scope = found;
      layoutDirty = true;
      if (scope) {
        feedObserver.observe(scope, {
          childList: true, subtree: true, characterData: true, attributes: true,
          attributeFilter: [
            'src', 'srcset', 'poster', 'data-src', 'data-srcset', 'data-poster', 'alt',
            'href', 'datetime', 'aria-label', 'aria-pressed', 'aria-level', 'role', 'data-pressable-container'
          ]
        });
        visit(scope);
      }
    } else if (changedRoute && scope) {
      visit(scope);
    }
    // Rows can arrive after the feed region was first seen; retry until the layout is marked.
    if (scope && pendingRows.size && !scope.hasAttribute('data-tec-sheet')) layoutDirty = true;
    if (layoutDirty) {
      syncLayout();
      layoutDirty = false;
    }
    if (navDirty) {
      syncNavigation();
      navDirty = false;
    }
    if (activeRow && !activeRow.isConnected) selectRow();
    if (preview && (!preview.entry.trigger.isConnected || (preview.native && !preview.player.isConnected))) closePreview(false);
    let budget = 20;
    for (const row of pendingRows) {
      pendingRows.delete(row);
      if (row.isConnected && scope?.contains(row)) updateRow(row);
      if (--budget === 0) break;
    }
    if (pendingRows.size) schedule();
  }

  function applyPreferences(next) {
    const wasEnabled = root.hasAttribute('data-excel-mode');
    const wasCollapsed = root.hasAttribute('data-tec-collapse');
    preferences = next;
    root.toggleAttribute('data-tec-collapse', next.enabled && next.collapseMedia);
    if (next.enabled) {
      if (!wasEnabled) {
        pageObserver.observe(document.body, {
          childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'inert']
        });
        scopeDirty = true;
        layoutDirty = navDirty = true;
        flush();
        for (const dialog of document.querySelectorAll(dialogSelector)) styleReplyDialog(dialog);
        root.setAttribute('data-excel-mode', 'true');
      }
      if (next.collapseMedia && !wasCollapsed) {
        for (const video of scope?.querySelectorAll('[data-tec-media-box] video, video[data-tec-media-box]') || []) {
          if (video !== preview?.player) video.pause();
        }
      }
    } else {
      root.removeAttribute('data-excel-mode');
      feedObserver.disconnect();
      pageObserver.disconnect();
      scope = undefined;
      pendingRows.clear();
      cancelAnimationFrame(frame);
      frame = 0;
      closePreview(false);
      selectRow();
    }
    syncHead();
  }

  function useShortcut(event) {
    if (event.key === 'Escape' && preview) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closePreview();
      return;
    }
    if (!ready || !event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || event.isComposing) return;
    if (event.code !== 'KeyB' && event.code !== 'KeyX') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (event.code === 'KeyB') {
      setMask(!masked);
    } else {
      const enabled = !preferences.enabled;
      applyPreferences({ ...preferences, enabled });
      chrome.storage.local.set({ enabled }).catch(() => {});
    }
  }

  window.addEventListener('keydown', useShortcut, true);
  window.addEventListener('popstate', schedule);
  window.navigation?.addEventListener('currententrychange', schedule);
  function mediaLoaded(event) {
    if (!preferences.enabled || !scope?.contains(event.target) || !event.target.matches('img, video')) return;
    const row = worksheetRow(event.target);
    if (row) {
      pendingRows.add(row);
      schedule();
    }
  }
  document.addEventListener('load', mediaLoaded, true);
  document.addEventListener('loadedmetadata', mediaLoaded, true);
  document.addEventListener('play', event => {
    if (!(event.target instanceof HTMLVideoElement)) return;
    const box = event.target.closest('[data-tec-media-box]:not([data-tec-reveal])');
    if (masked || (box && preferences.enabled && preferences.collapseMedia && event.target !== preview?.player)) {
      event.target.pause();
    }
  }, true);
  function attachmentForClick(row, target) {
    const trigger = target.closest('.tec-file');
    if (trigger) return attachmentEntries.get(trigger);
    const state = rowStates.get(row);
    const media = target.closest('img,video');
    if (media && state.buttons.has(media)) return state.buttons.get(media);
    if (media) {
      const video = [...state.buttons.values()].find(entry => media === entry.record.cover);
      if (video) return video;
    }
    const link = target.closest('a[href]');
    if (!link || !/\/media(?:\/|$)/.test(normalizedPath(link.href))) return;
    return [...state.buttons.values()].find(entry => link.contains(entry.record.node));
  }

  window.addEventListener('click', event => {
    const target = event.target;
    if (!preferences.enabled || masked || event.button !== 0 || !(target instanceof Element)) return;
    const row = target.closest('[data-excel-processed="1"]');
    if (!row || !scope?.contains(row) || target.closest('dialog,[role="dialog"]')) return;
    const attachment = attachmentForClick(row, target);
    if (attachment) {
      // Attachment controls sit inside a native clickable post. Stop delegation before React receives it.
      event.stopImmediatePropagation();
      if (target === preview?.player && preview.native) return;
      event.preventDefault();
      selectRow(row);
      openPreview(attachment);
      return;
    }
    if (!plainClick(event)) return;
    if (target.closest('.tec-status')) {
      // The star works as the post's like button.
      event.preventDefault();
      event.stopImmediatePropagation();
      const like = [...row.querySelectorAll('[data-tec-kind="Like"], [data-tec-kind="Unlike"]')].find(node => closestRow(node) === row);
      like?.click();
      return;
    }
    selectRow(row);
    if (target.closest('.tec-row-index')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (target.closest(interactive)) return;
    // Clicking anywhere else on a mail line opens the post, like opening a mail.
    if (!isThreadDetail() && !window.getSelection()?.toString()) {
      const permalink = rowStates.get(row)?.permalink;
      if (permalink?.isConnected && !target.closest('.tec-line, .tec-updated, .tec-owner')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        permalink.click();
      }
    }
  }, true);
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.type === 'tec:set-mask' && typeof message.value === 'boolean') setMask(message.value);
    if (message?.type === 'tec:get-state' || message?.type === 'tec:set-mask') {
      respond({ masked });
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const next = { ...preferences };
    for (const key of Object.keys(defaults)) {
      if (key in changes) next[key] = changes[key].newValue ?? defaults[key];
    }
    if (next.enabled !== preferences.enabled || next.collapseMedia !== preferences.collapseMedia) applyPreferences(next);
  });

  chrome.storage.local.get(defaults).catch(() => defaults).then(values => {
    ready = true;
    applyPreferences(values);
  });
})();
