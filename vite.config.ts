import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {defineConfig, type Plugin} from 'vite';

interface BuildMetadata {
  version: string;
  buildId: string;
  builtAt: string;
}

function readPackageVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    return String(pkg.version || '1.0.1').trim() || '1.0.1';
  } catch {
    return '1.0.1';
  }
}

function createBuildMetadata(version = readPackageVersion()): BuildMetadata {
  const now = Date.now();
  return {
    version,
    buildId: `${version}-${now.toString(36)}`,
    builtAt: new Date(now).toISOString(),
  };
}

function createBuildMetaPlugin(initialMeta: BuildMetadata, isServe: boolean): Plugin {
  let activeMeta = initialMeta;

  const getCurrentMeta = (): BuildMetadata => {
    if (isServe) {
      const latestVersion = readPackageVersion();
      if (latestVersion !== activeMeta.version) {
        activeMeta = createBuildMetadata(latestVersion);
      }
    }
    return activeMeta;
  };

  return {
    name: 'cyberrabbit-build-meta',
    transformIndexHtml(html) {
      const meta = getCurrentMeta();
      const cleaned = html
        .replace(/<meta[^>]+name=["']cyberrabbit-(?:app-version|build-id|build-timestamp)["'][^>]*>\s*/gi, '');
      const tags = [
        `    <meta name="cyberrabbit-app-version" content="${meta.version}" />`,
        `    <meta name="cyberrabbit-build-id" content="${meta.buildId}" />`,
        `    <meta name="cyberrabbit-build-timestamp" content="${meta.builtAt}" />`,
      ].join('\n');
      return cleaned.replace('</head>', `${tags}\n  </head>`);
    },
    configureServer(server) {
      server.middlewares.use('/version.json', (_req, res) => {
        const meta = getCurrentMeta();
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.end(JSON.stringify(meta));
      });
    },
    generateBundle() {
      const meta = getCurrentMeta();
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(meta, null, 2) + '\n',
      });
    },
  };
}

export default defineConfig(({command}) => {
  const meta = createBuildMetadata();
  const isServe = command === 'serve';

  return {
    root: fileURLToPath(new URL('.', import.meta.url)),
    plugins: [
      react(),
      tailwindcss(),
      createBuildMetaPlugin(meta, isServe),
    ],
    define: {
      __APP_VERSION__: JSON.stringify(meta.version),
      // Keep dev `define` deterministic so Vite's optimizeDeps `configHash`/`browserHash`
      // does not change across dev server restarts (prevents duplicate React instances in lazy chunks).
      // Runtime `appUpdater.ts` falls back to `<meta name="cyberrabbit-build-*">` tags in dev.
      __APP_BUILD_ID__: JSON.stringify(isServe ? '' : meta.buildId),
      __APP_BUILD_TIMESTAMP__: JSON.stringify(isServe ? '' : meta.builtAt),
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': fileURLToPath(new URL('.', import.meta.url)),
      },
    },
    optimizeDeps: {
      holdUntilCrawlEnd: true,
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        '@google/genai',
        'firebase/app',
        'firebase/auth',
        '@capacitor/core',
        '@capacitor/app-launcher',
      ],
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('firebase')) return 'vendor-firebase';
            if (id.includes('motion') || id.includes('framer-motion')) return 'vendor-motion';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('react-dom') || id.includes('/react/')) return 'vendor-react';
            return undefined;
          },
        },
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      // Keep module cache invalidation active even when live updates are disabled.
      watch: { usePolling: true, interval: 1000 },
      headers: { 'Cache-Control': 'no-store' },
    },
  };
});
