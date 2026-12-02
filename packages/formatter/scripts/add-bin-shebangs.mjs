import { readFile, writeFile } from 'node:fs/promises';

const shebang = '#!/usr/bin/env node\n';

for (const filename of ['agent-cli.js', 'cli.js', 'migrate-cli.js']) {
  const path = new URL(`../dist/${filename}`, import.meta.url);
  const contents = await readFile(path, 'utf8');
  if (!contents.startsWith('#!')) {
    await writeFile(path, `${shebang}${contents}`);
  }
}
