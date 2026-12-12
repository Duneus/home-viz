import { useState } from 'react';
import { Button } from './Button';
import { RefreshCw, ServerOff } from './icons';
import { PageMessage } from './PageMessage';

export interface ServerUnreachableProps {
  /** Retry the failed load. May return a promise; the button is busy until it settles. */
  onRetry: () => void | Promise<void>;
}

/** Full-page "Can't reach the local server" state (§5.5), shared by Home and the workspace load. */
export function ServerUnreachable({ onRetry }: ServerUnreachableProps) {
  const [busy, setBusy] = useState(false);

  const retry = async () => {
    setBusy(true);
    try {
      await onRetry();
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageMessage
      icon={<ServerOff size={32} aria-hidden="true" />}
      title="Can't reach the local server"
      tone="danger"
      alert
      testId="server-unreachable"
      actions={
        <Button variant="primary" icon={<RefreshCw size={16} aria-hidden="true" />} busy={busy} onClick={retry}>
          Retry
        </Button>
      }
    >
      Home Viz Maker keeps your projects on this computer, and the server that stores them isn't answering. Start it
      with <code>pnpm dev</code> and press Retry. Nothing you've saved is lost.
    </PageMessage>
  );
}
