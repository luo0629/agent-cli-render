// Build only on the target host. Never rewrite the universal npm manifest in place.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  copyFileSync,
  readFileSync,
  writeFileSync,
  rmSync,
  cpSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const { platform, arch } = process;
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const target = `${platform}-${arch}`;
const suffix = { win32: '-msvc', linux: '-gnu', darwin: '' }[platform];
const binding = `@resvg/resvg-js-${target}${suffix}`;
const output = resolve('dist');
const stage = mkdtempSync(join(tmpdir(), 'agent-cli-render-pack-'));
function pack(cwd, ...args) {
  const result = execFileSync(
    process.execPath,
    [process.env.npm_execpath, 'pack', '--json', '--ignore-scripts', ...args],
    { cwd, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
  );
  return JSON.parse(result)[0];
}
try {
  for (const { path } of pack(process.cwd(), '--dry-run').files) {
    const dest = join(stage, path);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(path, dest);
  }
  pkg.os = [platform];
  pkg.cpu = [arch];
  if (platform === 'linux') pkg.libc = ['glibc'];
  pkg.dependencies[binding] = pkg.dependencies['@resvg/resvg-js'];
  pkg.bundleDependencies = Object.keys(pkg.dependencies);
  writeFileSync(join(stage, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  // Only copy the locked production dependency tree, not arbitrary local modules.
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  for (const [path, meta] of Object.entries(lock.packages)) {
    if (!path || meta.dev || (meta.optional && path !== `node_modules/${binding}`)) continue;
    cpSync(path, join(stage, path), {
      recursive: true,
      filter: (file) => {
        const name = file.replaceAll('\\', '/');
        // The offline SVG renderer only uses the CommonJS builds. Keep
        // manifests and notices, but omit browser bundles and source maps.
        const mathjax = name.match(/(?:^|\/)@mathjax\/(?:src|mathjax-newcm-font)\/(.+)$/);
        if (mathjax) {
          const entry = mathjax[1];
          return (
            /^(?:package\.json|LICENSE|NOTICE|README|cjs(?:\/|$))/.test(entry) &&
            !/\.(?:map|ts)$/.test(entry)
          );
        }
        const prebuild = name.match(/\/node-pty\/prebuilds\/([^/]+)/);
        return (
          (!prebuild || prebuild[1] === target) &&
          !name.endsWith('.pdb') &&
          !/\/node-pty\/(build|third_party)$/.test(name)
        );
      },
    });
  }
  const { filename, bundled } = pack(stage);
  if (!bundled.includes(binding) || !bundled.includes('node-pty'))
    throw Error('Missing native dependencies');
  mkdirSync(output, { recursive: true });
  const name = `${pkg.name}-${pkg.version}-${target}.tgz`;
  const file = join(output, name);
  copyFileSync(join(stage, filename), file);
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
  writeFileSync(`${file}.sha256`, `${hash}  ${name}\n`);
  console.log(file);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
