import { toResponseInputItems } from 'openai/lib/responses/ResponseInputItems';
import type { ResponseInputItem, ResponseOutputItem } from 'openai/resources/responses/responses';

/**
 * The conversation of one session, kept on our side: requests go out with `store: false`, so
 * OpenAI keeps nothing between them and each request carries the whole history. Every item the
 * model returns is replayed in order, reasoning items with their encrypted content included, as
 * reasoning models need. When the API compacts the context, its compaction item stands for every
 * item before it, so the history keeps only the compaction item and what follows it.
 */
export class SessionHistory {
  private items: ResponseInputItem[] = [];

  /** A copy of the history, to send as a request's `input`. */
  toInput(): ResponseInputItem[] {
    return [...this.items];
  }

  addUserInput(text: string): void {
    this.items.push({ role: 'user', content: text });
  }

  addModelOutput(output: readonly ResponseOutputItem[]): void {
    const items = [...this.items, ...toResponseInputItems(output)];
    const latestCompaction = items.findLastIndex((item) => item.type === 'compaction');

    this.items = latestCompaction === -1 ? items : items.slice(latestCompaction);
  }

  addToolOutput(callId: string, output: string): void {
    this.items.push({ type: 'function_call_output', call_id: callId, output });
  }
}
