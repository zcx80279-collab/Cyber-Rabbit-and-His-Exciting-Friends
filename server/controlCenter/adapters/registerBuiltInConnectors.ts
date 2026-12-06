import { registerConnector } from './connectorRegistry.ts';
import { executeAntigravityConnector, probeAntigravityConnector } from './antigravityAdapter.ts';
import { executeCezarConnector, probeCezarConnector } from './cezarAdapter.ts';
import { executeClaudeConnector, probeClaudeConnector } from './claudeAdapter.ts';
import { executeGeminiConnector, probeGeminiConnector } from './geminiAdapter.ts';
import { executeGeminiWorkConnector, probeGeminiWorkConnector } from './geminiWorkAdapter.ts';
import { executeGptConnector, probeGptConnector } from './gptAdapter.ts';
import { executeTosuniConnector, probeTosuniConnector } from './tosuniAdapter.ts';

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
    serviceId: 'antigravity',
    probe: () => probeAntigravityConnector(),
    execute: (req) => executeAntigravityConnector(req),
  });

  registerConnector({
    serviceId: 'gemini_work',
    probe: (ctx) => probeGeminiWorkConnector(ctx?.geminiKey),
    execute: (req, ctx) => executeGeminiWorkConnector(req, ctx?.geminiKey),
  });

  registerConnector({
    serviceId: 'tosuni',
    probe: (ctx) => probeTosuniConnector(ctx?.tosuniKey),
    execute: (req, ctx) => executeTosuniConnector(req, ctx?.tosuniKey),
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
