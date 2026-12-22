(() => {
  const $ = id => document.getElementById(id);
  const state = { token: '', tenant: 'default' };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function api(path, options = {}) {
    const headers = { authorization: `Bearer ${state.token}`, 'x-tenant-id': state.tenant, ...(options.headers || {}) };
    const response = await fetch(path, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
  }
  async function refresh() {
    try {
      const [providers, models, evaluations, agreement] = await Promise.all([api('/api/admin/providers'), api('/api/admin/models'), api('/api/admin/evaluations'), api('/api/admin/feedback/agreement')]);
      $('providers').textContent = JSON.stringify(providers.providers, null, 2);
      $('models').textContent = JSON.stringify(models.models, null, 2);
      $('agreement').textContent = agreement.total ? `一致率 ${(agreement.rate * 100).toFixed(1)}%（${agreement.agreed}/${agreement.total}）` : '暂无反馈';
      $('evaluations').innerHTML = evaluations.evaluations.length ? evaluations.evaluations.map(run => `<tr><td>${esc(run.id)}</td><td>${esc(run.model || run.modelSnapshotId)}</td><td>${esc(run.status)}</td><td><button data-action="pause" data-id="${esc(run.id)}">暂停</button> <button data-action="resume" data-id="${esc(run.id)}">继续</button> <button data-action="cancel" data-id="${esc(run.id)}">取消</button></td></tr>`).join('') : '<tr><td colspan="4">暂无数据</td></tr>';
      $('status').textContent = '已连接';
    } catch (error) { $('status').textContent = error.message; }
  }
  $('connect').onclick = () => { state.token = $('token').value.trim(); state.tenant = $('tenant').value.trim() || 'default'; refresh(); };
  $('refresh').onclick = refresh;
  $('export').onclick = async () => { try { const data = await api('/api/admin/feedback/export'); const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `feedback-${state.tenant}.json`; link.click(); URL.revokeObjectURL(link.href); } catch (error) { $('status').textContent = error.message; } };
  $('evaluations').onclick = async event => { const button = event.target.closest('button[data-action]'); if (!button) return; try { await api(`/api/admin/evaluations/${encodeURIComponent(button.dataset.id)}/${button.dataset.action}`, { method: 'POST', body: '{}' , headers: { 'content-type': 'application/json' } }); refresh(); } catch (error) { $('status').textContent = error.message; } };
})();
