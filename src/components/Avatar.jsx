import { avatarTone, initials } from '../lib/format.js';

export default function Avatar({ user, size = 40, className = '', ring = false }) {
  const name = user?.fullName || user?.nickname || '';
  return (
    <span
      className={`avatar ${ring ? 'avatar-ring' : ''} ${className}`.trim()}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.36)) }}
    >
      {user?.avatarUrl ? (
        <img src={user.avatarUrl} alt={name || 'Student'} loading="lazy" />
      ) : (
        <span className="avatar-initials" style={{ background: avatarTone(name || 'rks') }}>
          {initials(name)}
        </span>
      )}
    </span>
  );
}
