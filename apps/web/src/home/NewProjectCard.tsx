import { Plus } from '../ui/icons';
import styles from './NewProjectCard.module.css';

export function NewProjectCard({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className={styles.card} onClick={onClick} data-testid="new-project-card">
      <span className={styles.plus}>
        <Plus size={26} aria-hidden="true" />
      </span>
      <span className={styles.title}>New project</span>
      <span className={styles.hint}>Start with an empty plan</span>
    </button>
  );
}
