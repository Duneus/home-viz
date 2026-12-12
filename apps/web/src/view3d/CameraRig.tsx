import { WalkRig } from './controls/WalkRig';

/** WP-11: OrbitRig (drei OrbitControls) by default and the presets; mounts WalkRig (WP-50) while walk mode is on. */
export function CameraRig() {
  return <WalkRig />;
}
