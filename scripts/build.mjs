import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { crc32, generateIcons } from './generate-icons.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

function stripModuleSyntax(source) {
  return source
    .replace(/^\s*import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|class\b)/gm, '');
}

function bundleContentScript(srcDir) {
  // Topological order for content script dependencies
  const orderedFiles = [
    path.join(srcDir, 'core/ip-utils.js'),
    path.join(srcDir, 'content/env-signals.js'),
    path.join(srcDir, 'content/floating-badge.js'),
    path.join(srcDir, 'content/index.js'),
  ];

  const chunks = orderedFiles.map((file) => {
    const rel = path.relative(srcDir, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    return `// --- Module: ${rel} ---\n${stripModuleSyntax(raw).trim()}`;
  });

  return `(function () {\n'use strict';\n\n${chunks.join('\n\n')}\n\n})();\n`;
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function collectFilesForZip(baseDir, currentDir = baseDir, list = []) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFilesForZip(baseDir, full, list);
    } else {
      const relPosix = path.relative(baseDir, full).replace(/\\/g, '/');
      list.push({ fullPath: full, relPosix });
    }
  }
  return list;
}

// Pure Node.js standard PKZIP builder (POSIX forward-slash paths, Deflate compression)
function createZipArchive(sourceDir, outZipPath) {
  const files = collectFilesForZip(sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.relPosix, 'utf8');
    const rawData = fs.readFileSync(file.fullPath);
    const crc = crc32(rawData);
    const compressed = zlib.deflateRawSync(rawData, { level: 9 });
    const useDeflate = compressed.length < rawData.length;
    const payload = useDeflate ? compressed : rawData;
    const method = useDeflate ? 8 : 0;

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8); // compression method
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x599d, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localParts.push(localHeader, nameBuf, payload);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x599d, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra
    centralHeader.writeUInt16LE(0, 32); // comment
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // local header offset

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.mkdirSync(path.dirname(outZipPath), { recursive: true });
  fs.writeFileSync(outZipPath, Buffer.concat([...localParts, centralBuf, eocd]));
}

export async function buildExtension({ rootDir = DEFAULT_ROOT } = {}) {
  const srcDir = path.join(rootDir, 'src');
  const extensionDir = path.join(rootDir, 'extension');
  const releaseDir = path.join(rootDir, 'release');

  fs.rmSync(extensionDir, { recursive: true, force: true });
  fs.mkdirSync(extensionDir, { recursive: true });

  // 1. Copy ES Module directories used by MV3 Service Worker & Popup
  copyDirRecursive(path.join(srcDir, 'core'), path.join(extensionDir, 'core'));
  copyDirRecursive(path.join(srcDir, 'background'), path.join(extensionDir, 'background'));
  copyDirRecursive(path.join(srcDir, 'popup'), path.join(extensionDir, 'popup'));

  // Also copy content/env-signals.js because background/service-worker.js imports inspectMainWorldAutomationGlobals from ../content/env-signals.js!
  fs.mkdirSync(path.join(extensionDir, 'content'), { recursive: true });
  fs.copyFileSync(
    path.join(srcDir, 'content/env-signals.js'),
    path.join(extensionDir, 'content/env-signals.js')
  );

  // 2. Bundle self-contained IIFE content script
  const bundledContent = bundleContentScript(srcDir);
  fs.writeFileSync(path.join(extensionDir, 'content/content-bundle.js'), bundledContent, 'utf8');

  // 3. Copy manifest.json
  const manifestRaw = fs.readFileSync(path.join(srcDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  fs.writeFileSync(path.join(extensionDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  // 4. Generate 16/32/48/128 PNG icons
  generateIcons(path.join(extensionDir, 'icons'));

  // 5. Package release ZIP
  const zipPath = path.join(releaseDir, `site-ip-risk-inspector-v${manifest.version}.zip`);
  createZipArchive(extensionDir, zipPath);

  return {
    extensionDir,
    zipPath,
    version: manifest.version,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  buildExtension()
    .then(({ extensionDir, zipPath }) => {
      console.log(`Built unpacked extension -> ${extensionDir}`);
      console.log(`Packaged release archive -> ${zipPath}`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
