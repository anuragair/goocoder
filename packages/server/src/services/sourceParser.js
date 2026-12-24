import { parser as javascript } from '@lezer/javascript';
import { parser as python } from '@lezer/python';
import GitHubService from './github.service.js';
import { digest } from './access.js';

const parsers = {
  js: javascript, jsx: javascript.configure({ dialect: 'jsx' }),
  ts: javascript.configure({ dialect: 'ts' }), tsx: javascript.configure({ dialect: 'ts jsx' }),
  py: python,
};

function declarations(text, path) {
  const extension = path.split('.').pop().toLowerCase();
  const parser = Object.hasOwn(parsers, extension) && parsers[extension];
  const symbols = [];
  const imports = [];
  if (parser) {
    const tree = parser.parse(text);
    tree.iterate({
      enter(node) {
        if (node.name === 'ImportDeclaration' || node.name === 'ImportStatement') {
          if (imports.length < 30) imports.push(text.slice(node.from, Math.min(node.to, node.from + 180)));
          return false;
        }
        if (!/^(Function|Class|Variable)(Definition|Declaration)$/.test(node.name)) return;
        const identifier = node.node.getChild('VariableDefinition') || node.node.getChild('VariableName');
        if (identifier) {
          symbols.push({
            offset: node.from, name: text.slice(identifier.from, identifier.to),
            type: node.name.startsWith('Class') ? 'class' : node.name.startsWith('Function') ? 'function' : 'file',
          });
        }
        return false;
      },
    });
  }
  return { symbols, imports };
}

export function split(content, file) {
  const { symbols, imports } = declarations(content, file.path);
  const lines = content.split('\n');
  const chunks = [];
  let offset = 0;
  let next = 0;
  for (let start = 0; start < lines.length;) {
    let end = start;
    let length = 0;
    while (end < lines.length && length + lines[end].length < 2400) {
      if (end > start && symbols[next]?.offset < offset + length + lines[end].length) break;
      length += lines[end++].length + 1;
      while (symbols[next]?.offset < offset + length) next++;
    }
    if (end === start) throw new Error('Line exceeds chunk budget');
    const text = lines.slice(start, end).join('\n');
    const symbol = symbols[next - 1];
    const declaration = symbol?.offset >= offset ? symbol : null;
    if (text.trim()) chunks.push({
      content: text, filePath: file.path, blobSha: file.sha, contentHash: digest(text),
      language: GitHubService.detectLanguage(file.path),
      name: declaration?.name, chunkType: declaration?.type || 'file',
      metadata: { linesStart: start + 1, linesEnd: end, imports },
    });
    start = end;
    offset += length;
  }
  return chunks;
}
