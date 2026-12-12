import type { AIServiceId } from '../modules/controlCenter/types/controlCenter';

export interface DiaryAgentOption {
  id: AIServiceId;
  name: string;
  badge: string;
  description: string;
}

export const DIARY_AGENT_LIST: DiaryAgentOption[] = [
  { id: 'gpt', name: 'GPT (OpenAI)', badge: 'GPT', description: 'ChatGPT 로그인 / OpenAI 에이전트' },
  { id: 'gemini', name: 'Gemini (Google)', badge: 'Gemini', description: 'Google Gemini 에이전트' },
  { id: 'claude', name: 'Claude (Anthropic)', badge: 'Claude', description: 'Claude CLI / MCP 에이전트' },
  { id: 'tosuni', name: '토순이 (통합팀)', badge: '토순이', description: '사이버 토끼 OS 통합 AI' },
  { id: 'antigravity', name: 'Antigravity', badge: 'AGY', description: 'Antigravity IDE/CLI 에이전트' },
];

export type BrowserActionType =
  | 'navigate'
  | 'openTab'
  | 'selectTab'
  | 'closeTab'
  | 'suspendTab'
  | 'resumeTab'
  | 'click'
  | 'type'
  | 'pressKey'
  | 'scroll'
  | 'waitForText'
  | 'schedule';

export interface ParsedBrowserAction {
  action: BrowserActionType;
  args: Record<string, unknown>;
}

const ALLOWED_ACTIONS = new Set<BrowserActionType>([
  'navigate',
  'openTab',
  'selectTab',
  'closeTab',
  'suspendTab',
  'resumeTab',
  'click',
  'type',
  'pressKey',
  'scroll',
  'waitForText',
  'schedule',
]);

export function buildDiaryAgentSystemInstruction(context: {
  tabsSummary: string;
  snapshotText?: string;
}): string {
  return [
    '당신은 사이버 토끼 OS 다이어리 내장 브라우저를 도와주는 AI 비서입니다.',
    '사용자와 한국어로 친절하고 간결하게 대화하세요.',
    '사용자가 브라우저 조작(사이트 이동, 새 탭, 클릭, 글자 입력, 스크롤, 탭 일시정지)이나 예약 작업 추가를 요청하면,',
    '답변 안에 아래 형식의 ```browser-action 코드 블록을 포함할 수 있습니다(여러 개 가능):',
    '```browser-action',
    '{"action":"navigate","args":{"url":"https://www.notion.so/"}}',
    '```',
    '사용 가능한 action 목록:',
    '- navigate: {"url":"https://..."} 또는 {"action":"back"|"forward"|"reload"}',
    '- openTab: {"url":"https://..."}',
    '- selectTab: {"tabId":1}',
    '- suspendTab: {"tabId":1}',
    '- resumeTab: {"tabId":1}',
    '- click: {"ref":번호} (현재 화면 스냅샷의 [번호] 사용)',
    '- type: {"ref":번호,"text":"입력할 글자","clear":false,"submit":false}',
    '- pressKey: {"key":"Enter"}',
    '- scroll: {"direction":"down"|"up","amount":600}',
    '- schedule: {"title":"예약 이름","kind":"open_url"|"ai_prompt","url":"https://...","prompt":"지시 내용","scheduleType":"daily"|"once"|"interval","time":"09:00","intervalMinutes":30}',
    '주의: 사용자의 보안 설정에서 차단된 동작(삭제, 수정, 전송, 계정 변경, 비밀번호 입력 등)은 자동으로 차단됩니다.',
    '',
    '[현재 열린 탭 목록]',
    context.tabsSummary || '(열린 탭 없음)',
    ...(context.snapshotText ? ['', '[현재 활성 탭 화면 요약]', context.snapshotText.slice(0, 3500)] : []),
  ].join('\n');
}

export function parseBrowserActions(rawText: string): {
  displayText: string;
  actions: ParsedBrowserAction[];
} {
  const actions: ParsedBrowserAction[] = [];
  const regex = /```browser-action\s*([\s\S]*?)```/gi;
  const cleaned = String(rawText || '').replace(regex, (_match, jsonBody: string) => {
    try {
      const parsed = JSON.parse(jsonBody.trim());
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const action = String((item as Record<string, unknown>).action || '').trim() as BrowserActionType;
        if (!ALLOWED_ACTIONS.has(action)) continue;
        const args = (item as Record<string, unknown>).args;
        actions.push({
          action,
          args: args && typeof args === 'object' && !Array.isArray(args) ? (args as Record<string, unknown>) : {},
        });
      }
    } catch {
      // 잘못된 JSON 블록은 무시한다
    }
    return '';
  });

  return {
    displayText: cleaned.replace(/\n{3,}/g, '\n\n').trim(),
    actions,
  };
}

export function buildMcpConfigForAgent(
  agentId: AIServiceId,
  mcp: { url: string; token: string }
): { label: string; snippet: string } {
  if (agentId === 'gpt') {
    return {
      label: 'GPT / Codex CLI (config.toml)',
      snippet: [
        '[mcp_servers.cyber-rabbit-browser]',
        `url = "${mcp.url}"`,
        `http_headers = { Authorization = "Bearer ${mcp.token}" }`,
      ].join('\n'),
    };
  }
  return {
    label: '표준 MCP 설정 (mcp_config.json)',
    snippet: JSON.stringify(
      {
        mcpServers: {
          'cyber-rabbit-browser': {
            serverUrl: mcp.url,
            headers: { Authorization: `Bearer ${mcp.token}` },
          },
        },
      },
      null,
      2
    ),
  };
}
