/**
 * End-to-end integration test for Real Kenpoly Society.
 * Boots the real server against a temporary database + uploads directory and
 * exercises registration, auto-login, login, profiles, posting (text / photos /
 * video), likes, comments, stories, feed pagination and data persistence
 * across a server restart.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kenpoly-e2e-'));
const DATA_DIR = path.join(TMP, 'data');
const UPLOAD_DIR = path.join(TMP, 'uploads');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/wF/8g0AAAAASUVORK5CYII=',
  'base64',
);
// Minimal MP4 signature bytes; the server validates the declared MIME type and size.
const MP4 = Buffer.concat([Buffer.from('00000018667479706d703432', 'hex'), Buffer.alloc(2048, 7)]);

let server = null;
let passed = 0;
const failures = [];

function ok(label, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${label}`);
    return;
  }
  failures.push(`${label}${detail ? ` -> ${detail}` : ''}`);
  console.log(`  FAIL  ${label}${detail ? ` -> ${detail}` : ''}`);
}

function eq(label, actual, expected) {
  ok(label, JSON.stringify(actual) === JSON.stringify(expected), `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startServer() {
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR,
      UPLOAD_DIR,
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = [];
  server.stdout.on('data', (chunk) => log.push(String(chunk)));
  server.stderr.on('data', (chunk) => log.push(String(chunk)));

  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await fetch(`${BASE}/healthz`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await wait(250);
  }
  throw new Error(`Server did not start. Output:\n${log.join('')}`);
}

async function stopServer() {
  if (!server) return;
  const exited = new Promise((resolve) => server.once('exit', resolve));
  server.kill('SIGTERM');
  await Promise.race([exited, wait(6000)]);
  if (server.exitCode === null) server.kill('SIGKILL');
  server = null;
}

class Client {
  constructor(name) {
    this.name = name;
    this.cookie = '';
  }

  async request(pathname, { method = 'GET', json, form } = {}) {
    const headers = {};
    if (this.cookie) headers.cookie = this.cookie;
    let body;
    if (json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(json);
    }
    if (form) body = form;
    const res = await fetch(`${BASE}${pathname}`, { method, headers, body, redirect: 'manual' });
    const setCookie = res.headers.getSetCookie?.() || [];
    for (const raw of setCookie) {
      const pair = raw.split(';')[0];
      if (pair.startsWith('rks_session=')) {
        this.cookie = pair.endsWith('=') ? '' : pair;
      }
    }
    const type = res.headers.get('content-type') || '';
    const data = type.includes('application/json') ? await res.json() : null;
    return { status: res.status, data, headers: res.headers };
  }
}

function registerForm(overrides = {}) {
  const fields = {
    fullName: 'Ada Nwosu',
    nickname: 'ada_nwosu',
    department: 'Computer Science',
    level: 'ND2',
    pin: '4821',
    confirmPin: '4821',
    ...overrides,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) form.set(key, value);
  }
  return form;
}

async function main() {
  await startServer();
  console.log(`\nReal Kenpoly Society integration test (port ${PORT})\n`);

  const meta = await new Client('meta').request('/api/meta');
  ok('GET /api/meta returns departments', meta.status === 200 && meta.data.departments.length > 10);
  ok(
    'academic levels include Pre-ND, ND1, ND2, IT/SIWES, HND1, HND2, Graduate',
    ['Pre-ND', 'ND1', 'ND2', 'IT/SIWES', 'HND1', 'HND2'].every((l) => meta.data.levels.includes(l)) &&
      meta.data.levels.some((l) => l.startsWith('Graduate')),
    JSON.stringify(meta.data.levels),
  );
  ok('meta exposes maxPhotos = 5', meta.data.maxPhotos === 5);

  const ada = new Client('ada');

  /* ------------------------------------------------- registration */
  const badPin = await new Client('badpin').request('/api/auth/register', {
    method: 'POST',
    form: registerForm({ pin: '12', confirmPin: '12' }),
  });
  eq('registration rejects a non 4-digit PIN', badPin.status, 400);

  const mismatch = await new Client('mismatch').request('/api/auth/register', {
    method: 'POST',
    form: registerForm({ confirmPin: '9999' }),
  });
  eq('registration rejects mismatched PINs', mismatch.status, 400);

  const badDept = await new Client('baddept').request('/api/auth/register', {
    method: 'POST',
    form: registerForm({ department: 'Underwater Basket Weaving' }),
  });
  eq('registration rejects an unknown department', badDept.status, 400);

  const avatarForm = registerForm();
  avatarForm.set('avatar', new Blob([PNG], { type: 'image/png' }), 'me.png');
  const registered = await ada.request('/api/auth/register', { method: 'POST', form: avatarForm });
  eq('registration succeeds', registered.status, 201);
  ok('registration returns the new student', registered.data?.user?.nickname === 'ada_nwosu');
  ok('profile picture was stored', Boolean(registered.data?.user?.avatarUrl), registered.data?.user?.avatarUrl);
  ok('session cookie was issued', Boolean(ada.cookie));

  const me = await ada.request('/api/auth/me');
  ok('student is automatically logged in after registration', me.data?.user?.nickname === 'ada_nwosu');

  const avatarRes = await fetch(`${BASE}${registered.data.user.avatarUrl}`);
  eq('uploaded avatar is served', avatarRes.status, 200);

  const dupe = await new Client('dupe').request('/api/auth/register', {
    method: 'POST',
    form: registerForm({ fullName: 'Ada Two', nickname: 'ADA_NWOSU' }),
  });
  eq('nickname uniqueness is enforced (case-insensitive)', dupe.status, 409);

  /* ------------------------------------------------- login */
  const loggedOut = await ada.request('/api/auth/logout', { method: 'POST' });
  eq('logout succeeds', loggedOut.status, 200);
  const afterLogout = await ada.request('/api/auth/me');
  ok('session cleared after logout', afterLogout.data?.user === null);

  const wrongPin = await ada.request('/api/auth/login', { method: 'POST', json: { nickname: 'ada_nwosu', pin: '0000' } });
  eq('login rejects a wrong PIN', wrongPin.status, 401);

  const unknown = await ada.request('/api/auth/login', { method: 'POST', json: { nickname: 'nobody_here', pin: '4821' } });
  eq('login rejects an unknown nickname', unknown.status, 401);

  const login = await ada.request('/api/auth/login', { method: 'POST', json: { nickname: 'ada_nwosu', pin: '4821' } });
  eq('returning student logs in with nickname + PIN', login.status, 200);
  ok('login returns the stored account', login.data?.user?.department === 'Computer Science');

  const anonPost = await new Client('anon').request('/api/posts', { method: 'POST', form: (() => { const f = new FormData(); f.set('content', 'no auth'); return f; })() });
  eq('posting requires authentication', anonPost.status, 401);

  /* ------------------------------------------------- posting */
  const textForm = new FormData();
  textForm.set('content', 'First post on Real Kenpoly Society!');
  const textPost = await ada.request('/api/posts', { method: 'POST', form: textForm });
  eq('text post is created', textPost.status, 201);
  ok('text post has no media', Array.isArray(textPost.data?.post?.media) && textPost.data.post.media.length === 0);

  const emptyPost = await ada.request('/api/posts', { method: 'POST', form: new FormData() });
  eq('empty post is rejected', emptyPost.status, 400);

  const photoForm = new FormData();
  photoForm.set('content', 'Campus week photos');
  for (let i = 1; i <= 3; i += 1) {
    photoForm.append('media', new Blob([PNG], { type: 'image/png' }), `photo-${i}.png`);
  }
  const photoPost = await ada.request('/api/posts', { method: 'POST', form: photoForm });
  eq('post with 3 photos is created', photoPost.status, 201);
  eq('all 3 photos are stored', photoPost.data?.post?.media?.length, 3);
  const firstPhoto = photoPost.data.post.media[0];
  ok('photo media is typed as image', firstPhoto.kind === 'image');
  const photoRes = await fetch(`${BASE}${firstPhoto.url}`);
  eq('uploaded photo is served', photoRes.status, 200);

  const sixForm = new FormData();
  sixForm.set('content', 'Too many photos');
  for (let i = 0; i < 6; i += 1) {
    sixForm.append('media', new Blob([PNG], { type: 'image/png' }), `many-${i}.png`);
  }
  const sixPhotos = await ada.request('/api/posts', { method: 'POST', form: sixForm });
  eq('more than 5 photos is rejected', sixPhotos.status, 400);

  const videoNoText = new FormData();
  videoNoText.append('media', new Blob([MP4], { type: 'video/mp4' }), 'clip.mp4');
  const videoNoTextRes = await ada.request('/api/posts', { method: 'POST', form: videoNoText });
  eq('video post without text is rejected', videoNoTextRes.status, 400);

  const videoForm = new FormData();
  videoForm.set('content', 'Highlights from the inter-department match');
  videoForm.append('media', new Blob([MP4], { type: 'video/mp4' }), 'clip.mp4');
  const videoPost = await ada.request('/api/posts', { method: 'POST', form: videoForm });
  eq('video post with text is created', videoPost.status, 201);
  eq('video post stores one video', videoPost.data?.post?.media?.[0]?.kind, 'video');
  const videoRes = await fetch(`${BASE}${videoPost.data.post.media[0].url}`);
  eq('uploaded video is served', videoRes.status, 200);

  const mixedForm = new FormData();
  mixedForm.set('content', 'Mixed media');
  mixedForm.append('media', new Blob([MP4], { type: 'video/mp4' }), 'clip.mp4');
  mixedForm.append('media', new Blob([PNG], { type: 'image/png' }), 'photo.png');
  const mixed = await ada.request('/api/posts', { method: 'POST', form: mixedForm });
  eq('photo + video in one post is rejected', mixed.status, 400);

  const badTypeForm = new FormData();
  badTypeForm.set('content', 'Wrong file type');
  badTypeForm.append('media', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
  const badType = await ada.request('/api/posts', { method: 'POST', form: badTypeForm });
  eq('unsupported file type is rejected', badType.status, 400);

  /* ------------------------------------------------- likes + comments */
  const postId = textPost.data.post.id;
  const like1 = await ada.request(`/api/posts/${postId}/like`, { method: 'POST' });
  ok('liking a post works', like1.data?.liked === true && like1.data?.likeCount === 1, JSON.stringify(like1.data));
  const unlike = await ada.request(`/api/posts/${postId}/like`, { method: 'POST' });
  ok('unliking a post works', unlike.data?.liked === false && unlike.data?.likeCount === 0, JSON.stringify(unlike.data));
  const relike = await ada.request(`/api/posts/${postId}/like`, { method: 'POST' });
  ok('re-liking works', relike.data?.liked === true && relike.data?.likeCount === 1);

  const comment = await ada.request(`/api/posts/${postId}/comments`, {
    method: 'POST',
    json: { body: 'Welcome to the society!' },
  });
  eq('commenting works', comment.status, 201);
  eq('comment count is returned', comment.data?.commentCount, 1);

  const emptyComment = await ada.request(`/api/posts/${postId}/comments`, { method: 'POST', json: { body: '   ' } });
  eq('empty comment is rejected', emptyComment.status, 400);

  const comments = await ada.request(`/api/posts/${postId}/comments`);
  ok('comments are listed', comments.data?.comments?.length === 1 && comments.data.comments[0].body === 'Welcome to the society!');

  /* ------------------------------------------------- feed */
  const feed = await ada.request('/api/feed?limit=2');
  ok('feed returns posts newest first', feed.data?.items?.length === 2 && feed.data.items[0].id === videoPost.data.post.id);
  ok('feed exposes nextCursor for scrolling', typeof feed.data?.nextCursor === 'string');
  const page2 = await ada.request(`/api/feed?limit=2&cursor=${encodeURIComponent(feed.data.nextCursor)}`);
  ok('cursor pagination returns the next page', page2.data?.items?.length >= 1 && page2.data.items[0].id !== feed.data.items[0].id);

  const fullFeed = await ada.request('/api/feed?limit=20');
  const target = fullFeed.data.items.find((item) => item.id === postId);
  ok('feed includes like and comment state for the viewer', target?.likedByMe === true && target?.commentCount === 1);
  ok('feed includes embedded comments', Array.isArray(target?.comments) && target.comments.length === 1);
  ok('feed carries author profile info', target?.author?.department === 'Computer Science' && target.author.level === 'ND2');

  const authorFeed = await ada.request('/api/feed?author=ada_nwosu');
  ok('feed can be filtered by author', authorFeed.data?.items?.length === 3, String(authorFeed.data?.items?.length));

  /* ------------------------------------------------- stories */
  const storyForm = new FormData();
  storyForm.set('text', 'Library closes at 8pm tonight');
  storyForm.set('background', '#1d4ed8');
  const story = await ada.request('/api/stories', { method: 'POST', form: storyForm });
  eq('text story is created', story.status, 201);
  const stories = await ada.request('/api/stories');
  ok('stories list includes the new story', stories.data?.groups?.[0]?.stories?.length === 1 && stories.data.groups[0].isMine === true);

  const imageStoryForm = new FormData();
  imageStoryForm.append('image', new Blob([PNG], { type: 'image/png' }), 'story.png');
  imageStoryForm.set('text', 'Photo story');
  const imageStory = await ada.request('/api/stories', { method: 'POST', form: imageStoryForm });
  eq('photo story is created', imageStory.status, 201);
  ok('photo story stores the image', imageStory.data?.story?.kind === 'image');

  const emptyStory = await ada.request('/api/stories', { method: 'POST', form: new FormData() });
  eq('empty story is rejected', emptyStory.status, 400);

  /* ------------------------------------------------- second student */
  const bode = new Client('bode');
  const bodeForm = registerForm({
    fullName: 'Bode Eze',
    nickname: 'bode_eze',
    department: 'Electrical/Electronic Engineering Technology',
    level: 'HND1',
    pin: '1357',
    confirmPin: '1357',
  });
  const bodeReg = await bode.request('/api/auth/register', { method: 'POST', form: bodeForm });
  eq('second student registers', bodeReg.status, 201);

  const bodeLike = await bode.request(`/api/posts/${postId}/like`, { method: 'POST' });
  ok('second student can like the post', bodeLike.data?.likeCount === 2, JSON.stringify(bodeLike.data));
  const bodeComment = await bode.request(`/api/posts/${postId}/comments`, { method: 'POST', json: { body: 'Nice one!' } });
  ok('second student can comment', bodeComment.data?.commentCount === 2);

  const profile = await bode.request('/api/users/ada_nwosu');
  eq('profile lookup works', profile.status, 200);
  ok(
    'profile returns real stats',
    profile.data?.stats?.posts === 3 && profile.data.stats.likes === 2 && profile.data.stats.comments === 2 && profile.data.stats.stories === 2,
    JSON.stringify(profile.data?.stats),
  );
  ok('profile is not flagged as mine for another student', profile.data?.isMe === false);
  ok('profile lists the student posts', profile.data?.posts?.length === 3);

  const search = await bode.request('/api/users?q=ada');
  ok('student search finds the account', search.data?.users?.some((u) => u.nickname === 'ada_nwosu'));

  const filtered = await bode.request('/api/users?department=Computer%20Science%20Technology');
  ok('department filter works', filtered.data?.users?.every((u) => u.department === 'Computer Science'));

  const patch = await (async () => {
    const form = new FormData();
    form.set('bio', 'ND2 Computer Science • Bori campus');
    form.set('level', 'HND1');
    return bode.request('/api/me', { method: 'PATCH', form });
  })();
  eq('profile update works', patch.status, 200);
  ok('profile update is persisted', patch.data?.user?.bio === 'ND2 Computer Science • Bori campus' && patch.data.user.level === 'HND1');

  const landmarks = await bode.request('/api/landmarks');
  ok('Bori landmarks are available', landmarks.data?.landmarks?.length >= 5);
  ok(
    'landmarks include coordinates',
    landmarks.data.landmarks.every((l) => typeof l.lat === 'number' && typeof l.lng === 'number' && l.name && l.category),
  );

  /* ------------------------------------------------- persistence */
  await stopServer();
  await startServer();

  const returning = new Client('returning');
  const reLogin = await returning.request('/api/auth/login', { method: 'POST', json: { nickname: 'ada_nwosu', pin: '4821' } });
  eq('account survives a server restart', reLogin.status, 200);

  const feedAfterRestart = await returning.request('/api/feed?limit=20');
  ok('posts survive a server restart', feedAfterRestart.data?.items?.length === 3, String(feedAfterRestart.data?.items?.length));
  ok(
    'likes and comments survive a server restart',
    feedAfterRestart.data.items.find((p) => p.id === postId)?.likeCount === 2 &&
      feedAfterRestart.data.items.find((p) => p.id === postId)?.commentCount === 2,
  );

  const mediaAfterRestart = await fetch(`${BASE}${firstPhoto.url}`);
  eq('uploaded media survives a server restart', mediaAfterRestart.status, 200);

  /* ------------------------------------------------- SPA + security headers */
  const shell = await fetch(`${BASE}/`);
  eq('SPA shell is served', shell.status, 200);
  ok('CSP header is set', (shell.headers.get('content-security-policy') || '').includes("default-src 'self'"));
  ok('nosniff header is set', shell.headers.get('x-content-type-options') === 'nosniff');
  const deepLink = await fetch(`${BASE}/profile`);
  eq('client routes fall back to the SPA', deepLink.status, 200);
}

main()
  .then(async () => {
    await stopServer();
    fs.rmSync(TMP, { recursive: true, force: true });
    console.log(`\n${passed} checks passed, ${failures.length} failed.`);
    if (failures.length) {
      console.error('\nFailures:');
      failures.forEach((f) => console.error(` - ${f}`));
      process.exit(1);
    }
    console.log('All integration checks passed.');
    process.exit(0);
  })
  .catch(async (error) => {
    await stopServer();
    console.error('\nIntegration test crashed:', error);
    process.exit(1);
  });
