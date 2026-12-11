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
