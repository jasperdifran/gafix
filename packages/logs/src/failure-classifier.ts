import {
  FailureType,
  FailureSubcategory,
  FailureSeverity,
  FailureLocation,
  FailureClassificationFactors,
  LogEntry,
  ErrorCode
} from '@gafix/core';

export class FailureClassifierError extends Error {
  constructor(
    message: string,
    public readonly code: ErrorCode,
    public readonly context?: unknown
  ) {
    super(message);
    this.name = 'FailureClassifierError';
  }
}

interface ClassificationPattern {
  pattern: RegExp;
  type: FailureType;
  subcategory?: FailureSubcategory;
  severity: FailureSeverity;
  weight: number;
  extractLocation?: (match: RegExpMatchArray, line: string) => FailureLocation | undefined;
  extractMessage?: (match: RegExpMatchArray, line: string) => string;
  contextPatterns?: RegExp[];
}

export interface ClassificationResult {
  type: FailureType;
  subcategory: FailureSubcategory | undefined;
  severity: FailureSeverity;
  confidence: number;
  classification_factors: FailureClassificationFactors;
  extracted_message: string | undefined;
  location: FailureLocation | undefined;
}

export class FailureClassifier {
  private readonly syntaxErrorPatterns: ClassificationPattern[] = [
    {
      pattern: /JSON\.parse.*Unexpected token/i,
      type: 'syntax_error',
      subcategory: 'json_syntax_error',
      severity: 'medium',
      weight: 0.95,
      extractMessage: () => 'Invalid JSON syntax'
    },
    {
      pattern: /TS\d+:\s*(.+syntax.+)/i,
      type: 'syntax_error',
      subcategory: 'typescript_syntax_error',
      severity: 'high',
      weight: 0.95,
      extractMessage: (match) => `TypeScript Syntax Error: ${match[1]}`,
      contextPatterns: [/\.tsx?$/i, /typescript/i]
    },
    {
      pattern: /SyntaxError:\s*(.+)/i,
      type: 'syntax_error',
      subcategory: 'javascript_syntax_error',
      severity: 'high',
      weight: 0.9,
      extractMessage: (match) => `JavaScript Syntax Error: ${match[1]}`,
      contextPatterns: [/\.jsx?$/i, /javascript/i]
    },
    {
      pattern: /Unexpected token\s*(.+)/i,
      type: 'syntax_error',
      subcategory: 'javascript_syntax_error',
      severity: 'high',
      weight: 0.85,
      extractMessage: (match) => `Unexpected token: ${match[1]}`
    },
    {
      pattern: /YAMLException:\s*(.+)/i,
      type: 'syntax_error',
      subcategory: 'yaml_syntax_error',
      severity: 'medium',
      weight: 0.8,
      extractMessage: (match) => `YAML Syntax Error: ${match[1]}`,
      contextPatterns: [/\.ya?ml$/i]
    }
  ];

  private readonly testAssertionPatterns: ClassificationPattern[] = [
    {
      pattern: /expect\((.+)\)\.(toBe|toEqual|toMatch|toContain|toHaveLength|toBeNull|toBeUndefined|toBeTruthy|toBeFalsy)\((.+)\)/i,
      type: 'test_failure',
      subcategory: 'assertion_failure',
      severity: 'medium',
      weight: 0.95,
      extractMessage: (match) => `Assertion failed: expect(${match[1]}).${match[2]}(${match[3]})`
    },
    {
      pattern: /AssertionError:\s*(.+)/i,
      type: 'test_failure',
      subcategory: 'assertion_failure',
      severity: 'medium',
      weight: 0.9,
      extractMessage: (match) => match[1] || 'Assertion failed'
    },
    {
      pattern: /Test\s+(.+)\s+timed\s+out/i,
      type: 'test_failure',
      subcategory: 'timeout_failure',
      severity: 'medium',
      weight: 0.85,
      extractMessage: (match) => `Test timeout: ${match[1]}`
    },
    {
      pattern: /(beforeEach|afterEach|beforeAll|afterAll).+failed/i,
      type: 'test_failure',
      subcategory: 'setup_teardown_failure',
      severity: 'high',
      weight: 0.8,
      extractMessage: (match) => `Test setup/teardown failed: ${match[1]}`
    },
    {
      pattern: /Mock.*not.*called|Mock.*called.*times/i,
      type: 'test_failure',
      subcategory: 'mock_failure',
      severity: 'medium',
      weight: 0.8,
      extractMessage: () => 'Mock assertion failed'
    }
  ];

  private readonly dependencyImportPatterns: ClassificationPattern[] = [
    {
      pattern: /Module not found:\s*Error:\s*Can't resolve '(.+)'/i,
      type: 'import_error',
      subcategory: 'missing_module',
      severity: 'high',
      weight: 0.95,
      extractMessage: (match) => `Module not found: ${match[1]}`
    },
    {
      pattern: /Cannot find module '(.+)'/i,
      type: 'import_error',
      subcategory: 'missing_module',
      severity: 'high',
      weight: 0.9,
      extractMessage: (match) => `Cannot find module: ${match[1]}`
    },
    {
      pattern: /ENOENT.*no such file or directory.*'(.+)'/i,
      type: 'import_error',
      subcategory: 'invalid_import_path',
      severity: 'high',
      weight: 0.85,
      extractMessage: (match) => `File not found: ${match[1]}`
    },
    {
      pattern: /Circular dependency detected/i,
      type: 'dependency_error',
      subcategory: 'circular_dependency',
      severity: 'medium',
      weight: 0.9,
      extractMessage: () => 'Circular dependency detected'
    },
    {
      pattern: /version conflict.*requires\s+(.+)\s+but\s+(.+)\s+is installed/i,
      type: 'dependency_error',
      subcategory: 'version_conflict',
      severity: 'medium',
      weight: 0.85,
      extractMessage: (match) => `Version conflict: requires ${match[1]} but ${match[2]} is installed`
    }
  ];

  private readonly lintFormattingPatterns: ClassificationPattern[] = [
    {
      pattern: /(.+):(\d+):(\d+):\s*(error|warning)\s+(.+)\s+\((.+)\)/i,
      type: 'linting_error',
      subcategory: 'style_violation',
      severity: 'low',
      weight: 0.8,
      extractLocation: (match) => ({
        file_path: match[1] || '',
        line_number: parseInt(match[2] || '0', 10),
        column_number: parseInt(match[3] || '0', 10)
      }),
      extractMessage: (match) => `${match[4]}: ${match[5]} (${match[6]})`
    },
    {
      pattern: /(.+)\s+is\s+defined\s+but\s+never\s+used/i,
      type: 'linting_error',
      subcategory: 'unused_code',
      severity: 'low',
      weight: 0.7,
      extractMessage: (match) => `Unused variable: ${match[1]}`
    },
    {
      pattern: /(.+)\s+is\s+deprecated/i,
      type: 'linting_error',
      subcategory: 'deprecated_usage',
      severity: 'medium',
      weight: 0.75,
      extractMessage: (match) => `Deprecated usage: ${match[1]}`
    },
    {
      pattern: /Prettier.*formatting/i,
      type: 'formatting_error',
      severity: 'low',
      weight: 0.6,
      extractMessage: () => 'Code formatting issues detected'
    },
    {
      pattern: /(security|vulnerable|unsafe).*detected/i,
      type: 'linting_error',
      subcategory: 'security_rule_violation',
      severity: 'high',
      weight: 0.9,
      extractMessage: () => 'Security vulnerability detected'
    }
  ];

  private readonly typeErrorPatterns: ClassificationPattern[] = [
    {
      pattern: /TS(\d+):\s*(.+)/i,
      type: 'type_error',
      severity: 'medium',
      weight: 0.9,
      extractMessage: (match) => `TypeScript Error TS${match[1]}: ${match[2]}`
    },
    {
      pattern: /Type '(.+)' is not assignable to type '(.+)'/i,
      type: 'type_error',
      subcategory: 'type_mismatch',
      severity: 'medium',
      weight: 0.95,
      extractMessage: (match) => `Type mismatch: '${match[1]}' is not assignable to '${match[2]}'`
    },
    {
      pattern: /Property '(.+)' does not exist on type '(.+)'/i,
      type: 'type_error',
      subcategory: 'type_mismatch',
      severity: 'medium',
      weight: 0.9,
      extractMessage: (match) => `Property '${match[1]}' does not exist on type '${match[2]}'`
    },
    {
      pattern: /Cannot find name '(.+)'/i,
      type: 'type_error',
      subcategory: 'missing_type_annotation',
      severity: 'medium',
      weight: 0.85,
      extractMessage: (match) => `Cannot find name: ${match[1]}`
    },
    {
      pattern: /Argument of type.*is not assignable to parameter of type/i,
      type: 'type_error',
      subcategory: 'type_mismatch',
      severity: 'medium',
      weight: 0.9,
      extractMessage: () => 'Function argument type mismatch'
    },
    {
      pattern: /Object is possibly 'null'|Object is possibly 'undefined'/i,
      type: 'type_error',
      subcategory: 'null_undefined_error',
      severity: 'medium',
      weight: 0.85,
      extractMessage: () => 'Possible null or undefined access'
    }
  ];

  classify(entry: LogEntry, context: LogEntry[] = []): ClassificationResult | undefined {
    // Process pattern groups in order of specificity to ensure the most specific match wins
    const patternGroups = [
      this.syntaxErrorPatterns,
      this.testAssertionPatterns,
      this.dependencyImportPatterns,
      this.typeErrorPatterns,
      this.lintFormattingPatterns
    ];

    let bestMatch: {
      pattern: ClassificationPattern;
      match: RegExpMatchArray;
      score: number;
    } | undefined;

    for (const patterns of patternGroups) {
      for (const pattern of patterns) {
        const match = entry.message.match(pattern.pattern) || entry.raw_line.match(pattern.pattern);
        if (match) {
          const contextScore = this.calculateContextScore(pattern, entry, context);
          const score = pattern.weight * contextScore;
          
          if (!bestMatch || score > bestMatch.score) {
            bestMatch = { pattern, match, score };
          }
        }
      }
    }

    if (!bestMatch) {
      return undefined;
    }

    const { pattern, match } = bestMatch;
    const location = pattern.extractLocation?.(match, entry.raw_line);
    const extractedMessage = pattern.extractMessage?.(match, entry.raw_line);
    const classificationFactors = this.calculateClassificationFactors(pattern, match, entry, context);

    return {
      type: pattern.type,
      subcategory: pattern.subcategory,
      severity: pattern.severity,
      confidence: bestMatch.score,
      classification_factors: classificationFactors,
      extracted_message: extractedMessage,
      location
    };
  }

  private calculateContextScore(pattern: ClassificationPattern, entry: LogEntry, context: LogEntry[]): number {
    let score = 1.0;

    if (pattern.contextPatterns) {
      for (const contextPattern of pattern.contextPatterns) {
        const contextMatch = context.some(ctx => 
          contextPattern.test(ctx.raw_line) || contextPattern.test(ctx.message)
        );
        if (contextMatch) {
          score += 0.1;
        }
      }
    }

    if (entry.level === 'error' || entry.level === 'fatal') {
      score += 0.05;
    }

    return Math.min(score, 1.2);
  }

  private calculateClassificationFactors(
    pattern: ClassificationPattern,
    match: RegExpMatchArray,
    entry: LogEntry,
    context: LogEntry[]
  ): FailureClassificationFactors {
    const patternMatchStrength = Math.min(
      (match[0]?.length || 0) / 50 + pattern.weight,
      1.0
    );

    const contextRelevance = context.length > 0 ? 
      Math.min(0.5 + (context.length * 0.1), 1.0) : 0.3;

    const locationSpecificity = pattern.extractLocation ?
      (pattern.extractLocation(match, entry.raw_line) ? 0.9 : 0.5) : 0.3;

    const errorMessageClarity = match[0] && match[0].length > 10 ? 
      Math.min(0.4 + (match[0].length / 100), 1.0) : 0.2;

    const stackTraceQuality = entry.raw_line.includes('at ') || 
      context.some(ctx => ctx.raw_line.includes('at ')) ? 0.8 : 0.2;

    return {
      pattern_match_strength: patternMatchStrength,
      context_relevance: contextRelevance,
      location_specificity: locationSpecificity,
      error_message_clarity: errorMessageClarity,
      stack_trace_quality: stackTraceQuality
    };
  }

  calculateOverallConfidence(factors: FailureClassificationFactors): number {
    const weights = {
      pattern_match_strength: 0.3,
      context_relevance: 0.2,
      location_specificity: 0.2,
      error_message_clarity: 0.15,
      stack_trace_quality: 0.15
    };

    return (
      factors.pattern_match_strength * weights.pattern_match_strength +
      factors.context_relevance * weights.context_relevance +
      factors.location_specificity * weights.location_specificity +
      factors.error_message_clarity * weights.error_message_clarity +
      factors.stack_trace_quality * weights.stack_trace_quality
    );
  }
}