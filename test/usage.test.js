'use strict';

// Plain node tests for usage tracking: `npm test`
const assert = require('assert');
const { applyValue, tick, resetUsage } = require('../lib/usage');

const M = 60000;
const H = 60 * M;

// Hours from a power threshold, with 3 minutes off-delay
const hours = { source: { capability: 'measure_power', metric: 'hours', condition: { op: 'gt', value: 10 }, offDelayMin: 3 }, usage: 0 };
applyValue(hours, 2, 0);
assert.strictEqual(hours.track.running, false);
assert.strictEqual(applyValue(hours, 150, 0), 'event');
tick(hours, 1 * H);
assert.ok(Math.abs(hours.usage - 1) < 1e-9, 'one hour while running');
applyValue(hours, 3, 1.5 * H); // below threshold: pending stop
applyValue(hours, 140, 1.5 * H + 1 * M); // back on within off-delay: same run
applyValue(hours, 0, 2 * H);
assert.strictEqual(tick(hours, 2 * H + 2 * M), null); // not yet 3 minutes
assert.strictEqual(tick(hours, 2 * H + 3 * M), 'event');
assert.ok(Math.abs(hours.usage - 2) < 1e-9, `two hours, got ${hours.usage}`);
assert.strictEqual(hours.track.running, false);

// Cycles from onoff, minimum run 1 minute
const cycles = { source: { capability: 'onoff', metric: 'cycles', condition: { op: 'true' }, offDelayMin: 0, minRunMin: 1 }, usage: 0 };
applyValue(cycles, true, 0); applyValue(cycles, false, 30 * 1000); // too short
applyValue(cycles, true, 1 * H); applyValue(cycles, false, 2 * H);
applyValue(cycles, true, 3 * H); applyValue(cycles, false, 4 * H);
assert.strictEqual(cycles.usage, 2);

// Cycles from an enum status
const washer = { source: { capability: 'display_status', metric: 'cycles', condition: { op: 'equals', value: 'In use' }, offDelayMin: 2, minRunMin: 5 }, usage: 0 };
applyValue(washer, 'Waiting to start', 0); applyValue(washer, 'In use', 1 * M); applyValue(washer, 'Rinse hold', 30 * M);
tick(washer, 33 * M);
assert.strictEqual(washer.usage, 1);

// Counter from a cumulative capability, including a reset of the device counter
const counter = { source: { capability: 'meter_power', metric: 'counter' }, usage: 0 };
applyValue(counter, 100, 0); applyValue(counter, 102.5, 1); applyValue(counter, 0.5, 2); applyValue(counter, 1.5, 3);
assert.ok(Math.abs(counter.usage - 4) < 1e-9, `counter 4, got ${counter.usage}`);

// Done while running: start counting again from now
applyValue(hours, 200, 10 * H);
resetUsage(hours, 10.5 * H);
tick(hours, 11 * H);
assert.ok(Math.abs(hours.usage - 0.5) < 1e-9);

// Level (device reports what is left): progress from the fullest value down to the threshold, reset = replaced.
const { levelProgress, applyAutoDone, defaultTrack } = require('../lib/usage');
const { evaluateTask } = require('../lib/schedule');
const lvl = { type: 'usage', threshold: 10, leadPercent: 10, source: { capability: 'filter_left', metric: 'level', direction: 'down' }, track: defaultTrack(), usage: 0 };
assert.strictEqual(applyValue(lvl, 100, 0), 'event');
assert.strictEqual(applyValue(lvl, 55, 0), 'event');
assert.ok(Math.abs(levelProgress(lvl) - 0.5) < 1e-9);
assert.strictEqual(applyValue(lvl, 55, 0), null);
assert.strictEqual(evaluateTask(lvl, '2026-10-28').status, 'ok');
applyValue(lvl, 18, 0);
assert.strictEqual(evaluateTask(lvl, '2026-10-28').status, 'soon');
applyValue(lvl, 9, 0);
assert.strictEqual(evaluateTask(lvl, '2026-10-28').status, 'due');
assert.strictEqual(applyValue(lvl, 100, 0), 'reset');
assert.strictEqual(levelProgress(lvl), 0);
// Small upward noise (e.g. salt estimate 13 -> 15 days) is not a refill.
const salt = { type: 'usage', threshold: 7, source: { capability: 'salt_days_left', metric: 'level', direction: 'down' }, track: defaultTrack() };
applyValue(salt, 13, 0);
assert.strictEqual(applyValue(salt, 15, 0), 'event');
assert.strictEqual(applyValue(salt, 3, 0), 'event');
assert.strictEqual(applyValue(salt, 60, 0), 'reset');
// Fill level going up (e.g. waste drawer), emptied = reset.
const drawer = { type: 'usage', threshold: 80, source: { capability: 'drawer_level', metric: 'level', direction: 'up' }, track: defaultTrack() };
applyValue(drawer, 0, 0);
applyValue(drawer, 40, 0);
assert.ok(Math.abs(levelProgress(drawer) - 0.5) < 1e-9);
assert.strictEqual(applyValue(drawer, 2, 0), 'reset');
// No reading yet: no progress.
assert.strictEqual(levelProgress({ threshold: 10, source: { metric: 'level' }, track: defaultTrack() }), 0);

// Automatic "done": only on the change to true, not on the first reading.
const test = { autoDone: { capability: 'alarm_smoke', op: 'true' }, autoLast: null };
assert.strictEqual(applyAutoDone(test, true), false);
assert.strictEqual(applyAutoDone(test, false), false);
assert.strictEqual(applyAutoDone(test, true), true);
assert.strictEqual(applyAutoDone(test, true), false);
const prog = { autoDone: { capability: 'display_program', op: 'contains', value: '90' }, autoLast: null };
applyAutoDone(prog, null);
assert.strictEqual(applyAutoDone(prog, 'Katoen 90°C'), true);

// Signal: due while the device reports it, done by itself when it goes away.
const tank = {
  type: 'usage', threshold: 1, leadPercent: 10, lastDone: '2026-11-01',
  source: {
    capability: 'dreame_water_tank', metric: 'signal', holdMin: 0, condition: { op: 'in', value: 'low_water,no_water' },
  },
};
assert.strictEqual(applyValue(tank, 'installed', 0), 'change');
assert.strictEqual(evaluateTask(tank, '2026-11-05').status, 'ok');
assert.strictEqual(applyValue(tank, 'low_water', 1), 'event');
assert.strictEqual(evaluateTask(tank, '2026-11-05').status, 'due');
assert.strictEqual(applyValue(tank, 'no_water', 2), 'change'); // still the same signal
assert.strictEqual(applyValue(tank, 'installed', 3), 'reset'); // refilled: the caller marks it done
assert.strictEqual(evaluateTask(tank, '2026-11-05').status, 'ok');
// Marked done by the user while still empty: quiet until it clears and comes back.
applyValue(tank, 'no_water', 4);
resetUsage(tank, 5);
assert.strictEqual(evaluateTask(tank, '2026-11-05').status, 'ok');
assert.strictEqual(applyValue(tank, 'installed', 6), 'event'); // no second "done"
assert.strictEqual(applyValue(tank, 'no_water', 7), 'event');
assert.strictEqual(evaluateTask(tank, '2026-11-05').status, 'due');
// Boolean message and a number below a limit.
const msg = { type: 'usage', threshold: 1, source: { capability: 'alarm_information', metric: 'signal', holdMin: 0, condition: { op: 'true' } } };
assert.strictEqual(applyValue(msg, true, 0), 'event');
assert.strictEqual(evaluateTask(msg, '2026-11-05').status, 'due');
const saltSide = { type: 'usage', threshold: 1, source: { capability: 'measure_salt_left', metric: 'signal', holdMin: 0, condition: { op: 'lt', value: 25 } } };
applyValue(saltSide, 50, 0);
assert.strictEqual(evaluateTask(saltSide, '2026-11-05').status, 'ok');
applyValue(saltSide, 20, 1);
assert.strictEqual(evaluateTask(saltSide, '2026-11-05').status, 'due');
assert.strictEqual(tick(saltSide, 999999), null);

// Wait time (default 10 min): emptying the dirty water tank yourself stays quiet, a lasting signal becomes due.
const dirty = { type: 'usage', threshold: 1, source: { capability: 'dreame_dirty_water_tank', metric: 'signal', condition: { op: 'in', value: 'not_installed_or_full' } } };
applyValue(dirty, 'installed', 0);
assert.strictEqual(applyValue(dirty, 'not_installed_or_full', 0), 'change');
assert.strictEqual(evaluateTask(dirty, '2026-11-05').status, 'ok');
assert.strictEqual(tick(dirty, 5 * M), null);
assert.strictEqual(applyValue(dirty, 'installed', 6 * M), 'change'); // back within 10 min: no "done"
assert.strictEqual(evaluateTask(dirty, '2026-11-05').status, 'ok');
applyValue(dirty, 'not_installed_or_full', 20 * M);
assert.strictEqual(tick(dirty, 29 * M), null);
assert.strictEqual(tick(dirty, 30 * M), 'event');
assert.strictEqual(evaluateTask(dirty, '2026-11-05').status, 'due');
assert.strictEqual(applyValue(dirty, 'installed', 40 * M), 'reset');

// Level done while the device still reports 0 % (its counter not reset): no new 'due' until the level moves away.
const sensor = { type: 'usage', threshold: 5, leadPercent: 10, source: { capability: 'sensor_left', metric: 'level', direction: 'down', units: '%' }, track: defaultTrack(), usage: 0 };
applyValue(sensor, 0, 0);
assert.strictEqual(evaluateTask(sensor, '2026-11-12').status, 'due');
resetUsage(sensor, 1);
assert.strictEqual(evaluateTask(sensor, '2026-11-12').status, 'ok');
applyValue(sensor, 0, 2); // still 0 on the next poll
assert.strictEqual(evaluateTask(sensor, '2026-11-12').status, 'ok');
assert.strictEqual(applyValue(sensor, 100, 3), 'event'); // counter reset by the app right after Done: no second "done"
applyValue(sensor, 0, 4 * H);
resetUsage(sensor, 4 * H);
assert.strictEqual(applyValue(sensor, 100, 6 * H), 'reset'); // reset in the device itself hours later: done by the device
assert.strictEqual(sensor.track.ack, false);
applyValue(sensor, 4, 7 * H);
assert.strictEqual(evaluateTask(sensor, '2026-11-12').status, 'due');

// Not ticked off by itself: a robot vacuum reports "low water" only during a run and "installed" afterwards.
const clean = { type: 'usage', threshold: 1, source: { capability: 'dreame_water_tank', metric: 'signal', holdMin: 0, autoClear: false, condition: { op: 'in', value: 'low_water,no_water' } } };
applyValue(clean, 'installed', 0);
assert.strictEqual(applyValue(clean, 'low_water', 1), 'event');
assert.strictEqual(applyValue(clean, 'installed', 2), 'change'); // run finished: NOT done
assert.strictEqual(evaluateTask(clean, '2026-11-14').status, 'due');
resetUsage(clean, 3); // marked done by the user
assert.strictEqual(evaluateTask(clean, '2026-11-14').status, 'ok');
assert.strictEqual(applyValue(clean, 'low_water', 4), 'event'); // next time empty: due again
assert.strictEqual(evaluateTask(clean, '2026-11-14').status, 'due');
resetUsage(clean, 5); // done while still reported: quiet until it clears
applyValue(clean, 'installed', 6);
assert.strictEqual(evaluateTask(clean, '2026-11-14').status, 'ok');


// Done while the device still reports a used-up level (its counter not reset): quiet until reset or threshold (22-11).
{
  const brush = {
    type: 'usage', threshold: 5, leadPercent: 10,
    source: { capability: 'dreame_side_brush_left', metric: 'level', direction: 'down', units: '%' },
    track: { ...defaultTrack(), last: 14, ref: 100 },
  };
  assert.ok(levelProgress(brush) > 0.9);
  resetUsage(brush, 1000);
  assert.strictEqual(brush.track.quiet, true);
  assert.strictEqual(levelProgress(brush), 0);
  applyValue(brush, 13, 2000);
  assert.strictEqual(levelProgress(brush), 0); // still quiet while it counts down
  applyValue(brush, 100, 3000); // counter reset in the device's app
  assert.strictEqual(brush.track.quiet, false);
  assert.strictEqual(levelProgress(brush), 0);
  const worn = { ...brush, track: { ...defaultTrack(), last: 14, ref: 100 } };
  resetUsage(worn, 1000);
  applyValue(worn, 5, 2000); // really worn again: due
  assert.strictEqual(worn.track.quiet, false);
  assert.strictEqual(levelProgress(worn), 1);
  const fresh = { ...brush, track: { ...defaultTrack(), last: 100, ref: 100 } };
  resetUsage(fresh, 1000); // done with the counter already reset: not quiet, counts down normally
  assert.strictEqual(fresh.track.quiet, false);
}

// A level that wobbles around its threshold (soil moisture 22 <-> 23 %) stays due until clearly back or done (11-12).
{
  const plant = {
    type: 'usage', threshold: 21, leadPercent: 0,
    source: { capability: 'measure_moisture', metric: 'level', direction: 'down', units: '%' },
    track: defaultTrack(),
  };
  applyValue(plant, 24, 0);
  assert.strictEqual(evaluateTask(plant, '2026-12-11').status, 'ok');
  applyValue(plant, 21, 1);
  assert.strictEqual(evaluateTask(plant, '2026-12-11').status, 'due');
  applyValue(plant, 22, 2); // one point back: still due
  assert.strictEqual(evaluateTask(plant, '2026-12-11').status, 'due');
  applyValue(plant, 23, 3); // two points back (watered): ok again
  assert.strictEqual(evaluateTask(plant, '2026-12-11').status, 'ok');
  applyValue(plant, 21, 4);
  resetUsage(plant, 5); // done while the sensor still says 21: ok until the level moved away
  assert.strictEqual(evaluateTask(plant, '2026-12-11').status, 'ok');
  applyValue(plant, 21, 6);
  assert.strictEqual(evaluateTask(plant, '2026-12-11').status, 'ok');
  applyValue(plant, 22, 7);
  applyValue(plant, 21, 8); // reached again after moving away: due
  assert.strictEqual(evaluateTask(plant, '2026-12-11').status, 'due');
  // Filling up (direction 'up'): back means at least 2 below the threshold, a small threshold uses half of it.
  const bin = { type: 'usage', threshold: 1, source: { capability: 'bin_level', metric: 'level', direction: 'up' }, track: defaultTrack() };
  applyValue(bin, 0, 0);
  applyValue(bin, 1, 1);
  assert.strictEqual(levelProgress(bin), 1);
  applyValue(bin, 0.8, 2);
  assert.strictEqual(levelProgress(bin), 1);
  applyValue(bin, 0.5, 3);
  assert.strictEqual(bin.track.latched, false);
}

// Soil moisture: a rise of 3 points from the lowest value = watered, ticked off by itself (11-12).
{
  const { riseMeansDone } = require('../lib/usage');
  const moisture = { capability: 'measure_moisture', metric: 'level', direction: 'down', units: '%' };
  const plant = { type: 'usage', threshold: 21, leadPercent: 0, source: { ...moisture }, track: defaultTrack() };
  applyValue(plant, 23, 0);
  applyValue(plant, 22, 1); // a short dip
  assert.strictEqual(applyValue(plant, 23, 2), 'event'); // back: only 1 point, not watered
  applyValue(plant, 20, 3);
  assert.strictEqual(evaluateTask(plant, '2026-12-11').status, 'due');
  assert.strictEqual(applyValue(plant, 24, 4), 'reset'); // watered (+4): the caller marks it done
  resetUsage(plant, 5);
  assert.strictEqual(evaluateTask(plant, '2026-12-11').status, 'ok');
  assert.strictEqual(applyValue(plant, 25, 6), 'event'); // still settling right after done: no second "done"
  assert.strictEqual(applyValue(plant, 38, 6 * H), 'event'); // water soaking in hours later: the same watering
  applyValue(plant, 20, 10 * 24 * H);
  assert.strictEqual(applyValue(plant, 26, 10 * 24 * H + 1), 'reset'); // the next watering counts again
  // Watered before it was due also counts.
  const early = { type: 'usage', threshold: 21, source: { ...moisture }, track: defaultTrack() };
  applyValue(early, 25, 0);
  applyValue(early, 24, 1);
  assert.strictEqual(applyValue(early, 27, 2 * H), 'reset');
  // Switched off: a small rise is not a refill.
  const off = { type: 'usage', threshold: 21, source: { ...moisture, doneOnRise: false }, track: defaultTrack() };
  applyValue(off, 20, 0);
  assert.strictEqual(applyValue(off, 24, 1), 'event');
  // Salt days: off by default, an estimate that creeps up is not "refilled"; the big jump still is.
  const salt2 = { type: 'usage', threshold: 7, source: { capability: 'measure_salt_days_left', metric: 'level', direction: 'down' }, track: defaultTrack() };
  assert.strictEqual(riseMeansDone(salt2.source), false);
  assert.strictEqual(riseMeansDone(moisture), true);
  applyValue(salt2, 16, 0);
  assert.strictEqual(applyValue(salt2, 22, 1), 'event');
  applyValue(salt2, 16, 2);
  assert.strictEqual(applyValue(salt2, 31, 3), 'reset');
}

console.log('usage tests ok');
