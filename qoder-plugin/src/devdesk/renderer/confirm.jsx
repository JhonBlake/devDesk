import React, { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';

// Qoder's app sandbox ignores window.confirm, so destructive choices use this page dialog.
export function confirmDialog(message, { confirmLabel = '确定', cancelLabel = '取消' } = {}) {
  return new Promise(resolve => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const finish = value => { root.unmount(); container.remove(); resolve(value); };
    function Dialog() {
      const panel = useRef(null);
      useEffect(() => { panel.current?.focus(); }, []);
      return <div className="modal-backdrop" onClick={() => finish(false)}>
        <div className="confirm-modal" ref={panel} tabIndex={-1} role="dialog" aria-modal="true"
          onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); finish(false); } }}>
          <p>{message}</p>
          <div className="confirm-actions">
            <button type="button" className="btn subtle" autoFocus onClick={() => finish(false)}>{cancelLabel}</button>
            <button type="button" className="btn primary" onClick={() => finish(true)}>{confirmLabel}</button>
          </div>
        </div>
      </div>;
    }
    root.render(<Dialog />);
  });
}
