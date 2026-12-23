/** Browser-only LLM Arena client. It never persists or renders the embed token. */
export const CONFORMANCE_PREVIEW_PATH = './conformance-preview.html';

const DEFAULT_BASE = (() => {
  if (typeof document === 'undefined') return '';
  const root = document.querySelector('[data-arena-root]');
  return (root?.dataset.apiBase || '').replace(/\/$/, '');
})();

export function getEmbedToken(locationLike = typeof window !== 'undefined' ? window.location : undefined) {
  if (!locationLike) return '';
  const query = new URLSearchParams(locationLike.search || '');
  if (query.get('embed_token')) return query.get('embed_token');
  if (query.get('token')) return query.get('token');
  const hash = new URLSearchParams((locationLike.hash || '').replace(/^#/, ''));
  return hash.get('embed_token') || hash.get('token') || '';
}

export function endpoint(path, base = DEFAULT_BASE) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${base || ''}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function fetchArena(path, options = {}, env = {}) {
  const fetcher = env.fetch || globalThis.fetch;
  if (!fetcher) throw new Error('Fetch is unavailable');
  const token = env.token ?? getEmbedToken();
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetcher(endpoint(path, env.base ?? DEFAULT_BASE), { ...options, headers });
  if (!response.ok) throw new Error(`Arena request failed (${response.status})`);
  return response.json();
}

function listFrom(payload, board) {
  if (Array.isArray(payload)) return payload;
  return payload?.[board] || payload?.leaderboard || payload?.rows || payload?.data || [];
}

function number(value, fallback = 0) { const n = Number(value); return Number.isFinite(n) ? n : fallback; }
function esc(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); }

export function renderLeaderboard(tbody, payload, board) {
  if (!tbody) return;
  const rows = listFrom(payload, board);
  if (!rows.length) { tbody.innerHTML = '<tr><td colspan="5" class="empty">暂无已发布评分。</td></tr>'; return; }
  tbody.innerHTML = rows.slice(0, 25).map((row, index) => {
    const name = row.model_name || row.model || row.name || '未命名模型';
    const provider = row.provider || row.organization || '';
    const rank = row.rank || index + 1;
    let cells;
    if (board === 'arena') cells = [number(row.elo ?? row.score, 1000).toFixed(0), number(row.votes ?? row.games).toLocaleString(), `${(number(row.win_rate ?? row.winRate) * 100).toFixed(1)}%`];
    else if (board === 'efficiency') cells = [number(row.efficiency ?? row.score).toFixed(2), number(row.tokens ?? row.tokens_per_answer).toLocaleString(), `${number(row.latency_p95 ?? row.p95_latency).toFixed(0)} 毫秒`];
    else cells = [number(row.score ?? row.quality_score).toFixed(1), esc(row.interval || row.ci95 || '—'), number(row.evaluations ?? row.n).toLocaleString()];
    return `<tr><td>${esc(rank)}</td><td><span class="model-name">${esc(name)}</span>${provider ? `<span class="model-provider">${esc(provider)}</span>` : ''}</td>${cells.map((cell, i) => `<td class="${i === 0 ? 'score' : ''}">${cell}</td>`).join('')}</tr>`;
  }).join('');
}

function renderScatter(node, rows) {
  if (!node) return;
  node.innerHTML = rows.slice(0, 20).map((row, i) => {
    const quality = Math.max(8, Math.min(92, number(row.score ?? row.quality_score, 50) / 10));
    const arena = Math.max(10, Math.min(90, number(row.elo, 1000) / 12));
    return `<i class="point" style="left:${quality}%;bottom:${arena}%;" title="${esc(row.model_name || row.model || `模型 ${i + 1}`)}"></i>`;
  }).join('');
}

async function loadBoard(board, root, env) {
  const endpointPath = board === 'arena' ? '/api/leaderboards/arena' : `/api/leaderboards/${board}`;
  try {
    let payload;
    try { payload = await fetchArena(endpointPath, {}, env); }
    catch (error) {
      // The V1 service may expose one aggregate endpoint while deployments roll out aliases.
      const aggregate = await fetchArena('/api/leaderboards', {}, env);
      payload = aggregate?.[board] ? { [board]: aggregate[board], updated_at: aggregate.updated_at } : aggregate;
    }
    const rows = listFrom(payload, board);
    renderLeaderboard(root.querySelector('[data-leaderboard]'), payload, board);
    if (board === 'quality') renderScatter(root.querySelector('[data-scatter]'), rows);
    root.querySelector('[data-updated]').textContent = payload.updated_at ? `更新于 ${new Date(payload.updated_at).toLocaleString('zh-CN')}` : '实时';
    return payload;
  } catch (error) {
    root.querySelector('[data-leaderboard]').innerHTML = `<tr><td colspan="5" class="empty">榜单暂不可用，请稍后重试。</td></tr>`;
    root.querySelector('[data-updated]').textContent = '不可用';
    return null;
  }
}

async function loadBattle(root, env) {
  const a = root.querySelector('[data-answer="a"]'); const b = root.querySelector('[data-answer="b"]');
  try {
    const battle = await fetchArena('/api/arena/matchup', {}, env);
    a.textContent = battle.answer_a || battle.a?.text || '暂无回答。';
    b.textContent = battle.answer_b || battle.b?.text || '暂无回答。';
    const matchupId = battle.matchup_id || battle.id || '';
    root.dataset.matchupId = matchupId;
    const voteCard = root.querySelector('[data-vote-card]');
    if (voteCard?.dataset) voteCard.dataset.matchupId = matchupId;
    else voteCard?.setAttribute?.('data-matchup-id', matchupId);
  } catch { a.textContent = '暂无匹配题目。'; b.textContent = '暂无匹配题目。'; }
}

export function mountArena(root = document.querySelector('[data-arena-root]'), env = {}) {
  if (!root) return { destroy() {} };
  const tabs = [...root.querySelectorAll('[data-board]')];
  const panels = [...root.querySelectorAll('[data-panel]')];
  const select = board => {
    tabs.forEach(tab => { const active = tab.dataset.board === board; tab.classList.toggle('is-active', active); tab.setAttribute('aria-selected', String(active)); });
    panels.forEach(panel => { panel.hidden = panel.dataset.panel !== board; });
    const panel = root.querySelector(`[data-panel="${board}"]`); if (panel && !panel.dataset.loaded) { panel.dataset.loaded = '1'; loadBoard(board, panel, env); if (board === 'arena') loadBattle(panel, env); }
  };
  const listeners = tabs.map(tab => { const fn = () => select(tab.dataset.board); tab.addEventListener('click', fn); return [tab, fn]; });
  const voteButtons = [...root.querySelectorAll('[data-vote]')];
  const voteFns = voteButtons.map(button => { const fn = async () => { const card = button.closest('[data-vote-card]'); const status = card.querySelector('[data-vote-status]'); const id = card.dataset.matchupId || card.closest('[data-panel]')?.dataset.matchupId; voteButtons.forEach(item => { item.disabled = true; }); try { await fetchArena('/api/votes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ matchup_id: id, winner: String(button.dataset.vote || '').toUpperCase() }) }, env); status.textContent = '投票已记录，谢谢！'; await loadBattle(card, env); } catch { status.textContent = '投票失败，请重试。'; } finally { voteButtons.forEach(item => { item.disabled = false; }); } }; button.addEventListener('click', fn); return [button, fn]; });
  select('quality');
  return { select, destroy() { listeners.forEach(([node, fn]) => node.removeEventListener('click', fn)); voteFns.forEach(([node, fn]) => node.removeEventListener('click', fn)); } };
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-arena-root]');
  if (root) { const previewLink = root.querySelector('[data-conformance-preview]'); if (previewLink) previewLink.href = CONFORMANCE_PREVIEW_PATH; const env = { base: root.dataset.apiBase || '', token: getEmbedToken() }; mountArena(root, env); fetchArena('/api/catalog', {}, env).then(data => { const models = data.models || data.catalog || data; const stat = root.querySelector('[data-stat="models"]'); if (stat && Array.isArray(models)) stat.textContent = models.length; const version = root.querySelector('[data-suite-version]'); if (version) version.textContent = data.suite_version || data.version || ''; }).catch(() => {}); }
}
