import { createPreferenceSample, reviewPreferenceSample } from './feedback.mjs';

const clone = value => value === undefined ? undefined : structuredClone(value);

export class FeedbackStore {
  constructor(store, options = {}) {
    if (!store) throw new TypeError('store is required');
    this.store = store;
    this.tenantId = options.tenantId;
  }
  async init() { if (this.store.init) await this.store.init(); this.store.state.feedbackSamples ||= []; return this; }
  _tenant(tenantId) { if (this.tenantId && tenantId && tenantId !== this.tenantId) { const error = new Error('tenant isolation violation'); error.code = 'tenant_isolation'; error.status = 403; throw error; } const actual = tenantId || this.tenantId; if (!actual) throw new Error('tenantId is required'); return actual; }
  _check(sample, tenantId = this.tenantId) { const actual = this._tenant(tenantId); if (sample.tenantId !== actual) { const error = new Error('tenant isolation violation'); error.code = 'tenant_isolation'; error.status = 403; throw error; } }
  async saveFeedback(input) { await this.init(); const sample = createPreferenceSample(input); this._check(sample); const list = this.store.state.feedbackSamples; const index = list.findIndex(item => item.id === sample.id && item.tenantId === sample.tenantId); if (index >= 0) list[index] = clone(sample); else list.push(clone(sample)); await this.store.save(); return clone(sample); }
  async createPreferenceSample(input) { return this.saveFeedback(input); }
  async createFeedback(input) { return this.saveFeedback(input); }
  getFeedback(id, tenantId = this.tenantId) { const actual = this._tenant(tenantId); const row = (this.store.state.feedbackSamples || []).find(item => item.id === id && item.tenantId === actual); return clone(row); }
  listFeedback(filter = {}, tenantId = this.tenantId) { const actual = this._tenant(tenantId); return clone((this.store.state.feedbackSamples || []).filter(item => item.tenantId === actual && Object.entries(filter).every(([key, value]) => item[key] === value))); }
  listPreferenceSamples(filter = {}, tenantId = this.tenantId) { return this.listFeedback(filter, tenantId); }
  async reviewFeedback(id, input, tenantId = this.tenantId) { const old = this.getFeedback(id, tenantId); if (!old) throw new Error('feedback not found'); const value = reviewPreferenceSample(old, input); return this.saveFeedback(value); }
  async reviewPreferenceSample(id, input, tenantId = this.tenantId) { return this.reviewFeedback(id, input, tenantId); }
}

export function createFeedbackStore(store, options) { return new FeedbackStore(store, options); }
export default FeedbackStore;
