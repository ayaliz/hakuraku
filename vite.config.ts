import { defineConfig, loadEnv, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Vite dev server adds Content-Encoding: gzip to .gz files, breaking pako.
// Block that header so .gz files are served as raw binary.
const serveGzRaw = (): Plugin => ({
    name: 'serve-gz-raw',
    configureServer(server) {
        server.middlewares.use((req, res, next) => {
            if (req.url?.match(/\.gz(\?|$)/)) {
                const orig = res.setHeader.bind(res);
                (res as any).setHeader = (name: string, value: unknown) => {
                    if (name.toLowerCase() === 'content-encoding') return res;
                    return orig(name, value as any);
                };
            }
            next();
        });
    },
});

export default defineConfig(async ({ mode, command }) => {
    const env = loadEnv(mode, process.cwd(), "");
    const devApiProxyTarget = env.VITE_DEV_API_PROXY_TARGET?.trim().replace(/\/$/, "");
    const umaMoeApiKey = env.UMAMOE_V3_API_KEY?.trim();
    const skillPreviewHandler = resolve('tools/local-cm16-skills.mjs');
    const skillPreview = command === 'serve' && env.LOCAL_CM16_SKILL_PREVIEW === '1' && existsSync(skillPreviewHandler) ? (await import(pathToFileURL(skillPreviewHandler).href)).default(process.cwd(), env.LOCAL_SIMDATA_PREVIEW === '1') : undefined;
    const previewHandler = resolve('tools/local-simdata-preview.mjs');
    const localPreview = command === 'serve' && env.LOCAL_SIMDATA_PREVIEW === '1' && existsSync(previewHandler)
        ? (await import(pathToFileURL(previewHandler).href)).default({ root: process.cwd(), apiKey: umaMoeApiKey, previewRoot: env.LOCAL_SIMDATA_PREVIEW_ROOT })
        : undefined;

    const apiProxy = devApiProxyTarget
        ? {
            "/api": {
                target: devApiProxyTarget,
                changeOrigin: true,
                secure: true,
            },
            "/healthz": {
                target: devApiProxyTarget,
                changeOrigin: true,
                secure: true,
            },
        }
        : undefined;

    return {
        plugins: [react(), serveGzRaw(), ...(skillPreview ? [skillPreview] : []), ...(localPreview ? [localPreview] : [])],
        base: env.VITE_BASE_PATH ?? '/',
        optimizeDeps: { entries: ['index.html'] },
        server: {
            proxy: apiProxy,
            watch: {
                ignored: [
                    (path: string) => /\/(tmp|docs|scripts|services|public|assets|umdb|logs|\.git|\.wrangler)(\/|$)/.test(path.replace(/\\/g, '/')),
                    '**/.git/**',
                    '**/.wrangler/**',
                    '**/dist/**',
                    '**/logs/**',
                    '**/tmp/**',
                    '**/docs/**',
                    '**/public/assets/**',
                    '**/public/data/**',
                    '**/assets/races/**',
                    '**/umdb/**',
                    '**/__pycache__/**',
                ],
            },
        },
        build: {
            chunkSizeWarningLimit: 700,
            rollupOptions: {
                output: {
                    manualChunks(id) {
                        if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/scheduler/') || id.includes('node_modules/react-router')) {
                            return 'react-vendor';
                        }
                        if (id.includes('node_modules/echarts') || id.includes('node_modules/zrender')) {
                            return 'echarts';
                        }
                        if (id.includes('node_modules/katex') || id.includes('node_modules/react-markdown') || id.includes('node_modules/remark-') || id.includes('node_modules/rehype-')) {
                            return 'markdown';
                        }
                    },
                },
            },
        },
    };
});
