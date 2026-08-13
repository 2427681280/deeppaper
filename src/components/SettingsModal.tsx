import {
  Bot,
  Check,
  ChevronLeft,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Palette,
  Power,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { friendlyError, useAppStore } from '../store/useAppStore';
import { SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH, type AppSettings, type SettingsPatch } from '../types';

type SettingsTab = 'general' | 'appearance' | 'ai';

const palettes = [
  { name: '清透蓝', value: '#5b8def' },
  { name: '晴空青', value: '#45a7e6' },
  { name: '柔光紫', value: '#9577e6' },
  { name: '珊瑚橙', value: '#ed8768' },
  { name: '薄荷绿', value: '#61b98d' },
  { name: '蜜桃粉', value: '#e57c9b' },
];

export function SettingsModal() {
  const settings = useAppStore((state) => state.settings);
  const setSettingsOpen = useAppStore((state) => state.setSettingsOpen);
  const updateSettings = useAppStore((state) => state.updateSettings);
  const showToast = useAppStore((state) => state.showToast);
  const [tab, setTab] = useState<SettingsTab>('general');
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => setDraft(settings), [settings]);

  const close = () => {
    document.documentElement.style.setProperty('--panel-opacity', String(settings.opacity));
    setSettingsOpen(false);
  };

  const savePatch = async (patch: SettingsPatch, success?: string) => {
    setDraft((current) => ({ ...current, ...patch } as AppSettings));
    try {
      const updated = await updateSettings(patch);
      setDraft(updated);
      if (success) showToast(success);
    } catch (error) {
      setDraft(settings);
      showToast(friendlyError(error));
    }
  };

  const saveAi = async () => {
    setSaving(true);
    try {
      const patch: SettingsPatch = {
        aiEnabled: draft.aiEnabled,
        aiProvider: draft.aiProvider,
        baseUrl: draft.baseUrl,
        model: draft.model,
      };
      if (apiKey.trim()) patch.apiKey = apiKey.trim();
      const updated = await updateSettings(patch);
      setDraft(updated);
      setApiKey('');
      showToast('AI 配置已安全保存');
    } catch (error) {
      showToast(friendlyError(error));
    } finally {
      setSaving(false);
    }
  };

  const testAi = async () => {
    setTesting(true);
    try {
      const response = await window.deepPaper.settings.testAi({
        aiEnabled: true,
        baseUrl: draft.baseUrl,
        model: draft.model,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      showToast(response.message || (response.ok ? '连接成功' : '连接失败'));
    } catch (error) {
      showToast(friendlyError(error));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="modal-layer no-drag" role="dialog" aria-modal="true" aria-label="设置中心">
      <div className="modal-surface flex h-full w-full flex-col overflow-hidden">
        <header className="flex items-center gap-3 border-b border-white/50 px-4 py-4">
          <button type="button" className="icon-button" onClick={close} aria-label="返回">
            <ChevronLeft size={18} />
          </button>
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-slate-800">设置中心</h2>
            <p className="mt-0.5 text-[10px] tracking-wide text-slate-400">PERSONALIZE DEEPPAPER</p>
          </div>
        </header>

        <div className="flex gap-1.5 border-b border-white/45 px-4 py-3">
          <TabButton active={tab === 'general'} icon={SlidersHorizontal} label="通用" onClick={() => setTab('general')} />
          <TabButton active={tab === 'appearance'} icon={Palette} label="外观" onClick={() => setTab('appearance')} />
          <TabButton active={tab === 'ai'} icon={Bot} label="AI 配置" onClick={() => setTab('ai')} />
        </div>

        <div className="settings-scroll flex-1 overflow-y-auto px-4 py-4">
          {tab === 'general' && (
            <section className="space-y-3">
              <SettingCard
                icon={Power}
                title="开机自动启动"
                description="登录系统后静默常驻托盘"
                control={<Switch checked={draft.autoLaunch} onChange={(value) => void savePatch({ autoLaunch: value })} />}
              />
              <div className="setting-card block">
                <div className="mb-4 flex items-start gap-3">
                  <SettingIcon icon={RotateCcw} />
                  <div>
                    <h3 className="setting-title">历史保留时长</h3>
                    <p className="setting-description">到期内容自动进入回收站</p>
                  </div>
                </div>
                <div className="segmented-control">
                  {([3, 7, 30] as const).map((days) => (
                    <button
                      type="button"
                      key={days}
                      className={draft.retentionDays === days ? 'active' : ''}
                      onClick={() => void savePatch({ retentionDays: days })}
                    >
                      {days === 3 ? '三天' : days === 7 ? '一周' : '一月'}
                    </button>
                  ))}
                </div>
              </div>
              <SettingCard
                icon={Trash2}
                title="自动清理回收站"
                description="进入回收站 7 天后永久清除"
                control={<Switch checked={draft.autoCleanTrash} onChange={(value) => void savePatch({ autoCleanTrash: value })} />}
              />
              <div className="info-banner">
                <ShieldCheck size={16} />
                <p>历史记录、图片与设置仅保存在本机用户数据目录，不会上传到任何服务器。</p>
              </div>
            </section>
          )}

          {tab === 'appearance' && (
            <section className="space-y-3">
              <div className="setting-card block">
                <div className="mb-4 flex items-start gap-3">
                  <SettingIcon icon={Palette} />
                  <div>
                    <h3 className="setting-title">主题色</h3>
                    <p className="setting-description">六组低饱和莫兰迪色</p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {palettes.map((color) => (
                    <button
                      key={color.value}
                      type="button"
                      className={`palette-button ${draft.accentColor === color.value ? 'selected' : ''}`}
                      onClick={() => void savePatch({ accentColor: color.value })}
                    >
                      <span style={{ backgroundColor: color.value }}>
                        {draft.accentColor === color.value && <Check size={13} />}
                      </span>
                      {color.name}
                    </button>
                  ))}
                </div>
              </div>
              <RangeCard
                title="侧边栏透明度"
                description="毛玻璃背景浓度"
                value={draft.opacity}
                min={0.6}
                max={1}
                step={0.01}
                display={`${Math.round(draft.opacity * 100)}%`}
                onChange={(value) => {
                  setDraft((current) => ({ ...current, opacity: value }));
                  document.documentElement.style.setProperty('--panel-opacity', String(value));
                }}
                onCommit={(value) => void savePatch({ opacity: value })}
              />
              <RangeCard
                title="侧边栏宽度"
                description="适应不同屏幕与阅读习惯"
                value={draft.sidebarWidth}
                min={SIDEBAR_MIN_WIDTH}
                max={SIDEBAR_MAX_WIDTH}
                step={5}
                display={`${draft.sidebarWidth}px`}
                onChange={(value) => setDraft((current) => ({ ...current, sidebarWidth: value }))}
                onCommit={(value) => void savePatch({ sidebarWidth: value })}
              />
              <div className="appearance-preview" style={{ '--preview-accent': draft.accentColor } as React.CSSProperties}>
                <span />
                <div>
                  <p>实时外观预览</p>
                  <small>Soft glass · rounded · calm</small>
                </div>
              </div>
            </section>
          )}

          {tab === 'ai' && (
            <section className="space-y-3">
              <SettingCard
                icon={Sparkles}
                title="启用 AI 助手"
                description="文献总结与中英文互译"
                control={(
                  <Switch
                    checked={draft.aiEnabled}
                    onChange={(value) => void savePatch(
                      { aiEnabled: value },
                      value ? 'AI 助手已启用' : 'AI 助手已关闭',
                    )}
                  />
                )}
              />
              <div className="setting-card block space-y-4">
                <FieldLabel label="模型服务商">
                  <div className="segmented-control">
                    <button
                      type="button"
                      className={draft.aiProvider === 'openai' ? 'active' : ''}
                      onClick={() => setDraft((current) => ({ ...current, aiProvider: 'openai', baseUrl: 'https://api.openai.com/v1' }))}
                    >OpenAI</button>
                    <button
                      type="button"
                      className={draft.aiProvider === 'custom' ? 'active' : ''}
                      onClick={() => setDraft((current) => ({ ...current, aiProvider: 'custom' }))}
                    >兼容接口</button>
                  </div>
                </FieldLabel>
                <FieldLabel label="API Key" hint={draft.hasApiKey ? '已加密保存' : '尚未配置'}>
                  <div className="relative">
                    <KeyRound className="field-icon" size={15} />
                    <input
                      className="field w-full py-2.5 pl-9 pr-10 text-xs"
                      type={showKey ? 'text' : 'password'}
                      value={apiKey}
                      onChange={(event) => setApiKey(event.target.value)}
                      placeholder={draft.hasApiKey ? '••••••••（留空则不修改）' : 'sk-...'}
                      autoComplete="off"
                    />
                    <button type="button" className="field-eye" onClick={() => setShowKey((value) => !value)} aria-label="显示或隐藏密钥">
                      {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  {!draft.secureStorageAvailable && (
                    <p className="mt-2 text-[10px] leading-4 text-amber-700">当前系统安全存储不可用，因此不会保存明文密钥。</p>
                  )}
                </FieldLabel>
                <FieldLabel label="Base URL">
                  <input
                    className="field w-full px-3 py-2.5 text-xs"
                    value={draft.baseUrl}
                    onChange={(event) => setDraft((current) => ({ ...current, baseUrl: event.target.value }))}
                    placeholder="https://api.openai.com/v1"
                  />
                </FieldLabel>
                <FieldLabel label="模型名称">
                  <input
                    className="field w-full px-3 py-2.5 text-xs"
                    value={draft.model}
                    onChange={(event) => setDraft((current) => ({ ...current, model: event.target.value }))}
                    placeholder="gpt-4o-mini"
                  />
                </FieldLabel>
                <div className="flex gap-2 pt-1">
                  <button type="button" className="secondary-button flex-1" disabled={testing} onClick={() => void testAi()}>
                    {testing ? <LoaderCircle size={14} className="animate-spin" /> : <Bot size={14} />}
                    测试连接
                  </button>
                  <button type="button" className="primary-button flex-1" disabled={saving} onClick={() => void saveAi()}>
                    {saving ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />}
                    保存配置
                  </button>
                </div>
              </div>
              <div className="info-banner">
                <ShieldCheck size={16} />
                <p>密钥通过 Electron safeStorage 调用系统凭据能力加密；文献内容仅在你主动使用 AI 时发送到所配置的接口。</p>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function TabButton({ active, icon: Icon, label, onClick }: { active: boolean; icon: typeof Bot; label: string; onClick: () => void }) {
  return (
    <button type="button" className={`settings-tab ${active ? 'active' : ''}`} onClick={onClick}>
      <Icon size={14} />{label}
    </button>
  );
}

function SettingIcon({ icon: Icon }: { icon: typeof Bot }) {
  return <span className="setting-icon"><Icon size={16} /></span>;
}

function SettingCard({ icon, title, description, control }: { icon: typeof Bot; title: string; description: string; control: React.ReactNode }) {
  return (
    <div className="setting-card">
      <SettingIcon icon={icon} />
      <div className="min-w-0 flex-1">
        <h3 className="setting-title">{title}</h3>
        <p className="setting-description">{description}</p>
      </div>
      {control}
    </div>
  );
}

function Switch({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className={`switch ${checked ? 'active' : ''}`} onClick={() => onChange(!checked)}>
      <span />
    </button>
  );
}

function RangeCard({ title, description, value, min, max, step, display, onChange, onCommit }: {
  title: string;
  description: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
}) {
  return (
    <div className="setting-card block">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h3 className="setting-title">{title}</h3>
          <p className="setting-description">{description}</p>
        </div>
        <span className="range-value">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        onMouseUp={(event) => onCommit(Number((event.target as HTMLInputElement).value))}
        onKeyUp={(event) => onCommit(Number((event.target as HTMLInputElement).value))}
        className="range-input"
      />
    </div>
  );
}

function FieldLabel({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 flex items-center justify-between text-[11px] font-medium text-slate-600">
        {label}{hint && <small className="font-normal text-slate-400">{hint}</small>}
      </span>
      {children}
    </label>
  );
}
