import {
  FailureAnalysis,
  FailureAnalysisResult,
  FailureType,
  FailureSeverity,
  FailureSubcategory,
  FailureLocation,
  LogEntry,
  LogSection,
  ParsedLog,
  ErrorCode
} from '@gafix/core';
import { FailureClassifier, ClassificationResult } from './failure-classifier.js';

export class FailureAnalyzerError extends Error {
  constructor(
    message: string,
    public readonly code: ErrorCode,
    public readonly context?: unknown
  ) {
    super(message);
    this.name = 'FailureAnalyzerError';
  }
}

interface FailurePattern {
  pattern: RegExp;
  type: FailureType;
  severity: FailureSeverity;
  extractLocation?: (match: RegExpMatchArray, line: string) => FailureLocation | undefined;
  extractMessage?: (match: RegExpMatchArray, line: string) => string;
}

interface StackTraceInfo {
  errorMessage: string;
  stackTrace: string;
  location?: FailureLocation | undefined;
}

export class FailureAnalyzer {
  private readonly classifier: FailureClassifier;
  
  private readonly testFailurePatterns: FailurePattern[] = [
    {
      pattern: /FAIL\s+(.+\.test\.(tsx|jsx|ts|js))\s*(.+)?/i,
      type: 'test_failure',
      severity: 'medium',
      extractLocation: (match) => ({
        file_path: match[1] || '',
        function_name: match[3]
      }),
      extractMessage: (match) => `Test failure in ${match[1] || 'unknown file'}`
    },
    {
      pattern: /expect\((.+)\)\.(toBe|toEqual|toMatch|toContain)\((.+)\)/i,
      type: 'test_failure',
      severity: 'medium',
      extractMessage: (match) => `Assertion failed: expect(${match[1]}).${match[2]}(${match[3]})`
    },
    {
      pattern: /AssertionError:\s*(.+)/i,
      type: 'test_failure',
      severity: 'medium',
      extractMessage: (match) => match[1] || 'Assertion failed'
    },
    {
      pattern: /Test\s+(.+)\s+failed/i,
      type: 'test_failure',
      severity: 'medium',
      extractMessage: (match) => `Test failed: ${match[1]}`
    },
    {
      pattern: /FAIL\s+(.+\.js)\s*(.+)?/i,
      type: 'test_failure',
      severity: 'medium',
      extractLocation: (match) => ({
        file_path: match[1] || '',
        function_name: match[2]
      }),
      extractMessage: (match) => `Test failure in ${match[1] || 'unknown file'}`
    }
  ];

  private readonly buildFailurePatterns: FailurePattern[] = [
    {
      pattern: /ERROR in (.+):(\d+):(\d+)/i,
      type: 'build_failure',
      severity: 'high',
      extractLocation: (match) => ({
        file_path: match[1] || '',
        line_number: parseInt(match[2] || '0', 10),
        column_number: parseInt(match[3] || '0', 10)
      }),
      extractMessage: (match) => `Build error in ${match[1] || 'unknown file'}`
    },
    {
      pattern: /Module not found:\s*Error:\s*Can't resolve '(.+)'/i,
      type: 'dependency_error',
      severity: 'high',
      extractMessage: (match) => `Module not found: ${match[1]}`
    },
    {
      pattern: /Cannot find module '(.+)'/i,
      type: 'dependency_error',
      severity: 'high',
      extractMessage: (match) => `Cannot find module: ${match[1]}`
    },
    {
      pattern: /Compilation failed/i,
      type: 'build_failure',
      severity: 'high',
      extractMessage: () => 'Compilation failed'
    }
  ];

  private readonly typeErrorPatterns: FailurePattern[] = [
    {
      pattern: /TS(\d+):\s*(.+)/i,
      type: 'type_error',
      severity: 'medium',
      extractMessage: (match) => `TypeScript Error TS${match[1]}: ${match[2]}`
    },
    {
      pattern: /Type '(.+)' is not assignable to type '(.+)'/i,
      type: 'type_error',
      severity: 'medium',
      extractMessage: (match) => `Type mismatch: '${match[1]}' is not assignable to '${match[2]}'`
    }
  ];

  private readonly lintingPatterns: FailurePattern[] = [
    {
      pattern: /(.+):(\d+):(\d+):\s*(error|warning)\s*(.+)/i,
      type: 'linting_error',
      severity: 'low',
      extractLocation: (match) => ({
        file_path: match[1] || '',
        line_number: parseInt(match[2] || '0', 10),
        column_number: parseInt(match[3] || '0', 10)
      }),
      extractMessage: (match) => `Linting ${match[4]}: ${match[5]}`
    }
  ];

  private readonly runtimeErrorPatterns: FailurePattern[] = [
    {
      pattern: /ReferenceError:\s*(.+)/i,
      type: 'runtime_error',
      severity: 'high',
      extractMessage: (match) => `Reference Error: ${match[1]}`
    },
    {
      pattern: /TypeError:\s*(.+)/i,
      type: 'runtime_error',
      severity: 'high',
      extractMessage: (match) => `Type Error: ${match[1]}`
    },
    {
      pattern: /SyntaxError:\s*(.+)/i,
      type: 'runtime_error',
      severity: 'high',
      extractMessage: (match) => `Syntax Error: ${match[1]}`
    },
    {
      pattern: /Error:\s*(.+)/i,
      type: 'runtime_error',
      severity: 'high',
      extractMessage: (match) => `Error: ${match[1]}`
    }
  ];

  constructor() {
    this.classifier = new FailureClassifier();
  }

  analyze(parsedLog: ParsedLog): FailureAnalysisResult {
    const startTime = Date.now();
    const analyses: FailureAnalysis[] = [];
    const processedSectionIds = new Set<string>();

    // Process failure sections first (these are primary failures)
    for (const section of parsedLog.failure_sections) {
      const sectionAnalyses = this.analyzeSection(section, parsedLog.workflow_run_id);
      analyses.push(...sectionAnalyses);
      processedSectionIds.add(section.id);
    }

    // Only process error sections that weren't already processed as failure sections
    for (const section of parsedLog.error_sections) {
      if (!processedSectionIds.has(section.id)) {
        const sectionAnalyses = this.analyzeSection(section, parsedLog.workflow_run_id);
        analyses.push(...sectionAnalyses);
      }
    }

    const duration = Math.max(1, Date.now() - startTime);
    const autoFixableCount = analyses.filter(a => a.confidence_score >= 0.7).length;

    return {
      analyses,
      total_failures: analyses.length,
      auto_fixable_count: autoFixableCount,
      analysis_duration_ms: duration,
      analyzed_at: new Date().toISOString()
    };
  }

  private analyzeSection(section: LogSection, workflowRunId: number): FailureAnalysis[] {
    const analyses: FailureAnalysis[] = [];
    const stackTraces = this.extractStackTraces(section.entries);

    for (const entry of section.entries) {
      if (entry.level !== 'error' && entry.level !== 'fatal') continue;

      const analysis = this.analyzeLogEntry(entry, section, workflowRunId);
      if (analysis) {
        const relatedStackTrace = stackTraces.find(st => {
          const stackStartLine = st.location?.line_number || 0;
          return stackStartLine === entry.line_number || 
                 (stackStartLine > entry.line_number && stackStartLine <= entry.line_number + 10);
        });
        
        if (relatedStackTrace) {
          analysis.stack_trace = relatedStackTrace.stackTrace;
          if (!analysis.location && relatedStackTrace.location) {
            analysis.location = relatedStackTrace.location;
          }
        }

        analyses.push(analysis);
      }
    }

    return analyses;
  }

  private analyzeLogEntry(
    entry: LogEntry, 
    section: LogSection, 
    workflowRunId: number
  ): FailureAnalysis | undefined {
    // First try the advanced classifier
    const contextEntries = section.entries.filter(e => 
      Math.abs(e.line_number - entry.line_number) <= 5
    );
    
    const classificationResult = this.classifier.classify(entry, contextEntries);
    
    if (classificationResult) {
      return this.createAnalysisFromClassification(
        classificationResult,
        entry,
        section,
        workflowRunId
      );
    }

    // Fall back to legacy pattern matching for backwards compatibility
    const patternGroups = [
      this.testFailurePatterns,
      this.buildFailurePatterns,
      this.typeErrorPatterns,
      this.runtimeErrorPatterns,
      this.lintingPatterns
    ];

    for (const patterns of patternGroups) {
      for (const pattern of patterns) {
        const match = entry.message.match(pattern.pattern) || entry.raw_line.match(pattern.pattern);
        if (match) {
          const location = pattern.extractLocation?.(match, entry.raw_line);
          const errorMessage = pattern.extractMessage?.(match, entry.raw_line) || entry.message;
          
          const confidence = this.calculateConfidence(pattern, match, entry);
          
          return {
            id: this.generateAnalysisId(entry, section),
            failure_type: pattern.type,
            severity: pattern.severity,
            title: this.generateTitle(pattern.type, errorMessage),
            description: this.generateDescription(pattern.type, errorMessage, section),
            error_message: errorMessage,
            location,
            suggested_fix: this.generateSuggestedFix(pattern.type, errorMessage),
            confidence_score: confidence,
            analyzed_at: new Date().toISOString(),
            workflow_run_id: workflowRunId
          };
        }
      }
    }

    return undefined;
  }

  private extractStackTraces(entries: LogEntry[]): StackTraceInfo[] {
    const stackTraces: StackTraceInfo[] = [];
    
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry || entry.level !== 'error') continue;
      
      const line = entry.raw_line.trim();
      
      // Look for error messages that start stack traces
      if (this.isStackTraceStart(line)) {
        const stackTrace: string[] = [line];
        const errorMessage = this.extractErrorMessage(line);
        
        // Collect following stack trace lines
        for (let j = i + 1; j < entries.length; j++) {
          const nextEntry = entries[j];
          if (!nextEntry) break;
          
          const nextLine = nextEntry.raw_line.trim();
          if (this.isStackTraceLine(nextLine)) {
            stackTrace.push(nextLine);
          } else {
            // Stop when we hit a non-stack-trace line
            break;
          }
        }
        
        if (stackTrace.length > 1) { // Only include if we have more than just the error message
          stackTraces.push(this.buildStackTraceInfo(stackTrace, errorMessage, entry));
        }
      }
    }
    
    return stackTraces;
  }

  private isStackTraceStart(line: string): boolean {
    const patterns = [
      /Error:\s*(.+)/,
      /TypeError:\s*(.+)/,
      /ReferenceError:\s*(.+)/,
      /SyntaxError:\s*(.+)/,
      /AssertionError:\s*(.+)/,
      /at\s+(.+)\s*\((.+):(\d+):(\d+)\)/
    ];

    return patterns.some(pattern => pattern.test(line));
  }

  private isStackTraceLine(line: string): boolean {
    const patterns = [
      /^\s*at\s+(.+)\s*\((.+):(\d+):(\d+)\)/,
      /^\s*at\s+(.+):(\d+):(\d+)/,
      /^\s+(.+)\s*\((.+):(\d+):(\d+)\)/,
      /^\s+(.+):(\d+):(\d+)/
    ];

    return patterns.some(pattern => pattern.test(line));
  }

  private extractErrorMessage(line: string): string {
    const patterns = [
      /(Error|TypeError|ReferenceError|SyntaxError|AssertionError):\s*(.+)/
    ];

    for (const pattern of patterns) {
      const match = line.match(pattern);
      if (match && match[2]) {
        return match[2].trim();
      }
    }

    return line.trim();
  }

  private buildStackTraceInfo(stackTrace: string[], errorMessage: string, entry?: LogEntry): StackTraceInfo {
    const location = this.extractLocationFromStackTrace(stackTrace);
    
    return {
      errorMessage,
      stackTrace: stackTrace.join('\n'),
      location: location && entry ? {
        ...location,
        line_number: entry.line_number
      } : location
    };
  }

  private extractLocationFromStackTrace(stackTrace: string[]): FailureLocation | undefined {
    for (const line of stackTrace) {
      const patterns = [
        /at\s+(.+)\s*\((.+):(\d+):(\d+)\)/,
        /at\s+(.+):(\d+):(\d+)/,
        /(.+)\s*\((.+):(\d+):(\d+)\)/,
        /(.+):(\d+):(\d+)/
      ];

      for (const pattern of patterns) {
        const match = line.match(pattern);
        if (match) {
          if (pattern.source.includes('\\((.+):(\\d+):(\\d+)\\)')) {
            return {
              file_path: match[2] || '',
              line_number: parseInt(match[3] || '0', 10),
              column_number: parseInt(match[4] || '0', 10),
              function_name: match[1]?.trim()
            };
          } else {
            return {
              file_path: match[1] || '',
              line_number: parseInt(match[2] || '0', 10),
              column_number: parseInt(match[3] || '0', 10)
            };
          }
        }
      }
    }

    return undefined;
  }

  private calculateConfidence(pattern: FailurePattern, match: RegExpMatchArray, entry: LogEntry): number {
    let confidence = 0.5;

    if (match[0]?.length > 10) confidence += 0.1;
    if (pattern.extractLocation && pattern.extractLocation(match, entry.raw_line)) confidence += 0.2;
    if (entry.level === 'error' || entry.level === 'fatal') confidence += 0.15;
    if (pattern.type === 'test_failure' && entry.raw_line.includes('test')) confidence += 0.1;
    if (pattern.type === 'build_failure' && entry.raw_line.includes('build')) confidence += 0.1;

    return Math.min(confidence, 1.0);
  }

  private generateAnalysisId(entry: LogEntry, section: LogSection): string {
    return `${section.id}_${entry.line_number}_${Date.now()}`;
  }

  private createAnalysisFromClassification(
    classification: ClassificationResult,
    entry: LogEntry,
    section: LogSection,
    workflowRunId: number
  ): FailureAnalysis {
    const errorMessage = classification.extracted_message || entry.message;
    const confidence = this.classifier.calculateOverallConfidence(classification.classification_factors);
    
    return {
      id: this.generateAnalysisId(entry, section),
      failure_type: classification.type,
      subcategory: classification.subcategory,
      severity: classification.severity,
      title: this.generateTitle(classification.type, errorMessage, classification.subcategory),
      description: this.generateDescription(classification.type, errorMessage, section, classification.subcategory),
      error_message: errorMessage,
      location: classification.location,
      suggested_fix: this.generateSuggestedFix(classification.type, errorMessage, classification.subcategory),
      confidence_score: confidence,
      classification_factors: classification.classification_factors,
      analyzed_at: new Date().toISOString(),
      workflow_run_id: workflowRunId
    };
  }

  private generateTitle(type: FailureType, message: string, subcategory?: FailureSubcategory): string {
    const typeMap: Record<FailureType, string> = {
      'test_failure': 'Test Failure',
      'build_failure': 'Build Failure',
      'linting_error': 'Linting Error',
      'type_error': 'Type Error',
      'runtime_error': 'Runtime Error',
      'dependency_error': 'Dependency Error',
      'configuration_error': 'Configuration Error',
      'security_vulnerability': 'Security Vulnerability',
      'syntax_error': 'Syntax Error',
      'import_error': 'Import Error',
      'formatting_error': 'Formatting Error'
    };

    const subcategoryMap: Record<FailureSubcategory, string> = {
      'assertion_failure': 'Assertion Failure',
      'timeout_failure': 'Test Timeout',
      'setup_teardown_failure': 'Setup/Teardown Failure',
      'mock_failure': 'Mock Failure',
      'compilation_error': 'Compilation Error',
      'bundling_error': 'Bundling Error',
      'asset_processing_error': 'Asset Processing Error',
      'javascript_syntax_error': 'JavaScript Syntax Error',
      'typescript_syntax_error': 'TypeScript Syntax Error',
      'json_syntax_error': 'JSON Syntax Error',
      'yaml_syntax_error': 'YAML Syntax Error',
      'missing_module': 'Missing Module',
      'version_conflict': 'Version Conflict',
      'circular_dependency': 'Circular Dependency',
      'invalid_import_path': 'Invalid Import Path',
      'style_violation': 'Style Violation',
      'unused_code': 'Unused Code',
      'deprecated_usage': 'Deprecated Usage',
      'security_rule_violation': 'Security Rule Violation',
      'type_mismatch': 'Type Mismatch',
      'missing_type_annotation': 'Missing Type Annotation',
      'generic_constraint_violation': 'Generic Constraint Violation',
      'null_undefined_error': 'Null/Undefined Error'
    };

    const baseTitle = subcategory ? subcategoryMap[subcategory] : typeMap[type] || 'Unknown Failure';
    const truncatedMessage = message.length > 50 ? `${message.substring(0, 50)}...` : message;
    
    return `${baseTitle}: ${truncatedMessage}`;
  }

  private generateDescription(
    _type: FailureType, 
    message: string, 
    section: LogSection, 
    subcategory?: FailureSubcategory
  ): string {
    const contextInfo = subcategory ? ` (${subcategory})` : '';
    return `${message} occurred in ${section.name} (${section.job_name})${contextInfo}`;
  }

  private generateSuggestedFix(
    type: FailureType, 
    message: string,
    subcategory?: FailureSubcategory
  ): string | undefined {
    // More specific fixes based on subcategory first
    if (subcategory) {
      switch (subcategory) {
        case 'assertion_failure':
          return 'Review the test assertion and ensure the expected value matches the actual output';
        case 'timeout_failure':
          return 'Increase test timeout or optimize the test to run faster';
        case 'setup_teardown_failure':
          return 'Check the test setup and teardown hooks for proper initialization and cleanup';
        case 'mock_failure':
          return 'Verify mock setup and expectations match the actual usage';
        case 'javascript_syntax_error':
        case 'typescript_syntax_error':
          return 'Fix the syntax error by checking brackets, semicolons, and language-specific rules';
        case 'json_syntax_error':
          return 'Validate and fix the JSON syntax - check for missing quotes, commas, or brackets';
        case 'yaml_syntax_error':
          return 'Fix YAML indentation and syntax errors';
        case 'missing_module':
          return 'Install the missing dependency using yarn install';
        case 'version_conflict':
          return 'Resolve version conflicts by updating dependencies or using compatible versions';
        case 'circular_dependency':
          return 'Refactor code to eliminate circular dependencies between modules';
        case 'invalid_import_path':
          return 'Correct the import path or ensure the file exists at the specified location';
        case 'style_violation':
          return 'Fix code style issues according to your linting configuration';
        case 'unused_code':
          return 'Remove unused variables, functions, or imports';
        case 'deprecated_usage':
          return 'Replace deprecated APIs with their modern equivalents';
        case 'security_rule_violation':
          return 'Address the security vulnerability according to security best practices';
        case 'type_mismatch':
          return 'Fix type mismatches by ensuring compatible types or adding type conversions';
        case 'missing_type_annotation':
          return 'Add proper type annotations to variables and function parameters';
        case 'null_undefined_error':
          return 'Add null/undefined checks or use optional chaining';
      }
    }

    // Fall back to general fixes based on type
    switch (type) {
      case 'test_failure':
        if (message.includes('expect')) {
          return 'Review the test assertion and ensure the expected value matches the actual output';
        }
        return 'Check the test implementation and verify the expected behavior';

      case 'build_failure':
        if (message.includes('Module not found')) {
          return 'Install the missing dependency or check the import path';
        }
        return 'Review the build configuration and fix any compilation errors';

      case 'type_error':
        return 'Add proper type annotations or fix type mismatches';

      case 'syntax_error':
        return 'Fix syntax errors by checking language-specific rules and formatting';

      case 'import_error':
      case 'dependency_error':
        return 'Install the missing dependency or check the import path';

      case 'linting_error':
        return 'Fix the code style issues according to your linting rules';

      case 'formatting_error':
        return 'Format the code according to your project style guidelines';

      case 'runtime_error':
        if (message.includes('ReferenceError') || message.includes('is not defined')) {
          return 'Define the missing variable or function';
        }
        return 'Debug the runtime issue and handle edge cases';

      default:
        return undefined;
    }
  }
}