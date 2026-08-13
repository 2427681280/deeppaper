import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  GitBranch,
  Plus,
  Save,
  Terminal,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { COMMAND_CATALOG, type CommandEntry } from '../data/commandCatalog';
import { friendlyError, useAppStore } from '../store/useAppStore';
import type { CommandScope, CustomCommand, CustomCommandInput } from '../types';

type CommandTab = CommandScope | 'custom';
type DisplayCommand = CommandEntry & { custom?: CustomCommand };

const COLLAPSED_GROUPS_KEY = 'deeppaper.commandLibrary.collapsedGroups';
const emptyDraft = (): CustomCommandInput => ({ scope: 'linux', group: '', name: '', command: '', note: '' });

export function CommandLibrary({ query }: { query: string }) {
  const [tab, setTab] = useState<CommandTab>('linux');
  const [customCommands, setCustomCommands] = useState<CustomCommand[]>([]);
  const [editor, setEditor] = useState<CustomCommandInput | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(loadCollapsedGroups);
  const showToast = useAppStore((state) => state.showToast);
  const normalized = query.trim().toLocaleLowerCase();

  const refreshCustomCommands = async () => {
    try {
      setCustomCommands(await window.deepPaper.commands.list());
    } catch (error) {
      showToast(friendlyError(error));
    }
  };

  useEffect(() => {
    void refreshCustomCommands();
  }, []);

  useEffect(() => {
    void window.deepPaper.window.setInteractionLock(Boolean(editor));
  }, [editor]);

  useEffect(() => () => {
    void window.deepPaper.window.setInteractionLock(false);
  }, []);

  const entries = useMemo(() => {
    const builtIn: DisplayCommand[] = tab === 'custom'
      ? []
      : COMMAND_CATALOG.filter((entry) => entry.scope === tab);
    const custom: DisplayCommand[] = customCommands
      .filter((entry) => tab === 'custom' || entry.scope === tab)
      .map((entry) => ({
        scope: entry.scope,
        group: tab === 'custom' ? `${entry.scope === 'linux' ? 'Linux' : 'Git'} · ${entry.group}` : entry.group,
        name: entry.name,
        command: entry.command,
        description: entry.note || '自定义指令',
        custom: entry,
      }));
    return [...custom, ...builtIn].filter((entry) => {
      if (!normalized) return true;
      return [entry.group, entry.name, entry.command, entry.description]
        .some((value) => value.toLocaleLowerCase().includes(normalized));
    });
  }, [customCommands, normalized, tab]);
  const groups = useMemo(() => groupCommands(entries), [entries]);

  const toggleGroup = (group: string) => {
    const key = groupKey(tab, group);
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        window.localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify([...next]));
      } catch {
        // 折叠持久化失败不影响当前操作。
      }
      return next;
    });
  };

  const copy = async (entry: DisplayCommand) => {
    const result = await window.deepPaper.commands.copy(entry.command);
    if (!result.ok) {
      showToast(result.message || '复制失败');
      return;
    }
    const key = commandKey(entry);
    setCopied(key);
    window.setTimeout(() => setCopied((current) => current === key ? '' : current), 1400);
    showToast(entry.dangerous ? '指令已复制，执行前请确认路径与影响' : '指令已复制');
  };

  const saveCustomCommand = async () => {
    if (!editor) return;
    setSaving(true);
    try {
      await window.deepPaper.commands.save(editor);
      await refreshCustomCommands();
      setEditor(null);
      showToast(editor.id ? '自定义指令已更新' : '自定义指令已保存');
    } catch (error) {
      showToast(friendlyError(error));
    } finally {
      setSaving(false);
    }
  };

  const deleteCustomCommand = async (entry: CustomCommand) => {
    if (!window.confirm(`确定删除自定义指令“${entry.name}”吗？`)) return;
    const result = await window.deepPaper.commands.delete(entry.id);
    showToast(result.message || (result.ok ? '自定义指令已删除' : '删除失败'));
    if (result.ok) await refreshCustomCommands();
  };

  return (
    <div className="command-library px-1 pt-1">
      <div className="command-tabs sticky top-0 z-20">
        <button type="button" className={tab === 'linux' ? 'active' : ''} onClick={() => setTab('linux')}>
          <Terminal size={14} /> Linux
        </button>
        <button type="button" className={tab === 'git' ? 'active' : ''} onClick={() => setTab('git')}>
          <GitBranch size={14} /> Git
        </button>
        <button type="button" className={tab === 'custom' ? 'active' : ''} onClick={() => setTab('custom')}>
          <UserRound size={14} /> 自定义
        </button>
      </div>

      <button type="button" className="command-add-button" onClick={() => setEditor(emptyDraft())}>
        <Plus size={13} /> 添加自定义指令
      </button>
      <p className="command-hint">点击分类折叠或展开，点击指令直接复制。尖括号内容是需要替换的参数。</p>

      {groups.length ? groups.map(([group, commands]) => {
        const collapsed = !normalized && collapsedGroups.has(groupKey(tab, group));
        return (
          <section className="command-group" key={group}>
            <button
              type="button"
              className="command-group-header"
              onClick={() => toggleGroup(group)}
              aria-expanded={!collapsed}
            >
              <span>{collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}{group}</span>
              <small>{commands.length} 条</small>
            </button>
            {!collapsed && (
              <div className="command-grid">
                {commands.map((entry) => {
                  const key = commandKey(entry);
                  return (
                    <div
                      role="button"
                      tabIndex={0}
                      className={`command-card ${entry.dangerous ? 'dangerous' : ''}`}
                      key={key}
                      onClick={() => void copy(entry)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          void copy(entry);
                        }
                      }}
                      title="点击复制指令"
                    >
                      <span className="command-card-title">
                        <strong>{entry.name}</strong>
                        <span className="command-card-badges">
                          {entry.custom && <em className="custom">自定义</em>}
                          {entry.dangerous && <em><AlertTriangle size={10} /> 谨慎</em>}
                        </span>
                      </span>
                      <code>{entry.command}</code>
                      <span className="command-card-footer">
                        <span>{entry.description}</span>
                        <span className="command-card-actions">
                          {entry.custom && (
                            <>
                              <button
                                type="button"
                                aria-label="编辑自定义指令"
                                title="编辑"
                                onClick={(event) => { event.stopPropagation(); setEditor(toDraft(entry.custom!)); }}
                                onKeyDown={(event) => event.stopPropagation()}
                              ><Edit3 size={12} /></button>
                              <button
                                type="button"
                                aria-label="删除自定义指令"
                                title="删除"
                                className="danger"
                                onClick={(event) => { event.stopPropagation(); void deleteCustomCommand(entry.custom!); }}
                                onKeyDown={(event) => event.stopPropagation()}
                              ><Trash2 size={12} /></button>
                            </>
                          )}
                          {copied === key ? <Check size={13} /> : <Copy size={12} />}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        );
      }) : (
        <div className="command-empty">{tab === 'custom' && !normalized ? '还没有自定义指令' : '没有匹配的指令'}</div>
      )}

      {editor && (
        <CustomCommandEditor
          draft={editor}
          saving={saving}
          onChange={setEditor}
          onClose={() => setEditor(null)}
          onSave={() => void saveCustomCommand()}
        />
      )}
    </div>
  );
}

function CustomCommandEditor({
  draft,
  saving,
  onChange,
  onClose,
  onSave,
}: {
  draft: CustomCommandInput;
  saving: boolean;
  onChange: (draft: CustomCommandInput) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  return (
    <div className="modal-layer no-drag" role="dialog" aria-modal="true" aria-label={draft.id ? '编辑自定义指令' : '添加自定义指令'}>
      <div className="custom-command-editor">
        <header>
          <div><h2>{draft.id ? '编辑自定义指令' : '添加自定义指令'}</h2><p>保存后会永久保留在本机数据库</p></div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="关闭"><X size={16} /></button>
        </header>
        <div className="custom-command-form settings-scroll">
          <label><span>类型</span><div className="segmented-control">
            <button type="button" className={draft.scope === 'linux' ? 'active' : ''} onClick={() => onChange({ ...draft, scope: 'linux' })}>Linux</button>
            <button type="button" className={draft.scope === 'git' ? 'active' : ''} onClick={() => onChange({ ...draft, scope: 'git' })}>Git</button>
          </div></label>
          <label><span>功能分类</span><input className="field" maxLength={40} value={draft.group} onChange={(event) => onChange({ ...draft, group: event.target.value })} placeholder="例如：网络与远程" /></label>
          <label><span>指令名称</span><input className="field" maxLength={60} value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} placeholder="例如：查看开放端口" /></label>
          <label><span>指令</span><textarea className="field command-input" maxLength={4000} value={draft.command} onChange={(event) => onChange({ ...draft, command: event.target.value })} placeholder="例如：ss -lntup" /></label>
          <label><span>备注</span><textarea className="field note-input" maxLength={1000} value={draft.note} onChange={(event) => onChange({ ...draft, note: event.target.value })} placeholder="用途、参数说明或注意事项（可选）" /></label>
        </div>
        <footer>
          <button type="button" className="secondary-button" onClick={onClose}>取消</button>
          <button type="button" className="primary-button" disabled={saving} onClick={onSave}><Save size={14} />{saving ? '保存中…' : '保存指令'}</button>
        </footer>
      </div>
    </div>
  );
}

function groupCommands(entries: DisplayCommand[]): Array<[string, DisplayCommand[]]> {
  const groups = new Map<string, DisplayCommand[]>();
  for (const entry of entries) {
    const group = groups.get(entry.group) ?? [];
    group.push(entry);
    groups.set(entry.group, group);
  }
  return [...groups.entries()];
}

function commandKey(entry: DisplayCommand): string {
  return entry.custom ? `custom:${entry.custom.id}` : `${entry.scope}:${entry.group}:${entry.name}`;
}

function groupKey(tab: CommandTab, group: string): string {
  return `${tab}:${group}`;
}

function loadCollapsedGroups(): ReadonlySet<string> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(COLLAPSED_GROUPS_KEY) || '[]') as unknown;
    return Array.isArray(parsed) ? new Set(parsed.filter((value): value is string => typeof value === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function toDraft(command: CustomCommand): CustomCommandInput {
  return { id: command.id, scope: command.scope, group: command.group, name: command.name, command: command.command, note: command.note };
}
