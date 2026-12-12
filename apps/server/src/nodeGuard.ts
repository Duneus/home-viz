// Dependency-free on purpose: loading better-sqlite3 on Node 20 is a SIGSEGV, not an exception, so this check
// must run before any module that could load it is evaluated (A§1.4). Import it FIRST.
const major = Number(process.versions.node.split('.')[0]);
if (major < 24) {
  console.error(
    `Node 24 required (found v${process.versions.node}). Run "source ~/.nvm/nvm.sh && nvm use" in the repo root.`,
  );
  process.exit(1);
}
