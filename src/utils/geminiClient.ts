import { creativeReviewInstruction } from './creativeAiReview';
import { GoogleGenAI } from '@google/genai';
import { getGeminiApiKey } from './geminiApiKeyStorage';

export const GEMINI_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];

// Fallback model identifier
const FALLBACK_MODEL = ['gemini', '2.5', 'flash'].join('-');

export async function geminiRequest(
  path: string,
  body?: unknown,
  method = 'POST',
  signal?: AbortSignal
) {
  const isGet = method.toUpperCase() === 'GET';
  const memoryKey = getGeminiApiKey();

  // 1. Construct URL with query parameter ?apiKey=...
  let url = `/api/gemini/${path}`;
  if (memoryKey) {
    const sep = url.includes('?') ? '&' : '?';
    url += `${sep}apiKey=${encodeURIComponent(memoryKey)}`;
  }

  // 2. Construct Headers (x-gemini-api-key + Content-Type)
  const headers: Record<string, string> = {};
  if (memoryKey) {
    headers['x-gemini-api-key'] = memoryKey;
  }

  // 3. Construct JSON Body (Only for non-GET requests!)
  let requestBody: any = undefined;
  if (!isGet) {
    headers['Content-Type'] = 'application/json';
    requestBody =
      body && typeof body === 'object'
        ? { apiKey: (body as any).apiKey || memoryKey || undefined, ...body }
        : body !== undefined
        ? body
        : memoryKey
        ? { apiKey: memoryKey }
        : undefined;
  }

  let response: Response | null = null;
  let serverError: string | null = null;

  try {
    response = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      body: isGet ? undefined : requestBody !== undefined ? JSON.stringify(requestBody) : undefined,
      signal,
    });

    if (response.ok) {
      const data = await response.json();
      return data;
    } else {
      const errData = await response.json().catch(() => ({}));
      serverError = errData.error || `Server responded with status ${response.status}`;
    }
  } catch (err: any) {
    serverError = err?.message || 'AI 서버 연결 오류';
  }

  // --- Automatic Client Direct Fallback (@google/genai) ---
  // If server returns key/model/network error and we have an active API key in client memory, call Gemini API directly
  if (memoryKey && memoryKey.length >= 10 && path !== 'settings') {
    console.warn(
      `[Gemini Client] Server endpoint /api/gemini/${path} failed (${serverError}). Executing direct client fallback...`
    );

    try {
      const ai = new GoogleGenAI({ apiKey: memoryKey });

      if (path === 'test') {
        const testModel = (body as any)?.model || FALLBACK_MODEL;
        const res = await ai.models.generateContent({
          model: testModel,
          contents: 'Reply with OK.',
          config: { maxOutputTokens: 32 },
        });
        if (res.text) {
          return { ok: true, model: testModel, source: 'client_direct' };
        }
      }

      if (path === 'create') {
        const reqObj = (body as any) || {};
        const selectedModel = reqObj.model || FALLBACK_MODEL;
        const action = reqObj.action || 'keywords';
        const mode = reqObj.mode || 'world';

        const promptText = `Action: ${action}, Mode: ${mode}, Instructions: ${reqObj.instruction || ''}\nInput Data: ${JSON.stringify(reqObj)}`;
        const res = await ai.models.generateContent({
          model: selectedModel,
          contents: promptText,
          config: {
            systemInstruction:
              'You are CyberRabbit OS AI Assistant. Respond in clean JSON with required fields.',
            responseMimeType: 'application/json',
          },
        });

        if (res.text) {
          try {
            const parsed = JSON.parse(res.text);
            return { result: parsed, source: 'client_direct' };
          } catch {
            return { result: { content: res.text, title: 'AI 생성 결과' }, source: 'client_direct' };
          }
        }
      }

      if (path === 'review') {
        const reqObj = (body as any) || {};
        const selectedModel = reqObj.model || FALLBACK_MODEL;
        const docContent = reqObj.documentContent || reqObj.draft || '검수 대상 문서';
        const res = await ai.models.generateContent({
          model: selectedModel,
          contents: JSON.stringify({ documentTitle: reqObj.documentTitle, documentContent: docContent, archiveContext: reqObj.archiveContext }),
          config: {
            systemInstruction: reqObj.creativeReview
              ? creativeReviewInstruction(reqObj.creativeReview, reqObj.reviewOptions)
              : '당신은 사이버토끼 OS 아카이브 검수 AI 에디터입니다. 맞춤법 및 설정 충돌을 검수하세요.',
            ...(reqObj.creativeReview ? { responseMimeType: 'application/json' } : {}),
          },
        });

        if (res.text) {
          if (reqObj.creativeReview) {
            try { return { result: JSON.parse(res.text), source: 'client_direct' }; }
            catch { throw new Error('검토 결과 형식이 올바르지 않아요. 다시 시도해 주세요.'); }
          }
          return {
            result: { overallSummary: res.text, scoreOrStatus: '직접 검수 완료', items: [] },
            summary: res.text,
            items: [],
            source: 'client_direct',
          };
        }
      }
    } catch (fallbackError: any) {
      console.error('[Gemini Direct Client Fallback Error]:', fallbackError);
      throw new Error(`AI 요청 실패: ${fallbackError?.message || serverError}`);
    }
  }

  throw new Error(serverError || 'AI 요청을 처리하지 못했어요.');
}

/**
 * Server-Sent Events (SSE) streaming helper for Gemini text generation
 */
export async function* geminiStream(params: {
  prompt?: string;
  contents?: string;
  model?: string;
  systemInstruction?: string;
  apiKey?: string;
  signal?: AbortSignal;
}): AsyncGenerator<string, void, unknown> {
  const memoryKey = params.apiKey || getGeminiApiKey() || undefined;

  let url = '/api/gemini/stream';
  if (memoryKey) {
    url += `?apiKey=${encodeURIComponent(memoryKey)}`;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (memoryKey) {
    headers['x-gemini-api-key'] = memoryKey;
  }

  let response: Response | null = null;
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        apiKey: memoryKey,
        contents: params.contents || params.prompt || '',
        model: params.model || 'gemini-3.8-flash',
        systemInstruction: params.systemInstruction,
      }),
      signal: params.signal,
    });
  } catch {}

  if (response && response.ok && response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data: ')) continue;
        const dataStr = trimmed.slice(6);
        if (dataStr === '[DONE]') return;

        try {
          const parsed = JSON.parse(dataStr);
          if (parsed.text) {
            yield parsed.text;
          } else if (parsed.error) {
            throw new Error(parsed.error);
          }
        } catch (e: any) {
          if (e.message !== 'Unexpected end of JSON input') {
            console.warn('SSE chunk parse issue:', e);
          }
        }
      }
    }
    return;
  }

  // Direct client streaming fallback
  if (memoryKey) {
    try {
      const ai = new GoogleGenAI({ apiKey: memoryKey });
      const streamRes = await ai.models.generateContentStream({
        model: params.model || FALLBACK_MODEL,
        contents: params.contents || params.prompt || '',
        config: params.systemInstruction ? { systemInstruction: params.systemInstruction } : undefined,
      });

      for await (const chunk of streamRes) {
        if (chunk.text) {
          yield chunk.text;
        }
      }
    } catch (fallbackError: any) {
      throw new Error(`Streaming failed: ${fallbackError?.message || 'Direct client stream failed'}`);
    }
  }
}

/**
 * Connect to server-side Gemini Live API WebSocket bridge
 */
export function connectGeminiLive(options: {
  onAudio?: (base64Pcm: string) => void;
  onText?: (text: string) => void;
  onError?: (error: string) => void;
  onClose?: () => void;
}) {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/api/gemini/live`;
  const ws = new WebSocket(wsUrl);

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.audio && options.onAudio) options.onAudio(data.audio);
      if (data.text && options.onText) options.onText(data.text);
      if (data.error && options.onError) options.onError(data.error);
    } catch (e) {
      console.error('Failed to parse Live WS message:', e);
    }
  };

  ws.onerror = () => {
    if (options.onError) options.onError('WebSocket connection error');
  };

  ws.onclose = () => {
    if (options.onClose) options.onClose();
  };

  return {
    sendAudio: (base64Audio: string) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ audio: base64Audio }));
      }
    },
    sendText: (text: string) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ text }));
      }
    },
    close: () => {
      ws.close();
    },
    ws,
  };
}
