import { useEffect, useState } from 'react';
import { get, postJson } from './api.js';

/* A tiny live store: one EventSource shared by the whole app plus badge state. */

let badges = { messages: 0, notifications: 0 };
const badgeListeners = new Set();
const eventListeners = new Map();
let source = null;
let pingTimer = null;
let started = false;

function publish(next) {
  badges = { ...badges, ...next };
  for (const listener of badgeListeners) listener(badges);
}

export function setBadges(next) {
  publish(next);
}

export function useBadges() {
  const [value, setValue] = useState(badges);
  useEffect(() => {
    badgeListeners.add(setValue);
    setValue(badges);
    return () => badgeListeners.delete(setValue);
  }, []);
  return value;
}

export function onLive(event, handler) {
  if (!eventListeners.has(event)) eventListeners.set(event, new Set());
  eventListeners.get(event).add(handler);
  return () => {
    const set = eventListeners.get(event);
    if (set) set.delete(handler);
  };
}

function dispatch(event, payload) {
  const set = eventListeners.get(event);
  if (!set) return;
  for (const handler of set) {
    try {
      handler(payload);
    } catch {
      /* a broken listener must not stop the others */
    }
  }
}

export async function refreshBadges() {
  try {
    const data = await get('/badges');
    publish({ messages: data.messages ?? 0, notifications: data.notifications ?? 0 });
  } catch {
    /* offline: keep the last known counts */
  }
}

function handle(raw, event) {
  let payload = null;
  try {
    payload = JSON.parse(raw);
  } catch {
    payload = null;
  }
  if (event === 'ready' || event === 'badges') {
    if (payload) publish(payload);
    return;
  }
  dispatch(event, payload);
  if (event === 'message' || event === 'read' || event === 'notification') refreshBadges();
}

export function startLive() {
  if (started) return;
  started = true;
  refreshBadges();
  try {
    source = new EventSource('/api/events');
    for (const name of ['ready', 'badges', 'message', 'read', 'presence', 'notification']) {
      source.addEventListener(name, (event) => handle(event.data, name));
    }
    source.onerror = () => {
      /* EventSource reconnects on its own; refresh counts when it does */
    };
  } catch {
    source = null;
  }
  const ping = () => {
    postJson('/presence/ping', {})
      .then((data) => {
        if (data && typeof data.messages === 'number') publish(data);
      })
      .catch(() => {});
  };
  ping();
  pingTimer = setInterval(ping, 25000);
}

export function stopLive() {
  started = false;
  if (source) {
    source.close();
    source = null;
  }
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
  badges = { messages: 0, notifications: 0 };
  for (const listener of badgeListeners) listener(badges);
}
