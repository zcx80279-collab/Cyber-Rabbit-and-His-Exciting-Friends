import { registerConnector } from './connectorRegistry.ts';
import { executeAiderConnector, probeAiderConnector } from './aiderAdapter.ts';
import { executeAntigravityConnector, probeAntigravityConnector } from './antigravityAdapter.ts';
import { executeCezarConnector, probeCezarConnector } from './cezarAdapter.ts';
import { executeClaudeConnector, probeClaudeConnector } from './claudeAdapter.ts';
import { executeCodexConnector, probeCodexConnector } from './codexAdapter.ts';
import { executeGeminiConnector, probeGeminiConnector } from './geminiAdapter.ts';
import { executeGeminiWorkConnector, probeGeminiWorkConnector } from './geminiWorkAdapter.ts';
import { executeGptConnector, probeGptConnector } from './gptAdapter.ts';

let registered = false;

export function registerBuiltInConnectors(): void {
  if (registered) return;
  registered = true;

  registerConnector({
    serviceId: 'gpt',
    probe: () => probeGptConnector(),
    execute: (req) => executeGptConnector(req),
  });

  registerConnector({
    serviceId: 'gemini',
    probe: (ctx) => probeGeminiConnector(ctx?.geminiKey),
    execute: (req, ctx) => executeGeminiConnector(req, ctx?.geminiKey),
  });

  registerConnector({
    serviceId: 'codex',
    probe: () => probeCodexConnector(),
    execute: (req) => executeCodexConnector(req),
  });

  registerConnector({
    serviceId: 'antigravity',
    probe: () => probeAntigravityConnector(),
    execute: (req) => executeAntigravityConnector(req),
  });

  registerConnector({
    serviceId: 'aider',
    probe: () => probeAiderConnector(),
    execute: (req) => executeAiderConnector(req),
  });

  registerConnector({
    serviceId: 'gemini_work',
    probe: (ctx) => probeGeminiWorkConnector(ctx?.geminiKey),
    execute: (req, ctx) => executeGeminiWorkConnector(req, ctx?.geminiKey),
  });

  registerConnector({
    serviceId: 'claude',
    probe: () => probeClaudeConnector(),
    execute: (req) => executeClaudeConnector(req),
  });

  registerConnector({
    serviceId: 'cezar',
    probe: () => probeCezarConnector(),
    execute: (req) => executeCezarConnector(req),
  });
}
