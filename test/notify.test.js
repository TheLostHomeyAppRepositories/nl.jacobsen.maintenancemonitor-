'use strict';

// Notifications: a status that comes back on the same day without being done is announced once (11-12).
const assert = require('assert');
const ItemManager = require('../lib/items');
const { defaultTrack } = require('../lib/usage');

const store = {
  notify_time: '00:00',
  items: [{
    id: 'plant',
    name: 'Peperomia',
    tasks: [{
      id: 'water',
      name: 'Water geven',
      type: 'usage',
      threshold: 21,
      leadPercent: 0,
      source: { capability: 'measure_moisture', metric: 'level', direction: 'down', units: '%' },
      combine: false,
      track: defaultTrack(),
      lastDone: '2026-12-08',
      notified: 'ok',
      history: [],
    }],
  }],
};
const announced = [];
const app = {
  homey: {
    settings: { get: key => store[key], set: (key, value) => { store[key] = value; } },
    clock: { getTimezone: () => 'Europe/Amsterdam' },
    __: key => key,
  },
  updateOverview: async () => {},
  announce: async event => { announced.push(event.state.status); },
  announceAutoDone: async () => {},
  triggerDone: async () => {},
  syncTracking: async () => {},
  log() {},
  error() {},
};

// "Tick off on a rise" defaults to soil moisture only, and switching it keeps the tracking.
assert.strictEqual(ItemManager.normalizeSource({ capability: 'measure_moisture', metric: 'level' }).doneOnRise, true);
assert.strictEqual(ItemManager.normalizeSource({ capability: 'measure_salt_days_left', metric: 'level' }).doneOnRise, false);
{
  // As stored before 1.3.4: a normalised source without the new field.
  const { doneOnRise, ...stored } = ItemManager.normalizeSource(store.items[0].tasks[0].source);
  const prev = { ...store.items[0].tasks[0], source: stored, track: { ...defaultTrack(), last: 23, ref: 27 } };
  const task = ItemManager.normalizeTask({ ...prev, source: { ...prev.source, doneOnRise: false } }, '2026-12-11', prev);
  assert.strictEqual(task.source.doneOnRise, false);
  assert.strictEqual(task.track.ref, 27);
}

(async () => {
  const items = new ItemManager(app);
  const set = value => items.applyUsage('plant', 'measure_moisture', value);
  await set(24);
  await set(21);
  assert.deepStrictEqual(announced, ['due']);
  await set(23); // watered a little: ok again
  await set(21); // the same day due again without being done: no second message
  assert.deepStrictEqual(announced, ['due']);
  await items.markDone('plant', 'water');
  await set(22);
  await set(21); // after "done" it is a new time: announced again
  assert.deepStrictEqual(announced, ['due', 'due']);
  console.log('notify tests ok');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
