import { useMemo, useRef, useState } from 'react';
import Avatar from '../components/Avatar.jsx';
import { postForm, postJson } from '../lib/api.js';
import { SchoolIcon, PhotoIcon, LockIcon, ArrowRightIcon } from '../components/icons.jsx';

const NICKNAME_PATTERN = /^[a-zA-Z0-9_]{3,20}$/;

export default function AuthPage({ meta, onAuthed, bootError }) {
  const [mode, setMode] = useState('register');
  const [form, setForm] = useState({
    fullName: '',
    nickname: '',
    department: '',
    level: '',
    pin: '',
    confirmPin: '',
  });
  const [avatar, setAvatar] = useState(null);
  const [login, setLogin] = useState({ nickname: '', pin: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const avatarInput = useRef(null);

  const schools = meta?.schools || [];
  const levels = meta?.levels || [];
  const departments = meta?.departments || [];

  const avatarPreview = useMemo(() => (avatar ? URL.createObjectURL(avatar) : ''), [avatar]);
  const previewUser = { fullName: form.fullName || 'New student', avatarUrl: avatarPreview };

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function digitsOnly(value) {
    return value.replace(/\D/g, '').slice(0, 4);
  }

  async function handleRegister(event) {
    event.preventDefault();
    if (busy) return;
    setError('');

    const fullName = form.fullName.trim();
    if (fullName.length < 3) return setError('Enter your full name (at least 3 characters).');
    if (!NICKNAME_PATTERN.test(form.nickname.trim())) {
      return setError('Nickname must be 3–20 characters: letters, numbers or underscore only.');
    }
    if (!form.department) return setError('Select your department.');
    if (!departments.includes(form.department)) return setError('Select a department from the list.');
    if (!levels.includes(form.level)) return setError('Select your academic level.');
    if (!/^\d{4}$/.test(form.pin)) return setError('Your PIN must be exactly 4 digits.');
    if (form.pin !== form.confirmPin) return setError('The two PINs do not match.');

    setBusy(true);
    try {
      const body = new FormData();
      body.append('fullName', fullName);
      body.append('nickname', form.nickname.trim());
      body.append('department', form.department);
      body.append('level', form.level);
      body.append('pin', form.pin);
      body.append('confirmPin', form.confirmPin);
      if (avatar) body.append('avatar', avatar);
      const data = await postForm('/auth/register', body);
      onAuthed(data.user);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function handleLogin(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (!login.nickname.trim()) return setError('Enter your nickname.');
    if (!/^\d{4}$/.test(login.pin)) return setError('Your PIN is 4 digits.');

    setBusy(true);
    try {
      const data = await postJson('/auth/login', {
        nickname: login.nickname.trim(),
        pin: login.pin,
      });
      onAuthed(data.user);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <section className="auth-brand">
        <div className="auth-brand-inner">
          <div className="auth-logo">
            <span className="brand-badge brand-badge-lg">RKS</span>
            <div>
              <h1>Real Kenpoly Society</h1>
              <p>The student network of Kenule Beeson Saro-Wiwa Polytechnic, Bori.</p>
            </div>
          </div>
          <ul className="auth-points">
            <li>
              <span className="auth-point-icon">
                <SchoolIcon size={18} />
              </span>
              All verified KENPOLY departments, from Pre-ND to Graduates.
            </li>
            <li>
              <span className="auth-point-icon">
                <PhotoIcon size={18} />
              </span>
              Share text posts, photo albums and videos with the society.
            </li>
            <li>
              <span className="auth-point-icon">
                <LockIcon size={18} />
              </span>
              Sign in with your nickname and a private 4-digit PIN.
            </li>
          </ul>
          <p className="auth-foot">Built for Kenpoly students in Bori, Rivers State.</p>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card card">
          <div className="auth-tabs" role="tablist" aria-label="Authentication">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={mode === 'register' ? 'is-active' : ''}
              onClick={() => {
                setMode('register');
                setError('');
              }}
            >
              Create account
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={mode === 'login' ? 'is-active' : ''}
              onClick={() => {
                setMode('login');
                setError('');
              }}
            >
              Log in
            </button>
          </div>

          {mode === 'register' ? (
            <form className="auth-form" onSubmit={handleRegister} noValidate>
              <div className="avatar-picker">
                <Avatar user={previewUser} size={72} ring />
                <div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => avatarInput.current?.click()}>
                    <PhotoIcon size={16} /> {avatar ? 'Change photo' : 'Add profile picture'}
                  </button>
                  <p className="field-hint">Optional. JPG or PNG up to 8 MB.</p>
                </div>
                <input
                  ref={avatarInput}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => {
                    const file = (event.target.files || [])[0];
                    if (file) setAvatar(file);
                    event.target.value = '';
                  }}
                />
              </div>

              <label className="field">
                <span>Full name</span>
                <input
                  value={form.fullName}
                  onChange={(event) => update('fullName', event.target.value)}
                  placeholder="e.g. Tamuno Briggs"
                  autoComplete="name"
                  maxLength={80}
                  required
                />
              </label>

              <label className="field">
                <span>Nickname</span>
                <div className="input-prefix">
                  <span>@</span>
                  <input
                    value={form.nickname}
                    onChange={(event) => update('nickname', event.target.value.replace(/\s/g, ''))}
                    placeholder="your unique nickname"
                    autoComplete="username"
                    maxLength={20}
                    required
                  />
                </div>
                <p className="field-hint">Unique on the society — letters, numbers, underscore.</p>
              </label>

              <label className="field">
                <span>Department</span>
                <select
                  value={form.department}
                  onChange={(event) => update('department', event.target.value)}
                  required
                >
                  <option value="">Select your department</option>
                  {schools.map((group) => (
                    <optgroup key={group.school} label={group.school}>
                      {group.departments.map((department) => (
                        <option key={department} value={department}>
                          {department}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Academic level</span>
                <select value={form.level} onChange={(event) => update('level', event.target.value)} required>
                  <option value="">Select your level</option>
                  {levels.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </label>

              <div className="field-row">
                <label className="field">
                  <span>4-digit PIN</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={form.pin}
                    onChange={(event) => update('pin', digitsOnly(event.target.value))}
                    placeholder="••••"
                    maxLength={4}
                    autoComplete="new-password"
                    required
                  />
                </label>
                <label className="field">
                  <span>Confirm PIN</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={form.confirmPin}
                    onChange={(event) => update('confirmPin', digitsOnly(event.target.value))}
                    placeholder="••••"
                    maxLength={4}
                    autoComplete="new-password"
                    required
                  />
                </label>
              </div>

              {error ? <p className="form-error">{error}</p> : null}

              <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={busy}>
                {busy ? 'Creating your account…' : 'Join the society'}
                <ArrowRightIcon size={18} />
              </button>
              <p className="auth-switch">
                Already a member?{' '}
                <button type="button" className="link-btn" onClick={() => setMode('login')}>
                  Log in with your PIN
                </button>
              </p>
            </form>
          ) : (
            <form className="auth-form" onSubmit={handleLogin} noValidate>
              <h2 className="auth-title">Welcome back</h2>
              <p className="auth-sub">Log in with the nickname and PIN you registered with.</p>
              <label className="field">
                <span>Nickname</span>
                <div className="input-prefix">
                  <span>@</span>
                  <input
                    value={login.nickname}
                    onChange={(event) => setLogin((prev) => ({ ...prev, nickname: event.target.value.replace(/\s/g, '') }))}
                    placeholder="your nickname"
                    autoComplete="username"
                    maxLength={20}
                    required
                  />
                </div>
              </label>
              <label className="field">
                <span>4-digit PIN</span>
                <input
                  type="password"
                  inputMode="numeric"
                  value={login.pin}
                  onChange={(event) => setLogin((prev) => ({ ...prev, pin: digitsOnly(event.target.value) }))}
                  placeholder="••••"
                  maxLength={4}
                  autoComplete="current-password"
                  required
                />
              </label>
              {error ? <p className="form-error">{error}</p> : null}
              <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={busy}>
                {busy ? 'Signing in…' : 'Log in'}
              </button>
              <p className="auth-switch">
                New to the society?{' '}
                <button type="button" className="link-btn" onClick={() => setMode('register')}>
                  Create an account
                </button>
              </p>
            </form>
          )}
        </div>
        {bootError ? <p className="form-error auth-boot-error">{bootError}</p> : null}
        <p className="auth-legal">
          Your PIN is stored as a salted scrypt hash. Real Kenpoly Society never shows it to anyone.
        </p>
      </section>
    </div>
  );
}
