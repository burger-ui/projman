import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { createInitialAdmin } from './api.mjs';
import { openStore } from './store.mjs';

export const root = fileURLToPath(new URL('../', import.meta.url));

export async function openRuntime() {
  const data = resolve(process.env.CAMPUS_DATA_DIR || join(root, '.data'));
  const store = openStore(data, join(root, 'drizzle'));
  try {
    const { CAMPUS_ADMIN_NAME, CAMPUS_ADMIN_EMAIL, CAMPUS_ADMIN_PASSWORD } = process.env;
    if ((CAMPUS_ADMIN_EMAIL || CAMPUS_ADMIN_PASSWORD) &&
        !store.DB.prepare("SELECT 1 FROM users WHERE role = 'admin' AND demo = 0").first()) {
      await createInitialAdmin(store.DB, {
        name: CAMPUS_ADMIN_NAME || 'Campus Administrator',
        email: CAMPUS_ADMIN_EMAIL,
        password: CAMPUS_ADMIN_PASSWORD,
      });
    }
    return { ...store, DEMO_MODE: process.env.DEMO_MODE };
  } catch (error) {
    store.close();
    throw error;
  }
}
