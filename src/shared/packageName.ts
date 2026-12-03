import { pascalCase, transliterate } from '@visulima/string';

const RESERVED_WORDS = new Set([
  'about', 'abstract', 'accept', 'action', 'actor', 'after', 'alias', 'all',
  'allocate', 'allocation', 'analysis', 'and', 'as', 'assert', 'assign',
  'assume', 'at', 'attribute', 'bind', 'binding', 'by', 'calc', 'case',
  'comment', 'concern', 'connect', 'connection', 'constant', 'constraint',
  'crosses', 'decide', 'def', 'default', 'defined', 'dependency', 'derived',
  'do', 'doc', 'else', 'end', 'entry', 'enum', 'event', 'exhibit', 'exit',
  'expose', 'false', 'filter', 'first', 'flow', 'for', 'fork', 'frame',
  'from', 'hastype', 'if', 'implies', 'import', 'in', 'include', 'individual',
  'inout', 'interface', 'istype', 'item', 'join', 'language', 'library',
  'locale', 'loop', 'merge', 'message', 'meta', 'metadata', 'new', 'nonunique',
  'not', 'null', 'objective', 'occurrence', 'of', 'or', 'ordered', 'out',
  'package', 'parallel', 'part', 'perform', 'port', 'private', 'protected',
  'public', 'redefines', 'ref', 'references', 'render', 'rendering', 'rep',
  'require', 'requirement', 'return', 'satisfy', 'send', 'snapshot',
  'specializes', 'stakeholder', 'standard', 'state', 'subject', 'subsets',
  'succession', 'terminate', 'then', 'timeslice', 'to', 'transition', 'true',
  'until', 'use', 'variant', 'variation', 'verification', 'verify', 'via',
  'view', 'viewpoint', 'when', 'while', 'xor',
]);

export { transliterate };

/** Derive a valid Java-style package name (PascalCase) from a board title. */
export function derivePackageNameFromTitle(title: string): string {
  const cleaned = pascalCase(transliterate(title)).replace(/[^A-Za-z0-9_$]/g, '');

  let result = cleaned || 'FunctionalModel';

  // Ensure the identifier starts with a valid identifier start character.
  if (!/^[A-Za-z_$]/.test(result.charAt(0))) {
    result = `_${result}`;
  }

  // Avoid reserved words by appending a suffix.
  if (RESERVED_WORDS.has(result)) {
    result = `${result}Model`;
  }

  return result;
}
