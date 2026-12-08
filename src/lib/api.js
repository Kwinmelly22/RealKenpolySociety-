const BASE = '/api';

async function request(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    credentials: 'same-origin',
    ...options,
  });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;
  if (!response.ok) {
    const error = new Error(data?.error || `Request failed (${response.status})`);
    error.status = response.status;
    error.field = data?.field || null;
    throw error;
  }
  return data;
}

export const get = (path) => request(path);

export const postJson = (path, body) =>
  request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

export const postForm = (path, formData, method = 'POST') =>
  request(path, { method, body: formData });

export const remove = (path) => request(path, { method: 'DELETE' });

export const removeJson = (path, body) =>
  request(path, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

export const patchForm = (path, formData) => request(path, { method: 'PATCH', body: formData });
