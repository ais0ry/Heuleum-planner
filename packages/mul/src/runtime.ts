/**
 * Local model runtimes. All speak an OpenAI-style chat API so the agent code is shared:
 * - llama.cpp server sidecar (desktop, bundled) — http://127.0.0.1:<port>/v1
 * - Ollama (desktop, if installed)              — http://127.0.0.1:11434/v1
 * - WebLLM (browser, WebGPU; WASM fallback)     — in-process
 * No user data leaves the device: every endpoint is loopback or in-process.
 */
import type { MulModelSize } from '@heuleum/core';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ToolSpec {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ChatOptions {
  tools?: ToolSpec[];
  /** Ask for a single JSON object as the reply. */
  json?: boolean;
  temperature?: number;
  signal?: AbortSignal;
  onToken?: (token: string) => void;
}

export interface ChatResult {
  content: string;
  toolCalls: ToolCall[];
}

export interface LlmRuntime {
  readonly id: string;
  available(): Promise<boolean>;
  chat(messages: ChatMessage[], opts?: ChatOptions): Promise<ChatResult>;
}

export interface ModelInfo {
  size: MulModelSize;
  label: string;
  gguf: { repo: string; file: string; bytes: number };
  webllm: string;
  ollama: string;
  approxDownload: string;
}

export const MODELS: Record<MulModelSize, ModelInfo> = {
  light: {
    size: 'light',
    label: 'Qwen2.5 1.5B Instruct',
    gguf: {
      repo: 'Qwen/Qwen2.5-1.5B-Instruct-GGUF',
      file: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
      bytes: 1_120_000_000,
    },
    webllm: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    ollama: 'qwen2.5:1.5b',
    approxDownload: '≈1.1 GB',
  },
  default: {
    size: 'default',
    label: 'Qwen2.5 3B Instruct',
    gguf: {
      repo: 'Qwen/Qwen2.5-3B-Instruct-GGUF',
      file: 'qwen2.5-3b-instruct-q4_k_m.gguf',
      bytes: 2_100_000_000,
    },
    webllm: 'Qwen2.5-3B-Instruct-q4f16_1-MLC',
    ollama: 'qwen2.5:3b',
    approxDownload: '≈2 GB',
  },
  smart: {
    size: 'smart',
    label: 'Qwen2.5 7B Instruct',
    gguf: {
      repo: 'Qwen/Qwen2.5-7B-Instruct-GGUF',
      file: 'qwen2.5-7b-instruct-q4_k_m.gguf',
      bytes: 4_680_000_000,
    },
    webllm: 'Qwen2.5-7B-Instruct-q4f16_1-MLC',
    ollama: 'qwen2.5:7b',
    approxDownload: '≈4.7 GB',
  },
};

const isLoopback = (url: string) =>
  /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//.test(url);

/** llama.cpp server and Ollama both expose `/v1/chat/completions`. */
export class OpenAiCompatRuntime implements LlmRuntime {
  constructor(
    readonly id: string,
    private readonly baseUrl: string,
    private readonly model: string,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {
    if (!isLoopback(baseUrl.endsWith('/') ? baseUrl : baseUrl + '/')) {
      throw new Error('Mul only talks to local models (loopback URLs).');
    }
  }

  async available() {
    try {
      const r = await this.fetchImpl(`${this.baseUrl}/models`, {
        signal: AbortSignal.timeout(1500),
      });
      return r.ok;
    } catch {
      return false;
    }
  }

  async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages,
      temperature: opts.temperature ?? 0.3,
      stream: Boolean(opts.onToken) && !opts.tools,
    };
    if (opts.tools?.length) body.tools = opts.tools;
    if (opts.json) body.response_format = { type: 'json_object' };

    const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: opts.signal ?? null,
    });
    if (!res.ok) throw new Error(`Model error ${res.status}`);

    if (body.stream && res.body) {
      let content = '';
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() ?? '';
        for (const line of lines) {
          const data = line.replace(/^data:\s*/, '').trim();
          if (!data || data === '[DONE]') continue;
          try {
            const tok = JSON.parse(data).choices?.[0]?.delta?.content ?? '';
            if (tok) {
              content += tok;
              opts.onToken?.(tok);
            }
          } catch {
            /* partial line */
          }
        }
      }
      return { content, toolCalls: [] };
    }

    const json = (await res.json()) as {
      choices: { message: { content: string | null; tool_calls?: ToolCall[] } }[];
    };
    const msg = json.choices[0]?.message;
    return { content: msg?.content ?? '', toolCalls: msg?.tool_calls ?? [] };
  }
}

export function ollamaRuntime(size: MulModelSize, fetchImpl?: typeof fetch) {
  return new OpenAiCompatRuntime(
    'ollama',
    'http://127.0.0.1:11434/v1',
    MODELS[size].ollama,
    fetchImpl,
  );
}

export function llamaCppRuntime(port: number, size: MulModelSize, fetchImpl?: typeof fetch) {
  return new OpenAiCompatRuntime(
    'llama.cpp',
    `http://127.0.0.1:${port}/v1`,
    MODELS[size].gguf.file,
    fetchImpl,
  );
}

export interface DownloadProgress {
  progress: number; // 0..1
  text: string;
}

type WebLlmEngine = {
  chat: {
    completions: {
      create(req: Record<string, unknown>): Promise<unknown>;
    };
  };
};

/** Browser runtime: WebLLM on WebGPU. Model is downloaded once and cached by the browser. */
export class WebLlmRuntime implements LlmRuntime {
  readonly id = 'webllm';
  private engine: Promise<WebLlmEngine> | null = null;

  /**
   * `createEngine` lets the app run WebLLM inside a Web Worker (so a download can be paused by
   * terminating the worker; cached shards are skipped on resume). Defaults to in-page.
   */
  constructor(
    private readonly size: MulModelSize,
    private readonly createEngine?: (
      modelId: string,
      onProgress: (r: { progress: number; text: string }) => void,
    ) => Promise<unknown>,
  ) {}

  static hasWebGpu() {
    return typeof navigator !== 'undefined' && 'gpu' in navigator;
  }

  static async isCached(size: MulModelSize): Promise<boolean> {
    try {
      const webllm = await import('@mlc-ai/web-llm');
      return await webllm.hasModelInCache(MODELS[size].webllm);
    } catch {
      return false;
    }
  }

  /** Starts (or resumes) the download. The browser cache makes resuming after a pause cheap. */
  load(onProgress?: (p: DownloadProgress) => void): Promise<WebLlmEngine> {
    this.engine ??= (async () => {
      const report = (r: { progress: number; text: string }) =>
        onProgress?.({ progress: r.progress, text: r.text });
      if (this.createEngine)
        return (await this.createEngine(MODELS[this.size].webllm, report)) as WebLlmEngine;
      const webllm = await import('@mlc-ai/web-llm');
      const engine = await webllm.CreateMLCEngine(MODELS[this.size].webllm, {
        initProgressCallback: report,
      });
      return engine as unknown as WebLlmEngine;
    })();
    this.engine.catch(() => (this.engine = null));
    return this.engine;
  }

  /** Drop the loaded engine (the app terminates its worker to pause a download). */
  reset() {
    this.engine = null;
  }

  async available() {
    return WebLlmRuntime.isCached(this.size);
  }

  async chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
    const engine = await this.load();
    const req: Record<string, unknown> = { messages, temperature: opts.temperature ?? 0.3 };
    if (opts.tools?.length) req.tools = opts.tools;
    if (opts.json) req.response_format = { type: 'json_object' };
    if (opts.onToken && !opts.tools) {
      req.stream = true;
      const stream = (await engine.chat.completions.create(req)) as AsyncIterable<{
        choices: { delta: { content?: string } }[];
      }>;
      let content = '';
      for await (const chunk of stream) {
        const tok = chunk.choices[0]?.delta.content ?? '';
        content += tok;
        if (tok) opts.onToken(tok);
      }
      return { content, toolCalls: [] };
    }
    const res = (await engine.chat.completions.create(req)) as {
      choices: { message: { content: string | null; tool_calls?: ToolCall[] } }[];
    };
    const msg = res.choices[0]?.message;
    return { content: msg?.content ?? '', toolCalls: msg?.tool_calls ?? [] };
  }
}

/** Extract the first JSON object from a model reply (small models wrap JSON in prose/fences). */
export function extractJson<T>(text: string): T | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1];
  const candidate = fenced ?? text;
  const start = candidate.search(/[[{]/);
  if (start < 0) return null;
  for (let end = candidate.length; end > start; end--) {
    const ch = candidate[end - 1];
    if (ch !== '}' && ch !== ']') continue;
    try {
      return JSON.parse(candidate.slice(start, end)) as T;
    } catch {
      /* keep shrinking */
    }
  }
  return null;
}
