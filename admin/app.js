'use strict';

const $ = (selector) => document.querySelector(selector);
const state = { token: null, userId: null, grantUser: null, seasons: [] };

function message(selector, text = '', kind = '') {
  const node = $(selector);
  node.textContent = text;
  node.className = `message${kind ? ` ${kind}` : ''}`;
}

function errorText(code) {
  return ({
    BAD_CREDENTIALS: 'The username or password is incorrect.',
    TRY_LATER: 'Too many failed attempts. Try again in a little while.',
    ADMIN_REQUIRED: 'This account has the PLAYER role. Admin access is required.',
    NOT_LOGGED_IN: 'Your session has expired. Sign in again.',
    BAD_SEARCH_QUERY: 'Enter at least two characters to search.',
    USER_HAS_NO_CLUB: 'This account has no club to receive funds.',
    LAST_ADMIN: 'This is the last Admin account and cannot be changed to PLAYER.',
    SEASON_ALREADY_EXISTS: 'A season already exists. Refresh the season panel.',
    SEASON_NOT_DRAFT: 'Season 1 is no longer a draft. Refresh the season panel.',
    IDEMPOTENCY_KEY_USED: 'This request was already submitted. Refresh the grant history.',
    PLAYER_NOT_FOUND: 'Player not found.',
  })[code] || (code ? `Request failed: ${code}` : 'The request could not be completed.');
}

async function request(path, { method = 'GET', body, key } = {}) {
  const headers = {};
  if (state.token) headers.authorization = `Bearer ${state.token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (key) headers['x-idempotency-key'] = key;
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method, headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot reach the FOMO API. Check that the game server is running.');
  }
  let data;
  try { data = await response.json(); } catch { throw new Error('The API returned an invalid response.'); }
  if (!response.ok) {
    const error = new Error(errorText(data.error));
    error.code = data.error;
    error.status = response.status;
    throw error;
  }
  return data;
}

function report(selector, error) {
  message(selector, error.message || errorText(error.code), 'error');
  if (error.status === 401) signOut();
}

function signOut(showLogin = true) {
  state.token = null;
  state.userId = null;
  state.grantUser = null;
  $('#dashboard').hidden = true;
  $('#login-panel').hidden = !showLogin;
  $('#admin-identity').textContent = '';
  if (showLogin) $('#login-form').reset();
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function accountItem(user, purpose) {
  const club = user.club_name || 'No club';
  const action = purpose === 'grant'
    ? `<button class="button secondary" type="button" data-select-user="${escapeHtml(user.id)}">Select</button>`
    : `<button class="button secondary" type="button" data-role-user="${escapeHtml(user.id)}" data-role="${escapeHtml(user.role)}">Make ${user.role === 'ADMIN' ? 'PLAYER' : 'ADMIN'}</button>`;
  return `<div class="result-item">
    <div class="result-main"><span class="result-title">${escapeHtml(user.username)} <span class="role-badge">${escapeHtml(user.role)}</span></span>
      <span class="result-subtitle">${escapeHtml(club)} · ${escapeHtml(user.id)}</span></div>${action}
  </div>`;
}

async function searchAccounts(query, target) {
  const result = await request(`/admin/users?q=${encodeURIComponent(query)}`);
  target.innerHTML = result.users.length
    ? result.users.map((user) => accountItem(user, target.id === 'grant-search-results' ? 'grant' : 'role')).join('')
    : '<p class="muted">No matching accounts.</p>';
}

async function loadGrantHistory(userId) {
  $('#grant-history').textContent = 'Loading grants…';
  const { grants } = await request(`/admin/users/${encodeURIComponent(userId)}/grants`);
  $('#grant-history-count').textContent = grants.length ? `${grants.length} shown` : '';
  if (!grants.length) {
    $('#grant-history').textContent = 'No grants recorded for this account.';
    return;
  }
  $('#grant-history').innerHTML = grants.slice(0, 10).map((grant) => {
    const amount = grant.amount === null ? '' : ` · ${Number(grant.amount).toLocaleString()} `;
    const date = grant.created_at_utc ? new Date(grant.created_at_utc).toLocaleString() : '';
    return `<div class="history-item"><strong>${escapeHtml(grant.grant_type)}${amount}</strong><time>${escapeHtml(date)}</time>
      <span class="history-reason">${escapeHtml(grant.reason)}</span></div>`;
  }).join('');
}

async function loadSeasons() {
  const { seasons } = await request('/admin/seasons');
  state.seasons = seasons;
  const season = seasons[0];
  const indicator = $('#season-indicator');
  const summary = $('#season-summary');
  $('#season-draft').hidden = Boolean(season);
  $('#start-season-button').hidden = !season || season.status !== 'DRAFT' || season.number !== 1;
  if (!season) {
    indicator.textContent = 'NOT CREATED';
    indicator.className = 'pill inactive';
    summary.textContent = 'No season exists yet. Create a Season 1 draft, then start it when you are ready.';
    $('#season-draft').hidden = false;
    return;
  }
  indicator.textContent = season.status;
  indicator.className = `pill${season.status === 'DRAFT' ? '' : ' inactive'}`;
  summary.textContent = `Season ${season.number} · ${season.year} · ${season.status}${season.started_at_utc ? ` · Started ${new Date(season.started_at_utc).toLocaleString()}` : ''}`;
}

function installEvents() {
  $('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    message('#login-message', 'Checking account…');
    const form = new FormData(event.currentTarget);
    try {
      const auth = await request('/auth/login', {
        method: 'POST',
        body: { username: form.get('username'), password: form.get('password') },
      });
      state.token = auth.token;
      state.userId = auth.userId;
      try {
        await request('/admin/access');
      } catch (error) {
        try { await request('/auth/logout', { method: 'POST' }); }
        catch (logoutError) { error.message = `${error.message} Logout also failed: ${logoutError.message}`; }
        finally { state.token = null; state.userId = null; }
        throw error;
      }
      $('#admin-identity').textContent = form.get('username');
      $('#login-panel').hidden = true;
      $('#dashboard').hidden = false;
      message('#login-message');
      try { await loadSeasons(); } catch (error) { report('#season-message', error); }
    } catch (error) {
      report('#login-message', error);
    }
  });

  $('#logout-button').addEventListener('click', async () => {
    try { await request('/auth/logout', { method: 'POST' }); }
    catch (error) { message('#login-message', `Signed out locally. ${error.message}`, 'error'); }
    signOut();
  });

  $('#create-draft-button').addEventListener('click', async () => {
    message('#season-message', 'Creating Season 1 draft…');
    try {
      await request('/admin/seasons', { method: 'POST', body: { year: Number($('#season-year').value) } });
      message('#season-message', 'Season 1 draft created.', 'success');
      await loadSeasons();
    } catch (error) { report('#season-message', error); }
  });

  $('#start-season-button').addEventListener('click', async () => {
    const season = state.seasons.find((item) => item.status === 'DRAFT' && item.number === 1);
    if (!season || !window.confirm(`Start Season 1 (${season.year}) now? This will activate the season and generate its league and cup schedule.`)) return;
    message('#season-message', 'Starting Season 1…');
    try {
      await request(`/admin/seasons/${season.id}/start`, { method: 'POST', body: {} });
      message('#season-message', 'Season 1 is now active.', 'success');
      await loadSeasons();
    } catch (error) { report('#season-message', error); }
  });

  $('#grant-search-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const target = $('#grant-search-results');
    target.textContent = 'Searching…';
    try { await searchAccounts($('#grant-search').value.trim(), target); }
    catch (error) { target.textContent = error.message; }
  });

  $('#grant-search-results').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-select-user]');
    if (!button) return;
    const user = { id: button.dataset.selectUser, name: button.closest('.result-item').querySelector('.result-title').childNodes[0].textContent.trim() };
    state.grantUser = user;
    $('#grant-target').textContent = user.name;
    $('#grant-form').hidden = false;
    message('#grant-message');
    try { await loadGrantHistory(user.id); }
    catch (error) { $('#grant-history').textContent = error.message; }
  });

  $('#grant-type').addEventListener('change', () => {
    const custom = $('#grant-type').value === 'CUSTOM';
    $('#grant-amount-label').hidden = custom;
    $('#grant-amount').required = !custom;
    $('#custom-type-label').hidden = !custom;
    $('#payload-label').hidden = !custom;
  });

  $('#grant-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!state.grantUser) return;
    const custom = $('#grant-type').value === 'CUSTOM';
    const reason = $('#grant-reason').value.trim();
    const type = custom ? $('#custom-type').value.trim() : $('#grant-type').value;
    let payload = {};
    if (custom) {
      try { payload = JSON.parse($('#grant-payload').value); }
      catch { message('#grant-message', 'Bonus payload must be valid JSON.', 'error'); return; }
      if (!payload || Array.isArray(payload) || typeof payload !== 'object') {
        message('#grant-message', 'Bonus payload must be a JSON object.', 'error');
        return;
      }
    }
    const body = { type, reason, ...(custom ? { payload } : { amount: Number($('#grant-amount').value) }) };
    const key = crypto.randomUUID();
    message('#grant-message', 'Issuing grant…');
    try {
      await request(`/admin/users/${encodeURIComponent(state.grantUser.id)}/${type === 'CR' ? 'funds' : 'grants'}`, {
        method: 'POST', body: type === 'CR' ? { amount: body.amount, reason } : body, key,
      });
      message('#grant-message', 'Grant issued and recorded.', 'success');
      $('#grant-form').reset();
      $('#grant-type').dispatchEvent(new Event('change'));
      await loadGrantHistory(state.grantUser.id);
    } catch (error) { report('#grant-message', error); }
  });

  $('#role-search-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const target = $('#role-search-results');
    target.textContent = 'Searching…';
    try { await searchAccounts($('#role-search').value.trim(), target); }
    catch (error) { target.textContent = error.message; }
  });

  $('#role-search-results').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-role-user]');
    if (!button) return;
    const role = button.dataset.role === 'ADMIN' ? 'PLAYER' : 'ADMIN';
    const username = button.closest('.result-item').querySelector('.result-title').childNodes[0].textContent.trim();
    if (!window.confirm(`Change ${username} to ${role}?`)) return;
    message('#role-message', 'Updating account role…');
    try {
      await request(`/admin/users/${encodeURIComponent(button.dataset.roleUser)}/role`, { method: 'PATCH', body: { role } });
      message('#role-message', `${username} is now ${role}.`, 'success');
      await searchAccounts($('#role-search').value.trim(), $('#role-search-results'));
      if (button.dataset.roleUser === state.userId && role === 'PLAYER') signOut();
    } catch (error) { report('#role-message', error); }
  });

  $('#player-search-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    $('#player-details').hidden = true;
    const target = $('#player-search-results');
    target.textContent = 'Searching…';
    try {
      const result = await request(`/admin/players?q=${encodeURIComponent($('#player-search').value.trim())}`);
      target.innerHTML = result.players.length ? result.players.map((player) => `
        <div class="result-item"><div class="result-main">
          <span class="result-title">${escapeHtml(player.name)} · OVR ${escapeHtml(player.ovr)}</span>
          <span class="result-subtitle">${escapeHtml(player.position)} · ${escapeHtml(player.club_name || 'Unassigned')} · ${escapeHtml(player.username || 'Bot')}</span>
        </div><button class="button secondary" type="button" data-inspect-player="${escapeHtml(player.id)}">Inspect</button></div>`).join('')
        : '<p class="muted">No matching players.</p>';
    } catch (error) { target.textContent = error.message; }
  });

  $('#player-search-results').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-inspect-player]');
    if (!button) return;
    message('#player-message', 'Loading true ratings and abilities…');
    try {
      const player = await request(`/admin/players/${encodeURIComponent(button.dataset.inspectPlayer)}/hidden-abilities`);
      const ratings = Object.entries(player.attributes || {}).map(([name, value]) =>
        `<div class="rating"><span>${escapeHtml(name)}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      const abilities = Object.entries(player.abilities || {}).map(([name, value]) =>
        `<div class="ability"><span>${escapeHtml(name.replaceAll('_', ' '))}</span><strong>${escapeHtml(value)}</strong></div>`).join('');
      $('#player-details').innerHTML = `<div class="player-heading"><div><strong>${escapeHtml(player.name)}</strong>
        <div class="result-subtitle">${escapeHtml(player.position)} · OVR ${escapeHtml(player.ovr)} · ${escapeHtml(player.clubName || 'Unassigned')}</div></div>
        <span class="role-badge">READ ONLY</span></div>
        <p class="section-label">TRUE RATINGS</p><div class="rating-grid">${ratings || '<span class="muted">No ratings.</span>'}</div>
        <p class="section-label">HIDDEN ABILITIES</p><div class="ability-grid">${abilities}</div>`;
      $('#player-details').hidden = false;
      message('#player-message', 'Inspected read-only. No scouting state was changed.', 'success');
    } catch (error) { report('#player-message', error); }
  });
}

$('#season-year').value = String(new Date().getUTCFullYear());
installEvents();
