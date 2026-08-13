import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import type { ClipFilters, ClipRecord, ClipType, CustomCommand, CustomCommandInput } from '../shared/types';

interface ClipRow {
  id: number;
  type: ClipType;
  content: string;
  source_app: string;
  timestamp: number;
  expired_at: number;
  favorite: number;
  note: string;
  deleted_at: number | null;
  original_path: string | null;
}

interface CustomCommandRow {
  id: number;
  scope: 'linux' | 'git';
  group_name: string;
  name: string;
  command: string;
  note: string;
  created_at: number;
  updated_at: number;
}

const DEFAULT_SETTINGS: Record<string, unknown> = {
  autoLaunch: false,
  retentionDays: 7,
  autoCleanTrash: true,
  accentColor: '#5b8def',
  opacity: 0.86,
  sidebarWidth: 420,
  aiEnabled: false,
  aiProvider: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
};

export class DeepPaperDatabase {
  private readonly db: Database.Database;

  constructor(
    databasePath: string,
    private readonly mediaDirectory: string,
  ) {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    fs.mkdirSync(mediaDirectory, { recursive: true });
    this.db = new Database(databasePath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS clips (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        content TEXT NOT NULL,
        source_app TEXT NOT NULL DEFAULT '系统剪贴板',
        timestamp INTEGER NOT NULL,
        expired_at INTEGER NOT NULL,
        favorite INTEGER NOT NULL DEFAULT 0,
        note TEXT NOT NULL DEFAULT '',
        deleted_at INTEGER DEFAULT NULL,
        original_path TEXT DEFAULT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_clips_time ON clips(timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_clips_type ON clips(type, deleted_at);
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ai_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        clip_id INTEGER NOT NULL,
        kind TEXT NOT NULL,
        result TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY(clip_id) REFERENCES clips(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS custom_commands (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        scope TEXT NOT NULL CHECK(scope IN ('linux', 'git')),
        group_name TEXT NOT NULL,
        name TEXT NOT NULL,
        command TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_custom_commands_scope_group
        ON custom_commands(scope, group_name, updated_at DESC);
    `);
    this.migrateSchema();
    this.seedDefaults();
    this.migrateLegacySettings();
  }

  private migrateSchema(): void {
    const columns = this.db.pragma('table_info(clips)') as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'original_path')) {
      this.db.exec('ALTER TABLE clips ADD COLUMN original_path TEXT DEFAULT NULL');
    }
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_clips_original_path ON clips(type, original_path, deleted_at)');
    this.db
      .prepare("UPDATE clips SET expired_at = ? WHERE deleted_at IS NULL AND (type = 'literature' OR favorite = 1)")
      .run(Number.MAX_SAFE_INTEGER);
  }

  private seedDefaults(): void {
    const insert = this.db.prepare(
      'INSERT OR IGNORE INTO settings(key, value, updated_at) VALUES (?, ?, ?)',
    );
    const transaction = this.db.transaction(() => {
      for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
        insert.run(key, JSON.stringify(value), Date.now());
      }
    });
    transaction();
  }

  private migrateLegacySettings(): void {
    const legacyAccentMap: Record<string, string> = {
      '#8fa99d': '#5b8def',
      '#8fa7b8': '#45a7e6',
      '#a295ad': '#9577e6',
      '#b69586': '#ed8768',
      '#a6a37f': '#61b98d',
      '#b49a9e': '#e57c9b',
    };
    const accent = this.getSetting<string>('accentColor', '#5b8def').toLowerCase();
    if (legacyAccentMap[accent]) this.setSetting('accentColor', legacyAccentMap[accent]);
    this.db.prepare("DELETE FROM settings WHERE key = 'sidebarMuted'").run();
  }

  getSetting<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    if (!row) return fallback;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return fallback;
    }
  }

  setSetting(key: string, value: unknown): void {
    this.db
      .prepare(`
        INSERT INTO settings(key, value, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `)
      .run(key, JSON.stringify(value), Date.now());
  }

  insertClip(input: {
    type: ClipType;
    content: string;
    sourceApp?: string;
    timestamp?: number;
    originalPath?: string;
    persistent?: boolean;
  }): number {
    const now = input.timestamp ?? Date.now();
    const retentionDays = this.getSetting<number>('retentionDays', 7);
    const expiredAt = input.persistent || input.type === 'literature'
      ? Number.MAX_SAFE_INTEGER
      : now + retentionDays * 86_400_000;
    const result = this.db
      .prepare(`
        INSERT INTO clips(type, content, source_app, timestamp, expired_at, original_path)
        VALUES (@type, @content, @sourceApp, @timestamp, @expiredAt, @originalPath)
      `)
      .run({
        type: input.type,
        content: input.content,
        sourceApp: input.sourceApp ?? '系统剪贴板',
        timestamp: now,
        expiredAt,
        originalPath: input.originalPath ?? null,
      });
    return Number(result.lastInsertRowid);
  }

  findImportedLiterature(originalPath: string): ClipRecord | null {
    const row = this.db
      .prepare(`
        SELECT * FROM clips
        WHERE type = 'literature' AND original_path = ? COLLATE NOCASE AND deleted_at IS NULL
        ORDER BY timestamp DESC
        LIMIT 1
      `)
      .get(originalPath) as ClipRow | undefined;
    return row ? this.mapClip(row) : null;
  }

  getClip(id: number): ClipRecord | null {
    const row = this.db.prepare('SELECT * FROM clips WHERE id = ?').get(id) as ClipRow | undefined;
    return row ? this.mapClip(row) : null;
  }

  listClips(filters: ClipFilters): ClipRecord[] {
    const where: string[] = [];
    const params: Record<string, unknown> = {};
    const category = filters.category ?? 'all';

    if (category === 'trash') {
      where.push('deleted_at IS NOT NULL');
    } else {
      where.push('deleted_at IS NULL');
      if (category === 'favorite') {
        where.push('favorite = 1');
      } else if (category !== 'all') {
        where.push('type = @type');
        params.type = category;
      }
    }

    const query = filters.query?.trim();
    if (query) {
      where.push('(content LIKE @query ESCAPE \'\\\' OR note LIKE @query ESCAPE \'\\\' OR source_app LIKE @query ESCAPE \'\\\' OR original_path LIKE @query ESCAPE \'\\\')');
      params.query = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
    }

    // limit <= 0 或未传时表示不限制条数（SQLite 中 LIMIT -1 即无上限）
    const requested = filters.limit ?? 0;
    const limit = requested > 0 ? Math.floor(requested) : -1;
    const offset = Math.max(filters.offset ?? 0, 0);
    const rows = this.db
      .prepare(`
        SELECT * FROM clips
        WHERE ${where.join(' AND ')}
        ORDER BY timestamp DESC
        LIMIT @limit OFFSET @offset
      `)
      .all({ ...params, limit, offset }) as ClipRow[];
    return rows.map((row) => this.mapClip(row));
  }

  setFavorite(id: number, favorite: boolean): boolean {
    const retentionDays = this.getSetting<number>('retentionDays', 7);
    return this.db
      .prepare(`
        UPDATE clips
        SET favorite = @favorite,
            expired_at = CASE
              WHEN @favorite = 1 OR type = 'literature' THEN @persistentExpiration
              ELSE timestamp + @retentionMilliseconds
            END
        WHERE id = @id
      `)
      .run({
        id,
        favorite: favorite ? 1 : 0,
        persistentExpiration: Number.MAX_SAFE_INTEGER,
        retentionMilliseconds: retentionDays * 86_400_000,
      }).changes > 0;
  }

  setNote(id: number, note: string): boolean {
    return this.db.prepare('UPDATE clips SET note = ? WHERE id = ?').run(note.slice(0, 2000), id).changes > 0;
  }

  moveToTrash(id: number): boolean {
    return this.db
      .prepare('UPDATE clips SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL')
      .run(Date.now(), id).changes > 0;
  }

  restore(id: number): boolean {
    const retentionDays = this.getSetting<number>('retentionDays', 7);
    return this.db
      .prepare(`
        UPDATE clips
        SET deleted_at = NULL,
            expired_at = CASE
              WHEN type = 'literature' OR favorite = 1 THEN ?
              ELSE ?
            END
        WHERE id = ?
      `)
      .run(Number.MAX_SAFE_INTEGER, Date.now() + retentionDays * 86_400_000, id).changes > 0;
  }

  deleteForever(id: number): boolean {
    const clip = this.getClip(id);
    if (!clip) return false;
    const result = this.db.prepare('DELETE FROM clips WHERE id = ?').run(id);
    if (result.changes > 0) this.removeOwnedMedia(clip.content);
    return result.changes > 0;
  }

  updateActiveExpirations(retentionDays: number): void {
    this.db
      .prepare(`
        UPDATE clips
        SET expired_at = timestamp + ?
        WHERE deleted_at IS NULL
          AND type <> 'literature'
          AND favorite = 0
      `)
      .run(retentionDays * 86_400_000);
  }

  runCleanup(): { trashed: number; deleted: number } {
    const now = Date.now();
    const trashed = this.db
      .prepare('UPDATE clips SET deleted_at = ? WHERE deleted_at IS NULL AND favorite = 0 AND expired_at <= ?')
      .run(now, now).changes;
    if (!this.getSetting<boolean>('autoCleanTrash', true)) return { trashed, deleted: 0 };

    const cutoff = now - 7 * 86_400_000;
    const rows = this.db
      .prepare('SELECT * FROM clips WHERE deleted_at IS NOT NULL AND deleted_at <= ?')
      .all(cutoff) as ClipRow[];
    const remove = this.db.prepare('DELETE FROM clips WHERE id = ?');
    const transaction = this.db.transaction(() => {
      for (const row of rows) remove.run(row.id);
    });
    transaction();
    for (const row of rows) this.removeOwnedMedia(row.content);
    return { trashed, deleted: rows.length };
  }

  saveAiResult(clipId: number, kind: 'summary' | 'translation', result: unknown): void {
    this.db
      .prepare('INSERT INTO ai_results(clip_id, kind, result, created_at) VALUES (?, ?, ?, ?)')
      .run(clipId, kind, JSON.stringify(result), Date.now());
  }

  listCustomCommands(): CustomCommand[] {
    const rows = this.db
      .prepare('SELECT * FROM custom_commands ORDER BY scope, group_name COLLATE NOCASE, updated_at DESC, id DESC')
      .all() as CustomCommandRow[];
    return rows.map(mapCustomCommand);
  }

  saveCustomCommand(input: CustomCommandInput): CustomCommand | null {
    const now = Date.now();
    if (input.id !== undefined) {
      const result = this.db.prepare(`
        UPDATE custom_commands
        SET scope = @scope, group_name = @group, name = @name,
            command = @command, note = @note, updated_at = @updatedAt
        WHERE id = @id
      `).run({ ...input, updatedAt: now });
      if (!result.changes) return null;
      return this.getCustomCommand(input.id);
    }
    const result = this.db.prepare(`
      INSERT INTO custom_commands(scope, group_name, name, command, note, created_at, updated_at)
      VALUES (@scope, @group, @name, @command, @note, @createdAt, @updatedAt)
    `).run({ ...input, createdAt: now, updatedAt: now });
    return this.getCustomCommand(Number(result.lastInsertRowid));
  }

  deleteCustomCommand(id: number): boolean {
    return this.db.prepare('DELETE FROM custom_commands WHERE id = ?').run(id).changes > 0;
  }

  private getCustomCommand(id: number): CustomCommand | null {
    const row = this.db.prepare('SELECT * FROM custom_commands WHERE id = ?').get(id) as CustomCommandRow | undefined;
    return row ? mapCustomCommand(row) : null;
  }

  close(): void {
    this.db.close();
  }

  private mapClip(row: ClipRow): ClipRecord {
    const originalPath = row.original_path ?? undefined;
    const metadataPath = originalPath ?? (row.type !== 'text' && row.type !== 'literature' ? row.content : undefined);
    let fileName: string | undefined;
    let fileSize: number | undefined;
    if (metadataPath && fs.existsSync(metadataPath)) {
      try {
        const stat = fs.statSync(metadataPath);
        fileName = path.basename(metadataPath);
        fileSize = stat.size;
      } catch {
        // File metadata is optional; stale external paths remain useful as history.
      }
    }
    return {
      id: row.id,
      type: row.type,
      content: row.content,
      sourceApp: row.source_app,
      timestamp: row.timestamp,
      expiredAt: row.expired_at,
      favorite: Boolean(row.favorite),
      note: row.note,
      deletedAt: row.deleted_at,
      fileName,
      fileSize,
      originalPath,
    };
  }

  private removeOwnedMedia(filePath: string): void {
    const resolvedMedia = path.resolve(this.mediaDirectory) + path.sep;
    const resolvedFile = path.resolve(filePath);
    if (!resolvedFile.startsWith(resolvedMedia)) return;
    try {
      fs.rmSync(resolvedFile, { force: true });
    } catch {
      // Cleanup is best effort and will be retried by normal OS/user-data cleanup.
    }
  }
}

export { DEFAULT_SETTINGS };

function mapCustomCommand(row: CustomCommandRow): CustomCommand {
  return {
    id: row.id,
    scope: row.scope,
    group: row.group_name,
    name: row.name,
    command: row.command,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
