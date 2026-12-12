import { notImplemented } from '../model/errors';
import type { ProjectDoc, ProjectSettings } from '../model/types';

export const updateSettings: (doc: ProjectDoc, patch: Partial<ProjectSettings>) => void = () =>
  notImplemented('updateSettings', 'WP-06');
