import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const CSS = readFileSync(
    resolve(ROOT, 'src/main/frontend/styles/travel-memory/footprint-groups-list.css'),
    'utf8'
);

test('2D 未来足迹标记把面板内变量桥接到全局视觉变量', () => {
    const block = /\.fp-wish-map-marker\s*\{([^}]*)\}/.exec(CSS)?.[1] || '';
    assert.match(block, /--group-ink:\s*var\(--fp-ink\)/);
    assert.match(block, /--group-surface-solid:\s*var\(--fp-paper-raised\)/);
    assert.match(block, /--group-accent:\s*var\(--fp-accent\)/);
    assert.match(block, /--group-accent-soft:\s*var\(--fp-accent-soft\)/);
});
