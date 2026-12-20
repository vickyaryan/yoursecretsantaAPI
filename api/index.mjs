import { createUnifiedBackend } from '../dist/vercel.mjs';

let cachedHandler = null;
let initPromise = null;

async function getHandler() {
  if (cachedHandler) return cachedHandler;
  if (!initPromise) {
    initPromise = createUnifiedBackend()
      .then(({ expressApp }) => {
        cachedHandler = expressApp;
        return expressApp;
      })
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  return initPromise;
}

export default async function handler(req, res) {
  const app = await getHandler();
  return app(req, res);
}
