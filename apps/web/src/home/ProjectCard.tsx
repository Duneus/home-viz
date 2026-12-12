import type { ProjectSummary } from '@hvm/shared';
import { useState } from 'react';
import { Link } from '../router';
import { Pencil, Trash2 } from '../ui/icons';
import { Menu } from '../ui/Menu';
import { formatEdited, formatFull } from './formatDate';
import styles from './ProjectCard.module.css';

export interface ProjectCardProps {
  project: ProjectSummary;
  onRename: (project: ProjectSummary) => void;
  onDelete: (project: ProjectSummary) => void;
}

/** Shown before a plan exists (and when a thumbnail fails to load): a faint floor-plan sketch. */
function PlanSketch() {
  return (
    <svg className={styles.sketch} viewBox="0 0 160 100" aria-hidden="true">
      <title>No plan yet</title>
      <g fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
        <path d="M30 20h100v60H30z" />
        <path d="M82 20v34M82 54h48" />
        <path d="M30 62h26" />
      </g>
    </svg>
  );
}

export function ProjectCard({ project, onRename, onDelete }: ProjectCardProps) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const showThumb = project.thumbnailUrl !== null && !thumbFailed;

  return (
    <article className={styles.card} data-testid="project-card" data-project-id={project.id}>
      <Link to={`/p/${project.id}`} className={styles.link}>
        <span className={styles.thumb}>
          {showThumb ? (
            <img src={project.thumbnailUrl ?? ''} alt="" loading="lazy" onError={() => setThumbFailed(true)} />
          ) : (
            <PlanSketch />
          )}
        </span>
        <span className={styles.body}>
          <span className={styles.name} title={project.name}>
            {project.name}
          </span>
          <time className={styles.date} dateTime={project.updatedAt} title={formatFull(project.updatedAt)}>
            {formatEdited(project.updatedAt)}
          </time>
        </span>
      </Link>
      <div className={styles.menu}>
        <Menu
          label={`Actions for ${project.name}`}
          items={[
            { label: 'Rename', icon: <Pencil size={16} aria-hidden="true" />, onSelect: () => onRename(project) },
            {
              label: 'Delete',
              icon: <Trash2 size={16} aria-hidden="true" />,
              danger: true,
              onSelect: () => onDelete(project),
            },
          ]}
        />
      </div>
    </article>
  );
}
