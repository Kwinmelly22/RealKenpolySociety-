export default function Confirm({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
  children,
}) {
  if (!open) return null;
  return (
    <div className="confirm-backdrop" role="dialog" aria-modal="true" aria-label={title} onClick={onCancel}>
      <div className="confirm-card" onClick={(event) => event.stopPropagation()}>
        <h3>{title}</h3>
        {message ? <p className="confirm-message">{message}</p> : null}
        {children}
        <div className="confirm-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
