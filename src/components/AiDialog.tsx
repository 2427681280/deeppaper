import { AlertCircle, BookOpenCheck, Check, Clipboard, Languages, LoaderCircle, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { useAppStore } from '../store/useAppStore';

export function AiDialog() {
  const dialog = useAppStore((state) => state.aiDialog);
  const close = useAppStore((state) => state.closeAiDialog);
  const showToast = useAppStore((state) => state.showToast);
  const [copied, setCopied] = useState(false);

  if (!dialog.open) return null;
  const isImport = dialog.mode === 'import';
  const isSummary = dialog.mode !== 'translation';
  const copyResult = async () => {
    const text = dialog.summary
      ? `创新点\n${dialog.summary.innovation}\n\n研究方法\n${dialog.summary.method}\n\n综述总结\n${dialog.summary.overview}`
      : dialog.translation?.translation || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      showToast('AI 结果已复制');
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      showToast('复制失败，请手动选择文本');
    }
  };

  return (
    <div className="modal-layer no-drag" role="dialog" aria-modal="true" aria-label={isImport ? 'PDF 导入文献库' : isSummary ? 'AI 总结结果' : '翻译结果'}>
      <div className="ai-dialog">
        <header className="flex items-center gap-3 border-b border-white/50 px-5 py-4">
          <span className="ai-dialog-icon">{isImport ? <BookOpenCheck size={18} /> : isSummary ? <Sparkles size={18} /> : <Languages size={18} />}</span>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-slate-800">{isImport ? 'PDF 导入文献库' : isSummary ? 'AI 文献总结' : '中英文互译'}</h2>
            <p className="mt-0.5 truncate text-[10px] text-slate-400">{dialog.clip?.fileName || dialog.clip?.content.slice(0, 55)}</p>
          </div>
          <button type="button" className="icon-button" onClick={close} aria-label="关闭"><X size={16} /></button>
        </header>
        <div className="settings-scroll max-h-[calc(90vh-150px)] overflow-y-auto px-5 py-5">
          {dialog.loading && (
            <div className="grid min-h-[270px] place-items-center text-center">
              <div>
                <span className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-white/55 text-[var(--accent)]">
                  <LoaderCircle size={25} className="animate-spin" />
                </span>
                <p className="text-sm font-medium text-slate-700">{isImport ? '正在读取 PDF 并建立文献…' : '正在深度阅读…'}</p>
                <p className="mt-1 text-[11px] text-slate-400">{isImport ? '长文献会分段分析并综合总结' : '响应时间取决于你配置的模型服务'}</p>
              </div>
            </div>
          )}
          {dialog.error && (
            <div className="error-panel">
              <AlertCircle size={22} />
              <div>
                <h3>处理失败</h3>
                <p>{dialog.error}</p>
              </div>
            </div>
          )}
          {dialog.summary && (
            <div className="space-y-3">
              {isImport && (
                <div className="info-banner">
                  <BookOpenCheck size={16} />
                  <p>AI 总结已保存到文献库。该记录会长期保留，并可双击重新打开原 PDF。</p>
                </div>
              )}
              <ResultSection index="01" title="创新点" text={dialog.summary.innovation} />
              <ResultSection index="02" title="研究方法" text={dialog.summary.method} />
              <ResultSection index="03" title="综述总结" text={dialog.summary.overview} />
            </div>
          )}
          {dialog.translation && (
            <div>
              <div className="mb-3 flex items-center gap-2 text-[10px] font-medium tracking-wider text-slate-400">
                <span>{dialog.translation.sourceLanguage === 'zh' ? '中文' : 'ENGLISH'}</span>
                <span>→</span>
                <span>{dialog.translation.targetLanguage === 'zh' ? '中文' : 'ENGLISH'}</span>
              </div>
              <div className="result-section whitespace-pre-wrap text-[13px] leading-7 text-slate-700">
                {dialog.translation.translation}
              </div>
            </div>
          )}
        </div>
        {!dialog.loading && !dialog.error && (dialog.summary || dialog.translation) && (
          <footer className="flex gap-2 border-t border-white/50 px-5 py-4">
            <button type="button" className="secondary-button flex-1" onClick={() => void copyResult()}>
              {copied ? <Check size={14} /> : <Clipboard size={14} />}{copied ? '已复制' : '复制结果'}
            </button>
            <button type="button" className="primary-button flex-1" onClick={close}>完成</button>
          </footer>
        )}
      </div>
    </div>
  );
}

function ResultSection({ index, title, text }: { index: string; title: string; text: string }) {
  return (
    <section className="result-section">
      <div className="mb-2 flex items-center gap-2">
        <span className="result-index">{index}</span>
        <h3 className="text-xs font-semibold text-slate-700">{title}</h3>
      </div>
      <p className="whitespace-pre-wrap text-[12px] leading-6 text-slate-600">{text}</p>
    </section>
  );
}
