import { basename, isAbsolute, relative, resolve, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Produces a stable report/source-map identifier without exposing an absolute path. */
export function normalizeSourceId(id: string, root = process.cwd()): string {
  let cleanId = id.split(/[?#]/, 1)[0]!;
  if (cleanId.startsWith('/@fs/')) {
    cleanId = `/${cleanId.slice('/@fs/'.length).replace(/^\//, '')}`;
  }
  if (cleanId.startsWith('\0')) {
    return `<virtual>/${basename(cleanId.slice(1).replaceAll('\\', '/')) || 'module'}`;
  }

  let fileName = cleanId;
  if (cleanId.startsWith('file://')) {
    try {
      fileName = fileURLToPath(cleanId);
    } catch {
      return '<external>/module';
    }
  }
  if (/^[A-Za-z]:[\\/]/.test(fileName)) {
    const absolutePath = win32.resolve(fileName);
    if (/^[A-Za-z]:[\\/]/.test(root)) {
      const relativePath = win32.relative(win32.resolve(root), absolutePath);
      if (relativePath === '') {
        return '.';
      }
      if (relativePath !== '..' && !relativePath.startsWith('..\\') && !win32.isAbsolute(relativePath)) {
        return relativePath.replaceAll('\\', '/');
      }
    }
    return `<external>/${win32.basename(absolutePath)}`;
  }
  if (isAbsolute(fileName) || /^[A-Za-z]:[\\/]/.test(fileName)) {
    const absolutePath = resolve(fileName);
    const relativePath = relative(resolve(root), absolutePath);
    if (relativePath === '') {
      return '.';
    }
    if (relativePath !== '..' && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath)) {
      return relativePath.split(sep).join('/');
    }
    return `<external>/${basename(absolutePath)}`;
  }
  return fileName.replaceAll('\\', '/').replace(/^\.\//, '');
}
