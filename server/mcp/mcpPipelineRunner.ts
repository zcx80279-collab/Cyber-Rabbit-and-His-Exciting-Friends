import type { AIServiceId } from '../../src/modules/controlCenter/types/controlCenter.ts';
import type { McpToolInfo } from '../../src/modules/controlCenter/types/mcp.ts';
import { defaultMcpClientManager, type McpClientManager } from './mcpClientManager.ts';
import { isToolPermittedForAgent } from './mcpToolSelector.ts';

/**
 * Declarative sequential tool pipeline runner inspired by standardbeagle/slop-mcp (MIT).
 * Executes multi-step MCP tool chains inside the Node backend so intermediate results
 * never bounce through the LLM context window — saving tokens and latency with zero VM/eval risk.
 */

const MAX_CHAIN_STEPS = 8;
const MAX_CHAIN_TIMEOUT_MS = 60_000;
const MAX_STEP_RETURN_CHARS = 12_000;

export interface McpChainExtractOptions {
  grep?: string;
  headLines?: number;
  tailLines?: number;
  jsonPath?: string;
  maxChars?: number;
}

export interface McpChainStep {
  id: string;
  server: string;
  tool: string;
  args?: Record<string, unknown>;
  extract?: McpChainExtractOptions;
}

export interface McpChainInput {
  steps: McpChainStep[];
  returnStep?: string;
}

export interface McpChainRunResult {
  ok: boolean;
  finalOutput: string;
  stepSummaries: Array<{ id: string; server: string; tool: string; chars: number; fromCache: boolean }>;
  intermediateCharsSaved: number;
  error?: string;
}

function readJsonPath(obj: unknown, dotPath: string): unknown {
  const parts = dotPath.split('.').filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function applyExtractTransform(rawText: string, extract?: McpChainExtractOptions): string {
  if (!extract) return rawText;
  let text = rawText;

  if (extract.jsonPath) {
    try {
      const parsed = JSON.parse(text);
      const picked = readJsonPath(parsed, extract.jsonPath);
      text = typeof picked === 'string' ? picked : JSON.stringify(picked ?? null);
    } catch {
      // Keep original text if not valid JSON
    }
  }

  if (extract.grep) {
    const needle = extract.grep.toLowerCase();
    text = text
      .split(/\r?\n/)
      .filter((line) => line.toLowerCase().includes(needle))
      .join('\n');
  }

  if (typeof extract.headLines === 'number' && extract.headLines > 0) {
    text = text.split(/\r?\n/).slice(0, Math.round(extract.headLines)).join('\n');
  }

  if (typeof extract.tailLines === 'number' && extract.tailLines > 0) {
    const lines = text.split(/\r?\n/);
    text = lines.slice(-Math.round(extract.tailLines)).join('\n');
  }

  if (typeof extract.maxChars === 'number' && extract.maxChars > 0 && text.length > extract.maxChars) {
    text = text.slice(0, Math.round(extract.maxChars));
  }

  return text;
}

function resolveTemplateValue(
  value: unknown,
  stepOutputs: Map<string, { text: string; json: unknown }>
): unknown {
  if (typeof value === 'string') {
    return value.replace(/\{\{([a-zA-Z0-9_-]+)\.(text|json(?:\.[a-zA-Z0-9_.-]+)?)\}\}/g, (_match, stepId, field) => {
      const found = stepOutputs.get(stepId);
      if (!found) return '';
      if (field === 'text') return found.text;
      if (field === 'json') return JSON.stringify(found.json ?? null);
      if (field.startsWith('json.')) {
        const picked = readJsonPath(found.json, field.slice(5));
        return typeof picked === 'string' ? picked : JSON.stringify(picked ?? '');
      }
      return '';
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveTemplateValue(item, stepOutputs));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = resolveTemplateValue(v, stepOutputs);
    }
    return out;
  }
  return value;
}

export async function runMcpToolChain(params: {
  input: McpChainInput;
  serviceId: AIServiceId;
  permittedTools: McpToolInfo[];
  manager?: McpClientManager;
}): Promise<McpChainRunResult> {
  const manager = params.manager || defaultMcpClientManager;
  const steps = Array.isArray(params.input?.steps) ? params.input.steps : [];

  if (steps.length === 0) {
    return {
      ok: false,
      finalOutput: '',
      stepSummaries: [],
      intermediateCharsSaved: 0,
      error: '실행할 단계(steps)가 비어 있습니다.',
    };
  }
  if (steps.length > MAX_CHAIN_STEPS) {
    return {
      ok: false,
      finalOutput: '',
      stepSummaries: [],
      intermediateCharsSaved: 0,
      error: `연속 실행은 최대 ${MAX_CHAIN_STEPS}단계까지만 허용됩니다.`,
    };
  }

  const startedAt = Date.now();
  const stepOutputs = new Map<string, { text: string; json: unknown }>();
  const stepSummaries: McpChainRunResult['stepSummaries'] = [];
  let totalRawChars = 0;

  for (let i = 0; i < steps.length; i += 1) {
    if (Date.now() - startedAt > MAX_CHAIN_TIMEOUT_MS) {
      return {
        ok: false,
        finalOutput: '',
        stepSummaries,
        intermediateCharsSaved: 0,
        error: `연속 실행 전체 시간 제한(${MAX_CHAIN_TIMEOUT_MS}ms)을 초과했습니다.`,
      };
    }

    const step = steps[i];
    const stepId = String(step.id || `s${i + 1}`).trim();
    const serverId = String(step.server || '').trim();
    const toolName = String(step.tool || '').trim();

    // Enforce AI_ROLE_POLICIES and allowedAgents on every step
    const toolMeta = params.permittedTools.find(
      (t) => t.serverId === serverId && t.name === toolName
    );
    if (!toolMeta || !isToolPermittedForAgent(params.serviceId, toolMeta)) {
      return {
        ok: false,
        finalOutput: '',
        stepSummaries,
        intermediateCharsSaved: 0,
        error: `권한 거부: '${params.serviceId}' 에이전트는 '${serverId}.${toolName}' 도구를 실행할 수 없습니다.`,
      };
    }

    const resolvedArgs = resolveTemplateValue(step.args || {}, stepOutputs) as Record<string, unknown>;
    const result = await manager.callTool({
      serverId,
      toolName,
      args: resolvedArgs,
      serviceId: params.serviceId,
    });

    totalRawChars += result.text.length;
    const extractedText = applyExtractTransform(result.text, step.extract);
    let parsedJson: unknown = null;
    try {
      parsedJson = JSON.parse(extractedText);
    } catch {
      // Plain text output
    }

    stepOutputs.set(stepId, { text: extractedText, json: parsedJson });
    stepSummaries.push({
      id: stepId,
      server: serverId,
      tool: toolName,
      chars: result.text.length,
      fromCache: result.fromCache,
    });
  }

  const targetStepId =
    params.input.returnStep && stepOutputs.has(params.input.returnStep)
      ? params.input.returnStep
      : stepSummaries[stepSummaries.length - 1].id;

  const finalRaw = stepOutputs.get(targetStepId)?.text ?? '';
  const finalOutput =
    finalRaw.length > MAX_STEP_RETURN_CHARS
      ? `${finalRaw.slice(0, MAX_STEP_RETURN_CHARS)}\n...(최종 출력 일부 생략)`
      : finalRaw;

  const intermediateCharsSaved = Math.max(0, totalRawChars - finalOutput.length);
  manager.getMetrics().recordChainSavings(params.serviceId, intermediateCharsSaved);

  return {
    ok: true,
    finalOutput,
    stepSummaries,
    intermediateCharsSaved,
  };
}
