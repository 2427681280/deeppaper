const assert = require('node:assert/strict');
const {
  EdgeTriggerController,
  isPointInSidebarTriggerZone,
  sidebarVerticalBounds,
} = require('../dist-electron/main/edge-trigger.js');

const primaryDisplay = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1040 },
};
const vertical = sidebarVerticalBounds(primaryDisplay.workArea);
assert.deepEqual(vertical, { y: 52, height: 936 });
assert.equal(isPointInSidebarTriggerZone({ x: 1918, y: 52 }, primaryDisplay), true);
assert.equal(isPointInSidebarTriggerZone({ x: 1919, y: 987 }, primaryDisplay), true);
assert.equal(isPointInSidebarTriggerZone({ x: 1918, y: 51 }, primaryDisplay), false);
assert.equal(isPointInSidebarTriggerZone({ x: 1918, y: 988 }, primaryDisplay), false);
assert.equal(isPointInSidebarTriggerZone({ x: 1917, y: 500 }, primaryDisplay), false);

const offsetDisplay = {
  bounds: { x: -1280, y: -200, width: 1280, height: 1024 },
  workArea: { x: -1280, y: -160, width: 1280, height: 984 },
};
const offsetVertical = sidebarVerticalBounds(offsetDisplay.workArea);
assert.equal(isPointInSidebarTriggerZone({ x: -2, y: offsetVertical.y }, offsetDisplay), true);
assert.equal(isPointInSidebarTriggerZone({ x: -2, y: offsetVertical.y - 1 }, offsetDisplay), false);

const trigger = new EdgeTriggerController(100);
assert.equal(trigger.shouldOpen(true, true, 1_000), false);
assert.equal(trigger.shouldOpen(true, true, 1_099), false);
assert.equal(trigger.shouldOpen(true, true, 1_100), true);
assert.equal(trigger.shouldOpen(true, true, 1_300), false, 'A stationary pointer must not reopen the sidebar.');
assert.equal(trigger.shouldOpen(false, false, 1_400), false);
assert.equal(trigger.shouldOpen(true, true, 1_500), false);
assert.equal(trigger.shouldOpen(true, true, 1_600), true);

trigger.suppressUntilPointerLeaves(2_000, 800);
assert.equal(trigger.shouldOpen(true, true, 3_000), false, 'Cooldown expiry alone must not re-arm the edge.');
assert.equal(trigger.shouldOpen(false, false, 3_100), false);
assert.equal(trigger.shouldOpen(true, true, 3_200), false);
assert.equal(trigger.shouldOpen(true, true, 3_300), true);

console.log('Sidebar edge trigger regression tests passed.');
