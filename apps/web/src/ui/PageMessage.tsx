import type { ReactNode } from 'react';
import styles from './PageMessage.module.css';

export interface PageMessageProps {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  /** Buttons under the text. */
  actions?: ReactNode;
  tone?: 'neutral' | 'danger';
  /** Announce immediately to assistive tech (errors). */
  alert?: boolean;
  testId?: string;
}

/** A centred full-page message card: "Can't reach the local server", "Page not found", ... */
export function PageMessage({ icon, title, children, actions, tone = 'neutral', alert, testId }: PageMessageProps) {
  return (
    <main className={styles.page} data-testid={testId}>
      <div className={styles.card} role={alert ? 'alert' : undefined}>
        <span className={`${styles.icon} ${tone === 'danger' ? styles.danger : ''}`}>{icon}</span>
        <h1 className={styles.title}>{title}</h1>
        {children && <p className={styles.text}>{children}</p>}
        {actions}
      </div>
    </main>
  );
}
