import Anthropic from "@anthropic-ai/sdk";
import { FORGE_SYSTEM_PROMPT } from "./systemPrompt.js";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = process.env.FORGE_MODEL || "claude-sonnet-5";

// messages: [{ role: "user"|"assistant", content: string }]
// Returns the raw assistant text (expected to be a JSON turn).
export async function runForge(messages) {
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: 1500,
    system: FORGE_SYSTEM_PROMPT,
    messages,
  });
  return res.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n");
}

// Tolerantly pull the JSON object out of the model's reply.
export function parseTurn(text) {
  let t = (text || "").trim();
  t = t.replace(/^```json/i, "").replace(/^```/, "").replace(/```$/, "").trim();
  const s = t.indexOf("{");
  const e = t.lastIndexOf("}");
  if (s >= 0 && e >= 0) t = t.slice(s, e + 1);
  return JSON.parse(t);
}
