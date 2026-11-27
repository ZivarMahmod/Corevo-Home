const $ = (id) => document.getElementById(id);
const API = '/api/v1';
const state = {
  session: null,
  tv: null,
  profile: null,
  tab: 'tv',
  mode: 'buttons',
  authMode: 'login',
  busy: false,
  saving: false,
  poll: null,
  toastClock: null,
  media: null,
  hls: null,
  mediaUrl: '',
  recent: [],
  pointer: null,
  authGeneration: 0,
  readGeneration: 0,
};
const roleNames = { owner: 'Ägare', controller: 'Kan styra', viewer: 'Kan se' };
const defaults = { favorites: [], sort: 'manual', theme: 'dark', layout: 'dashboard' };
const icons = { star: '<svg aria-hidden="true"><use href="#i-star"/></svg>' };
const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]
  );
const uid = () =>
  crypto.randomUUID
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(18)), (n) =>
        n.toString(16).padStart(2, '0')
      ).join('');
const preferences = () => ({ ...defaults, ...state.profile?.preferences });
const development = () => state.session?.environment === 'development';
const controller = () =>
  ['owner', 'controller'].includes(state.session?.user?.role) && !development();
const canControl = () => controller() && state.tv?.connected && !state.busy;

class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function api(path, { method = 'GET', body, timeout = 8500 } = {}) {
  const generation = state.authGeneration;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && state.session?.csrfToken)
    headers['X-CSRF-Token'] = state.session.csrfToken;
  try {
    const response = await fetch(API + path, {
      method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: abort.signal,
    });
    const data = response.status === 204 ? {} : await response.json().catch(() => ({}));
    // A late response from a previous account must never affect the new session,
    // including an old 401 or a one-time secret that has just been minted.
    if (generation !== state.authGeneration) throw new ApiError('', 0, 'session-changed');
    if (!response.ok) {
      if (response.status === 401 && !path.startsWith('/auth/'))
        signedOut('Din inloggning har gått ut. Logga in igen.');
      throw new ApiError(
        data.error?.message || 'Begäran kunde inte slutföras.',
        response.status,
        data.error?.code
      );
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError')
      throw new ApiError(
        'Servern svarade inte i tid. Kontrollera läget innan du försöker igen.',
        0,
        'timeout'
      );
    if (error instanceof ApiError) throw error;
    throw new ApiError('Servern kan inte nås. Kontrollera ditt nätverk eller VPN.', 0, 'network');
  } finally {
    clearTimeout(timer);
  }
}

function toast(message, error = false) {
  if (!message) return;
  clearTimeout(state.toastClock);
  $('toast').textContent = message;
  $('toast').classList.toggle('error', error);
  $('toast').hidden = false;
  state.toastClock = setTimeout(
    () => {
      $('toast').hidden = true;
    },
    error ? 7000 : 4200
  );
}

function confirmAction(title, message) {
  const dialog = $('confirm-dialog');
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = message;
  return new Promise((resolve) => {
    dialog.returnValue = 'cancel';
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), {
      once: true,
    });
    dialog.showModal();
  });
}

function showSecret(title, description, value) {
  $('secret-title').textContent = title;
  $('secret-description').textContent = description;
  $('secret-value').value = value;
  $('secret-dialog').showModal();
}
$('copy-secret').addEventListener('click', async () => {
  try {
    if (!navigator.clipboard) throw Error('clipboard');
    await navigator.clipboard.writeText($('secret-value').value);
    toast('Kopierat.');
  } catch {
    $('secret-value').focus();
    $('secret-value').select();
    toast('Texten är markerad. Kopiera den med enhetens kopieringsfunktion.');
  }
});
$('close-secret').addEventListener('click', () => $('secret-dialog').close());
$('secret-dialog').addEventListener('close', () => {
  $('secret-value').value = '';
});

function setAuthMode(mode) {
  state.authMode = mode;
  $('bootstrap-field').hidden = mode !== 'setup';
  $('invite-field').hidden = mode !== 'redeem';
  $('display-name-field').hidden = mode === 'login';
  $('auth-form').elements.bootstrapToken.required = mode === 'setup';
  $('auth-form').elements.token.required = mode === 'redeem';
  $('auth-form').elements.password.minLength = mode === 'login' ? 1 : 12;
  $('auth-form').elements.password.autocomplete =
    mode === 'login' ? 'current-password' : 'new-password';
  $('auth-title').textContent =
    mode === 'setup'
      ? 'Välkommen till ditt hem'
      : mode === 'redeem'
        ? 'Bli en del av hemmet'
        : 'Välkommen hem';
  $('auth-description').textContent =
    mode === 'setup'
      ? 'Använd installationsnyckeln för att skapa hemmets första ägarkonto.'
      : mode === 'redeem'
        ? 'Ange inbjudningskoden och välj ett eget lösenord med minst 12 tecken.'
        : 'Logga in på hemmets Corevo TV.';
  $('auth-submit').textContent =
    mode === 'setup' ? 'Skapa ägarkonto' : mode === 'redeem' ? 'Skapa mitt konto' : 'Logga in →';
  $('auth-switch').textContent =
    mode === 'login' ? 'Jag har en inbjudan' : 'Jag har redan ett konto';
  $('auth-switch').hidden = mode === 'setup';
  $('auth-error').textContent = '';
}

function signedOut(message = '') {
  clearTimeout(state.poll);
  state.authGeneration++;
  state.session = null;
  resetSessionView();
  $('auth-submit').disabled = false;
  $('auth-switch').disabled = false;
  if ($('secret-dialog').open) $('secret-dialog').close();
  if ($('confirm-dialog').open) $('confirm-dialog').close();
  $('application').hidden = true;
  $('auth').hidden = false;
  $('boot').hidden = true;
  setAuthMode('login');
  $('auth-error').textContent = message;
  document.documentElement.dataset.theme = 'dark';
}

function resetSessionView() {
  state.tv = null;
  state.profile = null;
  state.media = null;
  state.recent = [];
  state.pointer = null;
  state.busy = false;
  state.saving = false;
  stopMedia();
  $('refresh').disabled = false;
  for (const id of ['invite-form', 'token-form']) {
    $(id).reset();
    $(id).querySelector('button').disabled = false;
  }
  for (const id of ['users', 'tokens', 'invites']) $(id).replaceChildren();
  $('tv-text').value = '';
  $('app-search').value = '';
  selectCommunity('installed');
  $('touchpad').classList.remove('touching');
  $('toast').hidden = true;
  clearTimeout(state.toastClock);
  applyPreferences();
  drawTv();
}

async function startSession(session) {
  clearTimeout(state.poll);
  state.authGeneration++;
  state.session = session;
  resetSessionView();
  $('auth').hidden = true;
  $('application').hidden = false;
  $('boot').hidden = true;
  const user = session.user;
  $('account-button').textContent = (user.displayName || user.username)
    .slice(0, 2)
    .toLocaleUpperCase('sv-SE');
  $('account-name').textContent = user.displayName || user.username;
  $('account-role').textContent = roleNames[user.role] || user.role;
  $('server-address').textContent = location.host;
  $('environment-name').textContent = development()
    ? 'Utveckling · fysisk styrning avstängd'
    : 'Stabil';
  $('app-version').textContent = session.version || 'R5 / Remote 3.0';
  $('environment').hidden = !development();
  $('environment').textContent = 'Utveckling';
  $('household').hidden = user.role !== 'owner';
  $('token-form').elements.scopes.querySelector('[value=control]').disabled =
    user.role === 'viewer';
  $('personal-title').textContent = user.displayName ? user.displayName + 's vy' : 'Min vy';
  const preview = session.previewUrl;
  $('preview-link').hidden = true;
  if (preview) {
    try {
      const url = new URL(preview);
      if (url.origin !== location.origin && ['http:', 'https:'].includes(url.protocol)) {
        $('preview-link').href = url.href;
        $('preview-link').hidden = false;
      }
    } catch {
      /* An invalid preview URL must never become navigation. */
    }
  }
  try {
    state.recent = JSON.parse(localStorage.getItem('corevo.r5.recent.' + user.id) || '[]');
  } catch {
    state.recent = [];
  }
  if (!Array.isArray(state.recent)) state.recent = [];
  setTab(tabFromLocation());
  const generation = state.authGeneration;
  const results = await Promise.allSettled([api('/profile'), api('/media/config')]);
  if (generation !== state.authGeneration) return;
  if (results[0].status === 'fulfilled') {
    state.profile = results[0].value;
    applyPreferences();
  } else toast('Din personliga vy kunde inte hämtas. ' + results[0].reason.message, true);
  if (results[1].status === 'fulfilled') configureMedia(results[1].value);
  else showMediaMessage('Bildkällan kan inte nås', results[1].reason.message);
  await refreshTv();
}

$('auth-switch').addEventListener('click', () =>
  setAuthMode(state.authMode === 'login' ? 'redeem' : 'login')
);
$('auth-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = $('auth-submit');
  if (submit.disabled) return;
  submit.disabled = true;
  $('auth-switch').disabled = true;
  $('auth-error').textContent = '';
  const generation = state.authGeneration;
  const form = $('auth-form').elements;
  const body = { username: form.username.value.trim(), password: form.password.value };
  if (state.authMode !== 'login') body.displayName = form.displayName.value.trim() || body.username;
  if (state.authMode === 'setup') body.bootstrapToken = form.bootstrapToken.value.trim();
  if (state.authMode === 'redeem') body.token = form.token.value.trim();
  try {
    const session = await api('/auth/' + state.authMode, { method: 'POST', body });
    if (generation !== state.authGeneration) return;
    form.password.value = '';
    form.bootstrapToken.value = '';
    form.token.value = '';
    await startSession(session);
  } catch (error) {
    if (generation === state.authGeneration) {
      $('auth-error').textContent = error.message;
      form.password.value = '';
    }
  } finally {
    if (generation === state.authGeneration || $('auth').hidden) {
      submit.disabled = false;
      $('auth-switch').disabled = false;
    }
  }
});

$('logout').addEventListener('click', async () => {
  const generation = state.authGeneration;
  try {
    await api('/auth/logout', { method: 'POST', body: {} });
    if (generation === state.authGeneration) signedOut();
  } catch (error) {
    if (generation === state.authGeneration)
      toast('Utloggningen kunde inte bekräftas. ' + error.message, true);
  }
});

const tabs = ['tv', 'personal', 'settings'];
function tabFromLocation() {
  const tab = location.hash.slice(1);
  return tabs.includes(tab) ? tab : 'tv';
}
function setTab(tab) {
  if (!tabs.includes(tab)) return;
  state.tab = tab;
  document.querySelectorAll('.page').forEach((page) => {
    const selected = page.id === 'page-' + tab;
    page.hidden = !selected;
    page.classList.toggle('active', selected);
  });
  document.querySelectorAll('.navigation [data-tab]').forEach((button) => {
    const selected = button.dataset.tab === tab;
    button.classList.toggle('active', selected);
    if (selected) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  if (tab === 'personal') renderPersonal();
  if (tab === 'settings' && state.session) loadSettings();
  if (tab !== 'tv') {
    state.pointer = null;
    $('touchpad').classList.remove('touching');
  }
}
document.addEventListener('click', (event) => {
  const tab = event.target.closest('[data-tab]');
  if (tab && state.session && tabs.includes(tab.dataset.tab)) {
    event.preventDefault();
    if (tab.dataset.tab !== tabFromLocation()) {
      history.pushState(null, '', '#' + tab.dataset.tab);
      setTab(tab.dataset.tab);
    }
  }
});
window.addEventListener('hashchange', () => {
  if (state.session && state.tab !== tabFromLocation()) setTab(tabFromLocation());
});

async function refreshTv() {
  clearTimeout(state.poll);
  if (!state.session || document.hidden) return;
  const generation = state.authGeneration;
  const readGeneration = ++state.readGeneration;
  try {
    const tv = await api('/tv/state');
    if (generation !== state.authGeneration || readGeneration !== state.readGeneration) return;
    state.tv = tv;
    drawTv();
  } catch (error) {
    if (generation !== state.authGeneration || readGeneration !== state.readGeneration) return;
    state.tv = null;
    drawTv();
    $('foreground').textContent = error.message;
  } finally {
    if (
      generation === state.authGeneration &&
      readGeneration === state.readGeneration &&
      state.session &&
      !document.hidden
    )
      state.poll = setTimeout(refreshTv, 5000);
  }
}
$('refresh').addEventListener('click', async () => {
  const generation = state.authGeneration;
  $('refresh').disabled = true;
  await refreshTv();
  try {
    if (state.session && generation === state.authGeneration) {
      const media = await api('/media/config');
      if (generation === state.authGeneration) configureMedia(media);
    }
  } catch (error) {
    if (generation === state.authGeneration) toast(error.message, true);
  }
  if (generation === state.authGeneration) $('refresh').disabled = false;
});

function appsInOrder() {
  const apps = Array.isArray(state.tv?.apps) ? state.tv.apps : [];
  const prefs = preferences();
  const positions = new Map(prefs.favorites.map((id, index) => [id, index]));
  return apps.slice().sort((a, b) => {
    if (prefs.sort === 'name') return a.name.localeCompare(b.name, 'sv');
    if (prefs.sort === 'recent') {
      const ai = state.recent.indexOf(a.id),
        bi = state.recent.indexOf(b.id);
      if (ai !== bi) return (ai < 0 ? Infinity : ai) - (bi < 0 ? Infinity : bi);
    }
    const position = (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity);
    return Number.isNaN(position) || position === 0 ? a.name.localeCompare(b.name, 'sv') : position;
  });
}

function drawTv() {
  const tv = state.tv;
  const connected = Boolean(tv?.connected);
  $('tv-title').textContent = tv?.name || 'Din TV';
  $('connection').classList.toggle('online', connected);
  $('connection').innerHTML = '<i></i>' + (connected ? 'Ansluten' : 'Ej ansluten');
  const app = tv?.apps?.find((item) => item.id === tv.foreground);
  $('foreground').textContent = connected
    ? app?.name || tv.foreground || 'TV:n är på'
    : 'Ingen TV-anslutning';
  $('tv-model').textContent = tv
    ? [tv.model, tv.source].filter(Boolean).join(' · ')
    : 'Kontrollera anslutningen i serverns inställningar.';
  drawControls();
  renderCatalog();
  renderPersonal();
}

function drawControls() {
  const keys = state.tv?.capabilities?.keys || [];
  document.querySelectorAll('[data-key]').forEach((button) => {
    button.disabled = !canControl() || !keys.includes(button.dataset.key);
  });
  document.querySelectorAll('[data-launch]').forEach((button) => {
    button.disabled = !canControl() || !state.tv?.capabilities?.launch;
  });
  $('touchpad').setAttribute('aria-disabled', String(!canControl()));
  $('pointer-option').hidden = !state.tv?.capabilities?.pointer;
  if (!state.tv?.capabilities?.pointer) $('pointer-enabled').checked = false;
  const input = state.tv?.input;
  $('tv-text-form').hidden = !(state.tv?.capabilities?.text && input?.id);
  $('tv-text-form').querySelector('button').disabled = !canControl();
  $('control-hint').textContent = development()
    ? 'Fysisk styrning är avstängd i utvecklingsmiljön.'
    : !controller()
      ? 'Ditt konto har visningsbehörighet.'
      : !state.tv?.connected
        ? 'Fjärrkontrollen väntar på TV:n.'
        : 'Piltangenter, Enter, Esc och Home fungerar också.';
}

async function command(action, extra = {}) {
  if (!canControl()) return;
  if (action === 'key' && !state.tv.capabilities.keys.includes(extra.key))
    return toast('Knappen stöds inte av den anslutna TV:n.');
  if (
    action === 'launch' &&
    (!state.tv.capabilities.launch || !state.tv.apps.some((app) => app.id === extra.appId))
  )
    return;
  if (action === 'pointer' && !state.tv.capabilities.pointer) return;
  if (action === 'text' && !state.tv.capabilities.text) return;
  const generation = state.authGeneration;
  state.busy = true;
  drawControls();
  try {
    const result = await api('/tv/command', {
      method: 'POST',
      body: { action, ...extra, expectedRevision: state.tv.revision, idempotencyKey: uid() },
    });
    if (generation !== state.authGeneration) return;
    if (result.state) state.tv = result.state;
    if (result.status === 'outcome_unknown')
      toast('Utfallet är okänt. Inget kommando skickas på nytt. Kontrollera TV:n.', true);
    else if (result.status === 'rejected')
      toast('TV:n avvisade kommandot. Läget uppdateras.', true);
    else if (result.status === 'verified') {
      if (action === 'launch') {
        rememberLaunch(extra.appId);
        toast('Appstart bekräftad på TV:n.');
      }
      if (action === 'text') {
        $('tv-text').value = '';
        toast('Texten är skickad.');
      }
    } else if (action !== 'pointer')
      toast('Kommandot är skickat. TV:ns effekt är ännu inte bekräftad.');
  } catch (error) {
    if (generation === state.authGeneration)
      toast(
        error.status === 409
          ? 'TV-läget eller kontrollen ändrades. Läget uppdateras; tryck igen om du fortfarande vill.'
          : error.message,
        true
      );
  } finally {
    if (generation === state.authGeneration) {
      state.busy = false;
      await refreshTv();
    }
  }
}
document.addEventListener('click', (event) => {
  const key = event.target.closest('[data-key]');
  if (key && !key.disabled) command('key', { key: key.dataset.key });
  const launch = event.target.closest('[data-launch]');
  if (launch && !launch.disabled) command('launch', { appId: launch.dataset.launch });
});

function setControlMode(mode) {
  state.mode = mode;
  $('dpad').hidden = mode !== 'buttons';
  $('touchpad').hidden = mode !== 'touch';
  $('mode-buttons').setAttribute('aria-selected', String(mode === 'buttons'));
  $('mode-touch').setAttribute('aria-selected', String(mode === 'touch'));
}
$('mode-buttons').addEventListener('click', () => setControlMode('buttons'));
$('mode-touch').addEventListener('click', () => setControlMode('touch'));
const touchpad = $('touchpad');
touchpad.addEventListener('pointerdown', (event) => {
  if (!canControl()) return;
  event.preventDefault();
  touchpad.setPointerCapture(event.pointerId);
  state.pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  touchpad.classList.add('touching');
});
touchpad.addEventListener('pointerup', (event) => {
  const start = state.pointer;
  state.pointer = null;
  touchpad.classList.remove('touching');
  if (!start || start.id !== event.pointerId || !canControl()) return;
  const dx = event.clientX - start.x,
    dy = event.clientY - start.y;
  if ($('pointer-enabled').checked && state.tv.capabilities.pointer) {
    const rect = touchpad.getBoundingClientRect();
    command('pointer', {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
      kind: Math.hypot(dx, dy) < 24 ? 'click' : 'move',
    });
  } else
    command('key', {
      key:
        Math.max(Math.abs(dx), Math.abs(dy)) < 24
          ? 'ok'
          : Math.abs(dx) > Math.abs(dy)
            ? dx > 0
              ? 'right'
              : 'left'
            : dy > 0
              ? 'down'
              : 'up',
    });
});
touchpad.addEventListener('pointercancel', () => {
  state.pointer = null;
  touchpad.classList.remove('touching');
});
document.addEventListener('keydown', (event) => {
  if (
    state.tab !== 'tv' ||
    event.defaultPrevented ||
    event.repeat ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.target.closest('input,textarea,select') ||
    document.querySelector('dialog[open]')
  )
    return;
  // Enter retains the native activation of a focused button/link. Arrow keys,
  // Escape and Home keep controlling the TV after a mouse/touch activation.
  if (event.key === 'Enter' && event.target.closest('button,a,summary')) return;
  const key = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    Enter: 'ok',
    Escape: 'back',
    Home: 'home',
  }[event.key];
  if (key && canControl()) {
    event.preventDefault();
    command('key', { key });
  }
});
$('tv-text-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const fieldId = state.tv?.input?.id;
  if (fieldId) command('text', { text: $('tv-text').value, fieldId });
});


const communityLabels = {
  stale: 'Katalogen är gammal.',
  offline: 'Offline. Visar senast verifierade katalog om den finns.',
  error: 'Katalogen kunde inte verifieras.',
  verified: 'Verifierad',
  incompatible: 'Ej kompatibel',
  unknown: 'Okänd kompatibilitet',
  waiting_approval: 'Väntar på godkännande',
  installing: 'Installerar',
  installed: 'Installerad',
  failed: 'Misslyckad',
};
let communityMode = 'installed';
let communityGeneration = 0;

function communityNode(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function communityButton(text, action, parent) {
  const button = communityNode('button', text, 'button');
  button.type = 'button';
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      await action();
    } catch (error) {
      toast(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  parent.append(button);
  return button;
}

function communityLink(text, url, parent) {
  const link = communityNode('a', text);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  parent.append(link);
}

async function selectCommunity(mode) {
  communityMode = mode;
  const generation = ++communityGeneration;
  $('installed-catalog').hidden = mode !== 'installed';
  $('community-catalog').hidden = mode === 'installed';
  $('community-rows').textContent = '';
  document.querySelectorAll('[data-community-view]').forEach((tab) => {
    tab.setAttribute('aria-pressed', String(tab.dataset.communityView === mode));
  });
  if (mode === 'installed' || !state.session) return;
  const status = $('community-status');
  status.textContent = 'Läser katalogen …';
  const container = $('community-rows');
  try {
    const index = await api('/community', { timeout: 70000 });
    if (generation !== communityGeneration) return;
    const rows = index.apps.filter((row) => mode === 'updates' ? row.update === 'available' : !row.installed);
    const parts = [communityLabels[index.status] ?? '',
      mode === 'updates' && index.inventoryStatus !== 'verified' ? 'Installerade versioner kan inte bekräftas.' : '',
      !index.installerConfigured ? 'Installationsverktyget är inte konfigurerat.' : ''];
    status.textContent = parts.filter(Boolean).join(' ') || (rows.length ? index.release :
      mode === 'updates' ? 'Inga verifierbara uppdateringar.' : 'Inga communityappar att visa.');
    const owner = state.session?.user?.role === 'owner' && state.session.environment === 'stable';
    for (const job of index.jobs) {
      const item = communityNode('section', '', 'community-item');
      const summary = job.name + ' · ' + (communityLabels[job.status] ?? job.status);
      item.append(communityNode('strong', summary));
      if (job.status === 'failed') {
        item.append(communityNode('p', job.reason?.includes('inventory') ?
          'Kontrollera TV:ns inventering före ett nytt försök.' : 'Paketet nådde inte installation.'));
      }
      if (owner && job.status === 'waiting_approval') {
        communityButton('Godkänn ' + job.name, async () => {
          if (!canControl()) {
            toast('Fjärrkontrollen är upptagen eller TV:n är frånkopplad.', true);
            return;
          }
          await api('/community/jobs/' + encodeURIComponent(job.id) + '/approve', { method: 'POST', body: {} });
          await selectCommunity(mode);
        }, item);
      }
      container.append(item);
    }
    for (const row of rows) {
      const item = communityNode('article', '', 'community-item');
      item.append(communityNode('h3', row.name));
      item.append(communityNode('p', [communityLabels[row.compatibility], row.variant, row.version,
        row.minTizen && 'Tizen ' + row.minTizen + '+', row.installed === null && 'Installationsstatus okänd',
        row.appId, row.packageId].filter(Boolean).join(' · ')));
      item.append(communityNode('p', row.description));
      item.append(communityNode('p', [row.certificate === 'partner' ? 'Partnercertifikat' : 'Publikt certifikat',
        row.settings && ['Särskilda inställningar', ...(row.settingNames ?? [])].join(' · '), ...row.flags].filter(Boolean).join(' · ')));
      if (row.source) communityLink('Appens källkod och support', row.source, item);
      if (owner && index.status === 'fresh' && index.installerConfigured && row.compatibility === 'verified') {
        communityButton(row.installed ? 'Begär uppdatering' : 'Begär installation', async () => {
          const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
          await api('/community/jobs', { method: 'POST', body: {file: row.file, snapshot: index.snapshot, requestKey: key} });
          await selectCommunity(mode);
        }, item);
      }
      container.append(item);
    }
  } catch (error) {
    if (generation === communityGeneration) status.textContent = error.message;
  }
}
document.querySelectorAll('[data-community-view]').forEach((tab) => {
  tab.addEventListener('click', () => selectCommunity(tab.dataset.communityView));
});
$('community-refresh').addEventListener('click', () => selectCommunity(communityMode));


function renderCatalog() {
  const query = $('app-search').value.trim().toLocaleLowerCase('sv-SE');
  const apps = appsInOrder().filter((app) => app.name.toLocaleLowerCase('sv-SE').includes(query));
  const favorites = preferences().favorites;
  $('catalog-count').textContent = state.tv?.apps?.length ? state.tv.apps.length + ' appar' : '';
  $('catalog').innerHTML = apps
    .map(
      (app) =>
        '<article class="app-card"><button class="app-launch" data-launch="' +
        escape(app.id) +
        '" ' +
        (!canControl() || !state.tv?.capabilities?.launch ? 'disabled' : '') +
        ' aria-label="Öppna ' +
        escape(app.name) +
        ' på TV:n">' +
        '<span class="app-monogram" aria-hidden="true">' +
        escape(app.name.slice(0, 2).toLocaleUpperCase('sv-SE')) +
        '</span><span class="app-launch-name">' +
        escape(app.name) +
        '</span></button><button class="favorite-toggle" data-favorite="' +
        escape(app.id) +
        '" aria-label="' +
        (favorites.includes(app.id) ? 'Ta bort ' : 'Lägg till ') +
        escape(app.name) +
        ' ' +
        (favorites.includes(app.id) ? 'från' : 'som') +
        ' favorit" aria-pressed="' +
        favorites.includes(app.id) +
        '" ' +
        (!state.profile || state.saving ? 'disabled' : '') +
        '>' +
        icons.star +
        '</button></article>'
    )
    .join('');
  $('catalog-empty').hidden = apps.length > 0;
  $('catalog-empty').textContent = query
    ? 'Ingen app matchar sökningen.'
    : state.tv?.connected
      ? 'TV-adaptern har ingen tillgänglig appkatalog.'
      : 'Applistan visas när TV:n är ansluten.';
}
$('app-search').addEventListener('input', renderCatalog);

function rememberLaunch(appId) {
  state.recent = [appId, ...state.recent.filter((id) => id !== appId)].slice(0, 40);
  try {
    localStorage.setItem('corevo.r5.recent.' + state.session.user.id, JSON.stringify(state.recent));
  } catch {
    /* No dependence on local storage. */
  }
}

function applyPreferences() {
  const prefs = preferences();
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme =
    prefs.theme === 'system' ? (dark ? 'dark' : 'light') : prefs.theme;
  document.body.dataset.layout = prefs.layout;
  for (const field of ['theme', 'sort', 'layout'])
    $('preferences-form').elements[field].value = prefs[field];
  renderCatalog();
  renderPersonal();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (preferences().theme === 'system') applyPreferences();
});

function renderPersonal() {
  const prefs = preferences();
  const apps = Array.isArray(state.tv?.apps) ? state.tv.apps : [];
  $('favorite-count').textContent = prefs.favorites.length + ' valda';
  $('favorites-empty').hidden = prefs.favorites.length > 0;
  $('favorites').innerHTML = prefs.favorites
    .map((id, index) => {
      const name = apps.find((app) => app.id === id)?.name || id;
      return (
        '<div class="favorite-row"><span class="app-monogram" aria-hidden="true">' +
        escape(name.slice(0, 2).toUpperCase()) +
        '</span><strong>' +
        escape(name) +
        '</strong><div class="favorite-actions"><button data-move="-1" data-id="' +
        escape(id) +
        '" ' +
        (index === 0 || state.saving ? 'disabled' : '') +
        ' aria-label="Flytta ' +
        escape(name) +
        ' upp">↑</button><button data-move="1" data-id="' +
        escape(id) +
        '" ' +
        (index === prefs.favorites.length - 1 || state.saving ? 'disabled' : '') +
        ' aria-label="Flytta ' +
        escape(name) +
        ' ner">↓</button><button data-favorite="' +
        escape(id) +
        '" aria-label="Ta bort ' +
        escape(name) +
        ' från favoriter" ' +
        (state.saving ? 'disabled' : '') +
        '>×</button></div></div>'
      );
    })
    .join('');
  $('personal-catalog').innerHTML = apps
    .map(
      (app) =>
        '<button class="personal-chip" data-favorite="' +
        escape(app.id) +
        '" aria-pressed="' +
        prefs.favorites.includes(app.id) +
        '" ' +
        (!state.profile || state.saving ? 'disabled' : '') +
        '>' +
        icons.star +
        escape(app.name) +
        '</button>'
    )
    .join('');
  $('preferences-form').querySelector('button').disabled = !state.profile || state.saving;
}

async function savePreferences(next) {
  if (!state.profile || state.saving) return;
  const generation = state.authGeneration;
  state.saving = true;
  renderPersonal();
  renderCatalog();
  try {
    const saved = await api('/profile', {
      method: 'PUT',
      body: { baseRevision: state.profile.revision, preferences: next },
    });
    if (generation !== state.authGeneration) return;
    state.profile = saved;
    toast('Din vy är sparad.');
  } catch (error) {
    if (generation !== state.authGeneration) return;
    if (error.status === 409) {
      try {
        const saved = await api('/profile');
        if (generation !== state.authGeneration) return;
        state.profile = saved;
        toast(
          'Din vy ändrades på en annan enhet. Den sparade versionen har hämtats; gör ditt val igen.',
          true
        );
      } catch {
        if (generation === state.authGeneration)
          toast(
            'Din vy ändrades på en annan enhet. Den nya versionen kunde inte hämtas; ladda om när anslutningen fungerar.',
            true
          );
      }
    } else toast(error.message, true);
  } finally {
    if (generation === state.authGeneration) {
      state.saving = false;
      applyPreferences();
    }
  }
}
document.addEventListener('click', (event) => {
  const favorite = event.target.closest('[data-favorite]');
  if (favorite && !favorite.disabled) {
    const prefs = preferences();
    const id = favorite.dataset.favorite;
    prefs.favorites = prefs.favorites.includes(id)
      ? prefs.favorites.filter((value) => value !== id)
      : [...prefs.favorites, id];
    savePreferences(prefs);
  }
  const move = event.target.closest('[data-move]');
  if (move && !move.disabled) {
    const prefs = preferences(),
      index = prefs.favorites.indexOf(move.dataset.id),
      next = index + Number(move.dataset.move);
    if (index < 0 || next < 0 || next >= prefs.favorites.length) return;
    prefs.favorites = prefs.favorites.slice();
    [prefs.favorites[index], prefs.favorites[next]] = [
      prefs.favorites[next],
      prefs.favorites[index],
    ];
    savePreferences(prefs);
  }
});
$('preferences-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.currentTarget.elements;
  savePreferences({
    ...preferences(),
    theme: form.theme.value,
    sort: form.sort.value,
    layout: form.layout.value,
  });
});

function stopMedia() {
  if (state.hls) {
    state.hls.destroy();
    state.hls = null;
  }
  const player = $('player');
  player.pause();
  player.removeAttribute('src');
  player.load();
  player.hidden = true;
  $('stream-overlay').hidden = true;
  state.mediaUrl = '';
}

function showMediaMessage(title, description) {
  stopMedia();
  $('stream-empty').hidden = false;
  $('stream-title').textContent = title;
  $('stream-description').textContent = description;
}

function configureMedia(config) {
  state.media = config;
  if (!config.available || !config.url) {
    const reasons = {
      'not-configured':
        'Ingen bildkälla är ansluten. Du kan styra TV:n när TV-anslutningen är klar.',
      'source-stale': 'Bildkällan har slutat uppdateras. Fjärrkontrollen kan fortfarande användas.',
      'source-unavailable':
        'Bildkällan kan inte nås just nu. Kontrollera källan och uppdatera anslutningen.',
    };
    showMediaMessage(
      'Kontrollen nära. Bilden på TV:n.',
      reasons[config.reason] ||
        config.reason ||
        'Ingen bildkälla är ansluten. Fjärrkontrollen fungerar när TV:n är ansluten.'
    );
    return;
  }
  let url;
  try {
    url = new URL(config.url, location.origin);
  } catch {
    return showMediaMessage(
      'Ogiltig bildkälla',
      'Servern behöver ange en giltig, skyddad bildkälla.'
    );
  }
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/v1/media/'))
    return showMediaMessage(
      'Bildkällan kunde inte öppnas',
      'Bildströmmen måste komma från den här inloggade servern.'
    );
  if (state.mediaUrl === url.href) return;
  stopMedia();
  state.mediaUrl = url.href;
  const player = $('player');
  $('stream-empty').hidden = true;
  player.hidden = false;
  $('stream-overlay').hidden = false;
  if (player.canPlayType('application/vnd.apple.mpegurl')) player.src = url.href;
  else if (window.Hls?.isSupported()) {
    const hls = new window.Hls({
      enableWorker: true,
      lowLatencyMode: true,
      backBufferLength: 30,
      xhrSetup: (xhr) => {
        xhr.withCredentials = true;
      },
    });
    state.hls = hls;
    hls.on(window.Hls.Events.ERROR, (_event, data) => {
      if (data.fatal)
        showMediaMessage(
          'Bildströmmen avbröts',
          'Kontrollera bildkällan och välj Uppdatera TV-status för att ansluta igen.'
        );
    });
    hls.loadSource(url.href);
    hls.attachMedia(player);
  } else
    showMediaMessage(
      'Den här webbläsaren saknar videostöd',
      'Öppna Corevo TV i en webbläsare med HLS-stöd. Fjärrkontrollen fungerar fortfarande.'
    );
}
$('player').addEventListener('error', () => {
  if (state.mediaUrl && !state.hls)
    showMediaMessage(
      'Bildströmmen kunde inte spelas',
      'Kontrollera bildkällan och uppdatera anslutningen.'
    );
});
$('fullscreen').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if ($('player-shell').requestFullscreen) await $('player-shell').requestFullscreen();
    else if ($('player').webkitEnterFullscreen) $('player').webkitEnterFullscreen();
    else toast('Helskärm är inte tillgänglig på den här enheten.');
  } catch {
    toast('Helskärm kunde inte öppnas.');
  }
});

function dateText(value) {
  return Number.isFinite(Number(value))
    ? new Date(Number(value)).toLocaleDateString('sv-SE')
    : 'Okänd';
}
async function loadSettings() {
  const generation = state.authGeneration;
  const isOwner = state.session?.user?.role === 'owner';
  const paths = isOwner ? ['/tokens', '/users', '/invites'] : ['/tokens'];
  const results = await Promise.allSettled(paths.map((path) => api(path)));
  if (generation !== state.authGeneration) return;
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      const target = { '/tokens': 'tokens', '/users': 'users', '/invites': 'invites' }[
        paths[index]
      ];
      $(target).textContent = 'Kunde inte hämta listan. ' + result.reason.message;
      return;
    }
    if (paths[index] === '/users') renderUsers(result.value.users || []);
    if (paths[index] === '/tokens') renderTokens(result.value.tokens || []);
    if (paths[index] === '/invites') renderInvites(result.value.invites || []);
  });
}
function renderUsers(users) {
  $('users').innerHTML = users
    .map(
      (user) =>
        '<div class="member-row"><span class="app-monogram" aria-hidden="true">' +
        escape((user.displayName || user.username).slice(0, 2).toUpperCase()) +
        '</span><div class="member-info"><strong>' +
        escape(user.displayName || user.username) +
        (user.id === state.session.user.id ? ' · Du' : '') +
        '</strong><span>' +
        escape(roleNames[user.role] || user.role) +
        '</span></div><div class="member-actions"><button data-revoke-user="' +
        escape(user.id) +
        '" data-name="' +
        escape(user.displayName || user.username) +
        '">Logga ut</button>' +
        (user.id !== state.session.user.id
          ? '<button data-remove-user="' +
            escape(user.id) +
            '" data-name="' +
            escape(user.displayName || user.username) +
            '">Ta bort</button>'
          : '') +
        '</div></div>'
    )
    .join('');
}
function renderTokens(tokens) {
  $('tokens').innerHTML = tokens.length
    ? tokens
        .map(
          (token) =>
            '<div class="member-row"><div class="member-info"><strong>' +
            escape(token.name) +
            '</strong><span>' +
            escape(token.scopes.includes('control') ? 'Läsa och styra' : 'Läsa') +
            ' · Gäller till ' +
            escape(dateText(token.expiresAt)) +
            '</span></div><div class="member-actions"><button data-remove-token="' +
            escape(token.id) +
            '" data-name="' +
            escape(token.name) +
            '">Återkalla</button></div></div>'
        )
        .join('')
    : '<p class="muted small">Inga aktiva åtkomstnycklar.</p>';
}
function renderInvites(invites) {
  $('invites').innerHTML = invites
    .filter((invite) => !invite.usedAt && Number(invite.expiresAt) > Date.now())
    .map(
      (invite) =>
        '<div class="invite-row"><span>' +
        escape(invite.displayName || 'Inbjudan') +
        ' · ' +
        escape(roleNames[invite.role]) +
        '<br><span class="muted">Gäller till ' +
        escape(dateText(invite.expiresAt)) +
        '</span></span><button data-remove-invite="' +
        escape(invite.id) +
        '">Återkalla</button></div>'
    )
    .join('');
}
$('invite-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget,
    button = form.querySelector('button');
  if (button.disabled) return;
  button.disabled = true;
  const generation = state.authGeneration;
  try {
    const result = await api('/invites', {
      method: 'POST',
      body: { role: form.elements.role.value, displayName: form.elements.displayName.value.trim() },
    });
    if (generation !== state.authGeneration) return;
    showSecret(
      'Inbjudan är klar',
      'Mottagaren öppnar samma Corevo-adress, väljer ”Jag har en inbjudan” och anger den här koden.',
      result.token
    );
    form.reset();
    await loadSettings();
  } catch (error) {
    if (generation === state.authGeneration) toast(error.message, true);
  } finally {
    if (generation === state.authGeneration) button.disabled = false;
  }
});
$('token-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget,
    button = form.querySelector('button');
  if (button.disabled) return;
  button.disabled = true;
  const generation = state.authGeneration;
  try {
    const scopes = form.elements.scopes.value === 'control' ? ['read', 'control'] : ['read'];
    const result = await api('/tokens', {
      method: 'POST',
      body: {
        name: form.elements.name.value.trim(),
        scopes,
        expiresInDays: Number(form.elements.expiresInDays.value),
      },
    });
    if (generation !== state.authGeneration) return;
    showSecret(
      'Åtkomstnyckeln är klar',
      'Spara nyckeln i den avsedda appen eller MCP-klienten. Den ger bara dina valda behörigheter.',
      result.token
    );
    form.reset();
    await loadSettings();
  } catch (error) {
    if (generation === state.authGeneration) toast(error.message, true);
  } finally {
    if (generation === state.authGeneration) button.disabled = false;
  }
});
document.addEventListener('click', async (event) => {
  const user = event.target.closest('[data-remove-user]'),
    revoke = event.target.closest('[data-revoke-user]'),
    token = event.target.closest('[data-remove-token]'),
    invite = event.target.closest('[data-remove-invite]');
  if (!user && !revoke && !token && !invite) return;
  const button = user || revoke || token || invite;
  if (button.disabled) return;
  const generation = state.authGeneration;
  const name = button.dataset.name || 'inbjudan';
  const title = user
    ? 'Ta bort ' + name + '?'
    : revoke
      ? 'Logga ut ' + name + '?'
      : token
        ? 'Återkalla ' + name + '?'
        : 'Återkalla inbjudan?';
  const message = user
    ? 'Kontot och dess åtkomst tas bort.'
    : revoke
      ? 'Personens aktiva inloggningar och åtkomstnycklar återkallas.'
      : 'Åtkomsten slutar fungera direkt.';
  if (!(await confirmAction(title, message))) return;
  if (generation !== state.authGeneration) return;
  button.disabled = true;
  try {
    const path = user
      ? '/users/' + encodeURIComponent(user.dataset.removeUser)
      : revoke
        ? '/users/' + encodeURIComponent(revoke.dataset.revokeUser) + '/revoke'
        : token
          ? '/tokens/' + encodeURIComponent(token.dataset.removeToken)
          : '/invites/' + encodeURIComponent(invite.dataset.removeInvite);
    await api(path, { method: revoke ? 'POST' : 'DELETE', ...(revoke ? { body: {} } : {}) });
    if (generation !== state.authGeneration) return;
    if (revoke?.dataset.revokeUser === state.session?.user?.id)
      return signedOut('Dina sessioner och nycklar är återkallade.');
    toast('Åtkomsten är uppdaterad.');
    await loadSettings();
  } catch (error) {
    if (generation === state.authGeneration) toast(error.message, true);
  } finally {
    if (generation === state.authGeneration) button.disabled = false;
  }
});

document.addEventListener('visibilitychange', () => {
  clearTimeout(state.poll);
  if (!document.hidden && state.session) refreshTv();
});

async function boot() {
  try {
    const session = await api('/session');
    if (session.authenticated) return startSession(session);
    signedOut();
    $('auth-environment').hidden = session.environment !== 'development';
    $('auth-environment').textContent = 'Utveckling · ingen fysisk TV-styrning';
    setAuthMode(session.setupRequired ? 'setup' : 'login');
    const fragment = new URLSearchParams(location.hash.slice(1));
    if (fragment.has('invite') && !session.setupRequired) {
      setAuthMode('redeem');
      $('auth-form').elements.token.value = fragment.get('invite');
      history.replaceState(null, '', location.pathname + location.search);
    }
  } catch (error) {
    signedOut(error.message);
  }
}
boot();
