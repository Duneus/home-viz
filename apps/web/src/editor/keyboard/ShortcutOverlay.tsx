import { type CSSProperties, useMemo } from 'react';
import { isMacPlatform } from './keymap';
import { shortcutOverlayStore, useShortcutOverlayOpen } from './overlayStore';
import { MODIFIER_HINTS, SHORTCUTS, type Shortcut } from './shortcuts';

interface Row {
  label: string;
  keys: string[];
}

const GROUP_ORDER: Shortcut['group'][] = ['Tools', 'Edit', 'Items', 'Walls', 'View'];

const ARROW_SYMBOL: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' };

/** `Mod+Shift+Z` -> `⌘⇧Z` on macOS, `Ctrl+Shift+Z` elsewhere. */
export function displayKeys(keys: string, mac: boolean): string {
  return keys
    .split('+')
    .map((part) => {
      if (part === 'Mod') return mac ? '⌘' : 'Ctrl';
      if (part === 'Shift') return mac ? '⇧' : 'Shift';
      if (part === 'Alt') return mac ? '⌥' : 'Alt';
      if (part === 'Escape') return 'Esc';
      return ARROW_SYMBOL[part] ?? part;
    })
    .join(mac ? '' : '+');
}

/**
 * Rows grouped like the table in plan §5.3, generated from `SHORTCUTS`: bindings of one action (Delete and
 * Backspace) share a row, and the arrow keys of one step size collapse into a single row.
 */
export function shortcutRows(mac: boolean): { group: Shortcut['group']; rows: Row[] }[] {
  const byGroup = new Map<Shortcut['group'], Map<string, Row>>();
  for (const s of SHORTCUTS) {
    const rows = byGroup.get(s.group) ?? new Map<string, Row>();
    byGroup.set(s.group, rows);
    const id = `${s.action}:${s.args?.stepCm ?? ''}`;
    const row = rows.get(id) ?? { label: s.label, keys: [] };
    row.keys.push(displayKeys(s.keys, mac));
    rows.set(id, row);
  }
  return GROUP_ORDER.filter((g) => byGroup.has(g)).map((group) => ({
    group,
    rows: [...(byGroup.get(group)?.values() ?? [])].map((r) => ({ ...r, keys: collapseArrows(r.keys) })),
  }));
}

function collapseArrows(keys: string[]): string[] {
  const arrows = keys.filter((k) => /[←→↑↓]$/.test(k));
  if (arrows.length < 4) return keys;
  const prefix = arrows[0]?.slice(0, -1) ?? '';
  return [...keys.filter((k) => !arrows.includes(k)), `${prefix}←↑↓→`];
}

const backdrop: CSSProperties = {
  position: 'fixed',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 1000,
};
const scrim: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  padding: 0,
  background: 'rgba(0, 0, 0, 0.45)',
  cursor: 'default',
};
const panel: CSSProperties = {
  position: 'relative',
  background: 'var(--surface, #fff)',
  color: 'var(--text, #1a1a1a)',
  borderRadius: 8,
  padding: '16px 24px',
  maxWidth: 720,
  maxHeight: '80vh',
  overflow: 'auto',
  boxShadow: '0 12px 40px rgba(0, 0, 0, 0.3)',
  font: '14px system-ui, sans-serif',
};
const kbd: CSSProperties = {
  fontFamily: 'ui-monospace, monospace',
  fontSize: 12,
  border: '1px solid #bbb',
  borderRadius: 4,
  padding: '1px 6px',
  marginLeft: 4,
  background: 'rgba(127, 127, 127, 0.12)',
};

/** The '?' overlay, generated from `SHORTCUTS` (A§7.5). Visibility lives in `shortcutOverlayStore`. */
export function ShortcutOverlay() {
  const open = useShortcutOverlayOpen();
  const mac = useMemo(isMacPlatform, []);
  const groups = useMemo(() => shortcutRows(mac), [mac]);
  if (!open) return null;
  const close = () => shortcutOverlayStore.getState().setOpen(false);
  return (
    <div style={backdrop}>
      <button type="button" aria-label="Close keyboard shortcuts" style={scrim} onClick={close} />
      <div role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" style={panel} data-testid="shortcut-overlay">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Keyboard shortcuts</h2>
          <button type="button" onClick={close} aria-label="Close">
            Close
          </button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '8px 32px' }}>
          {groups.map(({ group, rows }) => (
            <section key={group}>
              <h3 style={{ fontSize: 13, textTransform: 'uppercase', opacity: 0.7 }}>{group}</h3>
              <dl style={{ margin: 0 }}>
                {rows.map((row) => (
                  <div
                    key={row.label}
                    style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '2px 0' }}
                  >
                    <dt>{row.label}</dt>
                    <dd style={{ margin: 0, whiteSpace: 'nowrap' }}>
                      {row.keys.map((k) => (
                        <kbd key={k} style={kbd}>
                          {k}
                        </kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <section>
            <h3 style={{ fontSize: 13, textTransform: 'uppercase', opacity: 0.7 }}>Modifiers</h3>
            <dl style={{ margin: 0 }}>
              {MODIFIER_HINTS.map((h) => (
                <div
                  key={h.keys}
                  style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '2px 0' }}
                >
                  <dt>{h.label}</dt>
                  <dd style={{ margin: 0 }}>
                    <kbd style={kbd}>{h.keys}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
