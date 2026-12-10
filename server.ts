import {creativeReviewInstruction} from './src/utils/creativeAiReview';
import {getGeminiKey, installGeminiTools, callGeminiWithRetry} from './server/geminiTools';
import {installControlCenterRoutes} from './server/controlCenter/router';
import {defaultMcpClientManager} from './server/mcp/mcpClientManager';
import {defaultMcpMetricsService} from './server/mcp/mcpMetricsService';
import {installNotionRoutes} from './server/notion/router';
import {createCompanionApp} from './server/controlCenter/security/companionAuth';
import {enableMailboxPersistence} from './server/controlCenter/mailboxService';
import {enableWorkOrderPersistence} from './server/controlCenter/workOrderService';
import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer, type IncomingMessage } from 'http';
import { WebSocketServer } from 'ws';
import { GoogleGenAI, Type, Modality, LiveServerMessage } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MODELS = new Set([
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-4-argon',
]);

const reviewResponseSchema = {
  type: Type.OBJECT,
  properties: {
    overallSummary: {
      type: Type.STRING,
      description: '검수 결과에 대한 전체 총평 및 요약 (한국어)',
    },
    scoreOrStatus: {
      type: Type.STRING,
      description: '검수 상태 요약 배지 텍스트 (예: "교정 제안 3건", "설정 충돌 가능성 1건", "표현 제안 4건")',
    },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING, description: '항목 고유 식별자 (예: item-1)' },
          category: {
            type: Type.STRING,
            description: '분류 태그 (예: 맞춤법, 띄어쓰기, 오타, 문법 / 설정 충돌, 충돌 가능성 / 표현 다듬기, 어휘 대체)',
          },
          severity: {
            type: Type.STRING,
            description: '구분 코드: ERROR, CONFLICT, POSSIBILITY, SUGGESTION, GOOD 중 하나',
          },
          before: {
            type: Type.STRING,
            description: '원문에서 발췌한 대상 문장 또는 구절',
          },
          after: {
            type: Type.STRING,
            description: '수정 후 문장 또는 추천 대체 표현',
          },
          alternatives: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '추가로 고려할 수 있는 대체 표현 목록',
          },
          evidence: {
            type: Type.STRING,
            description: '설정 충돌 검사 시 대조한 아카이브 근거 설정 자료',
          },
          reason: {
            type: Type.STRING,
            description: '교정 이유, 설정 충돌 분석 근거 또는 표현 개선 효과 설명',
          },
        },
        required: ['id', 'category', 'severity', 'before', 'after', 'reason'],
      },
    },
    correctedFullText: {
      type: Type.STRING,
      description: '제안 사항이 반영된 참고용 전체 원고 텍스트',
    },
  },
  required: ['overallSummary', 'scoreOrStatus', 'items'],
};

function buildSystemInstruction(reviewType: string, categoryLabel: string): string {
  if (reviewType === 'SPELL_CHECK') {
    return [
      '당신은 사이버토끼OS 아카이브의 한국어 맞춤법·문법 전문 검수 AI입니다.',
      `검수 대상 분류: ${categoryLabel}`,
      '역할 및 규칙:',
      '1. 원고의 오타, 띄어쓰기, 맞춤법, 문법 오류를 정밀하게 찾아내어 수정 전(before)과 수정 후(after)를 명확히 비교해 제시하세요.',
      '2. 등장인물의 의도적인 캐릭터 말투(예: 시리아나의 쿨하고 간결한 반말 구어체 등), 작가의 문체, 그리고 사이버펑크·판타지 세계관 고유명사(엘리시움, 네오 에메랄드 섹터, OMNIS_CORE, 넷러너, 에테르 등)는 절대 오류로 간주하지 말고 원형 그대로 유지하세요.',
      '3. 각 항목의 category에는 "오타", "띄어쓰기", "맞춤법", "문법" 중 해당하는 값을 기입하고, severity는 "ERROR"로 설정하세요.',
      '4. 만약 교정할 오류가 전혀 없다면 items를 빈 배열로 두고 overallSummary에 맞춤법과 문법이 정확하다는 평가를 작성하세요.',
      '5. correctedFullText에는 캐릭터 말투를 보존하면서 맞춤법/띄어쓰기 교정만 반영한 참고용 전체 본문을 작성하세요.',
    ].join('\n');
  }

  if (reviewType === 'SETTING_CONFLICT') {
    return [
      '당신은 사이버토끼OS 세계관 아카이브의 설정 충돌 및 오류 감수(Lore Continuity) 전문 AI입니다.',
      `검수 대상 분류: ${categoryLabel}`,
      '역할 및 규칙:',
      '1. 제공된 [아카이브 기준 설정 자료](캐릭터 프로필, 외형, 장비, 말투, 세계관 개요, 엘리시움, 네오 에메랄드 섹터, 프로스트 대지, 하늘의 섬들, 연표/사건, 세력, 에테르·네온 법칙 등)를 면밀히 참고하세요.',
      '2. 선택한 원고의 내용과 기존 아카이브 설정 사이의 모순, 시대/연표 불일치, 캐릭터 외형·성격·장비 오류, 배경 및 물리 규칙 충돌을 탐지하세요.',
      '3. 문제가 되는 원고 문장(before)과 근거가 되는 아카이브 설정 자료(evidence)를 반드시 함께 명시하세요.',
      '4. 명백한 모순인 경우 severity를 "CONFLICT", category를 "설정 충돌"로 지정하세요.',
      '5. 설정 충돌 여부가 확실하지 않거나 의도적 연출/복선일 가능성이 있는 경우에는 반드시 severity를 "POSSIBILITY", category를 "충돌 가능성"으로 안내하세요.',
      '6. 만약 설정 충돌이나 의심되는 오류가 전혀 없다면, 원고의 핵심 문장이 기존 아카이브 설정과 어떻게 잘 부합하는지 severity "GOOD", category "설정 일치" 항목으로 1~2건 정리해 주세요.',
    ].join('\n');
  }

  return [
    '당신은 사이버토끼OS 아카이브의 문장 표현 다듬기(윤문) 전문 AI 에디터입니다.',
    `검수 대상 분류: ${categoryLabel}`,
    '역할 및 규칙:',
    '1. 원문의 본래 의미, 캐릭터의 개성 있는 말투, 사이버펑크·판타지 세계관의 고유 분위기를 해치지 않으면서 어색한 문장이나 단조로운 어휘를 더 자연스럽고 생동감 있게 다듬는 대체 표현을 제안하세요.',
    '2. 각 항목의 before에는 원문 문장/구절을, after에는 가장 추천하는 다듬은 표현을, alternatives에는 사용자가 선택할 수 있는 추가 대체 표현 1~2개를 배열로 제시하세요.',
    '3. category에는 "문장 다듬기", "어휘 대체", "분위기 강화", "호흡 개선" 등 구체적인 개선 유형을 적고, severity는 "SUGGESTION"으로 설정하세요.',
    '4. correctedFullText에는 추천 표현(after)을 반영한 자연스러운 전체 참고 원고를 작성하세요.',
  ].join('\n');
}

export async function startServer(options: {
  port?: number;
  host?: string;
  distPath?: string;
  desktopToken?: string;
  companionPort?: number;
  companionHost?: string;
  companionToken?: string;
} = {}) {
  const app = express();
  const PORT = options.port ?? (Number(process.env.PORT) || 3000);
  const companionToken = (options.companionToken ?? process.env.CYBERRABBIT_COMPANION_TOKEN ?? '').trim();
  const shouldStartCompanion = Boolean(companionToken) || options.companionPort !== undefined;
  const COMPANION_PORT = options.companionPort ?? (Number(process.env.CYBERRABBIT_COMPANION_PORT) || 3001);
  const COMPANION_HOST = options.companionHost ?? (process.env.CYBERRABBIT_COMPANION_HOST || '127.0.0.1');

  // Desktop requests carry a per-launch secret injected by the app's network session.
  if (options.desktopToken) {
    app.use((req, res, next) => {
      if (req.headers['x-magic-rabbit-desktop'] !== options.desktopToken) {
        res.status(403).json({ error: 'Desktop session required.' });
        return;
      }
      next();
    });
  }

  app.use((req, res, next) => {
    // Hashed Vite bundles are immutable; other static media revalidate via ETag instead of a full re-download.
    // API responses, index.html and version.json stay no-store so updates are always detected.
    if (process.env.NODE_ENV === 'production' && req.method === 'GET') {
      if (
        /^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(js|css|png|jpe?g|webp|svg|woff2?)$/i.test(req.path) ||
        /^\/fonts\/[^/]+\.woff2$/i.test(req.path)
      ) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        return next();
      }
      if (/^\/(assets|os-icons|icons|creative-ai)\/.+\.(png|jpe?g|webp|svg|mp4|wav|mp3|ico)$/i.test(req.path)) {
        res.setHeader('Cache-Control', 'no-cache');
        return next();
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));
  installGeminiTools(app);
  // 데스크톱 앱 실행에서만 우체통을 보관한다.
  if (options.desktopToken) {
    enableMailboxPersistence(process.env.CYBERRABBIT_PRIVATE_DIR || null);
    enableWorkOrderPersistence(process.env.CYBERRABBIT_PRIVATE_DIR || null);
  }
  installControlCenterRoutes(app);
  void defaultMcpMetricsService.captureBaseline();
  const notionService = installNotionRoutes(app);
  notionService.startScheduler(30_000);

  app.post('/api/gemini/review', async (req, res) => {
    try {
      const apiKey = getGeminiKey(req);
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(400).json({
          error: 'API 키를 입력해 주세요',
        });
        return;
      }

      const {
        model = 'gemini-3.8-flash',
        category = 'MAIN_STORY',
        reviewType = 'SPELL_CHECK',
        documentTitle = '제목 없는 문서',
        documentContent = '',
        archiveContext = '',
      } = req.body || {};

      if (!documentContent || typeof documentContent !== 'string' || !documentContent.trim()) {
        res.status(400).json({
          error: '검수할 문서 본문이 비어 있습니다. 본문이 있는 문서를 선택해 주세요.',
        });
        return;
      }

      const selectedModel = ALLOWED_MODELS.has(model) ? model : 'gemini-3.8-flash';
      const categoryLabel = category === 'WORLD' ? '세계관 설정' : category === 'SUB_STORY' ? '서브 스토리' : '메인 스토리';
      const creativeKind = req.body?.creativeReview;
      if (creativeKind && !['story', 'setting'].includes(creativeKind)) { res.status(400).json({ error: '지원하지 않는 검토 분류예요.' }); return; }
      let creativeInstruction: string | undefined;
      if (creativeKind) {
        if (documentContent.length > 20000) { res.status(400).json({ error: '본문은 20,000자까지 검토할 수 있어요.' }); return; }
        try { creativeInstruction = creativeReviewInstruction(creativeKind, req.body.reviewOptions); }
        catch { res.status(400).json({ error: '검토 옵션을 하나 이상 선택해 주세요.' }); return; }
      }
      const reviewTypeLabel =
        reviewType === 'SPELL_CHECK'
          ? '맞춤법 검사'
          : reviewType === 'SETTING_CONFLICT'
          ? '설정 충돌 및 오류 검사'
          : '표현 다듬기';

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const promptParts = [
        `[검수 요청 정보]`,
        `- 분류: ${categoryLabel}`,
        `- 검수 유형: ${reviewTypeLabel}`,
        `- 문서 제목: ${documentTitle}`,
        ``,
        `[검수 대상 원고 본문]`,
        documentContent.trim(),
      ];

      if (archiveContext && typeof archiveContext === 'string' && archiveContext.trim()) {
        promptParts.push(
          '',
          '[아카이브 기준 설정 자료 (캐릭터 / 세계관 / 행성 및 지역 / 사건 연표 / 세력 설정)]',
          archiveContext.trim()
        );
      }

      const response = await callGeminiWithRetry(ai, {
        model: selectedModel,
        contents: promptParts.join('\n'),
        config: {
          systemInstruction: creativeInstruction || buildSystemInstruction(reviewType, categoryLabel),
          responseMimeType: 'application/json',
          responseSchema: reviewResponseSchema,
        },
      });

      const rawText = (response.text ?? '{}').trim();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = {
          overallSummary: rawText || '검수 결과를 불러왔으나 구조화 파싱에 실패했습니다.',
          scoreOrStatus: '검수 완료',
          items: [],
          correctedFullText: documentContent,
        };
      }

      res.json({
        model: selectedModel,
        category,
        reviewType,
        documentTitle,
        result: parsed,
        summary: (parsed as any).overallSummary,
        items: ((parsed as any).items || []).map((item: any) => ({...item, originalText: item.before, suggestedText: item.after, evidenceLore: item.evidence, severity: ({ERROR: 'HIGH', CONFLICT: 'HIGH', POSSIBILITY: 'POSSIBILITY', SUGGESTION: 'LOW', GOOD: 'LOW'} as Record<string,string>)[item.severity] || 'MEDIUM'})),
      });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      const status = typeof errorObj?.status === 'number' ? errorObj.status : 500;
      const rawMessage = String(errorObj?.message || 'AI 검수 요청 처리 중 알 수 없는 오류가 발생했습니다.').replaceAll(getGeminiKey(req) || '\0', '[키 숨김]');

      if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(rawMessage)) {
        res.status(429).json({
          error: 'API 요청 한도(사용량 제한)를 초과했습니다. 잠시 후 다시 시도하거나 OS 상단 메뉴의 [시스템 도구 > AI 설정]에서 API 키를 확인해 주세요.',
          details: rawMessage,
        });
        return;
      }

      if (status === 403 || status === 401 || status === 400 || /PERMISSION_DENIED|API_KEY_INVALID|UNAUTHENTICATED/i.test(rawMessage)) {
        res.status(400).json({
          error: 'API 키를 입력해 주세요',
          details: rawMessage,
        });
        return;
      }

      if (status === 404 || /NOT_FOUND/i.test(rawMessage)) {
        res.status(404).json({
          error: '선택한 Gemini 모델을 찾을 수 없거나 현재 지원되지 않습니다. 다른 Gemini 모델을 선택해 주세요.',
          details: rawMessage,
        });
        return;
      }

      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: `Gemini API 검수 중 오류가 발생했습니다: ${rawMessage}`,
      });
    }
  });

  // --- Server-Sent Events (SSE) Streaming Endpoint ---
  app.post('/api/gemini/stream', async (req, res) => {
    try {
      const apiKey = getGeminiKey(req);
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(400).json({
          error: 'API 키를 입력해 주세요',
        });
        return;
      }

      const { model = 'gemini-3.8-flash', contents = 'Hello', systemInstruction } = req.body || {};
      const selectedModel = ALLOWED_MODELS.has(model) ? model : 'gemini-3.8-flash';

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      let clientDisconnected = false;
      req.on('close', () => {
        clientDisconnected = true;
      });

      const responseStream = await ai.models.generateContentStream({
        model: selectedModel,
        contents,
        config: systemInstruction ? { systemInstruction } : undefined,
      });

      for await (const chunk of responseStream) {
        if (clientDisconnected || res.writableEnded) break;
        if (chunk.text) {
          res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
        }
      }
      if (!clientDisconnected && !res.writableEnded) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
    } catch (err: any) {
      const errMsg = String(err?.message || 'Streaming request failed');
      console.warn('Gemini stream notice:', errMsg);
      if (!res.headersSent) {
        res.status(400).json({ error: 'API 키를 입력해 주세요' });
      } else if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: 'API 키를 입력해 주세요' })}\n\n`);
        res.end();
      }
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: __dirname,
      configFile: path.join(__dirname, 'vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = options.distPath || path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = createServer(app);

  // --- WebSocket Server for Live API ---
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/api/gemini/live',
    verifyClient: ({ req }: { req: IncomingMessage }) => !options.desktopToken || req.headers['x-magic-rabbit-desktop'] === options.desktopToken,
  });

  wss.on('connection', async (clientWs) => {
    const apiKey = process.env.GEMINI_API_KEY || '';
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      clientWs.send(JSON.stringify({ error: 'GEMINI_API_KEY is not configured on the server.' }));
      clientWs.close();
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    try {
      const session = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
          },
          systemInstruction: 'You are an AI assistant in CyberRabbit OS.',
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            for (const part of message.serverContent?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
              if (part.text) {
                clientWs.send(JSON.stringify({ text: part.text }));
              }
            }
            if (message.serverContent?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
          },
          onclose: () => {
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.close();
            }
          },
          onerror: (err) => {
            clientWs.send(JSON.stringify({ error: String(err) }));
          },
        },
      });

      clientWs.on('message', (data) => {
        try {
          const parsed = JSON.parse(data.toString());
          if (parsed.audio) {
            session.sendRealtimeInput({
              audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (parsed.text) {
            session.sendRealtimeInput({
              text: parsed.text,
            });
          }
        } catch (err) {
          console.error('Live ws input error:', err);
        }
      });

      clientWs.on('close', () => {
        session.close();
      });
    } catch (err: any) {
      clientWs.send(JSON.stringify({ error: err?.message || 'Live connection failed' }));
      clientWs.close();
    }
  });

  let companionServer: ReturnType<typeof createServer> | null = null;
  if (shouldStartCompanion) {
    const companionApp = createCompanionApp({
      companionToken,
      webDir: path.join(options.distPath || path.join(__dirname, 'dist'), 'companion'),
      getExtraSecrets: () => [process.env.GEMINI_API_KEY || '', options.desktopToken || ''].filter(Boolean),
    });
    installControlCenterRoutes(companionApp);
    companionServer = createServer(companionApp);
    (httpServer as ReturnType<typeof createServer> & { companionServer?: ReturnType<typeof createServer> }).companionServer =
      companionServer;
  }

  httpServer.on('close', () => {
    for (const client of wss.clients) {
      client.terminate();
    }
    notionService.stopScheduler();
    void defaultMcpClientManager.shutdownAll();
    wss.close();
    companionServer?.close();
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(PORT, options.host || '0.0.0.0', () => {
      httpServer.off('error', reject);
      resolve();
    });
  });

  if (companionServer) {
    // 컴패니언 포트를 열지 못해도 본체 실행은 계속합니다.
    await new Promise<void>((resolve) => {
      const onError = (err: Error) => {
        console.error(`[companion] 포트 ${COMPANION_PORT}를 열지 못했습니다: ${err.message}`);
        resolve();
      };
      companionServer!.once('error', onError);
      companionServer!.listen(COMPANION_PORT, COMPANION_HOST, () => {
        companionServer!.off('error', onError);
        resolve();
      });
    });
  }

  return httpServer;
}

if (process.env.CYBERRABBIT_DESKTOP !== '1') {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exitCode = 1;
  });
}
