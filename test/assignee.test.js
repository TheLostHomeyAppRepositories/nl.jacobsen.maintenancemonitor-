'use strict';

// The person responsible: kept on a task when other fields change, cleared with null, and cleaned up.
const assert = require('assert');
const ItemManager = require('../lib/items');

const { cleanAssignee } = ItemManager;
assert.deepStrictEqual(cleanAssignee({ id: 'u1', name: 'Sander', extra: 1 }), { id: 'u1', name: 'Sander' });
assert.strictEqual(cleanAssignee({ name: 'no id' }), null);
assert.strictEqual(cleanAssignee(null), null);

const base = { name: 'Filters', type: 'date', every: 1, unit: 'months' };
const t1 = ItemManager.normalizeTask({ ...base, assignee: { id: 'u1', name: 'Sander' } }, '2026-11-29');
assert.deepStrictEqual(t1.assignee, { id: 'u1', name: 'Sander' });
const t2 = ItemManager.normalizeTask({ ...base, id: t1.id, every: 2 }, '2026-11-29', t1); // edit without the field: kept
assert.deepStrictEqual(t2.assignee, { id: 'u1', name: 'Sander' });
const t3 = ItemManager.normalizeTask({ ...base, id: t1.id, assignee: null }, '2026-11-29', t2); // cleared: as the item
assert.strictEqual(t3.assignee, null);
assert.strictEqual(ItemManager.normalizeTask(base, '2026-11-29').assignee, null);

console.log('assignee tests ok');
