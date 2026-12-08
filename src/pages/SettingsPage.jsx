import { useCallback, useEffect, useRef, useState } from 'react';
import Avatar from '../components/Avatar.jsx';
import Confirm from '../components/Confirm.jsx';
import { get, patchForm, postJson, remove, removeJson } from '../lib/api.js';
import { refreshBadges } from '../lib/live.js';
import { CrownIcon, MoonIcon, SunIcon } from '../components/icons-extra.jsx';
import { TrashIcon } from '../components/icons.jsx';

export default function SettingsPage({ user, meta, navigate, onUserUpdate, onLogout }) {
  const departments = meta?.departments || [];
  const levels = meta?.levels || [];

  const [fullName, setFullName] = useState(user.fullName);
  const [nickname, setNickname] = useState(user.nickname);
  const [department, setDepartment] = useState(user.department);
  const [level, setLevel] = useState(user.level);
  const [bio, setBio] = useState(user.bio || '');
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(null);
  const [confirmRegroup, setConfirmRegroup] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState('');
  const [profileError, setProfileError] = useState('');

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinNotice, setPinNotice] = useState('');
  const [pinError, setPinError] = useState('');

  const [themeBusy, setThemeBusy] = useState(false);
  const [themeError, setThemeError] = useState('');

  const [blocked, setBlocked] = useState([]);
  const [blockedLoading, setBlockedLoading] = useState(true);
  const [blockedError, setBlockedError] = useState('');

  const [announcement, setAnnouncement] = useState('');
  const [announceBusy, setAnnounceBusy] = useState(false);
  const [announceNotice, setAnnounceNotice] = useState('');
  const [announceError, setAnnounceError] = useState('');

  const [deletePin, setDeletePin] = useState('');
  const [deleteWord, setDeleteWord] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [logoutOpen, setLogoutOpen] = useState(false);

  const avatarInput = useRef(null);

  const loadBlocked = useCallback(async () => {
    try {
      const data = await get('/blocked');
      setBlocked(data.users || []);
      setBlockedError('');
    } catch (err) {
      setBlockedError(err.message);
    } finally {
      setBlockedLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBlocked();
  }, [loadBlocked]);

  const departmentChanged = department !== user.department || level !== user.level;

  const saveProfile = async () => {
    setSavingProfile(true);
    setProfileError('');
    setProfileNotice('');
    try {
      const form = new FormData();
      form.set('fullName', fullName.trim());
      form.set('nickname', nickname.trim());
      form.set('department', department);
      form.set('level', level);
      form.set('bio', bio.trim());
      if (avatarFile) form.set('avatar', avatarFile);
      const data = await patchForm('/me', form);
      onUserUpdate(data.user);
      setAvatarFile(null);
      setAvatarPreview(null);
      setConfirmRegroup(false);
      setProfileNotice(
        data.groupChanged
          ? `Saved. You were moved into ${data.group?.department} — ${data.group?.level}.`
          : 'Profile updated.'
      );
    } catch (err) {
      setProfileError(err.message);
    } finally {
      setSavingProfile(false);
    }
  };

  const submitProfile = (event) => {
    event.preventDefault();
    setProfileError('');
    if (departmentChanged) {
      setConfirmRegroup(true);
      return;
    }
    saveProfile();
  };

  const changePin = async (event) => {
    event.preventDefault();
    setPinError('');
    setPinNotice('');
    if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin) || !/^\d{4}$/.test(confirmPin)) {
      setPinError('Every PIN field must be exactly 4 digits.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinError('The new PINs do not match.');
      return;
    }
    setPinBusy(true);
    try {
      await postJson('/me/pin', { currentPin, newPin, confirmPin });
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setPinNotice('PIN changed. Use your new PIN the next time you log in.');
    } catch (err) {
      setPinError(err.message);
    } finally {
      setPinBusy(false);
    }
  };

  const chooseTheme = async (theme) => {
    if (theme === user.theme || themeBusy) return;
    setThemeBusy(true);
    setThemeError('');
    try {
      await postJson('/me/theme', { theme });
      onUserUpdate({ ...user, theme });
    } catch (err) {
      setThemeError(err.message);
    } finally {
      setThemeBusy(false);
    }
  };

  const unblock = async (person) => {
    try {
      await remove(`/users/${person.nickname}/block`);
      setBlocked((prev) => prev.filter((item) => item.id !== person.id));
    } catch (err) {
      setBlockedError(err.message);
    }
  };

  const sendAnnouncement = async (event) => {
    event.preventDefault();
    setAnnounceError('');
    setAnnounceNotice('');
    if (!announcement.trim()) return;
    setAnnounceBusy(true);
    try {
      await postJson('/admin/announcement', { body: announcement.trim() });
      setAnnouncement('');
      setAnnounceNotice('Announcement sent to every registered student.');
    } catch (err) {
      setAnnounceError(err.message);
    } finally {
      setAnnounceBusy(false);
    }
  };

  const deleteAccount = async () => {
    setDeleteError('');
    if (!/^\d{4}$/.test(deletePin)) {
      setDeleteError('Enter your 4-digit PIN.');
      return;
    }
    if (deleteWord.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Type DELETE to confirm.');
      return;
    }
    setDeleteBusy(true);
    try {
      await removeJson('/me', { pin: deletePin, confirm: 'DELETE' });
      refreshBadges();
      onLogout();
    } catch (err) {
      setDeleteError(err.message);
      setDeleteBusy(false);
    }
  };

  return (
    <div className="page-stack settings-page">
      <section className="card settings-head">
        <Avatar user={user} size={64} />
        <div>
          <h2>
            {user.fullName}
            {user.isOwner ? <CrownIcon size={18} /> : null}
          </h2>
          <p>
            @{user.nickname} · {user.department} · {user.level}
          </p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/profile')}>
          View profile
        </button>
      </section>

      <section className="card">
        <div className="page-head">
          <h2>Edit profile</h2>
          <p>Your name, nickname, department and level are saved to your student record.</p>
        </div>
        <form className="settings-form" onSubmit={submitProfile}>
          <div className="avatar-edit">
            <Avatar user={{ ...user, avatarUrl: avatarPreview || user.avatarUrl }} size={72} />
            <div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => avatarInput.current?.click()}>
                {user.avatarUrl ? 'Change photo' : 'Upload photo'}
              </button>
              {avatarPreview ? (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setAvatarFile(null);
                    setAvatarPreview(null);
                  }}
                >
                  Remove selection
                </button>
              ) : null}
            </div>
            <input
              ref={avatarInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = (event.target.files || [])[0];
                event.target.value = '';
                if (!file) return;
                if (!file.type.startsWith('image/')) {
                  setProfileError('Your profile picture must be an image.');
                  return;
                }
                setAvatarFile(file);
                setAvatarPreview(URL.createObjectURL(file));
              }}
            />
          </div>

          <label className="field">
            <span>Full name</span>
            <input value={fullName} onChange={(event) => setFullName(event.target.value)} maxLength={80} />
          </label>
          <label className="field">
            <span>Nickname</span>
            <input value={nickname} onChange={(event) => setNickname(event.target.value)} maxLength={30} />
          </label>
          <label className="field">
            <span>Department</span>
            <select value={department} onChange={(event) => setDepartment(event.target.value)}>
              {departments.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Academic level</span>
            <select value={level} onChange={(event) => setLevel(event.target.value)}>
              {levels.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="field field-wide">
            <span>Bio</span>
            <textarea
              value={bio}
              onChange={(event) => setBio(event.target.value)}
              maxLength={300}
              rows={3}
              disabled={user.isOwner}
              placeholder={user.isOwner ? 'The owner bio is fixed by the platform.' : 'Tell the society about yourself…'}
            />
          </label>

          {departmentChanged ? (
            <p className="hint hint-warn">
              Saving will move you from {user.department} — {user.level} into {department} — {level}, and remove your
              access to your current departmental group.
            </p>
          ) : null}
          {profileError ? <p className="form-error">{profileError}</p> : null}
          {profileNotice ? <p className="form-notice">{profileNotice}</p> : null}

          <div className="settings-actions">
            <button type="submit" className="btn btn-primary" disabled={savingProfile}>
              {savingProfile ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="page-head">
          <h2>Change PIN</h2>
          <p>Your PIN is hashed and never stored as plain text.</p>
        </div>
        <form className="settings-form pin-form" onSubmit={changePin}>
          <label className="field">
            <span>Current PIN</span>
            <input
              value={currentPin}
              onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
              inputMode="numeric"
              maxLength={4}
              type="password"
              autoComplete="current-password"
            />
          </label>
          <label className="field">
            <span>New PIN</span>
            <input
              value={newPin}
              onChange={(event) => setNewPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
              inputMode="numeric"
              maxLength={4}
              type="password"
              autoComplete="new-password"
            />
          </label>
          <label className="field">
            <span>Confirm new PIN</span>
            <input
              value={confirmPin}
              onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
              inputMode="numeric"
              maxLength={4}
              type="password"
              autoComplete="new-password"
            />
          </label>
          {pinError ? <p className="form-error">{pinError}</p> : null}
          {pinNotice ? <p className="form-notice">{pinNotice}</p> : null}
          <div className="settings-actions">
            <button type="submit" className="btn btn-primary" disabled={pinBusy}>
              {pinBusy ? 'Updating…' : 'Update PIN'}
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="page-head">
          <h2>Appearance</h2>
          <p>Your choice is saved to your account and applies everywhere.</p>
        </div>
        <div className="theme-options" role="group" aria-label="Appearance">
          <button
            type="button"
            className={`theme-option ${user.theme === 'dark' ? '' : 'is-active'}`.trim()}
            aria-pressed={user.theme !== 'dark'}
            onClick={() => chooseTheme('light')}
            disabled={themeBusy}
          >
            <SunIcon size={20} />
            <span>Light mode</span>
          </button>
          <button
            type="button"
            className={`theme-option ${user.theme === 'dark' ? 'is-active' : ''}`.trim()}
            aria-pressed={user.theme === 'dark'}
            onClick={() => chooseTheme('dark')}
            disabled={themeBusy}
          >
            <MoonIcon size={20} />
            <span>Dark mode</span>
          </button>
        </div>
        {themeError ? <p className="form-error">{themeError}</p> : null}
      </section>

      <section className="card">
        <div className="page-head">
          <h2>Blocked users</h2>
          <p>Blocked students cannot message you, see your posts or follow you.</p>
        </div>
        {blockedError ? <p className="form-error">{blockedError}</p> : null}
        {blockedLoading ? (
          <p className="empty-note">Loading blocked users…</p>
        ) : blocked.length === 0 ? (
          <p className="empty-note">You have not blocked anyone.</p>
        ) : (
          <ul className="people-list">
            {blocked.map((person) => (
              <li key={person.id}>
                <div className="person-row person-row-static">
                  <Avatar user={person} size={44} />
                  <span className="person-body">
                    <strong>{person.fullName}</strong>
                    <small>
                      @{person.nickname} · {person.department} · {person.level}
                    </small>
                  </span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => unblock(person)}>
                    Unblock
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {user.isOwner ? (
        <section className="card">
          <div className="page-head">
            <h2>Platform announcement</h2>
            <p>Send an important announcement to every registered student.</p>
          </div>
          <form className="settings-form" onSubmit={sendAnnouncement}>
            <label className="field field-wide">
              <span>Message</span>
              <textarea
                value={announcement}
                onChange={(event) => setAnnouncement(event.target.value)}
                rows={3}
                maxLength={500}
                placeholder="e.g. Society general meeting on Friday at the main hall."
              />
            </label>
            {announceError ? <p className="form-error">{announceError}</p> : null}
            {announceNotice ? <p className="form-notice">{announceNotice}</p> : null}
            <div className="settings-actions">
              <button type="submit" className="btn btn-primary" disabled={announceBusy || !announcement.trim()}>
                {announceBusy ? 'Sending…' : 'Send announcement'}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="card danger-card">
        <div className="page-head">
          <h2>Delete account</h2>
          <p>
            Deleting is permanent. Your profile is anonymised, your posts and stories are removed, your sessions are
            revoked and you lose access to your departmental group.
          </p>
        </div>
        <div className="settings-form">
          <label className="field">
            <span>PIN</span>
            <input
              value={deletePin}
              onChange={(event) => setDeletePin(event.target.value.replace(/\D/g, '').slice(0, 4))}
              inputMode="numeric"
              maxLength={4}
              type="password"
              aria-label="PIN to confirm account deletion"
            />
          </label>
          <label className="field">
            <span>Type DELETE</span>
            <input
              value={deleteWord}
              onChange={(event) => setDeleteWord(event.target.value)}
              maxLength={10}
              aria-label="Type DELETE to confirm"
            />
          </label>
          {deleteError ? <p className="form-error">{deleteError}</p> : null}
          <div className="settings-actions">
            <button type="button" className="btn btn-danger" onClick={deleteAccount} disabled={deleteBusy}>
              <TrashIcon size={16} />
              {deleteBusy ? 'Deleting…' : 'Delete my account'}
            </button>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="settings-actions settings-actions-start">
          <button type="button" className="btn btn-ghost" onClick={() => setLogoutOpen(true)}>
            Log out
          </button>
        </div>
      </section>

      <Confirm
        open={confirmRegroup}
        title="Change department group?"
        message={`You will leave ${user.department} — ${user.level} and join ${department} — ${level}. Your access to the old group is removed immediately.`}
        confirmLabel="Confirm change"
        busy={savingProfile}
        onConfirm={saveProfile}
        onCancel={() => setConfirmRegroup(false)}
      />

      <Confirm
        open={logoutOpen}
        title="Log out?"
        message="You will return to the login page. Your account and data stay saved."
        confirmLabel="Log out"
        onConfirm={onLogout}
        onCancel={() => setLogoutOpen(false)}
      />
    </div>
  );
}
