import OpenAI from "openai";
import { createModuleLogger } from "@/lib/logger";
import type { LLMProvider, LLMChatParams, LLMChatResult } from "./types";

const log = createModuleLogger("ai-openai");

export class OpenAIProvider implements LLMProvider {
  readonly name = "openai";
  private openai: OpenAI;

  constructor(client?: OpenAI) {
    if (client) {
      this.openai = client;
      return;
    }
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey || apiKey === "mock_key" || apiKey === "not-configured") {
      throw new Error("[OpenAIProvider] process.env.OPENAI_API_KEY is not defined or invalid");
    }
    this.openai = new OpenAI({ apiKey, maxRetries: 0, timeout: 95_000 });
  }

  async chat(
    params: LLMChatParams,
  ): Promise<LLMChatResult & { promptTokens?: number; completionTokens?: number }> {
    const startTime = Date.now();
    const model = params.model || "gpt-6.1-terra";

    const isReasoningModel =
      model.includes("o1") ||
      model.includes("o3") ||
      model.includes("o4") ||
      model.includes("gpt-5") ||
      model.includes("terra") ||
      model.includes("sol") ||
      model.includes("luna") ||
      model.includes("gpt-6");
    // 추론 모델은 내부 reasoning_tokens가 max_completion_tokens를 함께 소비하므로 출력 절단 방지를 위해 버퍼를 부여하되,
    // 소형 호출(<=600 토큰: 단문 코멘트·핀포인트 교정 등)의 과도한 토큰 예산 팽창을 방지한다.
    const requestedTokens = params.maxTokens ?? 2048;
    const isSmallRequest = requestedTokens <= 600;
    const firstTokenBudget = isReasoningModel
      ? isSmallRequest
        ? Math.min(Math.max(requestedTokens * 3, 1024), 2048)
        : Math.min(Math.max(requestedTokens * 3, 2560), 8192)
      : requestedTokens;
    const retryTokenBudget = isReasoningModel
      ? isSmallRequest
        ? Math.min(Math.max(firstTokenBudget * 2, 2048), 4096)
        : Math.min(Math.max(firstTokenBudget * 2, 5120), 12288)
      : requestedTokens;

    const attemptChat = async (tokenBudget: number) => {
      const requestBody: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
        model,
        messages: [
          { role: "system", content: params.systemPrompt },
          { role: "user", content: params.userPrompt },
        ],
        response_format: params.responseFormat === "json_object" ? { type: "json_object" } : undefined,
        ...(isReasoningModel ? {} : { temperature: params.temperature ?? 0.7 }),
        ...(isReasoningModel && params.reasoningEffort ? { reasoning_effort: params.reasoningEffort } : {}),
        max_completion_tokens: tokenBudget,
      };
      const response = await this.openai.chat.completions.create(
        requestBody,
        {
          signal: params.signal,
        }
      );
      return response;
    };

    try {
      let response = await attemptChat(firstTokenBudget);
      let content = response.choices[0]?.message?.content;

      // D12 + B-5: 빈 응답 시 추론 토큰 고갈 방지를 위해 상향된 예산으로 1회 재시도
      if (!content) {
        log.warn({ model, retryTokenBudget }, "[OpenAIProvider] Empty response, retrying once...");
        response = await attemptChat(retryTokenBudget);
        content = response.choices[0]?.message?.content;
      }

      if (!content) {
        throw new Error("OpenAI returned an empty response after retry");
      }

      return {
        content,
        tokens: response.usage?.total_tokens ?? 0,
        promptTokens: response.usage?.prompt_tokens,
        completionTokens: response.usage?.completion_tokens,
        model: response.model || model,
        provider: this.name,
        latencyMs: Date.now() - startTime,
      };
    } catch (error: unknown) {
      log.error(
        error instanceof Error ? error : new Error(String(error)),
        "[OpenAIProvider] Chat completion error",
        { model },
      );
      throw error;
    }
  }

  async embed(text: string): Promise<number[]> {
    try {
      const response = await this.openai.embeddings.create(
        {
          model: "text-embedding-3-small",
          input: text.slice(0, 8000),
        },
        {
          signal: AbortSignal.timeout(30_000),
        },
      );
      const embedding = response.data[0]?.embedding;
      if (!embedding) {
        throw new Error("OpenAI returned an empty embedding response");
      }
      return embedding;
    } catch (error: unknown) {
      log.error(
        error instanceof Error ? error : new Error(String(error)),
        "[OpenAIProvider] Embedding error",
      );
      throw error;
    }
  }
}
