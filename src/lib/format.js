export function timeAgo(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (Number.isNaN(seconds)) return '';
  if (seconds < 45) return 'Just now';
  if (seconds < 90) return '1 min';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} mins`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours > 1 ? 's' : ''}`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days > 1 ? 's' : ''}`;
  const weeks = Math.floor(days / 7);
  if (days < 365) return `${weeks} wk${weeks > 1 ? 's' : ''}`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function firstName(name = '') {
  return String(name).trim().split(/\s+/)[0] || '';
}

const TONES = [
  'linear-gradient(135deg,#0f8a4a,#073b21)',
  'linear-gradient(135deg,#1d4ed8,#0b2a6b)',
  'linear-gradient(135deg,#b45309,#7c2d12)',
  'linear-gradient(135deg,#7e22ce,#4c1d95)',
  'linear-gradient(135deg,#be123c,#7f1d1d)',
  'linear-gradient(135deg,#0e7490,#083344)',
];

export function avatarTone(seed = '') {
  let total = 0;
  for (const char of String(seed)) total += char.charCodeAt(0);
  return TONES[total % TONES.length];
}

export function formatCount(value) {
  const number = Number(value) || 0;
  if (number < 1000) return String(number);
  if (number < 1_000_000) return `${(number / 1000).toFixed(number < 10_000 ? 1 : 0)}k`;
  return `${(number / 1_000_000).toFixed(1)}m`;
}

export function formatStoryTime(value) {
  const date = new Date(value);
  const hours = Math.round((Date.now() - date.getTime()) / 3_600_000);
  if (hours <= 0) return 'just now';
  if (hours === 1) return '1 hour ago';
  return `${hours} hours ago`;
}
