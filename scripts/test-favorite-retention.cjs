const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DeepPaperDatabase } = require('../dist-electron/main/database.js');

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'deeppaper-favorite-test-'));
const databasePath = path.join(directory, 'deeppaper.sqlite3');
const mediaDirectory = path.join(directory, 'media');
let database = new DeepPaperDatabase(databasePath, mediaDirectory);

try {
  database.setSetting('sidebarMuted', true);
  database.close();
  database = new DeepPaperDatabase(databasePath, mediaDirectory);
  assert.equal(database.getSetting('sidebarMuted', false), false, 'Removed edge-popup mute setting should be cleaned up.');

  const custom = database.saveCustomCommand({
    scope: 'linux',
    group: '网络工具',
    name: '查看监听端口',
    command: 'ss -lntup',
    note: '显示 TCP/UDP 监听端口',
  });
  assert.ok(custom?.id);
  assert.equal(database.listCustomCommands().length, 1);
  assert.equal(database.listCustomCommands()[0].note, '显示 TCP/UDP 监听端口');
  const updated = database.saveCustomCommand({
    id: custom.id,
    scope: 'git',
    group: '状态',
    name: '紧凑状态',
    command: 'git status --short --branch',
    note: '查看分支与工作区',
  });
  assert.equal(updated?.scope, 'git');
  assert.equal(updated?.name, '紧凑状态');
  database.close();
  database = new DeepPaperDatabase(databasePath, mediaDirectory);
  assert.equal(database.listCustomCommands()[0].command, 'git status --short --branch', 'Custom command should persist after restart.');
  assert.equal(database.deleteCustomCommand(custom.id), true);
  assert.equal(database.listCustomCommands().length, 0);

  const now = Date.now();
  const favoriteId = database.insertClip({
    type: 'text',
    content: 'older favorite',
    timestamp: now - 10 * 86_400_000,
  });
  const recentId = database.insertClip({
    type: 'text',
    content: 'recent regular item',
    timestamp: now - 60_000,
  });

  assert.equal(database.setFavorite(favoriteId, true), true);
  assert.equal(database.getClip(favoriteId).expiredAt, Number.MAX_SAFE_INTEGER);

  database.updateActiveExpirations(3);
  const order = database.listClips({ category: 'all', limit: 10 });
  assert.equal(order[0].id, recentId, 'Favorites must not be pinned above newer items.');

  database.runCleanup();
  assert.equal(database.getClip(favoriteId).deletedAt, null, 'Favorite was automatically moved to trash.');

  assert.equal(database.setFavorite(favoriteId, false), true);
  assert.ok(database.getClip(favoriteId).expiredAt < now);
  database.runCleanup();
  assert.ok(database.getClip(favoriteId).deletedAt, 'Expired item should be eligible after unfavoriting.');

  console.log('Custom command persistence, legacy cleanup, favorite retention, and ordering tests passed.');
} finally {
  database.close();
  fs.rmSync(directory, { recursive: true, force: true });
}
