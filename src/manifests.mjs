import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') throw new TypeError('manifest must be an object');
  if (!manifest.id || typeof manifest.id !== 'string') throw new TypeError('manifest.id is required');
  if (!manifest.version || typeof manifest.version !== 'string') throw new TypeError('manifest.version is required');
  if (!Array.isArray(manifest.tasks) || manifest.tasks.length === 0) throw new TypeError('manifest.tasks must be a non-empty array');
  const ids = new Set();
  const tasks = manifest.tasks.map((task, index) => {
    if (!task || typeof task !== 'object') throw new TypeError(`task ${index} must be an object`);
    const id = task.id || `task-${index + 1}`;
    if (ids.has(id)) throw new TypeError(`duplicate task id: ${id}`);
    ids.add(id);
    if (typeof task.prompt !== 'string' && !Array.isArray(task.messages)) throw new TypeError(`task ${id} requires prompt or messages`);
    return { ...task, id, messages: task.messages || [{ role: 'user', content: task.prompt }] };
  });
  return { ...manifest, tasks, hash: manifest.hash || manifestHash({ ...manifest, tasks }) };
}

export function manifestHash(manifest) {
  return crypto.createHash('sha256').update(JSON.stringify(stable(manifest))).digest('hex');
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]));
  return value;
}

export async function loadBenchmarkManifest(source, { baseDir = process.cwd() } = {}) {
  if (source && typeof source === 'object') return validateManifest(source);
  if (typeof source !== 'string') throw new TypeError('manifest source must be an object or path');
  const file = path.isAbsolute(source) ? source : path.join(baseDir, source);
  const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
  return validateManifest(parsed);
}

export async function loadManifests(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const manifests = [];
  for (const entry of entries.filter(e => e.isFile() && e.name.endsWith('.json')).sort((a,b) => a.name.localeCompare(b.name))) {
    manifests.push(await loadBenchmarkManifest(path.join(dir, entry.name)));
  }
  return manifests;
}
