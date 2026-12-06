import { SYSTEM_PROMPT, buildUserPrompt, type ComplaintForAnalysis } from "./prompt";

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

type CallArgs = { apiKey: string; model: string; timeoutMs: number; complaint: ComplaintForAnalysis };
export type ProviderCall = (args: CallArgs) => Promise<string>;

async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (err) {
    const name = (err as Error).name;
    if (name === "TimeoutError" || name === "AbortError") throw new ProviderError(`Request timed out after ${timeoutMs} ms`);
    throw new ProviderError(`Network error: ${(err as Error).message}`);
  }
  const text = await res.text();
  if (!res.ok) {
    // Never echo the request (it contains the key in some providers' URLs); keep the provider's message short.
    let detail = text.slice(0, 300);
    try {
      const j = JSON.parse(text);
      detail = j?.error?.message ?? j?.message ?? detail;
    } catch {
      /* not JSON */
    }
    throw new ProviderError(`HTTP ${res.status}: ${String(detail).slice(0, 300)}`, res.status);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError("Provider returned a non-JSON HTTP body");
  }
}

/** OpenAI-compatible chat completions (OpenAI and Groq share this format). */
function openAiCompatible(baseUrl: string, supportsTemperature: (model: string) => boolean): ProviderCall {
  return async ({ apiKey, model, timeoutMs, complaint }) => {
    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserPrompt(complaint) },
      ],
      response_format: { type: "json_object" },
    };
    if (supportsTemperature(model)) body.temperature = 0.2;
    const data = (await postJson(`${baseUrl}/chat/completions`, { authorization: `Bearer ${apiKey}` }, body, timeoutMs)) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new ProviderError("Provider response had no message content");
    return content;
  };
}

export const callOpenAI = openAiCompatible("https://api.openai.com/v1", (m) => !/^(gpt-5|o\d)/i.test(m));
export const callGroq = openAiCompatible("https://api.groq.com/openai/v1", () => true);

export const callGemini: ProviderCall = async ({ apiKey, model, timeoutMs, complaint }) => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const data = (await postJson(
    url,
    { "x-goog-api-key": apiKey },
    {
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: buildUserPrompt(complaint) }] }],
      generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
    },
    timeoutMs,
  )) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("");
  if (!text) throw new ProviderError("Gemini response had no text content");
  return text;
};

export const PROVIDERS: Record<"openai" | "gemini" | "groq", ProviderCall> = {
  openai: callOpenAI,
  gemini: callGemini,
  groq: callGroq,
};
