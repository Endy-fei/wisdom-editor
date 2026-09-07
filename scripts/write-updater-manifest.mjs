import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function normalizeVersion(raw) {
  return String(raw).replace(/^v/i, "");
}

export function buildManifest({ version, exeFileName, signature, repo, pubDate }) {
  const ver = normalizeVersion(version);
  return {
    version: ver,
    notes: "",
    pub_date: pubDate,
    platforms: {
      "windows-x86_64": {
        signature,
        url: `https://github.com/${repo}/releases/download/v${ver}/${encodeURIComponent(exeFileName)}`,
      },
    },
  };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    out[key.slice(2)] = argv[i + 1];
    i += 1;
  }
  return out;
}

export function writeManifestFile({ exePath, repo, version, outDir, now = new Date() }) {
  if (!fs.existsSync(exePath)) {
    throw new Error(`Installer not found: ${exePath}`);
  }
  const sigPath = `${exePath}.sig`;
  if (!fs.existsSync(sigPath)) {
    throw new Error(`Signature file not found: ${sigPath}`);
  }
  const signature = fs.readFileSync(sigPath, "utf8").replace(/\s+$/u, "");
  const manifest = buildManifest({
    version,
    exeFileName: path.basename(exePath),
    signature,
    repo,
    pubDate: now.toISOString(),
  });
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "latest.json");
  fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return outPath;
}

function main(argv) {
  const args = parseArgs(argv);
  const exe = args.exe;
  const version = args.version;
  const repo = args.repo;
  const outDir = args.out;
  if (!exe || !version || !repo || !outDir) {
    console.error(
      "Usage: node scripts/write-updater-manifest.mjs --exe <installer.exe> --version <1.2.3> --repo owner/name --out <dir>"
    );
    process.exit(1);
  }
  const outPath = writeManifestFile({
    exePath: exe,
    repo,
    version,
    outDir,
  });
  console.log(`ok ${outPath}`);
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
