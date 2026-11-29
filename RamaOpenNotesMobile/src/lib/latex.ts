/**
 * LaTeX math rendering utilities.
 * This provides basic LaTeX parsing and rendering for mathematical expressions.
 */

export interface MathToken {
  type: "number" | "operator" | "symbol" | "variable" | "function" | "bracket";
  value: string;
}

/**
 * Parse inline LaTeX math ($...$ or \(...\)).
 */
export function parseInlineMath(text: string): string[] {
  const inlineRegex = /\$(?!\$)(.*?)\$(?!\$)|\\\((.*?)\\\)/g;
  const matches: string[] = [];
  let match;

  while ((match = inlineRegex.exec(text)) !== null) {
    matches.push(match[1] || match[2]);
  }

  return matches;
}

/**
 * Parse block LaTeX math ($$...$$ or \[...\]).
 */
export function parseBlockMath(text: string): string[] {
  const blockRegex = /\$\$(.*?)\$\$/gs;
  const matches: string[] = [];
  let match;

  while ((match = blockRegex.exec(text)) !== null) {
    matches.push(match[1]);
  }

  return matches;
}

/**
 * Tokenize a LaTeX expression.
 */
export function tokenizeLatex(latex: string): MathToken[] {
  const tokens: MathToken[] = [];
  const patterns = [
    { regex: /\\[a-zA-Z]+/g, type: "function" as const },
    { regex: /\\[^\s]/g, type: "symbol" as const },
    { regex: /\d+\.?\d*/g, type: "number" as const },
    { regex: /[+\-*/=<>]/g, type: "operator" as const },
    { regex: /[{}\[\]()]/g, type: "bracket" as const },
    { regex: /[a-zA-Z]/g, type: "variable" as const },
  ];

  for (const { regex, type } of patterns) {
    let match;
    const copy = latex;
    while ((match = regex.exec(copy)) !== null) {
      tokens.push({ type, value: match[0] });
    }
  }

  return tokens;
}

/**
 * Convert LaTeX to a simple text representation (fallback for rendering).
 */
export function latexToText(latex: string): string {
  return latex
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "($1)/($2)")
    .replace(/\\sqrt\{([^}]+)\}/g, "√($1)")
    .replace(/\\sum/g, "Σ")
    .replace(/\\prod/g, "Π")
    .replace(/\\int/g, "∫")
    .replace(/\\partial/g, "∂")
    .replace(/\\infty/g, "∞")
    .replace(/\\alpha/g, "α")
    .replace(/\\beta/g, "β")
    .replace(/\\gamma/g, "γ")
    .replace(/\\delta/g, "δ")
    .replace(/\\theta/g, "θ")
    .replace(/\\pi/g, "π")
    .replace(/\^\{([^}]+)\}/g, "^($1)")
    .replace(/_\{([^}]+)\}/g, "_($1)")
    .replace(/\\cdot/g, "·")
    .replace(/\\times/g, "×")
    .replace(/\\div/g, "÷")
    .replace(/\\le/g, "≤")
    .replace(/\\ge/g, "≥")
    .replace(/\\ne/g, "≠")
    .replace(/\\approx/g, "≈");
}

/**
 * Check if a string contains LaTeX math.
 */
export function containsLatex(text: string): boolean {
  return /\$[^$]+\$/.test(text) || /\\\([^)]+\\\)/.test(text) || /\$\$[^$]+\$\$/.test(text);
}

/**
 * Extract all LaTeX expressions from text.
 */
export function extractLatexExpressions(text: string): { type: "inline" | "block"; latex: string; index: number }[] {
  const expressions: { type: "inline" | "block"; latex: string; index: number }[] = [];

  // Block math
  const blockRegex = /\$\$(.*?)\$\$/gs;
  let match;
  while ((match = blockRegex.exec(text)) !== null) {
    expressions.push({ type: "block", latex: match[1], index: match.index });
  }

  // Inline math
  const inlineRegex = /\$(?!\$)(.*?)\$(?!\$)|\\\((.*?)\\\)/g;
  while ((match = inlineRegex.exec(text)) !== null) {
    expressions.push({ type: "inline", latex: match[1] || match[2], index: match.index });
  }

  return expressions.sort((a, b) => a.index - b.index);
}
