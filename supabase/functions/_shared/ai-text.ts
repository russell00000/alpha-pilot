import { streamChatCompletion } from "npm:@lovable.dev/ai-gateway@0.1.21";
import type {} from "./ai-gateway/models.d.ts";

export const TEXT_MODEL = "google/gemini-3.8-flash" as const;
export type ChatTurn = { role: "system" | "user" | "assistant"; content: string };

// Streams to completion on the server (no timer-armed abort) and returns the full text.
export async function generateText(messages: ChatTurn[], opts: { maxTokens?: number; json?: boolean; reasoning?: "none" | "low" | "medium" }): Promise<string> {
  const stream = await streamChatCompletion({
    model: TEXT_MODEL,
    messages,
    ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
    // Reasoning tokens count against max_tokens on this model; keep them low so the cap covers the answer.
    reasoning_effort: opts.reasoning ?? "low",
    ...(opts.json ? { response_format: { type: "json_object" as const } } : {}),
  });
  let text = "";
  for await (const event of stream) {
    const piece = event.choices?.[0]?.delta?.content;
    if (typeof piece === "string") text += piece;
  }
  return text;
}
