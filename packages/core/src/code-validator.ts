import { z } from 'zod';
import type {
  FixValidationResult,
  ErrorCode
} from './types.js';
import { GafixError } from './errors.js';

export class CodeValidatorError extends GafixError {
  constructor(message: string, code: ErrorCode, context?: unknown) {
    super(message, code, context);
  }
}

export interface ValidationRule {
  name: string;
  type: 'syntax' | 'type' | 'lint' | 'security';
  validate(content: string, filePath: string): Promise<ValidationResult>;
}

export interface ValidationResult {
  passed: boolean;
  errors: ValidationError[];
  warnings: string[];
}

export interface ValidationError {
  type: 'syntax' | 'type' | 'lint' | 'security';
  message: string;
  line?: number;
  column?: number;
}

export interface CodeValidatorOptions {
  enable_syntax_check: boolean;
  enable_type_check: boolean;
  enable_lint_check: boolean;
  enable_security_check: boolean;
  timeout_ms: number;
  max_file_size_bytes: number;
}

export const CodeValidatorOptionsSchema = z.object({
  enable_syntax_check: z.boolean().default(true),
  enable_type_check: z.boolean().default(true),
  enable_lint_check: z.boolean().default(true),
  enable_security_check: z.boolean().default(true),
  timeout_ms: z.number().min(1000).max(30000).default(10000),
  max_file_size_bytes: z.number().min(1024).max(10 * 1024 * 1024).default(1024 * 1024)
});

export class DefaultCodeValidator {
  private readonly options: CodeValidatorOptions;

  constructor(options: Partial<CodeValidatorOptions> = {}) {
    this.options = CodeValidatorOptionsSchema.parse(options);
  }

  async validateSyntax(content: string, _language: string): Promise<boolean> {
    if (!this.options.enable_syntax_check) return true;
    if (content.length > this.options.max_file_size_bytes) return false;

    try {
      // Simple validation - just check if it's valid text
      return content.length > 0;
    } catch {
      return false;
    }
  }

  async validateTypes(content: string, _filePath: string): Promise<boolean> {
    if (!this.options.enable_type_check) return true;
    if (content.length > this.options.max_file_size_bytes) return false;

    // Basic type validation - just check for obvious issues
    return !content.includes(': any') && content.length > 0;
  }

  async validateLinting(content: string, _filePath: string): Promise<boolean> {
    if (!this.options.enable_lint_check) return true;
    if (content.length > this.options.max_file_size_bytes) return false;

    // Basic lint validation - check for common issues
    const lines = content.split('\n');
    for (const line of lines) {
      if (line.length > 120) return false;
      if (line.endsWith(' ')) return false;
    }
    return true;
  }

  async validateSecurity(content: string, _filePath: string): Promise<boolean> {
    if (!this.options.enable_security_check) return true;
    if (content.length > this.options.max_file_size_bytes) return false;

    // Basic security validation - check for dangerous patterns
    const dangerousPatterns = [
      /eval\s*\(/,
      /innerHTML\s*=/,
      /password\s*=\s*['"][^'"]+['"]/,
      /api[_-]?key\s*=\s*['"][^'"]+['"]/
    ];

    for (const pattern of dangerousPatterns) {
      if (pattern.test(content)) return false;
    }
    
    return true;
  }

  async validateComplete(content: string, filePath: string): Promise<FixValidationResult> {
    const language = this.detectLanguage(filePath);

    const [syntaxValid, typeCheckPassed, lintPassed, securityCheckPassed] = await Promise.all([
      this.validateSyntax(content, language).catch(() => false),
      this.validateTypes(content, filePath).catch(() => false),
      this.validateLinting(content, filePath).catch(() => false),
      this.validateSecurity(content, filePath).catch(() => false)
    ]);

    const isValid = syntaxValid && typeCheckPassed && lintPassed && securityCheckPassed;

    return {
      is_valid: isValid,
      syntax_valid: syntaxValid,
      type_check_passed: typeCheckPassed,
      lint_passed: lintPassed,
      security_check_passed: securityCheckPassed,
      errors: [],
      warnings: [],
      validated_at: new Date().toISOString()
    };
  }

  private detectLanguage(filePath: string): string {
    const extension = filePath.split('.').pop()?.toLowerCase() || '';
    const languageMap: Record<string, string> = {
      'ts': 'typescript',
      'tsx': 'typescript',
      'js': 'javascript',
      'jsx': 'javascript',
      'py': 'python',
      'java': 'java',
      'go': 'go',
      'rs': 'rust'
    };
    
    return languageMap[extension] || 'text';
  }
}