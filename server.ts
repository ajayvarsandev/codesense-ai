import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcrypt';
import cookieParser from 'cookie-parser';
import express, { type CookieOptions, type ErrorRequestHandler, type Request, type RequestHandler, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { query } from './db.js';
import { analyzeCode, debugCode } from './src/services/geminiService.js';
import type { User } from './src/types.js';

const serverPath = fileURLToPath(import.meta.url);
const isBuiltServer = path.extname(serverPath) === '.js';
const isVercel = process.env.VERCEL === '1';
const isProduction = isBuiltServer || isVercel || process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT) || 3000;
const jwtSecret = process.env.JWT_SECRET?.trim();
const appUrl = process.env.APP_URL?.trim();
const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
const sessionLifetime = 7 * 24 * 60 * 60;

function cookieOptions(req: Request): CookieOptions {
  return {
    httpOnly: true,
    secure: isVercel || req.secure || appUrl?.startsWith('https://') === true,
    sameSite: 'lax',
    path: '/',
  };
}

function isUniqueViolation(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === '23505';
}

export default async function createApp() {
  if (!jwtSecret) throw new Error('JWT_SECRET is required');
  const secret = jwtSecret;
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser(secret));

  function startSession(req: Request, res: Response, user: User) {
    const token = jwt.sign({ id: user.id, email: user.email, name: user.name }, secret, {
      expiresIn: sessionLifetime,
    });
    res.cookie('token', token, { ...cookieOptions(req), maxAge: sessionLifetime * 1000 });
  }

  function currentUser(req: Request): User | null {
    const token = req.cookies.token;
    if (typeof token !== 'string') return null;
    try {
      const payload = jwt.verify(token, secret, { algorithms: ['HS256'], maxAge: sessionLifetime });
      if (typeof payload === 'string' || typeof payload.id !== 'number' ||
          typeof payload.name !== 'string' || typeof payload.email !== 'string') return null;
      return { id: payload.id, name: payload.name, email: payload.email };
    } catch {
      return null;
    }
  }

  const requireSession: RequestHandler = (req, res, next) => {
    if (!currentUser(req)) return res.status(401).json({ error: 'Sign in to review code' });
    next();
  };

  app.get('/api/debug/health', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({ database: 'connected' });
    } catch {
      res.status(503).json({ database: 'unavailable' });
    }
  });

  app.post('/api/auth/register', async (req, res) => {
    const { name, email, password } = req.body ?? {};
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 255 ||
        typeof email !== 'string' || email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ error: 'Enter a valid name and email and a password of at most 72 bytes' });
    }

    try {
      const hashedPassword = await bcrypt.hash(password, 10);
      const { rows: [user] } = await query<User>(
        'INSERT INTO users (name, email, password) VALUES ($1, $2, $3) RETURNING id, name, email',
        [name.trim(), email, hashedPassword],
      );
      startSession(req, res, user);
      res.json({ user });
    } catch (error) {
      if (isUniqueViolation(error)) return res.status(400).json({ error: 'Email already exists' });
      console.error('Registration failed:', error);
      res.status(500).json({ error: 'Unable to create account' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || !email || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Enter your email and password' });
    }

    try {
      const { rows: [account] } = await query<User & { password: string | null }>(
        'SELECT id, name, email, password FROM users WHERE email = $1', [email],
      );
      if (!account?.password || !(await bcrypt.compare(password, account.password))) {
        return res.status(400).json({ error: 'Invalid credentials' });
      }

      const { id, name, email: accountEmail } = account;
      const user = { id, name, email: accountEmail };
      startSession(req, res, user);
      res.json({ user });
    } catch (error) {
      console.error('Login failed:', error);
      res.status(500).json({ error: 'Unable to sign in' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('token', cookieOptions(req));
    res.json({ message: 'Logged out' });
  });

  app.get('/api/auth/me', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ user: currentUser(req) });
  });

  const googleBaseUrl = appUrl || (isProduction ? undefined : `http://localhost:${port}`);
  const redirectUri = googleBaseUrl && `${googleBaseUrl.replace(/\/+$/, '')}/auth/callback`;
  const googleStateCookie = 'google_oauth_state';

  app.get('/api/auth/external/url', (req, res) => {
    if (!googleClientId || !googleClientSecret || !redirectUri) {
      return res.status(503).json({ error: 'Google sign-in is not configured' });
    }

    const state = randomBytes(32).toString('base64url');
    res.cookie(googleStateCookie, state, {
      ...cookieOptions(req), path: '/auth/callback', signed: true, maxAge: 10 * 60 * 1000,
    });
    const params = new URLSearchParams({
      client_id: googleClientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email',
      state,
    });
    res.set('Cache-Control', 'no-store').json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` });
  });

  app.get('/auth/callback', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.clearCookie(googleStateCookie, { ...cookieOptions(req), path: '/auth/callback' });
    const { code, state } = req.query;
    if (typeof state !== 'string' || state !== req.signedCookies[googleStateCookie] ||
        typeof code !== 'string' || !code || !googleClientId || !googleClientSecret || !redirectUri) {
      return res.redirect('/?google_login=failed');
    }

    try {
      const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code, client_id: googleClientId, client_secret: googleClientSecret,
          redirect_uri: redirectUri, grant_type: 'authorization_code',
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!tokenResponse.ok) throw new Error(`Google token request returned ${tokenResponse.status}`);
      const { access_token: accessToken } = await tokenResponse.json();
      if (typeof accessToken !== 'string' || !accessToken) throw new Error('Google did not return an access token');

      const profileResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!profileResponse.ok) throw new Error(`Google profile request returned ${profileResponse.status}`);
      const profile = await profileResponse.json();
      if (profile.verified_email !== true || typeof profile.id !== 'string' || !profile.id ||
          typeof profile.email !== 'string' || !profile.email) {
        return res.redirect('/?google_login=failed');
      }

      const { rows: [existingUser] } = await query<User>(
        'SELECT id, name, email FROM users WHERE google_id = $1', [profile.id],
      );
      const user = existingUser ?? (await query<User>(`
        INSERT INTO users (name, email, google_id) VALUES ($1, $2, $3)
        ON CONFLICT (google_id) DO UPDATE SET google_id = EXCLUDED.google_id
        RETURNING id, name, email
      `, [profile.name || profile.email, profile.email, profile.id])).rows[0];

      startSession(req, res, user);
      res.redirect('/');
    } catch (error) {
      if (isUniqueViolation(error)) return res.redirect('/?google_login=account_exists');
      console.error('Google sign-in failed:', error);
      res.redirect('/?google_login=failed');
    }
  });

  for (const [endpoint, reviewCode] of [['/api/analyze', analyzeCode], ['/api/debug', debugCode]] as const) {
    app.post(endpoint, requireSession, async (req, res) => {
      const { code, fileName, options } = req.body ?? {};
      if (typeof code !== 'string' || !code.trim() || typeof fileName !== 'string' || !fileName.trim()) {
        return res.status(400).json({ error: 'Provide a non-empty source file to review' });
      }
      try {
        res.json(await reviewCode(code, fileName, options));
      } catch (error) {
        console.error('Code review failed:', error instanceof Error ? error.message : 'Unknown error');
        res.status(502).json({ error: 'The code review service is unavailable. Check the Gemini API configuration or try again later.' });
      }
    });
  }

  app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found' }));
  const handleBodyError: ErrorRequestHandler = (error, _req, res, next) => {
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'The uploaded file is too large to review' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON request' });
    next(error);
  };
  app.use(handleBodyError);

  if (isProduction) {
    const distPath = path.resolve(path.dirname(serverPath), isBuiltServer ? '../dist' : 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }
  return app;
}

if (!isVercel && process.argv[1] && path.resolve(process.argv[1]) === serverPath) {
  createApp().then(app => {
    app.listen(port, '0.0.0.0', () => console.log(`Server running on http://localhost:${port}`));
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
