/**
 * Real server-side tools for GPT (Research & Google Drive).
 * Strictly excludes coding, computer control, and local drive access.
 */

export interface WebSearchResultItem {
  title: string;
  snippet: string;
  url: string;
}

export interface WebSearchResponse {
  ok: boolean;
  query: string;
  provider: string;
  results: WebSearchResultItem[];
  errorMessage?: string;
}

/**
 * Free, no-API-key web research tool using Wikipedia OpenSearch + DuckDuckGo Instant Answer.
 */
export async function performWebSearch(query: string): Promise<WebSearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      ok: false,
      query: '',
      provider: 'none',
      results: [],
      errorMessage: '검색어가 비어 있습니다.',
    };
  }

  const results: WebSearchResultItem[] = [];

  // 1. DuckDuckGo Instant Answer API (free, no key)
  try {
    const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(trimmed)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetch(ddgUrl, {
      headers: { 'User-Agent': 'CyberRabbitOS/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        Heading?: string;
        AbstractText?: string;
        AbstractURL?: string;
        RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
      };
      if (data.AbstractText && data.AbstractURL) {
        results.push({
          title: data.Heading || trimmed,
          snippet: data.AbstractText,
          url: data.AbstractURL,
        });
      }
      if (Array.isArray(data.RelatedTopics)) {
        for (const topic of data.RelatedTopics.slice(0, 4)) {
          if (topic.Text && topic.FirstURL) {
            results.push({
              title: topic.Text.split(' - ')[0].slice(0, 80),
              snippet: topic.Text,
              url: topic.FirstURL,
            });
          }
        }
      }
    }
  } catch {
    // Fallback below
  }

  // 2. Wikipedia OpenSearch API (free, no key, Korean + English)
  if (results.length < 3) {
    const lang = /[가-힣]/.test(trimmed) ? 'ko' : 'en';
    try {
      const wikiUrl = `https://${lang}.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(trimmed)}&limit=5&namespace=0&format=json`;
      const res = await fetch(wikiUrl, {
        headers: { 'User-Agent': 'CyberRabbitOS/1.0' },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = (await res.json()) as [string, string[], string[], string[]];
        const titles = Array.isArray(data[1]) ? data[1] : [];
        const snippets = Array.isArray(data[2]) ? data[2] : [];
        const urls = Array.isArray(data[3]) ? data[3] : [];
        for (let i = 0; i < titles.length; i++) {
          if (titles[i] && urls[i]) {
            results.push({
              title: titles[i],
              snippet: snippets[i] || titles[i],
              url: urls[i],
            });
          }
        }
      }
    } catch {
      // Ignore fallback error
    }
  }

  return {
    ok: results.length > 0,
    query: trimmed,
    provider: 'duckduckgo+wikipedia',
    results: results.slice(0, 6),
    errorMessage: results.length === 0 ? '검색 결과를 찾지 못했습니다.' : undefined,
  };
}

export function shouldRunWebSearchForGpt(prompt: string): boolean {
  return /인터넷\s*검색|웹\s*검색|자료\s*조사|검색해|조사해|최신\s*정보|찾아봐/i.test(prompt);
}
