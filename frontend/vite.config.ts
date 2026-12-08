import { defineConfig, loadEnv } from 'vite';

/** Keeps API and configuration requests same-origin while developing the frontend. */
export default defineConfig(({ mode }) => {
  const { WORKSPACE_BACKEND_URL: target } = loadEnv(mode, process.cwd(), 'WORKSPACE_BACKEND_URL');
  if (target) {
    const backend = new URL(target);
    if (!['http:', 'https:'].includes(backend.protocol) || backend.href !== `${backend.origin}/`) {
      throw new Error('WORKSPACE_BACKEND_URL must be an HTTP(S) origin.');
    }
  }

  // Match the Cognito development callback and let CloudFront see its expected Host header.
  const proxy = target ? { '^/(?:api/|config\\.json$)': { target, changeOrigin: true } } : undefined;
  return { server: { port: 5173, strictPort: true, proxy } };
});
