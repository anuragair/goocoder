import { createClient } from '@libsql/client/web';
import app from '../packages/server/src/app.js';
import { useSQL } from '../packages/server/src/config/sql.js';

let connection;
export default async function handler(req, res) {
  try {
    connection ??= useSQL(createClient({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
    }));
    const db = await connection;
    if (req.url.startsWith('/api/health')) await db.execute('SELECT 1');
  } catch (error) {
    connection = null;
    console.error('Storage initialization failed', error.code || error.name);
    return res.status(503).json({ message: 'Storage temporarily unavailable.' });
  }
  return app(req, res);
}
