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
  ok('feed returns a ranked page of posts', feed.data?.items?.length === 2);
  ok(
    'feed reports the ranking signals it used',
    Array.isArray(feed.data?.ranking?.signals) && feed.data.ranking.signals.includes('freshness'),
  );
  const newestPage = await ada.request('/api/feed?limit=20');
  ok(
    'the newest post is distributed into the feed',
    newestPage.data?.items?.some((item) => item.id === videoPost.data.post.id),
  );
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
  imageStoryForm.append('media', new Blob([PNG], { type: 'image/png' }), 'story.png');
  imageStoryForm.set('kind', 'image');
  imageStoryForm.set('text', 'Photo story');
  const imageStory = await ada.request('/api/stories', { method: 'POST', form: imageStoryForm });
  eq('photo story is created', imageStory.status, 201);
  ok('photo story stores the image', imageStory.data?.story?.kind === 'image' && String(imageStory.data?.story?.mediaUrl || '').startsWith('/uploads/'));

  const emptyStory = await ada.request('/api/stories', { method: 'POST', form: new FormData() });
  eq('empty story is rejected', emptyStory.status, 400);

  const mixedStoryForm = new FormData();
  mixedStoryForm.set('kind', 'text');
  mixedStoryForm.set('text', 'text plus media');
  mixedStoryForm.append('media', new Blob([PNG], { type: 'image/png' }), 'mixed.png');
  const mixedStory = await ada.request('/api/stories', { method: 'POST', form: mixedStoryForm });
  eq('a story cannot mix text and media', mixedStory.status, 400);

  const videoStoryForm = new FormData();
  videoStoryForm.append(
    'media',
    new Blob([Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex')], { type: 'video/mp4' }),
    'story.mp4',
  );
  videoStoryForm.set('kind', 'video');
  const videoStory = await ada.request('/api/stories', { method: 'POST', form: videoStoryForm });
  ok('video story is created', videoStory.status === 201 && videoStory.data?.story?.kind === 'video');

  const storyExpiry = new Date(stories.data.groups[0].stories[0].expiresAt).getTime() - Date.now();
  ok('stories expire within 24 hours', storyExpiry > 23 * 3600 * 1000 && storyExpiry <= 24 * 3600 * 1000, String(storyExpiry));

  const seen = await ada.request(`/api/stories/${story.data.story.id}/seen`, { method: 'POST', json: {} });
  eq('a story can be marked as seen', seen.status, 200);

  const deletedStory = await ada.request(`/api/stories/${videoStory.data.story.id}`, { method: 'DELETE' });
  eq('a student can delete their own story', deletedStory.status, 200);
  const storiesAfterDelete = await ada.request('/api/stories');
  ok(
    'deleted stories disappear from the story bar',
    storiesAfterDelete.data?.groups?.[0]?.stories?.length === 2 &&
      storiesAfterDelete.data.groups[0].stories.every((s) => s.kind !== 'video'),
    String(storiesAfterDelete.data?.groups?.[0]?.stories?.length),
  );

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

  /* ------------------------------------------------- phase 2: follows and notifications */
  const adaMe = await ada.request('/api/auth/me');
  ok(
    'the account exposes the owner flag and appearance preference',
    typeof adaMe.data?.user?.isOwner === 'boolean' && typeof adaMe.data?.user?.theme === 'string',
  );

  const follow = await bode.request('/api/users/ada_nwosu/follow', { method: 'POST' });
  ok('following a student stores the relationship', follow.data?.following === true && follow.data?.followers === 1, JSON.stringify(follow.data));
  const followAgain = await bode.request('/api/users/ada_nwosu/follow', { method: 'POST' });
  ok('duplicate follows do not double the count', followAgain.data?.followers === 1, JSON.stringify(followAgain.data));
  const selfFollow = await ada.request('/api/users/ada_nwosu/follow', { method: 'POST' });
  eq('a student cannot follow themselves', selfFollow.status, 400);

  const followers = await ada.request('/api/users/ada_nwosu/followers');
  ok('the followers list shows the real follower', followers.data?.users?.length === 1 && followers.data.users[0].nickname === 'bode_eze');
  const followingList = await bode.request('/api/users/bode_eze/following');
  ok('the following list shows the followed student', followingList.data?.users?.[0]?.nickname === 'ada_nwosu');

  const notifList = await ada.request('/api/notifications');
  ok(
    'a follow creates a real notification for the followed student',
    notifList.data?.items?.some((n) => n.type === 'follow' && n.actor?.nickname === 'bode_eze') === true,
  );
  ok('the notification counter counts unread items', notifList.data?.unread >= 1);
  const adaBadges = await ada.request('/api/badges');
  ok(
    'the bell badge counts the unread notification',
    adaBadges.data?.notifications >= 1 && adaBadges.data?.messages === 0,
    JSON.stringify(adaBadges.data),
  );

  /* ------------------------------------------------- phase 2: private messaging */
  const chatSearch = await bode.request('/api/chat/search?q=ada');
  ok('chat search finds real students by nickname', chatSearch.data?.users?.some((u) => u.nickname === 'ada_nwosu') === true);

  const conversation = await ada.request('/api/conversations', { method: 'POST', json: { nickname: 'bode_eze' } });
  eq('a conversation is opened with a real student', conversation.status, 200);
  const conversationId = conversation.data?.conversationId;
  ok('the conversation returns an id and the partner', Number.isInteger(conversationId) && conversation.data?.user?.nickname === 'bode_eze');

  const sent = await ada.request(`/api/conversations/${conversationId}/messages`, {
    method: 'POST',
    json: { body: 'Hi Bode, are you coming to the library?' },
  });
  eq('sending a message is stored', sent.status, 201);
  ok('the sent message is marked as mine', sent.data?.message?.mine === true && typeof sent.data?.message?.body === 'string');

  const bodeInbox = await bode.request('/api/conversations');
  ok('the recipient sees the conversation with an unread count', bodeInbox.data?.conversations?.[0]?.unread === 1, JSON.stringify(bodeInbox.data));
  const bodeBadges = await bode.request('/api/badges');
  ok(
    'the chat badge shows the unread message count',
    bodeBadges.data?.messages === 1 && bodeBadges.data?.notifications >= 1,
    JSON.stringify(bodeBadges.data),
  );

  const bodeThread = await bode.request(`/api/conversations/${conversationId}/messages`);
  ok('the recipient reads the message history', bodeThread.data?.messages?.length === 1 && bodeThread.data.messages[0].mine === false);

  const readResult = await bode.request(`/api/conversations/${conversationId}/read`, { method: 'POST', json: {} });
  ok('reading the conversation clears the message badge', readResult.data?.messages === 0, JSON.stringify(readResult.data));

  const adaThread = await ada.request(`/api/conversations/${conversationId}/messages`);
  ok('the sender sees the read receipt', Boolean(adaThread.data?.messages?.[0]?.readAt));

  const outsiderThread = await new Client('outsider').request(`/api/conversations/${conversationId}/messages`);
  eq('private conversations require authentication', outsiderThread.status, 401);

  const bodeDelete = await bode.request(`/api/conversations/${conversationId}`, { method: 'DELETE' });
  ok('deleting a conversation removes it for that student', bodeDelete.data?.ok === true);
  const bodeInboxAfter = await bode.request('/api/conversations');
  ok('the deleted conversation is gone from that inbox', (bodeInboxAfter.data?.conversations || []).every((c) => c.id !== conversationId));
  const adaInboxAfter = await ada.request('/api/conversations');
  ok('the other student keeps their own copy', (adaInboxAfter.data?.conversations || []).some((c) => c.id === conversationId));

  /* ------------------------------------------------- phase 2: blocking */
  const blocked = await bode.request('/api/users/ada_nwosu/block', { method: 'POST' });
  ok('blocking a student is stored', blocked.data?.blocked === true, JSON.stringify(blocked.data));
  const blockedConversation = await bode.request('/api/conversations', { method: 'POST', json: { nickname: 'ada_nwosu' } });
  eq('blocked students cannot start conversations', blockedConversation.status, 403);
  const blockedFollow = await bode.request('/api/users/ada_nwosu/follow', { method: 'POST' });
  eq('blocked students cannot follow each other', blockedFollow.status, 403);
  const blockedList = await bode.request('/api/blocked');
  ok('the blocked users list shows the blocked student', blockedList.data?.users?.some((u) => u.nickname === 'ada_nwosu') === true);
  const unblocked = await bode.request('/api/users/ada_nwosu/block', { method: 'DELETE' });
  ok('unblocking restores access', unblocked.data?.blocked === false, JSON.stringify(unblocked.data));
  const followersAfterBlock = await ada.request('/api/users/ada_nwosu/followers');
  ok('unblocking does not restore the previous follow', (followersAfterBlock.data?.users || []).every((u) => u.nickname !== 'bode_eze'));
  const afterUnblock = await bode.request('/api/conversations', { method: 'POST', json: { nickname: 'ada_nwosu' } });
  eq('messaging works again after unblocking', afterUnblock.status, 200);

  /* ------------------------------------------------- phase 2: departmental groups */
  const adaGroup = await ada.request('/api/groups/mine');
  ok(
    'the departmental group matches the registered department and level',
    adaGroup.data?.group?.department === 'Computer Science' && adaGroup.data?.group?.level === 'ND2',
    JSON.stringify(adaGroup.data?.group),
  );
  const bodeGroup = await bode.request('/api/groups/mine');
  ok(
    'a second student joins their own departmental group',
    bodeGroup.data?.group?.department === 'Electrical/Electronic Engineering Technology' &&
      bodeGroup.data?.group?.id !== adaGroup.data?.group?.id,
  );
  const crossGroupRead = await bode.request(`/api/groups/${adaGroup.data.group.id}/posts`);
  eq('a student cannot read another departmental group', crossGroupRead.status, 403);

  const groupPostForm = new FormData();
  groupPostForm.set('content', 'ND2 Computer Science practical holds on Friday.');
  const groupPost = await ada.request(`/api/groups/${adaGroup.data.group.id}/posts`, { method: 'POST', form: groupPostForm });
  eq('group members can publish in their group', groupPost.status, 201);
  const groupFeed = await ada.request(`/api/groups/${adaGroup.data.group.id}/posts`);
  ok(
    'the group feed shows the real group post',
    groupFeed.data?.items?.length === 1 && String(groupFeed.data.items[0].body).includes('practical'),
    JSON.stringify(groupFeed.data?.items?.length),
  );

  const crossGroupPostForm = new FormData();
  crossGroupPostForm.set('content', 'not my group');
  const crossGroupPost = await bode.request(`/api/groups/${adaGroup.data.group.id}/posts`, { method: 'POST', form: crossGroupPostForm });
  eq('a student cannot post in another departmental group', crossGroupPost.status, 403);

  const groupAnnouncement = await ada.request(`/api/groups/${adaGroup.data.group.id}/announcements`, {
    method: 'POST',
    json: { body: 'Group meeting after lectures.' },
  });
  eq('group announcements are published', groupAnnouncement.status, 201);
  const groupMembers = await ada.request(`/api/groups/${adaGroup.data.group.id}/members`);
  ok('the group member list shows real members', groupMembers.data?.members?.some((m) => m.nickname === 'ada_nwosu') === true);

  /* ------------------------------------------------- phase 2: appearance, department change, pin */
  const theme = await bode.request('/api/me/theme', { method: 'POST', json: { theme: 'dark' } });
  ok('the theme preference is saved', theme.data?.theme === 'dark');
  const badTheme = await bode.request('/api/me/theme', { method: 'POST', json: { theme: 'neon' } });
  eq('unknown themes are rejected', badTheme.status, 400);
  const bodeMe = await bode.request('/api/auth/me');
  ok('the saved theme persists on the account', bodeMe.data?.user?.theme === 'dark');

  const oldGroupId = bodeGroup.data.group.id;
  const moved = await bode.request('/api/me', {
    method: 'PATCH',
    json: { department: 'Accountancy', level: 'HND2', confirm: true },
  });
  eq('a student can change department and level', moved.status, 200);
  const movedGroup = await bode.request('/api/groups/mine');
  ok(
    'group membership follows the new department and level',
    movedGroup.data?.group?.department === 'Accountancy' && movedGroup.data?.group?.level === 'HND2',
    JSON.stringify(movedGroup.data?.group),
  );
  ok('the new departmental group is a different group', movedGroup.data?.group?.id !== oldGroupId);
  const oldGroupAccess = await bode.request(`/api/groups/${oldGroupId}/posts`);
  eq('the previous departmental group is no longer accessible', oldGroupAccess.status, 403);

  const badPinChange = await bode.request('/api/me/pin', {
    method: 'POST',
    json: { currentPin: '0000', newPin: '2468', confirmPin: '2468' },
  });
  ok('changing the pin requires the current pin', badPinChange.status === 400 || badPinChange.status === 401, String(badPinChange.status));
  const pinChange = await bode.request('/api/me/pin', {
    method: 'POST',
    json: { currentPin: '1357', newPin: '2468', confirmPin: '2468' },
  });
  eq('the pin can be changed with the current pin', pinChange.status, 200);
  const pinMismatch = await bode.request('/api/me/pin', {
    method: 'POST',
    json: { currentPin: '2468', newPin: '1111', confirmPin: '2222' },
  });
  ok('a mismatched pin confirmation is rejected', pinMismatch.status === 400, String(pinMismatch.status));

  /* ------------------------------------------------- phase 2: admin announcement */
  const adaIsOwner = adaMe.data?.user?.isOwner === true;
  const ownerAnnouncement = await ada.request('/api/admin/announcement', {
    method: 'POST',
    json: { body: 'Welcome to the new semester at Real Kenpoly Society.' },
  });
  eq('only the platform owner can publish announcements', ownerAnnouncement.status, adaIsOwner ? 201 : 403);
  const bodeAnnouncement = await bode.request('/api/admin/announcement', {
    method: 'POST',
    json: { body: 'not allowed' },
  });
  eq('a normal student cannot publish platform announcements', bodeAnnouncement.status, 403);

  /* ------------------------------------------------- phase 2: logout, pin login, deletion */
  const bodeLogout = await bode.request('/api/auth/logout', { method: 'POST', json: {} });
  eq('logging out ends the session', bodeLogout.status, 200);
  const oldPinLogin = await bode.request('/api/auth/login', { method: 'POST', json: { nickname: 'bode_eze', pin: '1357' } });
  eq('the old pin no longer works', oldPinLogin.status, 401);
  const newPinLogin = await bode.request('/api/auth/login', { method: 'POST', json: { nickname: 'bode_eze', pin: '2468' } });
  eq('the new pin logs the student back in', newPinLogin.status, 200);
  const bodeThemeAfterLogin = await bode.request('/api/auth/me');
  ok('the appearance preference survives logging back in', bodeThemeAfterLogin.data?.user?.theme === 'dark');

  const temp = new Client('temp');
  const tempReg = await temp.request('/api/auth/register', {
    method: 'POST',
    form: registerForm({ fullName: 'Temp Student', nickname: 'temp_student', department: 'Accountancy', level: 'ND1', pin: '4321', confirmPin: '4321' }),
  });
  eq('a third account registers for the deletion check', tempReg.status, 201);
  const wrongDelete = await temp.request('/api/me', { method: 'DELETE', json: { pin: '0000', confirm: 'DELETE' } });
  ok('account deletion requires the correct pin', wrongDelete.status === 400 || wrongDelete.status === 401, String(wrongDelete.status));
  const noConfirmDelete = await temp.request('/api/me', { method: 'DELETE', json: { pin: '4321', confirm: true } });
  eq('account deletion requires the DELETE confirmation', noConfirmDelete.status, 400);
  const deleted = await temp.request('/api/me', { method: 'DELETE', json: { pin: '4321', confirm: 'DELETE' } });
  eq('a student can delete their own account', deleted.status, 200);
  const afterDelete = await temp.request('/api/auth/login', { method: 'POST', json: { nickname: 'temp_student', pin: '4321' } });
  eq('a deleted account cannot log in', afterDelete.status, 401);

  /* ------------------------------------------------- phase 3: sharing */
  const shareFeed = await ada.request('/api/feed?limit=20');
  const publicPost = shareFeed.data.items.find((item) => item.id === postId);
  ok(
    'public posts carry a permanent share token',
    typeof publicPost?.shareToken === 'string' && publicPost.shareToken.length >= 8,
    JSON.stringify(publicPost?.shareToken),
  );

  const tokenView = await bode.request(`/api/posts/token/${publicPost.shareToken}`);
  eq('a shared link opens the real post', tokenView.status, 200);
  ok('a shared link shows the real author', tokenView.data?.post?.author?.nickname === 'ada_nwosu');
  const badToken = await bode.request('/api/posts/token/not-a-real-token');
  eq('an unknown share link is rejected', badToken.status, 404);

  const firstShare = await bode.request(`/api/posts/${postId}/share`, { method: 'POST', json: { channel: 'link' } });
  eq('sharing a post succeeds', firstShare.status, 200);
  ok(
    'sharing returns the permanent url',
    typeof firstShare.data?.shareUrl === 'string' && firstShare.data.shareUrl.includes('/p/'),
    String(firstShare.data?.shareUrl),
  );
  const repeatShare = await bode.request(`/api/posts/${postId}/share`, { method: 'POST', json: { channel: 'link' } });
  eq('re-sharing the same way is not double counted', repeatShare.data?.shareCount, firstShare.data?.shareCount);

  const dmShare = await bode.request(`/api/posts/${postId}/share`, {
    method: 'POST',
    json: { channel: 'message', nickname: 'ada_nwosu' },
  });
  eq('a post can be shared into a private message', dmShare.status, 200);
  ok('the private share opened a real conversation', Number.isInteger(dmShare.data?.conversationId));
  const sharedThread = await ada.request(`/api/conversations/${dmShare.data.conversationId}/messages`);
  ok(
    'the recipient receives the shared post link',
    sharedThread.data?.messages?.some((message) => String(message.body || '').includes('/p/')),
  );
  const afterShares = await ada.request('/api/feed?limit=20');
  eq(
    'share count reflects real shares only',
    afterShares.data.items.find((item) => item.id === postId)?.shareCount,
    2,
  );

  /* ------------------------------------- phase 3: ranking and seen state */
  const seenRes = await ada.request('/api/posts/seen', { method: 'POST', json: { postIds: [postId] } });
  eq('seen posts can be recorded', seenRes.status, 200);
  const afterSeen = await ada.request('/api/feed?limit=20');
  eq('a seen post is marked for this viewer', afterSeen.data.items.find((i) => i.id === postId)?.seen, true);
  const bodeSeen = await bode.request('/api/feed?limit=20');
  eq('seen state is per viewer', bodeSeen.data.items.find((i) => i.id === postId)?.seen, false);

  /* ------------------------------------------- phase 3: explore sections */
  const eventPost = await ada.request('/api/explore/items', {
    method: 'POST',
    json: { kind: 'event', title: 'Bori Career Fair', body: 'Meet employers', venue: 'Main hall', eventAt: '2026-02-14T10:00' },
  });
  eq('an event can be posted', eventPost.status, 201);
  const events = await ada.request('/api/explore/items?kind=event');
  const createdEvent = events.data?.items?.find((item) => item.title === 'Bori Career Fair');
  ok('the event appears in the Events section', Boolean(createdEvent));
  ok('the event keeps its venue', createdEvent?.venue === 'Main hall');

  const marketPost = await ada.request('/api/explore/items', {
    method: 'POST',
    json: { kind: 'marketplace', title: 'Scientific calculator', price: '₦4,000', contact: '08100000000' },
  });
  eq('a marketplace listing can be posted', marketPost.status, 201);
  const market = await ada.request('/api/explore/items?kind=marketplace');
  eq(
    'the listing appears with its price',
    market.data.items.find((item) => item.title === 'Scientific calculator')?.price,
    '₦4,000',
  );

  const gist = await bode.request('/api/explore/items', {
    method: 'POST',
    json: { kind: 'real-gist', body: 'Second semester lectures start Monday.' },
  });
  eq('a real gist can be posted', gist.status, 201);

  const crush = await bode.request('/api/explore/items', {
    method: 'POST',
    json: { kind: 'crush', body: 'To the student in the green shirt 😅' },
  });
  eq('an anonymous post can be created', crush.status, 201);
  ok('the anonymous post hides its author', crush.data?.item?.anonymous === true);
  const crushList = await ada.request('/api/explore/items?kind=crush');
  ok(
    'anonymous posts never expose the real author',
    crushList.data.items.length >= 1 && crushList.data.items.every((item) => item.author?.nickname === 'anonymous'),
  );

  const ownerUpdate = await ada.request('/api/explore/items', {
    method: 'POST',
    json: { kind: 'school-update', title: 'Semester registration', body: 'The portal opens on Monday.' },
  });
  eq('school updates are restricted to the platform owner', ownerUpdate.status, adaIsOwner ? 201 : 403);
  const studentUpdate = await bode.request('/api/explore/items', {
    method: 'POST',
    json: { kind: 'school-update', title: 'Fake notice', body: 'Not a real notice' },
  });
  eq('a normal student cannot publish school updates', studentUpdate.status, 403);

  const removedItem = await ada.request(`/api/explore/items/${createdEvent.id}`, { method: 'DELETE' });
  eq('a student can remove their own explore post', removedItem.status, 200);
  const adaListing = market.data.items.find((item) => item.title === 'Scientific calculator');
  const otherDelete = await bode.request(`/api/explore/items/${adaListing.id}`, { method: 'DELETE' });
  eq("a student cannot delete another student's explore post", otherDelete.status, 403);

  /* -------------------------------------------------- phase 3: Bori map */
  const mapConfig = await ada.request('/api/map/config');
  ok(
    'the map is centred on Bori town',
    Math.abs(mapConfig.data?.center?.lat - 4.6748) < 0.05 && Math.abs(mapConfig.data?.center?.lng - 7.3656) < 0.05,
    JSON.stringify(mapConfig.data?.center),
  );
  ok(
    'the map is restricted to Bori bounds',
    mapConfig.data?.bbox?.minLat > 4.5 &&
      mapConfig.data.bbox.maxLat < 4.9 &&
      mapConfig.data.bbox.minLng > 7.2 &&
      mapConfig.data.bbox.maxLng < 7.6,
    JSON.stringify(mapConfig.data?.bbox),
  );
  ok('the map uses OpenStreetMap data', /openstreetmap/i.test(mapConfig.data?.provider || ''), String(mapConfig.data?.provider));

  const landmarkList = await ada.request('/api/landmarks');
  ok(
    'landmarks carry real coordinates inside Bori',
    landmarkList.data.landmarks.length >= 8 &&
      landmarkList.data.landmarks.every((l) => l.lat > 4.5 && l.lat < 4.9 && l.lng > 7.2 && l.lng < 7.6),
    String(landmarkList.data.landmarks.length),
  );
  const studentLandmark = await bode.request('/api/landmarks', {
    method: 'POST',
    json: { name: 'Test place', category: 'Landmark', lat: 4.674, lng: 7.366 },
  });
  eq('a normal student cannot add map places', studentLandmark.status, 403);
  if (adaIsOwner) {
    const ownerPlace = await ada.request('/api/landmarks', {
      method: 'POST',
      json: { name: 'Owner place', category: 'Landmark', lat: 4.675, lng: 7.367 },
    });
    eq('the owner can add a verified map place', ownerPlace.status, 201);
    const placeId = ownerPlace.data.landmark.id;
    const edited = await ada.request(`/api/landmarks/${placeId}`, { method: 'PATCH', json: { name: 'Test place edited' } });
    eq('the owner can edit a map place', edited.status, 200);
    const removedPlace = await ada.request(`/api/landmarks/${placeId}`, { method: 'DELETE' });
    eq('the owner can remove a map place', removedPlace.status, 200);
  }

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
