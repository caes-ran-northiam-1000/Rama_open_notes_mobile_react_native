/**
 * Simple syntax highlighting for code blocks.
 * Single-pass tokenizer: comments and strings are masked first so
 * keyword/number/operator rules never match inside them.
 */

export type TokenType = "keyword" | "string" | "comment" | "number" | "operator" | "function" | "default";

export interface Token {
  type: TokenType;
  value: string;
}

interface Rule {
  pattern: RegExp;
  type: TokenType;
}

export const LANGUAGE_CONFIGS: Record<string, Rule[]> = {
  javascript: [
    { pattern: /(\/\/.*$)/gm, type: "comment" },
    { pattern: /(\/\*[\s\S]*?\*\/)/g, type: "comment" },
    { pattern: /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g, type: "string" },
    { pattern: /\b(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|this|class|extends|import|export|from|default|async|await|try|catch|finally|throw|typeof|instanceof|in|of)\b/g, type: "keyword" },
    { pattern: /\b(\d+\.?\d*)\b/g, type: "number" },
    { pattern: /([+\-*/%=<>!&|^~?:]+)/g, type: "operator" },
    { pattern: /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?=\()/g, type: "function" },
  ],
  typescript: [
    { pattern: /(\/\/.*$)/gm, type: "comment" },
    { pattern: /(\/\*[\s\S]*?\*\/)/g, type: "comment" },
    { pattern: /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g, type: "string" },
    { pattern: /\b(const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|this|class|extends|import|export|from|default|async|await|try|catch|finally|throw|typeof|instanceof|in|of|interface|type|enum|implements|public|private|protected|readonly)\b/g, type: "keyword" },
    { pattern: /\b(\d+\.?\d*)\b/g, type: "number" },
    { pattern: /([+\-*/%=<>!&|^~?:]+)/g, type: "operator" },
    { pattern: /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?=\()/g, type: "function" },
  ],
  python: [
    { pattern: /(#.*$)/gm, type: "comment" },
    { pattern: /("""[\s\S]*?"""|'''[\s\S]*?''')/g, type: "string" },
    { pattern: /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, type: "string" },
    { pattern: /\b(def|return|if|elif|else|for|while|break|continue|class|import|from|as|try|except|finally|raise|with|lambda|yield|global|nonlocal|True|False|None|and|or|not|in|is)\b/g, type: "keyword" },
    { pattern: /\b(\d+\.?\d*)\b/g, type: "number" },
    { pattern: /([+\-*/%=<>!&|^~@]+)/g, type: "operator" },
    { pattern: /\b([a-zA-Z_][a-zA-Z0-9_]*)\s*(?=\()/g, type: "function" },
  ],
  java: [
    { pattern: /(\/\/.*$)/gm, type: "comment" },
    { pattern: /(\/\*[\s\S]*?\*\/)/g, type: "comment" },
    { pattern: /("(?:[^"\\]|\\.)*")/g, type: "string" },
    { pattern: /\b(public|private|protected|static|final|abstract|class|interface|extends|implements|new|this|super|if|else|for|while|do|switch|case|break|continue|return|try|catch|finally|throw|throws|import|package|void|boolean|byte|char|short|int|long|float|double)\b/g, type: "keyword" },
    { pattern: /\b(\d+\.?\d*[fFdDlL]?)\b/g, type: "number" },
    { pattern: /([+\-*/%=<>!&|^~?:]+)/g, type: "operator" },
    { pattern: /\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*(?=\()/g, type: "function" },
  ],
  css: [
    { pattern: /(\/\*[\s\S]*?\*\/)/g, type: "comment" },
    { pattern: /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, type: "string" },
    { pattern: /\.[a-zA-Z_-][a-zA-Z0-9_-]*/g, type: "function" },
    { pattern: /#[a-zA-Z_-][a-zA-Z0-9_-]*/g, type: "keyword" },
    { pattern: /\b(\d+\.?\d*(px|em|rem|%|vh|vw|s|ms)?)\b/g, type: "number" },
    { pattern: /([{}:;,])/g, type: "operator" },
  ],
  html: [
    { pattern: /<!--[\s\S]*?-->/g, type: "comment" },
    { pattern: /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, type: "string" },
    { pattern: /<\/?[a-zA-Z][a-zA-Z0-9]*/g, type: "keyword" },
    { pattern: /\s+[a-zA-Z-]+(?==)/g, type: "function" },
  ],
};

/**
 * Tokenize code for syntax highlighting.
 * Rules run in order; once a region is claimed by an earlier rule,
 * later rules cannot match inside it. Unmatched spans become "default".
 */
export function tokenizeCode(code: string, language: string): Token[] {
  const config = LANGUAGE_CONFIGS[language.toLowerCase()] ?? LANGUAGE_CONFIGS.javascript;
  const claimed = new Uint8Array(code.length);
  const tokens: { start: number; end: number; type: TokenType }[] = [];

  for (const rule of config) {
    const regex = new RegExp(rule.pattern.source, rule.pattern.flags.includes("g") ? rule.pattern.flags : rule.pattern.flags + "g");
    let match: RegExpExecArray | null;
    while ((match = regex.exec(code)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (end === start) { regex.lastIndex++; continue; }
      let overlaps = false;
      for (let i = start; i < end; i++) {
        if (claimed[i]) { overlaps = true; break; }
      }
      if (overlaps) continue;
      // Masked types (comment/string) claim their region; other types only
      // claim when the rule order intends priority — all rules here run in
      // priority order so first-come wins regardless of type.
      for (let i = start; i < end; i++) claimed[i] = 1;
      tokens.push({ start, end, type: rule.type });
    }
  }

  tokens.sort((a, b) => a.start - b.start);

  const result: Token[] = [];
  let pos = 0;
  for (const t of tokens) {
    if (t.start > pos) result.push({ type: "default", value: code.slice(pos, t.start) });
    result.push({ type: t.type, value: code.slice(t.start, t.end) });
    pos = t.end;
  }
  if (pos < code.length) result.push({ type: "default", value: code.slice(pos) });
  if (!result.length) return [{ type: "default", value: code }];
  return result;
}

/**
 * Get color for a token type.
 */
export function getTokenColor(type: TokenType | string, theme: "light" | "dark"): string {
  const colors = {
    light: {
      keyword: "#0000ff",
      string: "#a31515",
      comment: "#008000",
      number: "#098658",
      operator: "#000000",
      function: "#795e26",
      default: "#000000",
    },
    dark: {
      keyword: "#569cd6",
      string: "#ce9178",
      comment: "#6a9955",
      number: "#b5cea8",
      operator: "#d4d4d4",
      function: "#dcdcaa",
      default: "#d4d4d4",
    },
  };

  return colors[theme][type as keyof typeof colors.light] ?? colors[theme].default;
}
