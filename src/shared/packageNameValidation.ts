const RESERVED_WORDS = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'enum', 'export', 'extends', 'finally', 'for', 'function',
  'if', 'import', 'in', 'instanceof', 'new', 'return', 'super', 'switch', 'this',
  'throw', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield',
  'await', 'abstract', 'boolean', 'byte', 'char', 'double', 'final', 'float',
  'goto', 'implements', 'int', 'interface', 'long', 'native', 'package', 'private',
  'protected', 'public', 'short', 'static', 'synchronized', 'throws', 'transient',
  'volatile', 'null', 'true', 'false',
]);

/** Returns true if `name` is a valid JavaScript identifier (variable name). */
export function isValidPackageName(name: string): boolean {
  if (!name || typeof name !== 'string') return false;
  if (RESERVED_WORDS.has(name)) return false;
  if (!/^[A-Za-z_$]/.test(name.charAt(0))) return false;
  return /^[A-Za-z0-9_$]*$/.test(name.slice(1));
}
