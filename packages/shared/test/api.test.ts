import { describe, expect, it } from 'vitest';
import {
  API_ERROR_STATUS,
  IMAGE_LIMITS,
  readImageHeader,
  routePatterns,
  routes,
  SUPPORTED_REQUIRED_EXTENSIONS,
  sniff,
} from '../src';

describe('routes', () => {
  it('builds URLs', () => {
    expect(routes.projects).toBe('/api/projects');
    expect(routes.project('abc')).toBe('/api/projects/abc');
    expect(routes.projectDoc('abc')).toBe('/api/projects/abc/doc');
    expect(routes.modelsByIds(['a', 'b'])).toBe('/api/models?ids=a,b');
    expect(routes.libraryQuery({})).toBe('/api/library');
    expect(routes.libraryQuery({ q: 'a b', kind: 'box' })).toBe('/api/library?q=a%20b&kind=box');
    expect(routes.file('thumbs', 'x.png')).toBe('/api/files/thumbs/x.png');
  });

  it('keeps patterns and builders in step', () => {
    expect(routePatterns.projectDoc.replace(':id', 'abc')).toBe(routes.projectDoc('abc'));
    expect(routePatterns.libraryItemUsage.replace(':id', 'abc')).toBe(routes.libraryItemUsage('abc'));
  });

  it('maps error codes to HTTP statuses', () => {
    expect(API_ERROR_STATUS.VALIDATION_FAILED).toBe(400);
    expect(API_ERROR_STATUS.FORBIDDEN_HOST).toBe(421);
  });
});

describe('file contract', () => {
  it('exposes the limits and the required-extension allow-list', () => {
    expect(IMAGE_LIMITS.workingMaxSide).toBe(8000);
    expect(SUPPORTED_REQUIRED_EXTENSIONS).toContain('KHR_draco_mesh_compression');
    expect(SUPPORTED_REQUIRED_EXTENSIONS).not.toContain('KHR_texture_basisu');
  });

  it('stubs name their work package until WP-02 lands', () => {
    expect(() => sniff(new Uint8Array(16))).toThrowError('not implemented: sniff (WP-02)');
    expect(() => readImageHeader(async () => new Uint8Array(), 0, 'png')).toThrowError(
      'not implemented: readImageHeader (WP-02)',
    );
  });
});
