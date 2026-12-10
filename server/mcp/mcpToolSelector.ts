import { AI_ROLE_POLICIES } from '../../src/modules/controlCenter/engine/aiRolePermissions.ts';
import type { AIServiceId } from '../../src/modules/controlCenter/types/controlCenter.ts';
import type { McpSelectionPolicy, McpToolInfo } from '../../src/modules/controlCenter/types/mcp.ts';

/**
 * Proactive task-based tool selector inspired by igiamronit/justbetter-mcp (MIT).
 * Uses lightweight in-process BM25 + Korean/English token & synonym matching (<2ms, 0 extra RAM)
 * combined with Cyber Rabbit OS role-permission guards (AI_ROLE_POLICIES).
 */

export const DEFAULT_MCP_SELECTION_POLICY: McpSelectionPolicy = {
  topK: 8,
  minScore: 0.15,
  enableChainTool: true,
  enableReactiveSearch: true,
};

const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ['파일', '문서', '폴더', '디렉터리', '경로', '읽기', '목록', 'file', 'files', 'folder', 'directory', 'dir', 'path', 'read', 'list', 'fs', 'filesystem', 'contents'],
  ['쓰기', '저장', '수정', '편집', '생성', 'write', 'save', 'edit', 'create', 'update', 'patch'],
  ['삭제', '제거', '지워', 'delete', 'remove', 'rm'],
  ['검색', '조사', '찾아', '조회', '웹', '인터넷', '확인', 'search', 'query', 'find', 'retrieve', 'get', 'list', 'web', 'fetch', 'browse', 'url', 'http'],
  ['노션', '페이지', '데이터베이스', '개발일지', '일지', '글', '본문', '내용', 'notion', 'page', 'pages', 'database', 'markdown', 'block', 'children', 'retrieve', 'search', 'query', 'wiki'],
  ['구글', '드라이브', '메일', '지메일', '캘린더', '일정', '시트', 'google', 'drive', 'gmail', 'mail', 'email', 'calendar', 'event', 'sheet', 'docs'],
  ['깃허브', '깃', '이슈', '풀리퀘', '커밋', '저장소', '버전', '최신', 'github', 'git', 'issue', 'pr', 'commit', 'commits', 'repo', 'repository', 'repositories', 'contents', 'file', 'search', 'branch'],
  ['시간', '날짜', '시계', '타임존', 'time', 'date', 'clock', 'timezone'],
  ['메모', '기억', '노트', '다이어리', '일기', 'memory', 'note', 'memo', 'diary', 'knowledge'],
  ['슬랙', '디스코드', '메시지', '알림', '채팅', 'slack', 'discord', 'message', 'notify', 'chat'],
  ['데이터', '디비', '쿼리', 'sql', 'db', 'sqlite', 'postgres', 'table', 'schema'],
];

const READ_INTENT_RE = /조회|검색|찾아|읽어|읽기|요약|정리|확인|목록|최신|버전|글|내용|본문|알려|보여|search|read|list|get|find|summary/i;
const WRITE_INTENT_RE = /(?:수정|작성|생성|추가|삭제|제거|편집|업데이트|바꿔|고쳐|올려|만들어)(?!\s*(?:금지|하지|않|불가))/i;
const READ_TOOL_NAME_RE = /(?:^|[_-])(read|get|list|search|query|retrieve|find|fetch|tree|info|markdown|children|contents|commits)(?:$|[_-])/i;

const SYNONYM_LOOKUP = new Map<string, string[]>();
for (const group of SYNONYM_GROUPS) {
  for (const word of group) {
    const existing = SYNONYM_LOOKUP.get(word) || [];
    for (const sibling of group) {
      if (sibling !== word && !existing.includes(sibling)) {
        existing.push(sibling);
      }
    }
    SYNONYM_LOOKUP.set(word, existing);
  }
}

const GITHUB_TOOL_REGEX = /\b(github|git_|pull_request|create_issue|push_files|create_branch|merge_pull|commit)\b/i;
const SHELL_EXEC_TOOL_REGEX = /\b(exec|execute_command|run_command|shell|bash|powershell|terminal|spawn)\b/i;
const FILE_WRITE_TOOL_REGEX = /\b(write_file|edit_file|create_file|delete_file|move_file|append_file|patch_file|remove_file)\b/i;

/**
 * Enforces AI_ROLE_POLICIES so MCP tools can never bypass an agent's deniedCapabilities or workPermissions.
 */
export function isToolPermittedForAgent(serviceId: AIServiceId, tool: McpToolInfo): boolean {
  const policy = AI_ROLE_POLICIES[serviceId];
  if (!policy) return true;

  const combined = `${tool.serverId} ${tool.serverName} ${tool.name} ${tool.description}`.toLowerCase();

  if (policy.deniedCapabilities.includes('github_access') && GITHUB_TOOL_REGEX.test(combined)) {
    return false;
  }
  if (
    (policy.deniedCapabilities.includes('computer_control') || !policy.defaultWorkPermissions.programExecution) &&
    SHELL_EXEC_TOOL_REGEX.test(tool.name)
  ) {
    return false;
  }
  if (
    (policy.deniedCapabilities.includes('direct_coding') || !policy.defaultWorkPermissions.fileWrite) &&
    FILE_WRITE_TOOL_REGEX.test(tool.name)
  ) {
    return false;
  }
  return true;
}

export function tokenizeForMcpSearch(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[^a-z0-9가-힣]+/g, ' ')
    .trim();
  if (!raw) return [];
  const words = raw.split(/\s+/).filter((w) => w.length >= 2);
  const tokens = new Set<string>();
  for (const w of words) {
    tokens.add(w);
    // Split Korean words with common particles (은/는/이/가/을/를/의/에/로/에서/으로)
    if (/[가-힣]{3,}/.test(w)) {
      const stripped = w.replace(/(에서|으로|에게|부터|까지|은|는|이|가|을|를|의|에|로|와|과|도|만)$/, '');
      if (stripped.length >= 2) {
        tokens.add(stripped);
      }
    }
  }
  return Array.from(tokens);
}

function expandWithSynonyms(tokens: string[]): Map<string, number> {
  const weights = new Map<string, number>();
  for (const token of tokens) {
    weights.set(token, Math.max(weights.get(token) ?? 0, 1.0));
    const synonyms = SYNONYM_LOOKUP.get(token);
    if (synonyms) {
      for (const syn of synonyms) {
        weights.set(syn, Math.max(weights.get(syn) ?? 0, 0.45));
      }
    }
  }
  return weights;
}

export interface ScoredMcpTool {
  tool: McpToolInfo;
  score: number;
}

export interface McpToolSelectionResult {
  permittedTools: McpToolInfo[];
  selectedTools: McpToolInfo[];
  scored: ScoredMcpTool[];
  needsReactiveSearch: boolean;
  shouldIncludeChainTool: boolean;
}

export function selectMcpToolsForPrompt(params: {
  serviceId: AIServiceId;
  prompt: string;
  allTools: McpToolInfo[];
  policy?: Partial<McpSelectionPolicy>;
}): McpToolSelectionResult {
  const policy: McpSelectionPolicy = {
    ...DEFAULT_MCP_SELECTION_POLICY,
    ...params.policy,
  };

  const permittedTools = params.allTools.filter((tool) =>
    isToolPermittedForAgent(params.serviceId, tool)
  );

  if (permittedTools.length === 0) {
    return {
      permittedTools: [],
      selectedTools: [],
      scored: [],
      needsReactiveSearch: false,
      shouldIncludeChainTool: false,
    };
  }

  const queryTokens = tokenizeForMcpSearch(params.prompt);
  if (queryTokens.length === 0) {
    return {
      permittedTools,
      selectedTools: [],
      scored: [],
      needsReactiveSearch: false,
      shouldIncludeChainTool: false,
    };
  }

  const expandedQuery = expandWithSynonyms(queryTokens);
  const docTokensList = permittedTools.map((tool) => {
    const schemaProps =
      tool.inputSchema &&
      typeof tool.inputSchema.properties === 'object' &&
      tool.inputSchema.properties !== null
        ? Object.keys(tool.inputSchema.properties as Record<string, unknown>).join(' ')
        : '';
    const nameTokens = tokenizeForMcpSearch(`${tool.serverId} ${tool.serverName} ${tool.name}`);
    const bodyTokens = tokenizeForMcpSearch(`${tool.description} ${schemaProps}`);
    return { tool, nameTokens, bodyTokens, all: [...nameTokens, ...bodyTokens] };
  });

  // Compute IDF across permitted tools
  const docCount = docTokensList.length;
  const df = new Map<string, number>();
  for (const doc of docTokensList) {
    const unique = new Set(doc.all);
    for (const term of unique) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const avgDocLen =
    docTokensList.reduce((acc, d) => acc + Math.max(1, d.all.length), 0) / Math.max(1, docCount);
  const k1 = 1.2;
  const b = 0.75;

  const isReadOnlyPrompt =
    READ_INTENT_RE.test(params.prompt) && !WRITE_INTENT_RE.test(params.prompt);

  const scored: ScoredMcpTool[] = [];
  for (const doc of docTokensList) {
    const tf = new Map<string, number>();
    for (const t of doc.nameTokens) {
      tf.set(t, (tf.get(t) ?? 0) + 2.2); // Name/server matches carry higher weight
    }
    for (const t of doc.bodyTokens) {
      tf.set(t, (tf.get(t) ?? 0) + 1.0);
    }

    const docLen = Math.max(1, doc.all.length);
    let rawScore = 0;

    for (const [qTerm, qWeight] of expandedQuery.entries()) {
      let freq = tf.get(qTerm) ?? 0;
      if (freq === 0 && qTerm.length >= 3) {
        // Substring fallback for compound tool names like "read_file" matching "file"
        for (const [docTerm, docFreq] of tf.entries()) {
          if (docTerm.includes(qTerm) || qTerm.includes(docTerm)) {
            freq += docFreq * 0.5;
          }
        }
      }
      if (freq <= 0) continue;
      const termDf = df.get(qTerm) ?? 1;
      const idf = Math.log(1 + (docCount - termDf + 0.5) / (termDf + 0.5));
      const bm25 = (freq * (k1 + 1)) / (freq + k1 * (1 - b + (b * docLen) / avgDocLen));
      rawScore += qWeight * idf * bm25;
    }

    // Apply read-only intent weighting so search/read/markdown tools are never crowded out by write/create tools.
    if (isReadOnlyPrompt && rawScore > 0) {
      const isSearchOrRead = READ_TOOL_NAME_RE.test(doc.tool.name);
      if (doc.tool.isMutation && !isSearchOrRead) {
        rawScore *= 0.25;
      } else if (isSearchOrRead) {
        rawScore *= 1.45;
      }
    }

    // Normalize score into a predictable range
    const normalized = rawScore / Math.max(1, Math.sqrt(queryTokens.length));
    if (normalized >= policy.minScore) {
      scored.push({ tool: doc.tool, score: Number(normalized.toFixed(4)) });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const selectedTools = scored.slice(0, Math.max(1, policy.topK)).map((s) => s.tool);

  const needsReactiveSearch =
    policy.enableReactiveSearch &&
    selectedTools.length > 0 &&
    permittedTools.length > selectedTools.length;

  const shouldIncludeChainTool =
    policy.enableChainTool &&
    selectedTools.length >= 2;

  return {
    permittedTools,
    selectedTools,
    scored,
    needsReactiveSearch,
    shouldIncludeChainTool,
  };
}

/**
 * Reactive on-demand tool search (called when the AI invokes `mcp_search_tools`).
 */
export function searchPermittedMcpTools(
  serviceId: AIServiceId,
  query: string,
  allTools: McpToolInfo[],
  limit = 10
): McpToolInfo[] {
  const result = selectMcpToolsForPrompt({
    serviceId,
    prompt: query,
    allTools,
    policy: { topK: limit, minScore: 0.05 },
  });
  return result.selectedTools;
}
