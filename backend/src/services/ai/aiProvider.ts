import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';

export interface AiCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
}

export interface AiCompletionResponse {
  content: string;
  model: string;
}

export interface AiProvider {
  readonly name: string;
  isConfigured(): boolean;
  completeJson(req: AiCompletionRequest): Promise<AiCompletionResponse>;
}

/**
 * OpenAI-compatible provider supporting Grok (api.x.ai) or Groq fallback if configured.
 * Hidden behind AiProvider so swapping providers requires changing one adapter only.
 */
export class GrokAiProvider implements AiProvider {
  readonly name = 'grok';

  private resolveConfig(): { apiKey: string; baseUrl: string; model: string } {
    const grokKey = env.GROK_API_KEY.trim();
    const groqKey = env.GROQ_API_KEY.trim();

    if (grokKey) {
      return {
        apiKey: grokKey,
        baseUrl: env.GROK_BASE_URL.replace(/\/+$/, ''),
        model: env.GROK_MODEL || 'grok-3-mini',
      };
    }

    if (groqKey) {
      const usingDefaultBase = env.GROK_BASE_URL === 'https://api.x.ai/v1';
      return {
        apiKey: groqKey,
        baseUrl: usingDefaultBase
          ? 'https://api.groq.com/openai/v1'
          : env.GROK_BASE_URL.replace(/\/+$/, ''),
        model: env.GROK_MODEL === 'grok-3-mini' ? 'llama-3.3-70b-versatile' : env.GROK_MODEL,
      };
    }

    return {
      apiKey: '',
      baseUrl: env.GROK_BASE_URL.replace(/\/+$/, ''),
      model: env.GROK_MODEL || 'grok-3-mini',
    };
  }

  isConfigured(): boolean {
    return Boolean(this.resolveConfig().apiKey);
  }

  async completeJson(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    const { apiKey, baseUrl, model } = this.resolveConfig();
    if (!apiKey) {
      throw new AppError(
        'AI provider is not configured. Add GROK_API_KEY to backend/.env.',
        503
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          temperature: req.temperature ?? 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: req.systemPrompt },
            { role: 'user', content: req.userPrompt },
          ],
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new AppError(
          `AI provider returned HTTP ${response.status}: ${errBody.slice(0, 200)}`,
          502
        );
      }

      const data = (await response.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };

      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new AppError('AI provider returned an empty completion.', 502);
      }

      return {
        content,
        model: data.model || model,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new AppError('AI generation timed out. Please try again.', 504);
      }
      throw new AppError(
        err instanceof Error ? err.message : 'Failed to contact AI provider.',
        502
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

let activeAiProvider: AiProvider = new GrokAiProvider();

export function getAiProvider(): AiProvider {
  return activeAiProvider;
}

export function setAiProvider(provider: AiProvider): void {
  activeAiProvider = provider;
}
