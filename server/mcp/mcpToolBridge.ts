import type { GoogleGenAI } from '@google/genai';
import { extractToolBlock } from '../controlCenter/adapters/gptSkills.ts';
import type { AIServiceId } from '../../src/modules/controlCenter/types/controlCenter.ts';
import type { McpSelectionPolicy, McpToolInfo } from '../../src/modules/controlCenter/types/mcp.ts';
import { defaultMcpClientManager, type McpClientManager } from './mcpClientManager.ts';
import { estimateTokens } from './mcpMetricsService.ts';
import { runMcpToolChain, type McpChainInput } from './mcpPipelineRunner.ts';
import {
  searchPermittedMcpTools,
  selectMcpToolsForPrompt,
  type McpToolSelectionResult,
} from './mcpToolSelector.ts';

export const META_TOOL_SEARCH = 'mcp_search_tools';
export const META_TOOL_CHAIN = 'mcp_run_chain';

const MAX_GEMINI_TOOL_TURNS = 8;

/**
 * Strips JSON Schema keywords unsupported by Gemini FunctionDeclaration parametersJsonSchema.
 */
export function sanitizeSchemaForGemini(schema: unknown): Record<string, unknown> {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return { type: 'object', properties: {} };
  }
  const src = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const allowedKeys = ['type', 'description', 'properties', 'required', 'items', 'enum', 'minimum', 'maximum'];
  for (const key of allowedKeys) {
    if (src[key] === undefined) continue;
    if (key === 'properties' && src.properties && typeof src.properties === 'object') {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(src.properties as Record<string, unknown>)) {
        props[pk] = sanitizeSchemaForGemini(pv);
      }
      out.properties = props;
    } else if (key === 'items') {
      out.items = sanitizeSchemaForGemini(src.items);
    } else {
      out[key] = src[key];
    }
  }
  if (!out.type) {
    out.type = out.properties ? 'object' : 'string';
  }
  return out;
}

export interface GeminiFunctionDeclarationLike {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
}

export interface PreparedMcpContext {
  selection: McpToolSelectionResult;
  declarations: GeminiFunctionDeclarationLike[];
  toolByFullName: Map<string, McpToolInfo>;
  naiveAllToolsSchemaTokens: number;
  selectedSchemaTokens: number;
}

function buildSearchMetaDeclaration(): GeminiFunctionDeclarationLike {
  return {
    name: META_TOOL_SEARCH,
    description:
      '연결된 MCP 서버에서 추가 도구를 키워드로 검색합니다. 현재 제공된 도구 목록에 원하는 도구가 없을 때만 호출하세요.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '찾고자 하는 작업 또는 도구 키워드' },
      },
      required: ['query'],
    },
  };
}

function buildChainMetaDeclaration(): GeminiFunctionDeclarationLike {
  return {
    name: META_TOOL_CHAIN,
    description:
      '여러 MCP 도구를 백엔드에서 순차 실행하고 중간 결과를 필터링해 최종 결과만 돌려받습니다. 중간 데이터가 클 때 토큰을 크게 절약합니다.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          description: '순차 실행할 도구 단계 배열 (최대 8단계)',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: '단계 ID (예: s1)' },
              server: { type: 'string', description: 'MCP 서버 ID' },
              tool: { type: 'string', description: 'MCP 도구 이름' },
              args: { type: 'object', description: '도구 인자 ({{s1.text}} 템플릿 치환 가능)' },
              extract: {
                type: 'object',
                description: '선택적 중간 결과 필터 (grep, headLines, tailLines, jsonPath, maxChars)',
              },
            },
            required: ['id', 'server', 'tool'],
          },
        },
        returnStep: { type: 'string', description: '최종 반환할 단계 ID (기본: 마지막 단계)' },
      },
      required: ['steps'],
    },
  };
}

export async function prepareMcpContextForAgent(params: {
  serviceId: AIServiceId;
  prompt: string;
  policy?: Partial<McpSelectionPolicy>;
  manager?: McpClientManager;
}): Promise<PreparedMcpContext> {
  const manager = params.manager || defaultMcpClientManager;
  const allTools = await manager.getAvailableToolsForAgent(params.serviceId);
  const selection = selectMcpToolsForPrompt({
    serviceId: params.serviceId,
    prompt: params.prompt,
    allTools,
    policy: params.policy,
  });

  const toolByFullName = new Map<string, McpToolInfo>();
  const declarations: GeminiFunctionDeclarationLike[] = [];

  for (const tool of selection.selectedTools) {
    toolByFullName.set(tool.fullName, tool);
    declarations.push({
      name: tool.fullName,
      description: `[${tool.serverName}] ${tool.description || tool.name}`,
      parametersJsonSchema: sanitizeSchemaForGemini(tool.inputSchema),
    });
  }

  if (selection.shouldIncludeChainTool) {
    declarations.push(buildChainMetaDeclaration());
  }
  if (selection.needsReactiveSearch) {
    declarations.push(buildSearchMetaDeclaration());
  }

  const naiveAllToolsSchemaTokens =
    selection.permittedTools.length > 0
      ? estimateTokens(
          JSON.stringify(
            selection.permittedTools.map((t) => ({
              name: t.fullName,
              description: t.description,
              inputSchema: t.inputSchema,
            }))
          )
        )
      : 0;

  const selectedSchemaTokens =
    declarations.length > 0 ? estimateTokens(JSON.stringify(declarations)) : 0;

  return {
    selection,
    declarations,
    toolByFullName,
    naiveAllToolsSchemaTokens,
    selectedSchemaTokens,
  };
}

async function executePreparedToolCall(params: {
  name: string;
  args: Record<string, unknown>;
  serviceId: AIServiceId;
  prepared: PreparedMcpContext;
  manager: McpClientManager;
}): Promise<string> {
  if (params.name === META_TOOL_SEARCH) {
    const query = String(params.args?.query || '').trim();
    const matches = searchPermittedMcpTools(
      params.serviceId,
      query,
      params.prepared.selection.permittedTools,
      10
    );
    if (matches.length === 0) {
      return '일치하는 추가 MCP 도구가 없습니다.';
    }
    return JSON.stringify(
      matches.map((t) => ({
        server: t.serverId,
        tool: t.name,
        fullName: t.fullName,
        description: t.description,
        inputSchema: t.inputSchema,
      }))
    );
  }

  if (params.name === META_TOOL_CHAIN) {
    const chainResult = await runMcpToolChain({
      input: params.args as unknown as McpChainInput,
      serviceId: params.serviceId,
      permittedTools: params.prepared.selection.permittedTools,
      manager: params.manager,
    });
    if (!chainResult.ok) {
      return `[MCP 연속 실행 실패] ${chainResult.error}`;
    }
    const summaryLine = chainResult.stepSummaries
      .map((s) => `${s.id}:${s.server}.${s.tool}(${s.chars}자${s.fromCache ? ',캐시' : ''})`)
      .join(' -> ');
    return `[연속 실행 완료: ${summaryLine}]\n${chainResult.finalOutput}`;
  }

  const direct =
    params.prepared.toolByFullName.get(params.name) ||
    params.prepared.selection.permittedTools.find((t) => t.fullName === params.name);

  if (!direct) {
    return `[MCP 오류] 허용되지 않았거나 존재하지 않는 도구입니다: ${params.name}`;
  }

  const res = await params.manager.callTool({
    serverId: direct.serverId,
    toolName: direct.name,
    args: params.args || {},
    serviceId: params.serviceId,
  });
  return res.text;
}

/**
 * Runs @google/genai generateContent with optional MCP Function Calling loop.
 * When `disableMcpTools` is true (e.g. Tosuni automated code review) or no tools match the prompt,
 * it runs a single plain generateContent call with zero MCP overhead.
 */
export async function runGeminiWithMcpTools(params: {
  ai: GoogleGenAI;
  model: string;
  promptText: string;
  rawUserPrompt: string;
  serviceId: AIServiceId;
  disableMcpTools?: boolean;
  manager?: McpClientManager;
}): Promise<{ text: string; mcpUsed: boolean }> {
  const manager = params.manager || defaultMcpClientManager;
  const metrics = manager.getMetrics();

  const prepared = params.disableMcpTools
    ? null
    : await prepareMcpContextForAgent({
        serviceId: params.serviceId,
        prompt: params.rawUserPrompt,
        manager,
      });

  const hasTools = Boolean(prepared && prepared.declarations.length > 0);
  if (!hasTools || !prepared) {
    const response = await params.ai.models.generateContent({
      model: params.model,
      contents: params.promptText,
    });
    const text = (response.text ?? '').trim();
    const usage = (response as unknown as {
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    }).usageMetadata;
    metrics.recordAgentCall({
      serviceId: params.serviceId,
      mcpEnabled: false,
      promptTokens: usage?.promptTokenCount ?? estimateTokens(params.promptText),
      completionTokens: usage?.candidatesTokenCount ?? estimateTokens(text),
      measurementMode: usage?.promptTokenCount ? 'exact' : 'estimated',
      naiveAllToolsSchemaTokens: prepared?.naiveAllToolsSchemaTokens ?? 0,
      selectedSchemaTokens: 0,
    });
    return { text, mcpUsed: false };
  }

  const contents: Array<Record<string, unknown>> = [
    { role: 'user', parts: [{ text: params.promptText }] },
  ];

  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let exactUsageSeen = false;
  let finalText = '';
  let mcpUsed = false;

  for (let turn = 0; turn < MAX_GEMINI_TOOL_TURNS; turn += 1) {
    const response = await params.ai.models.generateContent({
      model: params.model,
      contents: contents as never,
      config: {
        tools: [{ functionDeclarations: prepared.declarations as never }],
      },
    });

    const usage = (response as unknown as {
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    }).usageMetadata;
    if (usage?.promptTokenCount) {
      exactUsageSeen = true;
      totalPromptTokens += usage.promptTokenCount;
      totalCompletionTokens += usage.candidatesTokenCount ?? 0;
    }

    const fnCalls = (
      response as unknown as {
        functionCalls?: Array<{ name?: string; args?: Record<string, unknown> }>;
      }
    ).functionCalls;

    if (!fnCalls || fnCalls.length === 0) {
      finalText = (response.text ?? '').trim();
      break;
    }

    mcpUsed = true;
    const modelParts = fnCalls.map((fc) => ({
      functionCall: {
        name: fc.name || '',
        args: fc.args || {},
      },
    }));
    contents.push({ role: 'model', parts: modelParts });

    const responseParts: Array<Record<string, unknown>> = [];
    for (const fc of fnCalls) {
      const fnName = String(fc.name || '');
      let toolOutput: string;
      try {
        toolOutput = await executePreparedToolCall({
          name: fnName,
          args: (fc.args || {}) as Record<string, unknown>,
          serviceId: params.serviceId,
          prepared,
          manager,
        });
      } catch (err) {
        toolOutput = `[MCP 호출 오류] ${err instanceof Error ? err.message : String(err)}`;
      }
      responseParts.push({
        functionResponse: {
          name: fnName,
          response: { output: toolOutput },
        },
      });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  metrics.recordAgentCall({
    serviceId: params.serviceId,
    mcpEnabled: true,
    promptTokens: exactUsageSeen
      ? totalPromptTokens
      : estimateTokens(params.promptText) + prepared.selectedSchemaTokens,
    completionTokens: exactUsageSeen ? totalCompletionTokens : estimateTokens(finalText),
    measurementMode: exactUsageSeen ? 'exact' : 'estimated',
    naiveAllToolsSchemaTokens: prepared.naiveAllToolsSchemaTokens,
    selectedSchemaTokens: prepared.selectedSchemaTokens,
  });

  return { text: finalText, mcpUsed };
}

/**
 * Builds concise MCP instructions for GPT (which runs over siwc-local structured blocks).
 */
export async function buildGptMcpContext(
  prompt: string,
  manager: McpClientManager = defaultMcpClientManager,
  serviceId: AIServiceId = 'gpt'
): Promise<{ instructions: string; prepared: PreparedMcpContext }> {
  const prepared = await prepareMcpContextForAgent({
    serviceId,
    prompt,
    manager,
  });

  if (prepared.selection.selectedTools.length === 0) {
    return { instructions: '', prepared };
  }

  const formatCompactParams = (schema: Record<string, unknown>): string => {
    const props =
      schema && typeof schema.properties === 'object' && schema.properties !== null
        ? Object.keys(schema.properties as Record<string, unknown>)
        : [];
    if (props.length === 0) return '';
    const reqSet = new Set(Array.isArray(schema.required) ? schema.required.map(String) : []);
    const list = props.slice(0, 8).map((p) => (reqSet.has(p) ? `${p}*` : p));
    return ` (params: ${list.join(', ')})`;
  };

  const lines = [
    '[연결된 MCP 도구]',
    ...prepared.selection.selectedTools.map(
      (t) =>
        `- server="${t.serverId}", tool="${t.name}"${formatCompactParams(t.inputSchema)}: ${t.description || '(설명 없음)'}`
    ),
    '',
    'MCP 도구가 필요할 때는 답변 전체를 아래 ```mcp 블록 하나로만 작성하세요. 결과를 받은 뒤 이어서 답합니다.',
    '단일 호출:',
    '```mcp',
    '{"action":"call","server":"서버ID","tool":"도구이름","arguments":{}}',
    '```',
  ];

  if (prepared.selection.shouldIncludeChainTool) {
    lines.push(
      '연속 실행(중간 결과 토큰 절약):',
      '```mcp',
      '{"action":"chain","steps":[{"id":"s1","server":"서버ID","tool":"도구1","args":{}},{"id":"s2","server":"서버ID","tool":"도구2","args":{"input":"{{s1.text}}"}}],"returnStep":"s2"}',
      '```'
    );
  }
  if (prepared.selection.needsReactiveSearch) {
    lines.push(
      '추가 도구 검색:',
      '```mcp',
      '{"action":"search","query":"키워드"}',
      '```'
    );
  }

  return { instructions: lines.join('\n'), prepared };
}

export interface ParsedGptMcpCall {
  action: 'call' | 'chain' | 'search';
  server?: string;
  tool?: string;
  arguments?: Record<string, unknown>;
  steps?: McpChainInput['steps'];
  returnStep?: string;
  query?: string;
}

export function parseGptMcpCall(text: string): ParsedGptMcpCall | null {
  const body = extractToolBlock(text, 'mcp');
  if (body === null) return null;
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const action = parsed.action;
    if (action === 'call' && typeof parsed.server === 'string' && typeof parsed.tool === 'string') {
      return {
        action: 'call',
        server: parsed.server,
        tool: parsed.tool,
        arguments:
          parsed.arguments && typeof parsed.arguments === 'object'
            ? (parsed.arguments as Record<string, unknown>)
            : {},
      };
    }
    if (action === 'chain' && Array.isArray(parsed.steps)) {
      return {
        action: 'chain',
        steps: parsed.steps as McpChainInput['steps'],
        returnStep: typeof parsed.returnStep === 'string' ? parsed.returnStep : undefined,
      };
    }
    if (action === 'search' && typeof parsed.query === 'string') {
      return {
        action: 'search',
        query: parsed.query,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function runGptMcpCall(
  call: ParsedGptMcpCall,
  prepared: PreparedMcpContext,
  manager: McpClientManager = defaultMcpClientManager,
  serviceId: AIServiceId = 'gpt'
): Promise<string> {
  try {
    if (call.action === 'search') {
      return await executePreparedToolCall({
        name: META_TOOL_SEARCH,
        args: { query: call.query || '' },
        serviceId,
        prepared,
        manager,
      });
    }
    if (call.action === 'chain') {
      return await executePreparedToolCall({
        name: META_TOOL_CHAIN,
        args: { steps: call.steps || [], returnStep: call.returnStep },
        serviceId,
        prepared,
        manager,
      });
    }
    const serverId = call.server || '';
    const toolName = call.tool || '';
    const allowed = prepared.selection.permittedTools.find(
      (t) => t.serverId === serverId && t.name === toolName
    );
    if (!allowed) {
      return `[MCP 권한 거부] ${serviceId}에 허용되지 않았거나 존재하지 않는 도구입니다: ${serverId}.${toolName}`;
    }
    const res = await manager.callTool({
      serverId,
      toolName,
      args: call.arguments || {},
      serviceId,
    });
    return res.text;
  } catch (err: unknown) {
    return `[MCP 호출 오류] ${err instanceof Error ? err.message : String(err)}`;
  }
}
