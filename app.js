const pages = {
  overview: ['Огляд', 'Огляд', ''],
  developer: ['Developer', 'Developer', 'Інструменти розробника, інтеграції та керування Telegram-ботами.'],
  features: ['Функції бота', 'Функції бота', 'Управління доступністю розділів Telegram-бота.'],
  integrations: ['Інтеграції', 'Інтеграції', 'Підключення зовнішніх сервісів та синхронізація даних.'],
  sessions: ['Сеанси', 'Сеанси', 'Налаштування парсера розкладу Multiplex та таблиць кожного кінотеатру.'],
  staff: ['Працівники', 'Працівники', 'Користувачі, ролі, Telegram ID та права доступу.'],
  data: ['Дані кінотеатру', 'Дані кінотеатру', 'Рецепти та списання вибраного кінотеатру.'],
  diagnostics: ['Діагностика', 'Діагностика', 'Стан сервера, Firebase та оновлення даних.'],
  activity: ['Журнал дій', 'Журнал дій', 'Історія змін у панелі керування.']
};
let currentUser = null;
let currentPage = 'overview';
let dataTab = 'recipes';
let staffCache = [];
let recipesCache = [];
let writeoffsCache = [];
let editingStaffId = null;
let editingRecipeId = null;
let editingWriteoffId = null;
let developerUnlocked = false;
let featureCinema = 'atmosfera';

function toast(msg) {
  const el = document.querySelector('#toast');
  if (!el) return;
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 3000);
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
function numberText(value) {
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : '0';
}
function formatDate(value) {
  if (!value) return '—';
  let date;
  if (value._seconds) date = new Date(value._seconds * 1000);
  else if (value.seconds) date = new Date(value.seconds * 1000);
  else date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('uk-UA');
}
async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Accept': 'application/json', ...(options.body ? {'Content-Type':'application/json'} : {}), ...(options.headers || {}) },
    cache: 'no-store'
  });
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { throw new Error('Сервер повернув неочікувану відповідь. Перевірте логи Northflank.'); }
  if (response.status === 401 && !url.startsWith('/api/developer/')) {
    showLogin('Сесія завершилася. Увійдіть ще раз.');
    const error = new Error(data.error || 'Потрібно увійти.'); error.status = 401; throw error;
  }
  if (!response.ok) { const error = new Error(data.error || 'Не вдалося виконати операцію.'); error.status = response.status; throw error; }
  return data;
}
function showLogin(message = '') {
  document.querySelector('#loginScreen').hidden = false;
  document.querySelector('.shell').style.display = 'none';
  document.querySelector('#loginError').textContent = message;
}
function applyDeveloperProjects(state) {
  const cinema = document.querySelector('#cinema');
  if (!cinema || !state?.authenticated) return;
  cinema.innerHTML = '';
  for (const project of (state.projects || [])) {
    const option = document.createElement('option');
    option.value = project.key;
    option.textContent = project.label + (project.configured ? '' : ' · не налаштовано');
    option.disabled = !project.configured;
    cinema.append(option);
  }
  const active = (state.projects || []).find(project => project.key === state.activeCinema && project.configured) || (state.projects || []).find(project => project.configured);
  if (active) {
    cinema.value = active.key;
    if (currentUser) { currentUser.cinema = active.key; currentUser.cinemaLabel = active.label; }
  }
  cinema.disabled = false;
  featureCinema = currentUser?.cinema || featureCinema;
}
function updateAccountBadge() {
  const access = document.querySelector('.access');
  if (!access || !currentUser) return;
  const label = developerUnlocked ? 'Developer · ' + currentUser.cinemaLabel : currentUser.cinemaLabel + ' · ' + currentUser.role;
  access.innerHTML = '<i></i><div><b>' + escapeHtml(currentUser.name) + '</b><small>' + escapeHtml(label) + '</small></div>';
}
async function showDashboard(user) {
  currentUser = { ...user, baseCinema: user.baseCinema || user.cinema, baseCinemaLabel: user.baseCinemaLabel || user.cinemaLabel };
  currentPage = pageFromLocation();
  document.querySelector('#loginScreen').hidden = true;
  document.querySelector('.shell').style.display = '';
  const cinema = document.querySelector('#cinema');
  if (cinema) { cinema.innerHTML = ''; const option = document.createElement('option'); option.value = user.cinema; option.textContent = user.cinemaLabel; cinema.append(option); cinema.disabled = true; }
  developerUnlocked = false;
  try {
    const state = await api('/api/developer/me');
    developerUnlocked = state.authenticated === true;
    if (developerUnlocked && cinema) {
      applyDeveloperProjects(state);
    }
  } catch { developerUnlocked = false; }
  updateAccountBadge();
  const notice = document.querySelector('.notice');
  if (notice) { notice.querySelector('strong').textContent = 'Firebase підключено'; notice.querySelector('p').textContent = 'Панель працює з проєктом ' + currentUser.cinemaLabel + '. Дані зберігаються у відповідному Firebase.'; }
  const firebase = document.querySelector('#firebase');
  if (firebase) firebase.textContent = 'Секрети налаштовано';
  showPage(currentPage);
}
function setOverviewVisible(visible) {
  const dashboard = document.querySelector('#overviewDashboard');
  if (dashboard) dashboard.hidden = !visible;
}
function formatShortDate(value) {
  if (!value) return '—';
  const date = value._seconds ? new Date(value._seconds * 1000) : value.seconds ? new Date(value.seconds * 1000) : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('uk-UA', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
}
async function loadOverviewDashboard() {
  if (!currentUser || currentPage !== 'overview') return;
  const monitor = document.querySelector('#systemMonitorEvents');
  if (monitor) monitor.closest('.system-monitor-panel').hidden = false;
  loadSystemMonitor();
  const name = currentUser.name || 'користувачу';
  const hour = new Date().getHours();
  const greeting = hour < 11 ? 'Доброго ранку' : hour < 18 ? 'Доброго дня' : 'Доброго вечора';
  document.querySelector('#welcomeTitle').textContent = greeting + ', ' + name + '!';
  document.querySelector('#welcomeSubtitle').textContent = 'Ось короткий огляд роботи ' + currentUser.cinemaLabel + ' на цей момент.';
  document.querySelector('#welcomeCinema').textContent = currentUser.cinemaLabel + ' · ' + String(currentUser.role || '').toUpperCase();
  const stats = document.querySelector('#overviewStats');
  const details = document.querySelector('#overviewDetails');
  stats.innerHTML = Array.from({length:4},()=>'<article class="overview-stat"><label>Завантаження</label><strong>—</strong><small>Отримуємо дані…</small></article>').join('');
  try {
    const results = await Promise.allSettled([
      api('/api/manage/staff'),
      api('/api/manage/recipes'),
      api('/api/manage/writeoffs'),
      fetch('/api/health',{cache:'no-store',headers:{Accept:'application/json'}}).then(r=>{if(!r.ok)throw new Error('Health check failed');return r.json();})
    ]);
    if (currentPage !== 'overview') return;
    const staff = results[0].status === 'fulfilled' ? (results[0].value.items || []) : null;
    const recipes = results[1].status === 'fulfilled' ? (results[1].value.items || []) : null;
    const writeoffs = results[2].status === 'fulfilled' ? (results[2].value.items || []) : null;
    const healthData = results[3].status === 'fulfilled' ? results[3].value : null;
    const connected = Boolean(staff || recipes || writeoffs);
    const activeStaff = staff ? staff.filter(person => person.isBlocked !== true).length : null;
    const latestWriteoff = writeoffs?.[0];
    const latestWriteoffDate = latestWriteoff ? formatShortDate(latestWriteoff.createdAt) : 'Поки немає';
    const cards = [
      {label:'Працівники',value:staff ? staff.length : '—',detail:staff ? activeStaff + ' активних · ' + (staff.length-activeStaff) + ' заблоковано' : 'Не вдалося завантажити'},
      {label:'Рецепти',value:recipes ? recipes.length : '—',detail:recipes ? 'Записів у базі кінотеатру' : 'Не вдалося завантажити'},
      {label:'Списання',value:writeoffs ? writeoffs.length : '—',detail:writeoffs ? 'Усього збережених записів' : 'Не вдалося завантажити'},
      {label:'Firebase',value:connected ? 'Підключено' : 'Немає зв’язку',detail:connected ? currentUser.cinemaLabel + ' · дані отримано' : 'Перевірте доступ до проєкту'}
    ];
    stats.innerHTML = cards.map((card,index)=>'<article class="overview-stat '+(index===3?(connected?'connected':'disconnected'):'')+'"><label>'+escapeHtml(card.label)+'</label><strong>'+escapeHtml(card.value)+'</strong><small>'+escapeHtml(card.detail)+'</small></article>').join('');
    details.innerHTML = '<div class="overview-detail"><span>Останнє списання</span><b>'+escapeHtml(latestWriteoffDate)+'</b></div><div class="overview-detail"><span>Активних працівників</span><b>'+escapeHtml(activeStaff == null ? '—' : activeStaff)+'</b></div><div class="overview-detail"><span>Статус API</span><b class="'+(healthData?.ok?'good':'bad')+'">'+(healthData?.ok?'Працює':'Не відповідає')+'</b></div>';
    document.querySelector('#overviewUpdated').textContent = 'ОНОВЛЕНО ' + new Date().toLocaleTimeString('uk-UA',{hour:'2-digit',minute:'2-digit'});
    const dot = document.querySelector('.welcome-meta .live-dot');
    dot?.classList.toggle('offline',!connected);
  } catch (error) {
    stats.innerHTML = '<article class="overview-stat disconnected"><label>Firebase</label><strong>Помилка</strong><small>'+escapeHtml(error.message)+'</small></article>';
    details.innerHTML = '<div class="overview-detail"><span>Стан</span><b class="bad">Не вдалося отримати дані</b></div>';
  }
}

async function loadSystemMonitor() {
  const host = document.querySelector('#systemMonitorEvents');
  if (!host || !currentUser) return;
  try {
    const [result, status] = await Promise.all([
      api('/api/manage/system-events'),
      api('/api/manage/system-status')
    ]);
    const events = result.items || [];
    const active = events.filter(item => item.status !== 'resolved');
    const state = status.lastStatus;
    const stateLabel = state === 'success' ? 'Остання передача успішна'
      : state === 'warning' ? 'Передача завершилась з попередженнями'
      : state === 'error' ? 'Помилка останньої передачі'
      : state === 'syncing' ? 'Передача виконується'
      : state === 'disabled' ? 'Синхронізацію вимкнено'
      : 'Передач ще не було';
    const stateClass = state === 'success' ? 'success' : state === 'warning' ? 'warning' : state === 'error' ? 'error' : 'neutral';
    const dateText = status.lastDate ? 'Дата списання: ' + escapeHtml(status.lastDate) : 'Дата списання: —';
    const lastTime = status.lastSuccessAt ? formatDate(status.lastSuccessAt) : 'ще не було';
    const diagnostics = '<div class="monitor-sync-card"><div class="monitor-sync-head"><b>Google Sheets · ' + escapeHtml(status.cinema || '') + '</b><span class="monitor-pill '+stateClass+'">'+escapeHtml(stateLabel)+'</span></div>' +
      '<div class="monitor-sync-grid"><div><small>Автоматична синхронізація</small><b>'+(status.enabled?'Увімкнена':'Вимкнена')+'</b></div><div><small>Webhook / таблиця</small><b>'+(status.webhookConfigured && status.spreadsheetConfigured?'Налаштовано':'Не налаштовано')+'</b></div><div><small>Остання успішна передача</small><b>'+escapeHtml(lastTime)+'</b></div><div><small>Оновлено рядків</small><b>'+Number(status.updated || 0)+'</b></div></div>' +
      '<small class="monitor-sync-foot">'+dateText+(status.issueCount?' · Попереджень: '+Number(status.issueCount):'')+'</small>' +
      '<small class="monitor-sync-foot">ID у Firestore: '+escapeHtml(status.spreadsheetId || 'не збережено')+' · ID, який відкрив Apps Script: '+escapeHtml(status.scriptSpreadsheetId || 'ще не підтверджено')+'</small>' +
      (status.lastError?'<p class="monitor-sync-error">'+escapeHtml(status.lastError)+'</p>':'')+'</div>';
    const eventContent = !events.length
      ? '<div class="system-monitor-ok"><span class="monitor-check">✓</span><div><b>Система працює без помилок!</b><small>Поки що системних подій не зафіксовано.</small></div></div>'
      : (active.length ? '<div class="monitor-count">'+active.length+' активних подій</div>' : '<div class="system-monitor-ok compact"><span class="monitor-check">✓</span><div><b>Активних проблем немає</b><small>Історія подій збережена нижче.</small></div></div>') +
      '<div class="monitor-list">' + events.map(item => {
        const resolved = item.status === 'resolved';
        const type = ['error','warning','info'].includes(item.type) ? item.type : 'warning';
        return '<article class="monitor-event '+type+(resolved?' resolved':'')+'"><div class="monitor-event-mark">'+(type==='error'?'!':type==='warning'?'⚠':'i')+'</div><div class="monitor-event-body"><div class="monitor-event-top"><b>'+escapeHtml(item.title || 'Системна подія')+'</b><span class="monitor-pill '+(resolved?'resolved':type)+'">'+(resolved?'Вирішено':type==='error'?'Помилка':type==='warning'?'Попередження':'Інформація')+'</span></div><p>'+escapeHtml(item.description || '')+'</p><small>'+escapeHtml(item.source || 'System Monitor')+' · '+escapeHtml(formatDate(item.createdAt))+(resolved && item.resolvedBy?' · Вирішив: '+escapeHtml(item.resolvedBy):'')+'</small></div>'+(resolved?'':'<button type="button" data-action="system-event-resolve" data-id="'+escapeHtml(item.id)+'">Позначити вирішеним</button>')+'</article>';
      }).join('')+'</div>';
    host.innerHTML = diagnostics + eventContent;
  } catch (error) {
    host.innerHTML = '<div class="monitor-error">Не вдалося завантажити System Monitor: '+escapeHtml(error.message)+'</div>';
  }
}

const PAGE_PATHS = {
  overview: '/home',
  developer: '/developer',
  features: '/developer/bot-functions',
  integrations: '/developer/integrations',
  sessions: '/developer/sessions',
  staff: '/staff',
  data: '/cinema-data',
  diagnostics: '/stats',
  activity: '/activity'
};
const PATH_PAGES = Object.fromEntries(Object.entries(PAGE_PATHS).map(([key, path]) => [path, key]));
function pageFromLocation() {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  return PATH_PAGES[path] || (path === '/' ? 'overview' : 'overview');
}
function showPage(key, options = {}) {
  currentPage = pages[key] ? key : 'overview';
  const targetPath = PAGE_PATHS[currentPage];
  if (!options.fromHistory && window.location.pathname !== targetPath) {
    window.history.pushState({ page: currentPage }, '', targetPath);
  }
  const content = document.querySelector('.content');
  if (content) content.dataset.page = currentPage;
  const p = pages[currentPage];
  document.querySelector('#title').textContent = p[0];
  document.querySelector('#crumb').textContent = p[1];
  document.querySelector('#description').textContent = p[2];
  document.querySelectorAll('[data-page]').forEach(el => el.classList.toggle('active', el.dataset.page === currentPage));
  document.querySelector('.nav-group')?.classList.toggle('expanded', ['developer','features','integrations','sessions'].includes(currentPage));
  document.querySelector('#sidebar').classList.remove('open');
  const workspace = document.querySelector('#workspace');
  if (currentPage === 'overview') {
    workspace.hidden = true;
    setOverviewVisible(true);
    loadOverviewDashboard();
    return;
  }
  setOverviewVisible(false);
  workspace.hidden = false;
  workspace.innerHTML = '<div class="panel"><p>Завантаження…</p></div>';
  if (currentPage === 'developer') renderDeveloperHome();
  else if (currentPage === 'integrations') loadIntegrations();
  else if (currentPage === 'sessions') loadSessionsSettings();
  else if (currentPage === 'staff') loadStaff();
  else if (currentPage === 'data') renderDataPage();
  else if (currentPage === 'activity') loadActivity();
  else if (currentPage === 'features') openDeveloperFeatures();
  else if (currentPage === 'diagnostics') loadDiagnostics();
}

function developerGate() {
  let overlay = document.querySelector('#developerGate');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'developerGate';
    overlay.className = 'developer-gate';
    overlay.innerHTML = '<form id="developerLoginForm" class="developer-card"><button type="button" class="gate-close" aria-label="Закрити" data-action="developer-close">×</button><div class="brand login-brand"><span class="logo">M</span><span><b>MULTISTAFF</b><small>DEVELOPER ACCESS</small></span></div><p class="eyebrow red">PRIVILEGED WORKSPACE</p><h2>Developer-авторизація</h2><p class="muted">Основна панель залишиться позаду. Повторно введіть окремий Developer-логін і пароль, щоб керувати функціями ботів у різних кінотеатрах.</p><label for="developerLogin">Developer-логін</label><input id="developerLogin" name="login" autocomplete="username" required maxlength="128"><label for="developerPassword">Пароль</label><input id="developerPassword" name="password" type="password" autocomplete="current-password" required maxlength="256"><p id="developerLoginError" class="login-error" role="alert"></p><button class="login-submit" type="submit">Відкрити керування</button><small class="login-footnote">Доступ перевіряється сервером. Облікові дані не зберігаються у браузері.</small></form>';
    document.body.appendChild(overlay);
    overlay.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button[type="submit"]');
      const errorEl = form.querySelector('#developerLoginError');
      button.disabled = true; button.textContent = 'Перевіряємо…'; errorEl.textContent = '';
      try {
        await api('/api/developer/login', { method: 'POST', body: JSON.stringify({ login: form.elements.login.value, password: form.elements.password.value }) });
        developerUnlocked = true;
        const state = await api('/api/developer/me');
        const cinema = document.querySelector('#cinema');
        if (cinema) applyDeveloperProjects(state);
        featureCinema = currentUser?.cinema || featureCinema;
        updateAccountBadge();
        form.reset();
        overlay.remove();
        document.body.classList.remove('developer-locked');
        if (currentPage === 'features') await loadBotFeatures(featureCinema);
        else if (currentPage === 'integrations') await loadIntegrations();
        else if (currentPage === 'sessions') await loadSessionsSettings();
        else if (currentPage === 'developer') renderDeveloperHome();
        else await loadBotFeatures(featureCinema);
      } catch (error) { errorEl.textContent = error.message; }
      finally { if (button.isConnected) { button.disabled = false; button.textContent = 'Відкрити керування'; } }
    });
  }
  document.body.classList.add('developer-locked');
  overlay.hidden = false;
  setTimeout(() => overlay.querySelector('input[name="login"]')?.focus(), 0);
}
function renderDeveloperHome() {
  workspace().innerHTML = '<section class="developer-hub"><div class="developer-hub-head"><span class="developer-mark">⌘</span><div><p class="eyebrow red">MULTISTAFF · DEVELOPER WORKSPACE</p><h2>Developer</h2><p class="muted">Центр керування ботами та зовнішніми сервісами.</p></div></div><div class="developer-cards"><button class="developer-card-link" data-page="features"><span class="developer-card-icon">◈</span><b>Функції бота</b><small>Керування доступністю розділів Telegram-бота для кожного кінотеатру.</small><i>Відкрити　↗</i></button><button class="developer-card-link" data-page="integrations"><span class="developer-card-icon">⌁</span><b>Інтеграції</b><small>Google Sheets та інші зовнішні сервіси, стан підключення і синхронізація.</small><i>Відкрити　↗</i></button><button class="developer-card-link" data-page="sessions"><span class="developer-card-icon">▣</span><b>Сеанси</b><small>Парсер Multiplex, розклад збору та окремі Google-таблиці кінотеатрів.</small><i>Відкрити　↗</i></button></div></section>';
}
async function loadIntegrations() {
  if (!developerUnlocked) {
    try { const state = await api('/api/developer/me'); developerUnlocked = state.authenticated === true; }
    catch { developerUnlocked = false; }
  }
  if (!developerUnlocked) {
    workspace().innerHTML = '<section class="panel"><h2>Google Sheets</h2><p class="muted">Цей розділ потребує окремого Developer-входу.</p><button class="primary" data-action="developer-login">Увійти як Developer</button></section>';
    developerGate(); return;
  }
  const cinema = document.querySelector('#cinema')?.value || featureCinema || currentUser?.cinema || 'atmosfera';
  try {
    const result = await api('/api/developer/integrations/' + encodeURIComponent(cinema));
    const cfg = result.googleSheets || {};
    const mappings = cfg.mappings || [];
    workspace().innerHTML = `
      <section class="panel">
        <div class="workspace-head"><div><h2>Google Sheets</h2><p class="muted">Налаштування автоматичного перенесення списань для ${escapeHtml(cinema)}.</p></div><span class="pill ${cfg.configured ? 'success' : 'warning'}">${cfg.configured ? 'Webhook налаштовано' : 'Потрібне підключення'}</span></div>
        <form id="sheetsSettingsForm" class="sheets-settings-form">
          <label class="field-label" for="sheetsUrl">Посилання на Google-таблицю</label>
          <input id="sheetsUrl" type="url" placeholder="https://docs.google.com/spreadsheets/d/..." value="${escapeHtml(cfg.spreadsheetUrl || '')}">
          <div class="feature-row"><div><b>Автоматична синхронізація</b><small>Поки вимкнена — нова конфігурація не впливає на робочі списання.</small></div><label class="switch"><input id="sheetsEnabled" type="checkbox" ${cfg.enabled ? 'checked' : ''}><span></span></label></div>
          <div class="grid-two"><div><label class="field-label" for="sheetsIngredientsTab">Лист для сировини</label><input id="sheetsIngredientsTab" value="${escapeHtml(cfg.tabs?.ingredients || 'Сировина')}"></div><div><label class="field-label" for="sheetsItemsTab">Лист для штучних товарів</label><input id="sheetsItemsTab" value="${escapeHtml(cfg.tabs?.items || 'Штучка')}"></div></div>
          <div class="sectionhead"><div><h3>Змінні та відповідності</h3><p>Назва в боті → назва рядка в таблиці.</p></div><button type="button" class="secondary" id="addSheetsMapping">＋ Додати</button></div>
          <div id="sheetsMappings" class="sheets-mappings">${mappings.map((m,i)=>sheetsMappingRow(m,i)).join('')}</div>
          <div class="form-actions"><button class="primary" type="submit">Зберегти налаштування</button><span id="sheetsSaveStatus" class="muted small"></span></div>
        </form>
        <div class="integration-help"><b>Безпека</b><p>Токен Web App залишається у змінних середовища Northflank. Посилання та відповідності зберігаються у Firebase відповідного кінотеатру.</p></div>
      </section>`;
    const list = document.querySelector('#sheetsMappings');
    document.querySelector('#addSheetsMapping')?.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      list.insertAdjacentHTML('beforeend', sheetsMappingRow({category:'ingredients'}, list.children.length));
    });
    list.addEventListener('click', event => {
      if (event.target.closest('[data-remove-mapping]')) event.target.closest('.sheets-mapping-row')?.remove();
    });
    document.querySelector('#sheetsSettingsForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const status = document.querySelector('#sheetsSaveStatus');
      const button = event.currentTarget.querySelector('button[type="submit"]');
      button.disabled = true; status.textContent = 'Збереження…';
      try {
        const rows = [...list.querySelectorAll('.sheets-mapping-row')].map(row => ({
          botName: row.querySelector('[data-map-bot]').value.trim(),
          sheetName: row.querySelector('[data-map-sheet]').value.trim(),
          category: row.querySelector('[data-map-category]').value
        }));
        await api('/api/developer/integrations/' + encodeURIComponent(cinema), {method:'PUT', body:JSON.stringify({
          spreadsheetUrl: document.querySelector('#sheetsUrl').value,
          enabled: document.querySelector('#sheetsEnabled').checked,
          tabs:{ingredients:document.querySelector('#sheetsIngredientsTab').value,items:document.querySelector('#sheetsItemsTab').value},
          mappings:rows
        })});
        status.textContent = 'Налаштування збережено у Firebase.';
        toast('Налаштування Google Sheets збережено');
      } catch(error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    });
  } catch (error) { workspace().innerHTML = '<section class="panel"><h2>Не вдалося завантажити інтеграції</h2><p class="form-error">'+escapeHtml(error.message)+'</p></section>'; }
}
function sheetsMappingRow(mapping = {}, index = 0) {
  return '<div class="sheets-mapping-row"><select data-map-category aria-label="Тип товару"><option value="ingredients" '+(mapping.category !== 'items' ? 'selected' : '')+'>Сировина</option><option value="items" '+(mapping.category === 'items' ? 'selected' : '')+'>Штучка</option></select><input data-map-bot placeholder="Назва в боті" value="'+escapeHtml(mapping.botName || '')+'"><span class="mapping-arrow">→</span><input data-map-sheet placeholder="Назва в таблиці" value="'+escapeHtml(mapping.sheetName || '')+'"><button type="button" class="icon-button" data-remove-mapping aria-label="Видалити відповідність">×</button></div>';
}

async function loadSessionsSettings() {
  if (!developerUnlocked) {
    try { const state = await api('/api/developer/me'); developerUnlocked = state.authenticated === true; }
    catch { developerUnlocked = false; }
  }
  if (!developerUnlocked) {
    workspace().innerHTML = '<section class="panel"><h2>Сеанси Multiplex</h2><p class="muted">Цей розділ потребує окремого Developer-входу.</p><button class="primary" data-action="developer-login">Увійти як Developer</button></section>';
    developerGate(); return;
  }
  try {
    const result = await api('/api/developer/sessions');
    const cfg = result.config || {};
    const parser = cfg.parser || {};
    const cinemas = cfg.cinemas || {};
    const defaults = [
      {key:'atmosfera',label:'Atmosfera',url:'https://docs.google.com/spreadsheets/d/1tuCtrz3PaKbch02XLG-10W6Ob4AwdJjpW0PjH5hCOpo/edit',cinemaUrl:'https://multiplex.ua/cinema/kyiv/atmosphera',enabled:true},
      {key:'karavan',label:'Karavan',url:'https://docs.google.com/spreadsheets/d/1MW0m-soyVUkz7CKKQ-9PQkSFnwpARIS0zSdpwxPImJ0/edit',cinemaUrl:'https://multiplex.ua/cinema/kyiv/karavan',enabled:true},
      {key:'retroville',label:'Retroville',url:'',cinemaUrl:'',enabled:false}
    ];
    const cards = defaults.map(item => {
      const saved = cinemas[item.key] || {};
      const url = saved.spreadsheetUrl ?? item.url;
      const cinemaUrl = saved.cinemaUrl ?? item.cinemaUrl;
      const enabled = typeof saved.enabled === 'boolean' ? saved.enabled : item.enabled;
      const sheetId = saved.spreadsheetId || (url.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/) || [])[1] || '';
      return '<article class="session-cinema-card"><div class="session-cinema-head"><div><b>'+item.label+'</b><small>'+ (item.key === 'retroville' ? 'Підключення відкладено' : 'Окрема таблиця архіву розкладу') +'</small></div><label class="switch"><input type="checkbox" data-session-enabled="'+item.key+'" '+(enabled?'checked':'')+'><span></span></label></div><label class="field-label" for="cinemaSiteUrl-'+item.key+'">Посилання на сайт кінотеатру Multiplex</label><input class="session-sheet-url" id="cinemaSiteUrl-'+item.key+'" data-cinema-site-url="'+item.key+'" type="url" placeholder="https://multiplex.ua/cinema/..." value="'+escapeHtml(cinemaUrl || '')+'"><label class="field-label" for="sessionUrl-'+item.key+'">Посилання на Google Sheets</label><input class="session-sheet-url" id="sessionUrl-'+item.key+'" data-session-url="'+item.key+'" type="url" placeholder="https://docs.google.com/spreadsheets/d/..." value="'+escapeHtml(url)+'"><div class="session-sheet-id"><span>ID таблиці</span><code data-session-id="'+item.key+'">'+escapeHtml(sheetId || 'Не вказано')+'</code></div></article>';
    }).join('');
    workspace().innerHTML = '<section class="panel session-settings-panel"><div class="workspace-head"><div><h2>Парсер розкладу Multiplex</h2><p class="muted">Загальні параметри збору. Часовий пояс — Europe/Kyiv.</p></div><span class="pill success">Конфігурація</span></div><form id="sessionsSettingsForm" class="sessions-settings-form"><div class="session-global-grid"><label><span>Автоматичний збір</span><span class="muted">Увімкнути щотижневий запуск</span></label><label class="switch"><input id="sessionParserEnabled" type="checkbox" '+(parser.enabled !== false?'checked':'')+'><span></span></label><label for="sessionStartTime">Запуск щотижня</label><div class="session-time-row"><select id="sessionWeekday"><option value="monday" '+((parser.weekday||'tuesday')==='monday'?'selected':'')+'>Понеділок</option><option value="tuesday" '+((parser.weekday||'tuesday')==='tuesday'?'selected':'')+'>Вівторок</option><option value="wednesday" '+((parser.weekday||'tuesday')==='wednesday'?'selected':'')+'>Середа</option><option value="thursday" '+((parser.weekday||'tuesday')==='thursday'?'selected':'')+'>Четвер</option><option value="friday" '+((parser.weekday||'tuesday')==='friday'?'selected':'')+'>П’ятниця</option><option value="saturday" '+((parser.weekday||'tuesday')==='saturday'?'selected':'')+'>Субота</option><option value="sunday" '+((parser.weekday||'tuesday')==='sunday'?'selected':'')+'>Неділя</option></select><input id="sessionStartTime" type="time" value="'+escapeHtml(parser.startTime || '00:00')+'"></div><label for="sessionEndTime">Завершення вікна збору</label><div class="session-time-row"><select id="sessionEndDay"><option value="monday" '+((parser.endDay||'wednesday')==='monday'?'selected':'')+'>Понеділок</option><option value="tuesday" '+((parser.endDay||'wednesday')==='tuesday'?'selected':'')+'>Вівторок</option><option value="wednesday" '+((parser.endDay||'wednesday')==='wednesday'?'selected':'')+'>Середа</option><option value="thursday" '+((parser.endDay||'wednesday')==='thursday'?'selected':'')+'>Четвер</option><option value="friday" '+((parser.endDay||'wednesday')==='friday'?'selected':'')+'>П’ятниця</option><option value="saturday" '+((parser.endDay||'wednesday')==='saturday'?'selected':'')+'>Субота</option><option value="sunday" '+((parser.endDay||'wednesday')==='sunday'?'selected':'')+'>Неділя</option></select><input id="sessionEndTime" type="time" value="'+escapeHtml(parser.endTime || '08:00')+'"></div><label for="sessionDelay">Затримка між запитами</label><div class="session-time-row"><input id="sessionDelay" type="number" min="500" max="30000" step="100" value="'+Number(parser.requestDelayMs || 1500)+'"><span class="muted">мс</span></div><label for="sessionRetries">Повторні спроби</label><input id="sessionRetries" type="number" min="0" max="5" value="'+Number(parser.retryCount ?? 2)+'"></div><div class="sectionhead session-cinemas-title"><div><h3>Таблиці кінотеатрів</h3><p>Кожен кінотеатр має власний Google Sheets ID. API не змішує таблиці.</p></div></div><div class="session-cinema-grid">'+cards+'</div><div class="form-actions"><button class="primary" type="submit">Зберегти налаштування</button><button class="secondary" type="button" id="sessionRunAll">▶ Запустити збір зараз</button><span id="sessionsSaveStatus" class="muted small"></span></div></form><section id="sessionJobsProgress" class="session-progress-panel"><div class="session-progress-head"><div><b>Прогрес збору сеансів</b><small>Стан оновлюється автоматично</small></div><span class="session-progress-overall" id="sessionOverallLabel">Очікування</span></div><div class="session-overall-track"><span id="sessionOverallBar" style="width:0%"></span></div><div id="sessionJobsList" class="session-jobs-list"><p class="muted small">Завантаження стану задач…</p></div></section><div class="integration-help"><b>Як працює прив’язка</b><p>ADMIN зберігає окремий ID для Atmosfera, Karavan та Retroville. Ці параметри поки зберігаються в конфігурації Developer у Firebase; наступним кроком підключимо передачу їх до Multiplex Parser API.</p></div></section>';
    let sessionPollTimer = null;
    const renderSessionJobs = async () => {
      const root = document.querySelector('#sessionJobsProgress');
      if (!root) { if (sessionPollTimer) clearTimeout(sessionPollTimer); return; }
      try {
        const snapshot = await api('/api/developer/sessions/status');
        const jobs = Array.isArray(snapshot.jobs) ? snapshot.jobs : [];
        const list = document.querySelector('#sessionJobsList');
        const overall = document.querySelector('#sessionOverallLabel');
        const bar = document.querySelector('#sessionOverallBar');
        const active = jobs.filter(job => ['queued','running'].includes(job.status));
        const average = jobs.length ? Math.round(jobs.reduce((sum,job)=>sum+(Number(job.progress)||0),0)/jobs.length) : 0;
        if (overall) overall.textContent = active.length ? (active.length+' активн. · '+average+'%') : (jobs.length ? 'Останній запуск завершено' : 'Очікування');
        if (bar) bar.style.width = average+'%';
        if (list) list.innerHTML = jobs.length ? jobs.slice(0,6).map(job => {
          const name = ({atmosfera:'Atmosfera',karavan:'Karavan',retroville:'Retroville'})[job.cinema] || job.cinema;
          const status = ({queued:'У черзі',running:'Виконується',completed:'Завершено',failed:'Помилка'})[job.status] || job.status;
          const percent = Math.max(0,Math.min(100,Number(job.progress)||0));
          const info = job.progressInfo || {};
          const detail = job.status === 'running' && info.total ? (info.completed+'/'+info.total+' URL · розібрано '+(info.parsed||0)+' · помилок '+(info.failed||0)) : (job.status === 'failed' ? (job.error || 'Невідома помилка') : (job.result ? ((job.result.sessions?.length||0)+' сеансів записано') : 'Очікує виконання'));
          return '<article class="session-job-row '+(job.status==='failed'?'is-failed':job.status==='completed'?'is-done':'')+'"><div class="session-job-top"><b>'+escapeHtml(name)+'</b><span>'+escapeHtml(status)+'</span></div><div class="session-job-track"><span style="width:'+percent+'%"></span></div><div class="session-job-bottom"><small>'+escapeHtml(job.stage || (job.status==='queued'?'Очікує у черзі':'Підготовка'))+'</small><small>'+percent+'%</small></div><p>'+escapeHtml(detail)+'</p></article>';
        }).join('') : '<p class="muted small">Збір ще не запускався.</p>';
      } catch (error) {
        const list = document.querySelector('#sessionJobsList');
        if (list) list.innerHTML = '<p class="form-error">Не вдалося отримати стан парсера: '+escapeHtml(error.message)+'</p>';
      }
      sessionPollTimer = setTimeout(renderSessionJobs, 2000);
    };
    renderSessionJobs();
    document.querySelector('#sessionRunAll')?.addEventListener('click', async event => {
      const button = event.currentTarget;
      const status = document.querySelector('#sessionsSaveStatus');
      button.disabled = true; status.textContent = 'Запускаємо чергу…';
      try {
        const result = await api('/api/developer/sessions/run', { method: 'POST', body: JSON.stringify({ cinema: 'all' }) });
        status.textContent = 'Запуск прийнято. ID задач: ' + (result.jobIds || []).join(', ');
        toast('Збір розкладу додано до черги');
      } catch(error) { status.textContent = error.message; }
      finally { button.disabled = false; }
    });
    document.querySelectorAll('[data-session-url]').forEach(input => input.addEventListener('input', () => {
      const key = input.dataset.sessionUrl;
      const id = (input.value.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/) || [])[1] || ( /^[a-zA-Z0-9_-]{20,}$/.test(input.value.trim()) ? input.value.trim() : '');
      const target = document.querySelector('[data-session-id="'+key+'"]');
      if (target) target.textContent = id || 'Не вказано';
    }));
    document.querySelector('#sessionsSettingsForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button[type="submit"]');
      const status = document.querySelector('#sessionsSaveStatus');
      button.disabled = true; status.textContent = 'Збереження…';
      try {
        const cinemaConfig = {};
        for (const key of ['atmosfera','karavan','retroville']) {
          cinemaConfig[key] = {
            enabled: document.querySelector('[data-session-enabled="'+key+'"]').checked,
            spreadsheetUrl: document.querySelector('[data-session-url="'+key+'"]').value.trim(),
            cinemaUrl: document.querySelector('[data-cinema-site-url="'+key+'"]').value.trim()
          };
        }
        await api('/api/developer/sessions', {method:'PUT', body:JSON.stringify({
          parser: {
            enabled: document.querySelector('#sessionParserEnabled').checked,
            weekday: document.querySelector('#sessionWeekday').value,
            startTime: document.querySelector('#sessionStartTime').value,
            endDay: document.querySelector('#sessionEndDay').value,
            endTime: document.querySelector('#sessionEndTime').value,
            requestDelayMs: Number(document.querySelector('#sessionDelay').value),
            retryCount: Number(document.querySelector('#sessionRetries').value)
          },
          cinemas: cinemaConfig
        })});
        status.textContent = result.parserApi?.synced ? 'Збережено та синхронізовано з Parser API. Таблиці: ' + (result.parserApi.persistedToSheets || []).join(', ') : (result.parserApi?.configured ? 'Збережено в Firebase, але Parser API не синхронізувався: ' + (result.parserApi.error || 'невідома помилка') : 'Збережено в Firebase. Для зв’язку додайте URL і токен Parser API у Northflank ADMIN.');
        toast('Налаштування сеансів збережено');
        await loadSessionsSettings();
      } catch(error) { status.textContent = error.message; }
      finally { if (button.isConnected) button.disabled = false; }
    });
  } catch(error) {
    workspace().innerHTML = '<section class="panel"><h2>Не вдалося завантажити налаштування сеансів</h2><p class="form-error">'+escapeHtml(error.message)+'</p></section>';
    if (error.message.includes('Developer-авторизація')) { developerUnlocked = false; developerGate(); }
  }
}

async function openDeveloperFeatures() {
  if (!developerUnlocked) {
    try {
      const state = await api('/api/developer/me');
      developerUnlocked = state.authenticated === true;
      if (developerUnlocked) { applyDeveloperProjects(state); updateAccountBadge(); }
    } catch { developerUnlocked = false; }
  }
  if (developerUnlocked) return loadBotFeatures(featureCinema);
  workspace().innerHTML = '<section class="panel"><h2>Функції бота</h2><p class="muted">Цей розділ потребує окремого Developer-входу.</p><button class="primary" data-action="developer-login">Увійти як Developer</button></section>';
  developerGate();
}
async function loadBotFeatures(cinema) {
  featureCinema = cinema || featureCinema;
  try {
    const result = await api('/api/developer/features/' + encodeURIComponent(featureCinema));
    const entries = Object.entries(result.features || {});
    workspace().innerHTML = '<section class="panel">' +
      '<div class="workspace-head"><div><h2>Глобальне керування ботом</h2><p class="muted">Окремий Developer-доступ · зміни зберігаються у Firebase вибраного кінотеатру.</p></div><button data-action="developer-logout">Вийти з Developer</button></div>' +
      '<div class="feature-toolbar"><label for="featureCinema">Кінотеатр</label><select id="featureCinema"><option value="atmosfera" ' + (featureCinema === 'atmosfera' ? 'selected' : '') + '>Atmosfera</option><option value="karavan" ' + (featureCinema === 'karavan' ? 'selected' : '') + '>Karavan</option><option value="retroville" ' + (featureCinema === 'retroville' ? 'selected' : '') + '>Retroville</option></select><span class="pill ' + (result.configured ? 'success' : 'warning') + '">' + (result.configured ? 'Конфігурацію знайдено' : 'Створюється під час першої зміни') + '</span></div>' +
      '<div class="feature-list">' + entries.map(([key, feature]) => '<article class="feature-row"><div><b>' + escapeHtml(feature.label || key) + '</b><small><code>' + escapeHtml(key) + '</code></small></div><label class="switch"><input type="checkbox" data-action="bot-toggle" data-feature="' + escapeHtml(key) + '" ' + (feature.enabled ? 'checked' : '') + '><span></span></label><strong class="feature-state ' + (feature.enabled ? 'on' : 'off') + '">' + (feature.enabled ? 'Увімкнено' : 'Вимкнено') + '</strong></article>').join('') + '</div>' +
      '<p class="muted small">Прапорці записуються в <code>Cinema/' + escapeHtml(featureCinema) + '/BotConfig/features</code> та застосовуються Telegram-ботом після оновлення меню (команда /start або наступне повідомлення з клавіатурою).</p></section>';
    document.querySelector('#featureCinema').addEventListener('change', event => loadBotFeatures(event.target.value));
  } catch (error) {
    workspace().innerHTML = '<section class="panel"><h2>Не вдалося завантажити функції</h2><p class="form-error">' + escapeHtml(error.message) + '</p><button data-action="developer-login">Повторити вхід</button></section>';
    if (error.message.includes('Developer-авторизація')) { developerUnlocked = false; developerGate(); }
  }
}

function workspace() { return document.querySelector('#workspace'); }
function panelHeader(title, subtitle, actionLabel, action) {
  return '<div class="workspace-head"><div><h2>' + escapeHtml(title) + '</h2><p class="muted">' + escapeHtml(subtitle) + '</p></div>' +
    (actionLabel ? '<button class="primary" data-action="' + action + '">' + escapeHtml(actionLabel) + '</button>' : '') + '</div>';
}
function emptyState(text) { return '<div class="empty-state">' + escapeHtml(text) + '</div>'; }
function moneyMap(map) {
  if (!map || typeof map !== 'object' || !Object.keys(map).length) return '<span class="muted">Немає компонентів</span>';
  return '<div class="ingredient-list">' + Object.entries(map).map(([name, amount]) => '<div><span>' + escapeHtml(name) + '</span><b>' + escapeHtml(numberText(amount)) + '</b></div>').join('') + '</div>';
}
async function loadStaff() {
  try {
    const result = await api('/api/manage/staff');
    staffCache = result.items || [];
    renderStaff();
  } catch (error) { workspace().innerHTML = '<section class="panel">' + escapeHtml(error.message) + '</section>'; }
}
function renderStaff() {
  const searchMarkup = '<section class="panel staff-search-panel"><label for="staffSearch">Пошук працівника</label><input id="staffSearch" type="search" autocomplete="off" placeholder="Ім’я, прізвище, робочий ID, Telegram ID або роль"><p class="muted small">Пошук працює за всіма цими полями одночасно.</p></section><div id="staffResults"></div>';
  workspace().innerHTML = panelHeader('Працівники', 'Кінотеатр: ' + currentUser.cinemaLabel + ' · ' + staffCache.length + ' записів', '＋ Додати працівника', 'staff-new') + searchMarkup;
  const searchInput = document.querySelector('#staffSearch');
  const results = document.querySelector('#staffResults');
  const renderResults = () => {
    const query = searchInput.value.trim().toLocaleLowerCase('uk-UA');
    const filtered = staffCache.filter(person => {
      const searchable = [
        person.name, person.id, person.telegramId, person.userRole,
        person.role, person.login, person.email, person.phone
      ].filter(value => value !== undefined && value !== null).join(' ').toLocaleLowerCase('uk-UA');
      return !query || searchable.includes(query);
    });
    if (!staffCache.length) {
      results.innerHTML = emptyState('У цьому кінотеатрі поки немає працівників.');
      return;
    }
    if (!filtered.length) {
      results.innerHTML = emptyState('Нікого не знайдено. Перевірте ім’я, роль або ID.');
      return;
    }
    results.innerHTML = '<p class="muted small staff-result-count">Знайдено: ' + filtered.length + ' з ' + staffCache.length + '</p><div class="record-list">' + filtered.map(person => {
      const blocked = person.isBlocked === true;
      const notifs = { alarms: person.airAlertNotifications, checklists: person.checklistNotifications, lights: person.lightReminders };
      return '<article class="record-card"><div class="record-top"><div class="avatar">' + escapeHtml((person.name || person.id).slice(0,1).toUpperCase()) + '</div><div class="record-title"><b>' + escapeHtml(person.name || person.id) + '</b><small>' + escapeHtml(person.userRole || 'Без ролі') + ' · ID ' + escapeHtml(person.id) + '</small></div><span class="pill ' + (blocked ? 'danger' : 'success') + '">' + (blocked ? 'Заблокований' : 'Активний') + '</span></div><div class="record-meta"><div><small>Telegram ID</small><b>' + escapeHtml(person.telegramId || '—') + '</b></div><div><small>Доступ</small><b>' + (blocked ? 'Заблоковано' : 'Дозволено') + '</b></div></div><div class="muted small">Сповіщення: тривоги ' + (notifs.alarms === false ? 'ні' : 'так') + ' · чек-листи ' + (notifs.checklists === false ? 'ні' : 'так') + ' · вимкнення світла ' + ((person.lightOffNotifications ?? person.lightReminders) === true ? 'так' : 'ні') + ' · включення світла ' + ((person.lightOnNotifications ?? person.lightReminders) === true ? 'так' : 'ні') + '</div><div class="button-row"><button data-action="staff-edit" data-id="' + escapeHtml(person.id) + '">✎ Редагувати</button><button data-action="staff-block" data-id="' + escapeHtml(person.id) + '">' + (blocked ? 'Розблокувати' : 'Заблокувати') + '</button><button class="danger-button" data-action="staff-delete" data-id="' + escapeHtml(person.id) + '">Видалити</button></div></article>';
    }).join('') + '</div>';
  };
  searchInput.addEventListener('input', renderResults);
  renderResults();
}
function staffForm(person = {}) {
  editingStaffId = person.id || null;
  const n = person.notifications || {};
  workspace().innerHTML = '<section class="panel form-panel"><div class="workspace-head"><div><h2>' + (editingStaffId ? 'Редагувати працівника' : 'Новий працівник') + '</h2><p class="muted">Зміни будуть збережені у Cinema/' + escapeHtml(currentUser.cinema) + '/Users.</p></div><button data-action="staff-cancel">← Назад</button></div><form id="staffForm" class="data-form"><div class="form-grid"><label>ID документа / логін *<input name="id" required maxlength="128" ' + (editingStaffId ? 'value="' + escapeHtml(person.id) + '" readonly' : '') + ' value="' + escapeHtml(person.id || '') + '"></label><label>Ім’я та прізвище *<input name="name" required value="' + escapeHtml(person.name || '') + '"></label><label>Роль *<select name="userRole"><option value="manager" ' + (person.userRole === 'manager' || person.userRole === 'admin' ? 'selected' : '') + '>Менеджер</option><option value="user" ' + (person.userRole === 'user' || person.userRole === 'employee' || person.userRole === 'cashier' ? 'selected' : '') + '>Касир</option></select></label><label>Telegram ID<input name="telegramId" value="' + escapeHtml(person.telegramId || '') + '"></label><label class="wide">Пароль ' + (editingStaffId ? '(залиште порожнім, щоб не змінювати)' : '*') + '<input name="password" type="password" maxlength="256" ' + (!editingStaffId ? 'required' : '') + ' autocomplete="new-password"></label></div><label class="checkline"><input type="checkbox" name="isBlocked" ' + (person.isBlocked ? 'checked' : '') + '> Заблокувати працівника</label><div class="notification-box"><h3>Особисті сповіщення</h3><label class="checkline"><input type="checkbox" name="alarmNotify" ' + (n.alarms !== false ? 'checked' : '') + '> Повітряні тривоги</label><label class="checkline"><input type="checkbox" name="checklistNotify" ' + (n.checklists !== false ? 'checked' : '') + '> Чек-листи</label><label class="checkline"><input type="checkbox" name="lightOffNotify" ' + ((person.lightOffNotifications ?? person.lightReminders) === true ? 'checked' : '') + '> Вимкнення світла</label><label class="checkline"><input type="checkbox" name="lightOnNotify" ' + ((person.lightOnNotifications ?? person.lightReminders) === true ? 'checked' : '') + '> Включення світла</label><p class="muted small">Окремі налаштування зберігаються у lightOffNotifications та lightOnNotifications.</p></div><div class="button-row"><button class="primary" type="submit">Зберегти працівника</button><button type="button" data-action="staff-cancel">Скасувати</button></div><p id="formError" class="form-error"></p></form></section>';
  document.querySelector('#staffForm').addEventListener('submit', saveStaff);
}
async function saveStaff(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const value = name => form.elements[name]?.value ?? '';
  const checked = name => Boolean(form.elements[name]?.checked);
  const body = {
    id: value('id').trim(), name: value('name').trim(), userRole: value('userRole'),
    telegramId: value('telegramId').trim(), password: value('password'),
    isBlocked: checked('isBlocked'),
    airAlertNotifications: checked('alarmNotify'), checklistNotifications: checked('checklistNotify'), lightOffNotifications: checked('lightOffNotify'), lightOnNotifications: checked('lightOnNotify'),

  };
  try {
    if (editingStaffId) await api('/api/manage/staff/' + encodeURIComponent(editingStaffId), { method: 'PUT', body: JSON.stringify(body) });
    else await api('/api/manage/staff', { method: 'POST', body: JSON.stringify(body) });
    toast('Дані працівника збережено'); await loadStaff();
  } catch (error) { form.querySelector('#formError').textContent = error.message; }
}
async function renderDataPage() {
  workspace().innerHTML = '<div class="data-tabs"><button data-action="data-tab" data-tab="recipes" class="' + (dataTab === 'recipes' ? 'selected' : '') + '">Рецепти</button><button data-action="data-tab" data-tab="writeoffs" class="' + (dataTab === 'writeoffs' ? 'selected' : '') + '">Списання</button></div><div id="dataContent" class="panel"><p>Завантаження…</p></div>';
  if (dataTab === 'recipes') await loadRecipes(); else await loadWriteoffs();
}
async function loadRecipes() {
  try {
    recipesCache = (await api('/api/manage/recipes')).items || [];
    document.querySelector('#dataContent').innerHTML = panelHeader('Рецепти', 'Cinema/' + currentUser.cinema + '/Recipes · ' + recipesCache.length + ' рецептів', '＋ Створити рецепт', 'recipe-new') +
      (recipesCache.length ? '<div class="record-list">' + recipesCache.map(recipe => {
        const ingredients = Object.fromEntries(Object.entries(recipe).filter(([key, value]) => key !== 'id' && typeof value === 'number'));
        return '<article class="record-card"><div class="record-top"><div class="record-title"><b>' + escapeHtml(recipe.id) + '</b><small>Recipe ID: ' + escapeHtml(recipe.recipeId || recipe.id) + '</small></div><span class="pill">' + Object.keys(ingredients).length + ' компонентів</span></div>' + moneyMap(ingredients) + '<div class="button-row"><button data-action="recipe-edit" data-id="' + escapeHtml(recipe.id) + '">✎ Редагувати</button><button class="danger-button" data-action="recipe-delete" data-id="' + escapeHtml(recipe.id) + '">Видалити</button></div></article>';
      }).join('') + '</div>' : emptyState('Рецептів поки немає.'));
  } catch (error) { document.querySelector('#dataContent').innerHTML = '<p class="form-error">' + escapeHtml(error.message) + '</p>'; }
}
function parseIngredientLines(text) {
  const result = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const index = trimmed.lastIndexOf('=');
    if (index < 1) throw new Error('Кожен компонент введіть у форматі: Назва = кількість');
    const name = trimmed.slice(0, index).trim();
    const value = Number(trimmed.slice(index + 1).trim().replace(',', '.'));
    if (!name || !Number.isFinite(value) || value < 0) throw new Error('Перевірте назву та кількість компонента: ' + name);
    result[name] = value;
  }
  return result;
}
function recipeForm(recipe = {}) {
  editingRecipeId = recipe.id || null;
  const ingredients = Object.entries(recipe).filter(([key, value]) => key !== 'id' && typeof value === 'number').map(([key, value]) => key + ' = ' + value).join('\n');
  workspace().querySelector('#dataContent').innerHTML = '<section class="form-panel"><div class="workspace-head"><div><h2>' + (editingRecipeId ? 'Редагувати рецепт' : 'Новий рецепт') + '</h2><p class="muted">Поля з кількістю зберігаються як числові поля у Firestore.</p></div><button data-action="recipe-cancel">← Назад</button></div><form id="recipeForm" class="data-form"><label>Назва документа *<input name="id" required value="' + escapeHtml(recipe.id || '') + '" ' + (editingRecipeId ? 'readonly' : '') + ' placeholder="Наприклад, Сир"></label><label>ID рецепта<input name="recipeId" value="' + escapeHtml(recipe.recipeId || recipe.id || '') + '" placeholder="Наприклад, cheese"></label><label>Інгредієнти *<textarea name="ingredients" rows="9" required placeholder="ГОТОВИЙ ПРОДУКТ = 1.76&#10;Добавка сыр = 0.16">' + escapeHtml(ingredients) + '</textarea><small class="muted">Один компонент на рядок: назва = кількість. Значення мають бути числовими.</small></label><div class="button-row"><button class="primary" type="submit">Зберегти рецепт</button><button type="button" data-action="recipe-cancel">Скасувати</button></div><p id="formError" class="form-error"></p></form></section>';
  document.querySelector('#recipeForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const id = form.elements.id.value.trim();
      const body = { id, recipeId: form.elements.recipeId.value.trim() || id, ingredients: parseIngredientLines(form.elements.ingredients.value) };
      if (editingRecipeId) await api('/api/manage/recipes/' + encodeURIComponent(editingRecipeId), { method: 'PUT', body: JSON.stringify(body) });
      else await api('/api/manage/recipes', { method: 'POST', body: JSON.stringify(body) });
      toast('Рецепт збережено'); await loadRecipes();
    } catch (error) { form.querySelector('#formError').textContent = error.message; }
  });
}
async function loadWriteoffs() {
  try {
    writeoffsCache = (await api('/api/manage/writeoffs')).items || [];
    const getWriteoffDate = item => {
      const value = item.createdAt;
      let date;
      if (value && value._seconds) date = new Date(value._seconds * 1000);
      else if (value && value.seconds) date = new Date(value.seconds * 1000);
      else date = new Date(value || 0);
      return Number.isNaN(date.getTime()) ? null : date;
    };
    const groups = new Map();
    [...writeoffsCache].sort((a, b) => (getWriteoffDate(b)?.getTime() || 0) - (getWriteoffDate(a)?.getTime() || 0)).forEach(item => {
      const date = getWriteoffDate(item);
      const key = date ? [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-') : 'unknown';
      if (!groups.has(key)) groups.set(key, { date, items: [] });
      groups.get(key).items.push(item);
    });
    const renderWriteoff = item => '<article class="record-card"><div class="record-top"><div class="record-title"><b>Списання #' + escapeHtml(item.id.slice(0, 8)) + '</b><small>' + escapeHtml(formatDate(item.createdAt)) + '</small></div><span class="pill">' + ((item.items || []).length) + ' продуктів</span></div><div class="writeoff-items">' + (item.items || []).map(product => '<div><span>' + escapeHtml(product.name) + ' × ' + escapeHtml(numberText(product.weight)) + '</span><small>' + Object.keys(product.ingredients || {}).length + ' компонентів</small></div>').join('') + '</div><details><summary>Загальний розрахунок інгредієнтів</summary>' + moneyMap(item.totalIngredients) + '</details><div class="button-row"><button data-action="writeoff-edit" data-id="' + escapeHtml(item.id) + '">✎ Редагувати</button><button class="danger-button" data-action="writeoff-delete" data-id="' + escapeHtml(item.id) + '">Видалити</button></div></article>';
    const groupedHtml = [...groups.entries()].map(([key, group], index) => {
      const label = group.date ? group.date.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Дата невідома';
      return '<details class="writeoff-date-group"' + (index === 0 ? ' open' : '') + '><summary><span>' + escapeHtml(label) + '</span><small>' + group.items.length + ' списань</small></summary><div class="record-list">' + group.items.map(renderWriteoff).join('') + '</div></details>';
    }).join('');
    document.querySelector('#dataContent').innerHTML = panelHeader('Списання', 'Cinema/' + currentUser.cinema + '/Writeoffs · ' + writeoffsCache.length + ' записів', '＋ Нове списання', 'writeoff-new') +
      (writeoffsCache.length ? '<div class="writeoff-date-list">' + groupedHtml + '</div>' : emptyState('Списань поки немає.'));
  } catch (error) { document.querySelector('#dataContent').innerHTML = '<p class="form-error">' + escapeHtml(error.message) + '</p>'; }
}
function writeoffForm(item = {}) {
  editingWriteoffId = item.id || null;
  const lines = (item.items || []).map(product => product.name + ' = ' + product.weight).join('\n');
  workspace().querySelector('#dataContent').innerHTML = '<section class="form-panel"><div class="workspace-head"><div><h2>' + (editingWriteoffId ? 'Редагувати списання' : 'Нове списання') + '</h2><p class="muted">Розрахунок компонентів буде виконано з актуальних рецептів.</p></div><button data-action="writeoff-cancel">← Назад</button></div><form id="writeoffForm" class="data-form"><label>Продукти та вага *<textarea name="items" rows="7" required placeholder="Бекон = 1&#10;Карамель = 2">' + escapeHtml(lines) + '</textarea><small class="muted">Один продукт на рядок: точна назва документа рецепта = вага. Вага множить кількості компонентів рецепта.</small></label><div class="button-row"><button class="primary" type="submit">Розрахувати та зберегти</button><button type="button" data-action="writeoff-cancel">Скасувати</button></div><p id="formError" class="form-error"></p></form></section>';
  document.querySelector('#writeoffForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const items = form.elements.items.value.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
        const index = line.lastIndexOf('=');
        if (index < 1) throw new Error('Формат рядка: назва продукту = вага');
        const name = line.slice(0, index).trim();
        const weight = Number(line.slice(index + 1).trim().replace(',', '.'));
        if (!name || !Number.isFinite(weight) || weight < 0) throw new Error('Перевірте продукт і вагу: ' + name);
        return { name, weight };
      });
      const body = { items };
      if (editingWriteoffId) await api('/api/manage/writeoffs/' + encodeURIComponent(editingWriteoffId), { method: 'PUT', body: JSON.stringify(body) });
      else await api('/api/manage/writeoffs', { method: 'POST', body: JSON.stringify(body) });
      toast('Списання збережено'); await loadWriteoffs();
    } catch (error) { form.querySelector('#formError').textContent = error.message; }
  });
}
async function loadActivity() {
  try {
    const result = await api('/api/manage/activity');
    const items = result.items || [];
    workspace().innerHTML = '<section class="panel">' + panelHeader('Журнал дій', 'Останні адміністративні операції', '', '') + (items.length ? '<div class="record-list">' + items.map(item => '<article class="record-card"><div class="record-top"><div class="record-title"><b>' + escapeHtml(item.action) + '</b><small>' + escapeHtml(formatDate(item.createdAt)) + '</small></div></div><div class="muted small">Користувач: ' + escapeHtml(item.actorName || item.actorId) + ' · Документ: ' + escapeHtml(item.targetId) + '</div></article>').join('') + '</div>' : emptyState('Журнал ще порожній.')) + '</section>';
  } catch (error) { workspace().innerHTML = '<section class="panel form-error">' + escapeHtml(error.message) + '</section>'; }
}
async function loadDiagnostics() {
  try {
    const health = await api('/api/health');
    workspace().innerHTML = '<section class="panel"><h2>Діагностика</h2><div class="record-meta"><div><small>API</small><b>' + (health.ok ? 'Онлайн' : 'Недоступний') + '</b></div><div><small>SESSION_SECRET</small><b>' + (health.sessionConfigured ? 'Налаштовано' : 'Відсутній') + '</b></div><div><small>Firebase проєкти</small><b>' + health.configuredProjects.length + ' із 3</b></div></div><div class="record-list">' + ['atmosfera','karavan','retroville'].map(key => '<article class="record-card"><b>' + escapeHtml(key) + '</b><span class="pill ' + (health.configuredProjects.includes(key) ? 'success' : 'danger') + '">' + (health.configuredProjects.includes(key) ? 'Налаштовано' : 'Немає конфігурації') + '</span></article>').join('') + '</div></section>';
  } catch (error) { workspace().innerHTML = '<section class="panel form-error">' + escapeHtml(error.message) + '</section>'; }
}
async function handleAction(button) {
  const action = button.dataset.action;
  const id = button.dataset.id;
  if (action === 'account-logout') {
    const button = document.querySelector('[data-action="account-logout"]');
    if (button) { button.disabled = true; button.textContent = 'Вихід…'; }
    try {
      await fetch('/api/developer/logout', { method: 'POST', headers: { Accept: 'application/json' }, cache: 'no-store' });
      await fetch('/api/auth/logout', { method: 'POST', headers: { Accept: 'application/json' }, cache: 'no-store' });
    } catch {}
    developerUnlocked = false;
    currentUser = null;
    document.querySelector('#developerGate')?.remove();
    document.body.classList.remove('developer-locked');
    document.querySelector('#loginForm')?.reset();
    showLogin('Ви вийшли з акаунта. Увійдіть знову, щоб продовжити.');
    if (button) { button.disabled = false; button.innerHTML = '<span>↪</span> Вийти з акаунта'; }
    return;
  }
  if (action === 'system-monitor-refresh') return loadSystemMonitor();
  if (action === 'system-sync-writeoffs') {
    if (!confirm('Завантажити всі збережені списання з Firebase у Google Sheets? Буде оновлено лише лист «Сировина». Лист «Штучка» не змінюватиметься.')) return;
    button.disabled = true;
    const original = button.textContent;
    button.textContent = 'Завантаження…';
    try {
      const result = await api('/api/manage/system-sync/writeoffs', { method:'POST', body:JSON.stringify({}) });
      toast('Завантажено: дат ' + result.dates + ', рядків ' + result.updated + (result.skippedCount ? ', пропущено без колонки ' + result.skippedCount : '') + (result.issueCount ? ', проблем ' + result.issueCount : ''));
      await loadSystemMonitor();
    } catch(error) {
      toast(error.message || 'Не вдалося завантажити списання');
      await loadSystemMonitor();
    } finally { if (button.isConnected) { button.disabled = false; button.textContent = original; } }
    return;
  }
  if (action === 'system-events-clear') {
    if (!confirm('Удалить всю историю системных событий текущего кинотеатра? Это действие нельзя отменить. Настройки интеграции, списания и данные Google Sheets не затрагиваются.')) return;
    button.disabled = true;
    const original = button.textContent;
    button.textContent = 'Очистка…';
    try {
      const result = await api('/api/manage/system-events', { method:'DELETE' });
      toast('История очищена. Удалено событий: ' + Number(result.deleted || 0));
      await loadSystemMonitor();
    } catch(error) {
      toast(error.message || 'Не удалось очистить историю');
    } finally {
      if (button.isConnected) { button.disabled = false; button.textContent = original; }
    }
    return;
  }
  if (action === 'system-event-resolve') {
    button.disabled = true;
    try {
      await api('/api/manage/system-events/' + encodeURIComponent(id), { method:'PATCH', body:JSON.stringify({resolved:true}) });
      toast('Подію позначено як вирішену');
      await loadSystemMonitor();
    } catch(error) { toast(error.message); button.disabled = false; }
    return;
  }
  if (action === 'developer-login') return developerGate();
  if (action === 'developer-close') {
    document.querySelector('#developerGate')?.remove();
    document.body.classList.remove('developer-locked');
    return;
  }
  if (action === 'developer-logout') {
    try { await api('/api/developer/logout', { method: 'POST' }); } catch {}
    developerUnlocked = false;
    return openDeveloperFeatures();
  }
  if (action === 'staff-new') return staffForm();
  if (action === 'staff-cancel') return loadStaff();
  if (action === 'staff-edit') return staffForm(staffCache.find(x => x.id === id) || {});
  if (action === 'staff-block') {
    const person = staffCache.find(x => x.id === id);
    if (!person) return;
    try { await api('/api/manage/staff/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify({ isBlocked: !person.isBlocked }) }); toast('Статус працівника змінено'); await loadStaff(); }
    catch (error) { toast(error.message); }
  }
  if (action === 'staff-delete') {
    if (!confirm('Видалити працівника ' + id + '? Цю дію не можна скасувати.')) return;
    try { await api('/api/manage/staff/' + encodeURIComponent(id), { method: 'DELETE' }); toast('Працівника видалено'); await loadStaff(); }
    catch (error) { toast(error.message); }
  }
  if (action === 'data-tab') { dataTab = button.dataset.tab; return renderDataPage(); }
  if (action === 'recipe-new') return recipeForm();
  if (action === 'recipe-cancel') return loadRecipes();
  if (action === 'recipe-edit') return recipeForm(recipesCache.find(x => x.id === id) || {});
  if (action === 'recipe-delete') {
    if (!confirm('Видалити рецепт «' + id + '»? Старі списання залишаться без змін, але нові розрахунки цього рецепта будуть неможливі.')) return;
    try { await api('/api/manage/recipes/' + encodeURIComponent(id), { method: 'DELETE' }); toast('Рецепт видалено'); await loadRecipes(); }
    catch (error) { toast(error.message); }
  }
  if (action === 'writeoff-new') return writeoffForm();
  if (action === 'writeoff-cancel') return loadWriteoffs();
  if (action === 'writeoff-edit') return writeoffForm(writeoffsCache.find(x => x.id === id) || {});
  if (action === 'writeoff-delete') {
    if (!confirm('Видалити списання #' + id.slice(0, 8) + '? Цю дію не можна скасувати.')) return;
    try { await api('/api/manage/writeoffs/' + encodeURIComponent(id), { method: 'DELETE' }); toast('Списання видалено'); await loadWriteoffs(); }
    catch (error) { toast(error.message); }
  }
}
async function health() {
  const status = document.querySelector('#health');
  if (!status) return;
  status.textContent = 'Перевірка сервера…';
  status.classList.remove('online', 'offline');
  try {
    const response = await fetch('/api/health', {
      cache: 'no-store',
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    const configured = Array.isArray(data.configuredProjects) ? data.configuredProjects.length : 0;
    status.textContent = data.ok
      ? '● API онлайн · Firebase ' + configured + '/3'
      : '● API відповідає з помилкою';
    status.classList.toggle('online', Boolean(data.ok));
    status.classList.toggle('offline', !data.ok);
  } catch (error) {
    status.textContent = '● Немає зв’язку з API';
    status.classList.add('offline');
    console.error('Health check failed:', error);
  }
}
async function checkSession() {
  try { const d = await api('/api/auth/me'); await showDashboard(d.user); }
  catch (error) {
    if (error.status === 401) showLogin();
    else { console.error('Session check failed:', error); toast(error.message || 'Не вдалося перевірити сесію. Спробуйте оновити сторінку пізніше.'); }
  }
}
document.addEventListener('click', event => {
  // Never let the global navigation/action handler interpret clicks inside
  // the Google Sheets editor as page navigation.
  if (event.target.closest('#sheetsSettingsForm')) return;
  const dateSummary = event.target.closest('.writeoff-date-group > summary');
  if (dateSummary) {
    event.preventDefault();
    event.stopPropagation();
    const group = dateSummary.parentElement;
    group.open = !group.open;
    return;
  }
  const button = event.target.closest('[data-action]');
  if (button && button.dataset.action !== 'bot-toggle') handleAction(button);
  // Only actual navigation controls may switch pages. The workspace itself also
  // carries page metadata, so matching any [data-page] caused every click in
  // forms/inputs to re-render the page and discard edits.
  const nav = event.target.closest('button.nav[data-page], button.nav-sub[data-page], button.developer-card-link[data-page], .overview-shortcuts button[data-page]');
  if (nav) showPage(nav.dataset.page);
});
document.addEventListener('change', async event => {
  const toggle = event.target.closest('input[data-action="bot-toggle"]');
  if (!toggle) return;
  const feature = toggle.dataset.feature;
  const enabled = toggle.checked;
  toggle.disabled = true;
  try {
    await api('/api/developer/features/' + encodeURIComponent(featureCinema) + '/' + encodeURIComponent(feature), {
      method: 'PUT', body: JSON.stringify({ enabled })
    });
    toast('Функцію ' + (enabled ? 'увімкнено' : 'вимкнено'));
    await loadBotFeatures(featureCinema);
  } catch (error) {
    toast(error.message);
    toggle.checked = !enabled;
  } finally { if (toggle.isConnected) toggle.disabled = false; }
});
window.addEventListener('popstate', () => {
  if (currentUser) showPage(pageFromLocation(), { fromHistory: true });
});
document.addEventListener('DOMContentLoaded', () => {
  const content = document.querySelector('.content');
  const workspaceEl = document.createElement('div');
  workspaceEl.id = 'workspace'; workspaceEl.hidden = true;
  const heading = content.querySelector('.heading');
  heading.insertAdjacentElement('afterend', workspaceEl);
  document.querySelector('#refresh').addEventListener('click', () => { health(); if (currentPage === 'overview') loadOverviewDashboard(); else showPage(currentPage); toast('Оновлюю дані…'); });
  document.querySelector('#menu').addEventListener('click', () => document.querySelector('#sidebar').classList.toggle('open'));
  document.querySelector('#cinema').addEventListener('change', async event => {
    if (!developerUnlocked || !currentUser) return;
    const selector = event.currentTarget;
    const previousCinema = currentUser.cinema;
    selector.disabled = true;
    try {
      const result = await api('/api/developer/switch-cinema', { method: 'POST', body: JSON.stringify({ cinema: selector.value }) });
      currentUser.cinema = result.cinema;
      currentUser.cinemaLabel = result.cinemaLabel;
      staffCache = []; recipesCache = []; writeoffsCache = [];
      editingStaffId = editingRecipeId = editingWriteoffId = null;
      updateAccountBadge();
      const notice = document.querySelector('.notice');
      if (notice) notice.querySelector('p').textContent = 'Developer-доступ активний. Поточний проєкт: ' + result.cinemaLabel + '.';
      if (currentPage === 'features') await loadBotFeatures(result.cinema);
      else if (currentPage === 'integrations') await loadIntegrations();
      else showPage(currentPage);
      toast('Перемкнуто на ' + result.cinemaLabel);
    } catch (error) {
      selector.value = previousCinema;
      toast(error.message || 'Не вдалося перемкнути кінотеатр.');
    } finally { selector.disabled = false; }
  });
  document.querySelector('#loginForm').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true; button.textContent = 'Перевіряємо…';
    document.querySelector('#loginError').textContent = '';
    try {
      const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ id: form.elements.id.value.trim(), password: form.elements.password.value }) });
      form.reset(); await showDashboard(data.user); health();
    } catch (error) { document.querySelector('#loginError').textContent = error.message || 'Помилка входу'; }
    finally { button.disabled = false; button.textContent = 'Увійти до панелі'; }
  });
  health(); checkSession();
});
