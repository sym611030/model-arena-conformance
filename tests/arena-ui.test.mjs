import test from 'node:test';
import assert from 'node:assert/strict';
import { getEmbedToken, renderLeaderboard, fetchArena, mountArena } from '../public/arena.js';

test('embed tokens are read from query or hash without exposing them in markup', () => {
  assert.equal(getEmbedToken({ search: '?embed_token=abc', hash: '' }), 'abc');
  assert.equal(getEmbedToken({ search: '', hash: '#token=xyz' }), 'xyz');
  assert.equal(getEmbedToken({ search: '?token=a', hash: '#embed_token=b' }), 'a');
});

test('leaderboard renderer escapes model names and renders quality rows', () => {
  const node = { innerHTML: '' };
  renderLeaderboard(node, { quality: [{ model_name: '<script>x</script>', score: 91.2, interval: '±1.4', evaluations: 42 }] }, 'quality');
  assert.match(node.innerHTML, /&lt;script&gt;x/);
  assert.doesNotMatch(node.innerHTML, /<script>/);
  assert.match(node.innerHTML, /91\.2/);
});

test('fetchArena sends token as bearer and never puts it in URL', async () => {
  let request;
  const payload = { ok: true };
  const fetcher = async (url, options) => { request = { url, options }; return { ok: true, json: async () => payload }; };
  const result = await fetchArena('/api/catalog', {}, { base: 'https://arena.test', token: 'sensitive-token', fetch: fetcher });
  assert.deepEqual(result, payload);
  assert.equal(request.url, 'https://arena.test/api/catalog');
  assert.equal(request.options.headers.get('Authorization'), 'Bearer sensitive-token');
  assert.doesNotMatch(request.url, /sensitive-token/);
});

test('vote handler carries the panel matchup id into the vote request', async () => {
  let click;
  let posted;
  const status = { textContent: '' };
  const answerA = { textContent: '' };
  const answerB = { textContent: '' };
  const panel = { dataset: { matchupId: 'match-123' } };
  const card = {
    dataset: {},
    closest(selector) { return selector === '[data-vote-card]' ? card : selector === '[data-panel]' ? panel : null; },
    querySelector(selector) { return selector === '[data-vote-status]' ? status : selector === '[data-answer="a"]' ? answerA : answerB; }
  };
  const button = {
    dataset: { vote: 'a' },
    closest() { return card; },
    addEventListener(type, handler) { if (type === 'click') click = handler; },
    removeEventListener() {}
  };
  const root = {
    dataset: {},
    querySelectorAll(selector) { return selector === '[data-vote]' ? [button] : []; },
    querySelector() { return null; }
  };
  const env = {
    base: 'https://arena.test',
    fetch: async (url, options = {}) => {
      if (options.method === 'POST') posted = JSON.parse(options.body);
      return { ok: true, json: async () => ({ matchup_id: 'match-next', answer_a: 'A', answer_b: 'B' }) };
    }
  };
  mountArena(root, env);
  await click();
  assert.equal(posted.matchup_id, 'match-123');
  assert.equal(posted.winner, 'A');
});
