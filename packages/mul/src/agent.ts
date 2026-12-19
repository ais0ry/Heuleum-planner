/** Chat assistant loop: model ↔ tools, bounded, streaming the final answer. */
import type { Language } from '@heuleum/core';
import { format } from 'date-fns';
import { systemPrompt } from './prompts';
import type { ChatMessage, LlmRuntime } from './runtime';
import { MulTools } from './tools';

export interface AgentEvent {
  kind: 'tool' | 'token' | 'done' | 'error';
  name?: string;
  text?: string;
}

export interface AgentOptions {
  runtime: LlmRuntime;
  tools: MulTools;
  lang: Language;
  history: ChatMessage[];
  input: string;
  now?: Date;
  maxSteps?: number;
  signal?: AbortSignal;
  onEvent?: (e: AgentEvent) => void;
}

export async function runAgent(
  opts: AgentOptions,
): Promise<{ reply: string; messages: ChatMessage[] }> {
  const now = opts.now ?? new Date();
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt(opts.lang, format(now, 'yyyy-MM-dd (EEEE) HH:mm')) },
    ...opts.history.filter((m) => m.role !== 'system').slice(-12),
    { role: 'user', content: opts.input },
  ];
  const specs = MulTools.specs();
  const maxSteps = opts.maxSteps ?? 6;

  for (let step = 0; step < maxSteps; step++) {
    const res = await opts.runtime.chat(messages, {
      tools: specs,
      signal: opts.signal,
      temperature: 0.2,
    });
    if (!res.toolCalls.length) {
      // Final answer. Re-request with streaming when the runtime didn't stream tool turns.
      const reply = res.content.trim();
      if (reply) {
        opts.onEvent?.({ kind: 'token', text: reply });
        opts.onEvent?.({ kind: 'done', text: reply });
        messages.push({ role: 'assistant', content: reply });
        return { reply, messages };
      }
      break;
    }
    messages.push({ role: 'assistant', content: res.content ?? '', tool_calls: res.toolCalls });
    for (const call of res.toolCalls) {
      opts.onEvent?.({ kind: 'tool', name: call.function.name });
      let result: unknown;
      try {
        const args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
        result = await opts.tools.execute(call.function.name, args);
      } catch (e) {
        result = { error: e instanceof Error ? e.message : String(e) };
      }
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: JSON.stringify(result).slice(0, 6000),
      });
    }
  }

  // Ran out of steps or got an empty reply: ask for a plain summary, streamed.
  const res = await opts.runtime.chat(
    [
      ...messages,
      { role: 'user', content: 'Summarise what you did or found in one or two sentences.' },
    ],
    { signal: opts.signal, onToken: (t) => opts.onEvent?.({ kind: 'token', text: t }) },
  );
  const reply = res.content.trim();
  opts.onEvent?.({ kind: 'done', text: reply });
  messages.push({ role: 'assistant', content: reply });
  return { reply, messages };
}
