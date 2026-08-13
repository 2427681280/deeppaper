import type { AiSummary, AppSettings, SettingsPatch, TranslationResult } from '../shared/types';

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

type ChatMessageContent =
  | string
  | Array<{ type?: string; text?: string }>
  | null;

interface ChatResponse {
  choices?: Array<{
    finish_reason?: string | null;
    message?: {
      content?: ChatMessageContent;
      reasoning_content?: string | null;
    };
  }>;
  error?: { message?: string };
}

const CHAT_TIMEOUT_MS = 120_000;
const MAX_CHAT_ATTEMPTS = 3;
const MAX_RETRY_TOKENS = 32_768;
const DOCUMENT_CHUNK_CHARS = 45_000;
const MAX_DOCUMENT_CHUNKS = 12;

export interface AiRuntimeConfig {
  aiEnabled: boolean;
  apiKey: string;
  baseUrl: string;
  model: string;
}

export class AiService {
  async test(config: AiRuntimeConfig): Promise<void> {
    await this.chat(config, [
      { role: 'system', content: 'You are a connection test. Reply only with OK.' },
      { role: 'user', content: 'ping' },
    ], false, 2048);
  }

  async summarize(config: AiRuntimeConfig, content: string): Promise<AiSummary> {
    const response = await this.chat(
      config,
      [
        {
          role: 'system',
          content:
            '你是严谨的学术文献助手。仅依据原文总结，不得编造。必须返回合法 JSON，不要 Markdown，键固定为 innovation、method、overview，值均为中文字符串。',
        },
        {
          role: 'user',
          content: `请分析下面的文献片段：\n\n${content.slice(0, 60_000)}`,
        },
      ],
      true,
      8192,
    );
    const parsed = parseJson(response) as Partial<AiSummary>;
    if (!parsed.innovation || !parsed.method || !parsed.overview) {
      throw new Error('模型返回的总结 JSON 缺少 innovation、method 或 overview 字段。');
    }
    return {
      innovation: String(parsed.innovation),
      method: String(parsed.method),
      overview: String(parsed.overview),
    };
  }

  async summarizeDocument(config: AiRuntimeConfig, content: string, title: string): Promise<AiSummary> {
    const chunks = splitDocument(content, DOCUMENT_CHUNK_CHARS);
    if (!chunks.length) throw new Error('PDF 中没有可供总结的文字。');
    if (chunks.length === 1) {
      return this.summarize(config, `文献标题：${title}\n\n${chunks[0]}`);
    }
    if (chunks.length > MAX_DOCUMENT_CHUNKS) {
      throw new Error(`PDF 文本过长（共 ${chunks.length} 个分析分段），当前最多支持 ${MAX_DOCUMENT_CHUNKS} 个分段，请拆分 PDF 后再导入。`);
    }

    const sectionSummaries: AiSummary[] = [];
    for (let index = 0; index < chunks.length; index += 1) {
      const section = await this.summarize(
        config,
        `文献标题：${title}\n这是全文第 ${index + 1}/${chunks.length} 部分。请只总结本部分，为稍后的全文综合提供依据。\n\n${chunks[index]}`,
      );
      sectionSummaries.push(section);
    }

    const digest = sectionSummaries.map((summary, index) => [
      `第 ${index + 1} 部分`,
      `创新点：${summary.innovation}`,
      `研究方法：${summary.method}`,
      `内容综述：${summary.overview}`,
    ].join('\n')).join('\n\n');
    return this.summarize(
      config,
      `文献标题：${title}\n下面是对全文各部分的逐段分析。请综合去重，形成覆盖整篇文献的最终总结。\n\n${digest}`,
    );
  }

  async translate(config: AiRuntimeConfig, content: string): Promise<TranslationResult> {
    const sourceLanguage = detectChinese(content) ? 'zh' : 'en';
    const targetLanguage = sourceLanguage === 'zh' ? 'en' : 'zh';
    const languageName = targetLanguage === 'zh' ? '简体中文' : 'English';
    const response = await this.chat(
      config,
      [
        {
          role: 'system',
          content: `你是专业学术翻译。将用户内容忠实、完整地翻译为${languageName}，保留术语、数字和段落结构。只返回 JSON：{"translation":"..."}。`,
        },
        { role: 'user', content: content.slice(0, 60_000) },
      ],
      true,
      8192,
    );
    const parsed = parseJson(response) as { translation?: string };
    if (!parsed.translation) throw new Error('模型未返回有效译文。');
    return { sourceLanguage, targetLanguage, translation: String(parsed.translation) };
  }

  private async chat(
    config: AiRuntimeConfig,
    messages: ChatMessage[],
    jsonMode: boolean,
    maxTokens: number,
  ): Promise<string> {
    if (!config.aiEnabled) throw new Error('请先在设置中启用 AI 功能。');
    if (!config.apiKey) throw new Error('请先配置 API Key。');
    if (!config.model.trim()) throw new Error('请配置模型名称。');

    const endpoint = completionEndpoint(config.baseUrl);
    let maxTokensForAttempt = maxTokens;
    let includeJsonResponseFormat = jsonMode;
    let lastEmptyReason = 'AI 服务返回了空内容。';

    for (let attempt = 0; attempt < MAX_CHAT_ATTEMPTS; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);
      const attemptMessages: ChatMessage[] = attempt === 0
        ? messages
        : [
            ...messages,
            {
              role: 'user',
              content: jsonMode
                ? 'The previous response was empty or incomplete. Return exactly one non-empty JSON object matching the requested schema. Do not return Markdown or explanatory text.'
                : 'The previous response did not contain a final answer. Return the final answer now.',
            },
          ];
      const body: Record<string, unknown> = {
        model: config.model,
        messages: attemptMessages,
        temperature: 0.2,
        max_tokens: maxTokensForAttempt,
      };
      if (includeJsonResponseFormat) body.response_format = { type: 'json_object' };
      const request = () => fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      try {
        let response = await request();
        let data = (await response.json().catch(() => ({}))) as ChatResponse;
        // Some compatible gateways implement chat completions but not the
        // optional JSON response_format field. The prompt still requires JSON,
        // so retry once without that extension when the gateway rejects it.
        if (!response.ok && response.status === 400 && 'response_format' in body) {
          delete body.response_format;
          includeJsonResponseFormat = false;
          response = await request();
          data = (await response.json().catch(() => ({}))) as ChatResponse;
        }
        if (!response.ok) {
          throw new Error(data.error?.message || `AI 服务返回 HTTP ${response.status}`);
        }

        const choice = data.choices?.[0];
        const finishReason = choice?.finish_reason ?? null;
        const content = messageContentToText(choice?.message?.content).trim();
        const reasoningContent = choice?.message?.reasoning_content?.trim() ?? '';

        if (finishReason === 'content_filter') {
          throw new Error('AI 服务拒绝了此内容，请更换文本后再试。');
        }
        if (finishReason === 'tool_calls') {
          throw new Error('AI 模型返回了工具调用而非文本，请更换模型后再试。');
        }
        if (content && finishReason !== 'length' && finishReason !== 'insufficient_system_resource') {
          return content;
        }

        if (finishReason === 'length') {
          lastEmptyReason = reasoningContent
            ? '模型的推理过程已用完输出 token，未生成完整最终答案。'
            : 'AI 输出达到 token 上限，未生成完整答案。';
        } else if (finishReason === 'insufficient_system_resource') {
          lastEmptyReason = 'AI 服务资源暂时不足，请求未完成。';
        } else if (reasoningContent) {
          lastEmptyReason = '模型只返回了 reasoning_content，未返回最终 content。';
        } else {
          lastEmptyReason = jsonMode
            ? 'AI 服务的 JSON 模式返回了空 content。'
            : 'AI 服务返回了空 content。';
        }

        // DeepSeek documents that JSON mode can occasionally return empty
        // content. Retry with the JSON-only prompt but without response_format;
        // also enlarge the budget for reasoning models whose CoT shares it.
        if (!content && jsonMode) includeJsonResponseFormat = false;
        maxTokensForAttempt = Math.min(maxTokensForAttempt * 2, MAX_RETRY_TOKENS);
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
          if (attempt === MAX_CHAT_ATTEMPTS - 1) {
            throw new Error('AI 请求超时，请检查网络或 Base URL。');
          }
          lastEmptyReason = 'AI 请求超时。';
          maxTokensForAttempt = Math.min(maxTokensForAttempt * 2, MAX_RETRY_TOKENS);
          continue;
        }
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    }

    throw new Error(`${lastEmptyReason} 已自动重试 ${MAX_CHAT_ATTEMPTS - 1} 次。`);
  }
}

export function completionEndpoint(baseUrl: string): string {
  const normalized = (baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  return normalized.endsWith('/chat/completions') ? normalized : `${normalized}/chat/completions`;
}

function parseJson(content: string): unknown {
  const cleaned = content
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error('模型返回内容不是有效 JSON。');
  }
}

function messageContentToText(content: ChatMessageContent | undefined): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((part) => !part.type || part.type === 'text')
    .map((part) => part.text ?? '')
    .join('');
}

function splitDocument(content: string, maxChars: number): string[] {
  const normalized = content.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return [];
  const paragraphs = normalized.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };
  for (const paragraph of paragraphs) {
    if (paragraph.length > maxChars) {
      flush();
      for (let offset = 0; offset < paragraph.length; offset += maxChars) {
        chunks.push(paragraph.slice(offset, offset + maxChars));
      }
      continue;
    }
    const candidate = current ? `${current}\n\n${paragraph}` : paragraph;
    if (candidate.length > maxChars) flush();
    current = current ? `${current}\n\n${paragraph}` : paragraph;
  }
  flush();
  return chunks;
}

function detectChinese(content: string): boolean {
  const chinese = (content.match(/[\u3400-\u9fff]/g) ?? []).length;
  const letters = (content.match(/[A-Za-z]/g) ?? []).length;
  return chinese > 0 && chinese >= letters * 0.15;
}

export function mergeAiDraft(settings: AppSettings, apiKey: string, draft: SettingsPatch): AiRuntimeConfig {
  return {
    aiEnabled: draft.aiEnabled ?? true,
    apiKey: draft.apiKey?.trim() || apiKey,
    baseUrl: draft.baseUrl?.trim() || settings.baseUrl,
    model: draft.model?.trim() || settings.model,
  };
}
