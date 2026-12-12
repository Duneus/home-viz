import { type DragEvent, useRef, useState } from 'react';
import { describeError } from '../api/client';
import { createProject } from '../api/endpoints';
import { startImportFromHome } from '../import/startImportFromHome';
import { navigate } from '../router';
import { Button } from '../ui/Button';
import { FileImage, Upload } from '../ui/icons';
import { showToast } from '../ui/toastStore';
import styles from './DropZone.module.css';

const ACCEPT = '.png,.jpg,.jpeg,.webp,.pdf,image/png,image/jpeg,image/webp,application/pdf';

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');

export interface DropZoneProps {
  /** "Start with an empty project" (opens the New project dialog). */
  onStartEmpty: () => void;
}

/**
 * Empty-state drop zone (§5.1): creates a project from a dropped plan. The import itself (sniffing, rasterizing,
 * upload) is `startImportFromHome` (WP-10c); this component only hands it the file.
 */
export function DropZone({ onStartEmpty }: DropZoneProps) {
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const depth = useRef(0); // dragenter/leave also fire for children

  const handleFile = async (file: File) => {
    setBusy(true);
    try {
      await startImportFromHome(file, {
        createProject: async (name) => ({ id: (await createProject(name)).project.id }),
        navigate: (to) => void navigate(to),
      });
    } catch (e) {
      showToast({ kind: 'error', message: `Couldn't start a project from this file. ${describeError(e)}` });
      setBusy(false);
    }
  };

  const onDragEnter = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth.current++;
    setDragging(true);
  };
  const onDragLeave = () => {
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth.current = 0;
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && !busy) void handleFile(file);
  };

  return (
    <section
      className={`${styles.zone} ${dragging ? styles.dragging : ''}`}
      aria-label="Create a project from a floor plan"
      data-testid="drop-zone"
      data-dragging={dragging || undefined}
      onDragEnter={onDragEnter}
      onDragOver={(e) => hasFiles(e) && e.preventDefault()}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <span className={styles.icon}>{dragging ? <FileImage size={30} /> : <Upload size={30} />}</span>
      <p className={styles.title}>{dragging ? 'Drop to create a project' : 'Drop a floor plan here'}</p>
      <p className={styles.text}>PNG, JPG, WebP or PDF. A new project is created from it.</p>
      <div className={styles.actions}>
        <Button variant="primary" busy={busy} onClick={() => inputRef.current?.click()}>
          Browse…
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onStartEmpty}>
          Start with an empty project
        </Button>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        hidden
        data-testid="drop-zone-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // allow picking the same file again
          if (file && !busy) void handleFile(file);
        }}
      />
    </section>
  );
}
