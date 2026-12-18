import { LlmProvider, ProviderCapabilities, ProviderError, RetryPolicy } from '../ports/providers.js';

export function repairJsonOutsideStrings(raw: string): string {
  const noCtrl = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < noCtrl.length; i++) {
    const ch = noCtrl[i]!;
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        // skip CR inside JSON string
      } else {
        out += ch;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '/' && noCtrl[i + 1] === '/') {
      while (i < noCtrl.length && noCtrl[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && noCtrl[i + 1] === '*') {
      i += 2;
      while (i < noCtrl.length && !(noCtrl[i] === '*' && noCtrl[i + 1] === '/')) i++;
      i += 1;
    } else {
      out += ch;
    }
  }

  // Strip duplicate commas & trailing commas outside strings, and quote unquoted keys
  let prev = '';
  let cur = out;
  while (cur !== prev) {
    prev = cur;
    cur = cur
      .replace(/,\s*,+/g, ',')
      .replace(/,\s*([}\]])/g, '$1');
  }
  return cur
    .replace(/([{,]\s*)'([A-Za-z_][A-Za-z0-9_]*)'\s*:/g, '$1"$2":')
    .replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":');
}

export class OpenAiCompatibleLlmAdapter implements LlmProvider {
  readonly name = 'openai-compatible-llm';
  readonly capabilities: ProviderCapabilities = {};

  constructor(
    private readonly config: {
      apiKey?: string;
      baseUrl?: string;
      model?: string;
    } = {}
  ) {}

  async generateStructured<T>(input: {
    prompt: string;
    schemaName: string;
    policy?: RetryPolicy;
  }): Promise<T> {
    const apiKey = this.config.apiKey ?? process.env.LLM_API_KEY;
    const baseUrl = this.config.baseUrl ?? process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1';
    const model = this.config.model ?? process.env.LLM_MODEL ?? 'gpt-4o-mini';

    if (!apiKey) {
      throw new ProviderError(
        'AUTH_OR_CONFIG_ERROR',
        this.name,
        'Missing LLM_API_KEY environment variable. Configure credentials before calling production LLM.'
      );
    }

    const timeoutMs = input.policy?.timeoutMs ?? 30000;
    const maxRetries = input.policy?.maxRetries ?? 5;
    const baseBackoffMs = input.policy?.backoffMs ?? 1500;

    let lastErr: unknown;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: input.prompt }],
            response_format: { type: 'json_object' }
          }),
          signal: controller.signal
        });

        if (res.status === 429) {
          throw new ProviderError('RATE_LIMITED_429', this.name, 'LLM rate limit exceeded (429)');
        }
        if (res.status === 401 || res.status === 403) {
          throw new ProviderError('AUTH_OR_CONFIG_ERROR', this.name, `LLM auth failed (${res.status})`);
        }
        if (res.status >= 500) {
          const errBody = await res.text().catch(() => '');
          throw new ProviderError(
            'RETRYABLE_TRANSIENT',
            this.name,
            `LLM server error (${res.status})${errBody ? `: ${errBody.slice(0, 180)}` : ''}`
          );
        }
        if (!res.ok) {
          throw new ProviderError('FATAL_PROVIDER_ERROR', this.name, `LLM HTTP error (${res.status})`);
        }

        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
        };
        const choice = json.choices?.[0];
        const finishReason = choice?.finish_reason;
        const rawContent = choice?.message?.content;
        if (!rawContent) {
          throw new ProviderError(
            'VALIDATION_ERROR',
            this.name,
            `Empty LLM response content for ${input.schemaName} (finish_reason=${finishReason ?? 'unknown'})`,
          );
        }

        const cleaned = rawContent
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();

        const tryParse = (candidate: string): T => JSON.parse(candidate) as T;
        try {
          return tryParse(cleaned);
        } catch (firstErr) {
          const firstBrace = cleaned.indexOf('{');
          const lastBrace = cleaned.lastIndexOf('}');
          if (firstBrace >= 0 && lastBrace > firstBrace) {
            const sliced = cleaned.slice(firstBrace, lastBrace + 1);
            try {
              return tryParse(sliced);
            } catch {
              const repaired = repairJsonOutsideStrings(sliced);
              try {
                return tryParse(repaired);
              } catch (repairErr) {
                if (finishReason === 'length') {
                  throw new ProviderError(
                    'RETRYABLE_TRANSIENT',
                    this.name,
                    `LLM JSON truncated (finish_reason=length) for ${input.schemaName}`,
                    repairErr,
                  );
                }
                const errMsg = repairErr instanceof Error ? repairErr.message : String(repairErr);
                const posMatch = errMsg.match(/position\s+(\d+)/i);
                const pos = posMatch ? Number(posMatch[1]) : -1;
                const snippet =
                  pos >= 0
                    ? ` | near: ${repaired.slice(Math.max(0, pos - 60), pos + 60).replace(/\s+/g, ' ')}`
                    : '';
                throw new ProviderError(
                  'VALIDATION_ERROR',
                  this.name,
                  `LLM returned invalid JSON for ${input.schemaName} (finish_reason=${finishReason ?? 'unknown'}): ${errMsg}${snippet}`,
                  repairErr,
                );
              }
            }
          }
          if (finishReason === 'length') {
            throw new ProviderError(
              'RETRYABLE_TRANSIENT',
              this.name,
              `LLM JSON truncated (finish_reason=length) for ${input.schemaName}`,
              firstErr,
            );
          }
          const errMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
          throw new ProviderError(
            'VALIDATION_ERROR',
            this.name,
            `LLM returned invalid JSON for ${input.schemaName} (finish_reason=${finishReason ?? 'unknown'}): ${errMsg}`,
            firstErr,
          );
        }
      } catch (err) {
        if (err instanceof ProviderError) {
          lastErr = err;
        } else if (err instanceof Error && err.name === 'AbortError') {
          lastErr = new ProviderError('RETRYABLE_TRANSIENT', this.name, `LLM request timed out after ${timeoutMs}ms`, err);
        } else {
          lastErr = new ProviderError('RETRYABLE_TRANSIENT', this.name, 'LLM network/transient error', err);
        }

        const retryable =
          lastErr instanceof ProviderError &&
          (lastErr.category === 'RETRYABLE_TRANSIENT' ||
            lastErr.category === 'RATE_LIMITED_429' ||
            (lastErr.category === 'VALIDATION_ERROR' && attempt < 2));
        if (!retryable || attempt === maxRetries) {
          throw lastErr;
        }
        const delayMs = Math.min(12000, baseBackoffMs * Math.pow(2, attempt)) + Math.floor(Math.random() * 300);
        await new Promise((r) => setTimeout(r, delayMs));
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr;
  }
}

export class MockTestLlmProvider implements LlmProvider {
  readonly name = 'mock-test-llm';
  readonly capabilities: ProviderCapabilities = {};
  public calls = 0;

  constructor(private readonly handler: (callIndex: number, prompt: string) => unknown) {}

  async generateStructured<T>(input: { prompt: string; schemaName: string; policy?: RetryPolicy }): Promise<T> {
    this.calls += 1;
    return this.handler(this.calls, input.prompt) as T;
  }
}
