export interface Fixture3DPageProps {
  /** `/dev/3d?fixture=n01|apartment|...`: a fixture name from @hvm/domain/testing. */
  fixture: string;
}

/** WP-11: renders a domain fixture without a server (used before the store exists and by the screenshot test). */
export function Fixture3DPage(_props: Fixture3DPageProps) {
  return null;
}
