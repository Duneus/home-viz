import { PROJECT_NAME_LENGTH_RANGE } from '@hvm/domain';
import { type FormEvent, useState } from 'react';
import { describeError } from '../api/client';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import styles from './ProjectNameDialog.module.css';

const [MIN_LEN, MAX_LEN] = PROJECT_NAME_LENGTH_RANGE;

/** R-01: 1-80 characters after trimming. Returns the problem, or null when the name is fine. */
export function validateProjectName(raw: string): string | null {
  const name = raw.trim();
  if (name.length < MIN_LEN) return 'Give the project a name.';
  if (name.length > MAX_LEN) return `Use ${MAX_LEN} characters or fewer (now ${name.length}).`;
  return null;
}

export interface ProjectNameDialogProps {
  open: boolean;
  mode: 'create' | 'rename';
  initialName?: string;
  /** Throw to keep the dialog open and show the message inline. */
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}

export function ProjectNameDialog(props: ProjectNameDialogProps) {
  // Remount the form each time the dialog opens so state starts fresh (Dialog unmounts its children when closed).
  return (
    <Dialog
      open={props.open}
      onClose={props.onClose}
      title={props.mode === 'create' ? 'New project' : 'Rename project'}
      size="sm"
    >
      <NameForm {...props} />
    </Dialog>
  );
}

function NameForm({ mode, initialName = '', onSubmit, onClose }: ProjectNameDialogProps) {
  const [name, setName] = useState(initialName);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const problem = validateProjectName(name);
  // Don't scold an empty field before the user has typed or tried to submit.
  const shownProblem = touched || name.trim().length > MAX_LEN ? problem : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (problem || busy) return;
    setBusy(true);
    setServerError(null);
    try {
      await onSubmit(name.trim());
    } catch (err) {
      setServerError(describeError(err));
      setBusy(false);
    }
  };

  const label = mode === 'create' ? 'Create project' : 'Save name';
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <label className={styles.label} htmlFor="project-name">
        Project name
      </label>
      <input
        id="project-name"
        className={`${styles.input} ${shownProblem ? styles.invalid : ''}`}
        data-autofocus=""
        value={name}
        placeholder="e.g. Flat on Długa"
        autoComplete="off"
        spellCheck={false}
        disabled={busy}
        aria-invalid={shownProblem ? true : undefined}
        aria-describedby="project-name-help"
        onChange={(e) => {
          setName(e.target.value);
          setTouched(true);
        }}
      />
      <p
        id="project-name-help"
        className={shownProblem ? styles.problem : styles.hint}
        role={shownProblem ? 'alert' : undefined}
      >
        {shownProblem ?? `Up to ${MAX_LEN} characters. You can rename it any time.`}
      </p>
      {serverError && (
        <p className={styles.serverError} role="alert">
          {serverError}
        </p>
      )}
      <div className={styles.actions}>
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" busy={busy} disabled={problem !== null && touched}>
          {label}
        </Button>
      </div>
    </form>
  );
}
