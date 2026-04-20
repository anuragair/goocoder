/**
 * AST-like code chunker — extracts logical units from source code.
 * 
 * Uses regex-based heuristics for function/class extraction since
 * tree-sitter WASM binaries are heavy. This provides good-enough
 * AST splitting for the MVP. Can be upgraded to tree-sitter later.
 */

class ChunkerService {
  static MAX_CHUNK_SIZE = 2000; // chars
  static OVERLAP_RATIO = 0.15;  // 15% overlap for recursive splitting

  /**
   * Split source code into semantically meaningful chunks
   */
  static chunkCode(content, filePath, language) {
    if (!content || content.trim().length === 0) return [];

    // Try language-specific extraction first
    let chunks = [];

    switch (language) {
      case 'javascript':
      case 'typescript':
        chunks = this.extractJavaScriptUnits(content, filePath);
        break;
      case 'python':
        chunks = this.extractPythonUnits(content, filePath);
        break;
      case 'go':
        chunks = this.extractGoUnits(content, filePath);
        break;
      case 'java':
      case 'csharp':
        chunks = this.extractJavaUnits(content, filePath);
        break;
      default:
        // Fallback to recursive splitting
        break;
    }

    // If AST extraction found nothing meaningful, fall back to recursive splitting
    if (chunks.length === 0) {
      chunks = this.recursiveSplit(content, filePath, language);
    }

    // Enrich all chunks with context
    return chunks.map((chunk) => ({
      ...chunk,
      filePath,
      language,
      // Prepend file context for better embeddings
      contentWithContext: `File: ${filePath}\n${chunk.name ? `${chunk.chunkType}: ${chunk.name}\n` : ''}---\n${chunk.content}`,
    }));
  }

  /**
   * Extract functions, classes, and exports from JS/TS
   */
  static extractJavaScriptUnits(content, filePath) {
    const chunks = [];
    const lines = content.split('\n');

    // Match function declarations, arrow functions, class declarations
    const patterns = [
      // Named function declarations
      /^(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/,
      // Arrow function assignments
      /^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[^=])\s*=>/,
      // Class declarations
      /^(?:export\s+)?class\s+(\w+)/,
      // Method definitions inside classes
      /^\s+(?:async\s+)?(\w+)\s*\([^)]*\)\s*\{/,
      // Express route handlers
      /^(?:router|app)\.(get|post|put|patch|delete)\s*\(/,
    ];

    let currentChunk = null;
    let braceDepth = 0;
    let startLine = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Check if this line starts a new unit
      let matched = false;
      for (const pattern of patterns) {
        const match = line.match(pattern);
        if (match) {
          // Save previous chunk if exists
          if (currentChunk && currentChunk.content.trim()) {
            chunks.push(currentChunk);
          }

          const name = match[1] || `${match[0].trim().slice(0, 30)}`;
          const isClass = /class\s+/.test(line);
          const isMethod = /^\s+/.test(line) && !isClass;

          currentChunk = {
            name,
            chunkType: isClass ? 'class' : isMethod ? 'method' : 'function',
            content: '',
            metadata: {
              linesStart: i + 1,
              signature: line.trim(),
            },
          };
          braceDepth = 0;
          startLine = i;
          matched = true;
          break;
        }
      }

      // Track braces to find end of current unit
      if (currentChunk) {
        currentChunk.content += line + '\n';
        for (const char of line) {
          if (char === '{') braceDepth++;
          if (char === '}') braceDepth--;
        }

        // Unit ended
        if (braceDepth <= 0 && i > startLine && currentChunk.content.includes('{')) {
          currentChunk.metadata.linesEnd = i + 1;
          chunks.push(currentChunk);
          currentChunk = null;
        }
      }
    }

    // Push remaining chunk
    if (currentChunk && currentChunk.content.trim()) {
      currentChunk.metadata.linesEnd = lines.length;
      chunks.push(currentChunk);
    }

    return chunks;
  }

  /**
   * Extract functions and classes from Python
   */
  static extractPythonUnits(content, filePath) {
    const chunks = [];
    const lines = content.split('\n');

    let currentChunk = null;
    let currentIndent = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Match def / class at various indent levels
      const funcMatch = line.match(/^(\s*)(async\s+)?def\s+(\w+)\s*\(/);
      const classMatch = line.match(/^(\s*)class\s+(\w+)/);

      if (funcMatch || classMatch) {
        // Save previous
        if (currentChunk && currentChunk.content.trim()) {
          currentChunk.metadata.linesEnd = i;
          chunks.push(currentChunk);
        }

        const indent = (funcMatch || classMatch)[1].length;
        const name = funcMatch ? funcMatch[3] : classMatch[2];
        const type = classMatch ? 'class' : 'function';

        currentChunk = {
          name,
          chunkType: type,
          content: '',
          metadata: {
            linesStart: i + 1,
            signature: line.trim(),
          },
        };
        currentIndent = indent;
      }

      if (currentChunk) {
        currentChunk.content += line + '\n';

        // Check if next line returns to same or lesser indent (end of block)
        if (i + 1 < lines.length) {
          const nextLine = lines[i + 1];
          const nextIndent = nextLine.match(/^(\s*)/)[1].length;
          if (
            nextLine.trim() &&
            nextIndent <= currentIndent &&
            i > (currentChunk.metadata.linesStart - 1)
          ) {
            currentChunk.metadata.linesEnd = i + 1;
            chunks.push(currentChunk);
            currentChunk = null;
          }
        }
      }
    }

    // Push remaining
    if (currentChunk && currentChunk.content.trim()) {
      currentChunk.metadata.linesEnd = lines.length;
      chunks.push(currentChunk);
    }

    return chunks;
  }

  /**
   * Extract functions from Go
   */
  static extractGoUnits(content, filePath) {
    const chunks = [];
    const lines = content.split('\n');
    let currentChunk = null;
    let braceDepth = 0;
    let startLine = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const funcMatch = line.match(/^func\s+(?:\([^)]+\)\s+)?(\w+)\s*\(/);
      const typeMatch = line.match(/^type\s+(\w+)\s+(struct|interface)\s*\{/);

      if (funcMatch || typeMatch) {
        if (currentChunk && currentChunk.content.trim()) {
          chunks.push(currentChunk);
        }

        currentChunk = {
          name: funcMatch ? funcMatch[1] : typeMatch[1],
          chunkType: typeMatch ? (typeMatch[2] === 'interface' ? 'interface' : 'class') : 'function',
          content: '',
          metadata: {
            linesStart: i + 1,
            signature: line.trim(),
          },
        };
        braceDepth = 0;
        startLine = i;
      }

      if (currentChunk) {
        currentChunk.content += line + '\n';
        for (const char of line) {
          if (char === '{') braceDepth++;
          if (char === '}') braceDepth--;
        }

        if (braceDepth <= 0 && i > startLine && currentChunk.content.includes('{')) {
          currentChunk.metadata.linesEnd = i + 1;
          chunks.push(currentChunk);
          currentChunk = null;
        }
      }
    }

    if (currentChunk && currentChunk.content.trim()) {
      currentChunk.metadata.linesEnd = lines.length;
      chunks.push(currentChunk);
    }

    return chunks;
  }

  /**
   * Extract classes and methods from Java/C#
   */
  static extractJavaUnits(content, filePath) {
    // Same brace-tracking approach as JS
    return this.extractJavaScriptUnits(content, filePath);
  }

  /**
   * Fallback: recursive character splitting with overlap
   */
  static recursiveSplit(content, filePath, language) {
    const chunks = [];
    const maxSize = this.MAX_CHUNK_SIZE;
    const overlap = Math.floor(maxSize * this.OVERLAP_RATIO);

    // Split by double newlines first, then single newlines
    const blocks = content.split(/\n\n+/);
    let current = '';
    let lineStart = 1;
    let currentLine = 1;

    for (const block of blocks) {
      const blockLines = block.split('\n').length;

      if (current.length + block.length > maxSize && current.length > 0) {
        chunks.push({
          name: null,
          chunkType: 'file',
          content: current.trim(),
          metadata: {
            linesStart: lineStart,
            linesEnd: currentLine - 1,
          },
        });

        // Keep overlap
        const overlapText = current.slice(-overlap);
        current = overlapText + '\n\n' + block;
        lineStart = Math.max(1, currentLine - Math.floor(overlap / 40)); // rough line estimate
      } else {
        current += (current ? '\n\n' : '') + block;
      }
      currentLine += blockLines;
    }

    if (current.trim()) {
      chunks.push({
        name: null,
        chunkType: 'file',
        content: current.trim(),
        metadata: {
          linesStart: lineStart,
          linesEnd: currentLine,
        },
      });
    }

    return chunks;
  }

  /**
   * Extract import/dependency information from code
   */
  static extractImports(content, language) {
    const imports = [];

    switch (language) {
      case 'javascript':
      case 'typescript': {
        const importRegex = /(?:import\s+.*?\s+from\s+['"]([^'"]+)['"]|require\s*\(\s*['"]([^'"]+)['"]\s*\))/g;
        let match;
        while ((match = importRegex.exec(content)) !== null) {
          imports.push(match[1] || match[2]);
        }
        break;
      }
      case 'python': {
        const pyRegex = /(?:from\s+(\S+)\s+import|import\s+(\S+))/g;
        let match;
        while ((match = pyRegex.exec(content)) !== null) {
          imports.push(match[1] || match[2]);
        }
        break;
      }
      case 'go': {
        const goRegex = /"([^"]+)"/g;
        const importBlock = content.match(/import\s*\([\s\S]*?\)/);
        if (importBlock) {
          let match;
          while ((match = goRegex.exec(importBlock[0])) !== null) {
            imports.push(match[1]);
          }
        }
        break;
      }
    }

    return imports;
  }
}

export default ChunkerService;
