import { describe, it, expect } from 'vitest';
import { FailureClassifier } from './failure-classifier.js';
import { LogEntry } from '@gafix/core';

describe('FailureClassifier', () => {
  const classifier = new FailureClassifier();

  const createMockLogEntry = (
    message: string,
    level: 'error' | 'warning' | 'info' | 'debug' = 'error',
    lineNumber = 1
  ): LogEntry => ({
    timestamp: new Date().toISOString(),
    level,
    message,
    line_number: lineNumber,
    raw_line: message
  });

  describe('Syntax Error Classification', () => {
    it('should classify JavaScript syntax errors', () => {
      const entry = createMockLogEntry('SyntaxError: Unexpected token )');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('syntax_error');
      expect(result?.subcategory).toBe('javascript_syntax_error');
      expect(result?.severity).toBe('high');
      expect(result?.extracted_message).toContain('JavaScript Syntax Error');
    });

    it('should classify TypeScript syntax errors', () => {
      const entry = createMockLogEntry('TS1005: Unexpected syntax error in function declaration');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('syntax_error');
      expect(result?.subcategory).toBe('typescript_syntax_error');
      expect(result?.severity).toBe('high');
      expect(result?.extracted_message).toContain('TypeScript Syntax Error');
    });

    it('should classify JSON syntax errors', () => {
      const entry = createMockLogEntry('JSON.parse error: Unexpected token } in JSON');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('syntax_error');
      expect(result?.subcategory).toBe('json_syntax_error');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toBe('Invalid JSON syntax');
    });

    it('should classify YAML syntax errors', () => {
      const entry = createMockLogEntry('YAMLException: bad indentation of a mapping entry');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('syntax_error');
      expect(result?.subcategory).toBe('yaml_syntax_error');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toContain('YAML Syntax Error');
    });
  });

  describe('Test Assertion Classification', () => {
    it('should classify expect() assertion failures', () => {
      const entry = createMockLogEntry('expect(result).toBe(expected)');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('test_failure');
      expect(result?.subcategory).toBe('assertion_failure');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toContain('Assertion failed');
    });

    it('should classify AssertionError messages', () => {
      const entry = createMockLogEntry('AssertionError: Expected true but got false');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('test_failure');
      expect(result?.subcategory).toBe('assertion_failure');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toBe('Expected true but got false');
    });

    it('should classify test timeout failures', () => {
      const entry = createMockLogEntry('Test "should complete quickly" timed out after 5000ms');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('test_failure');
      expect(result?.subcategory).toBe('timeout_failure');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toContain('Test timeout');
    });

    it('should classify setup/teardown failures', () => {
      const entry = createMockLogEntry('beforeEach hook failed with error');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('test_failure');
      expect(result?.subcategory).toBe('setup_teardown_failure');
      expect(result?.severity).toBe('high');
      expect(result?.extracted_message).toContain('Test setup/teardown failed');
    });

    it('should classify mock assertion failures', () => {
      const entry = createMockLogEntry('Mock function was not called');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('test_failure');
      expect(result?.subcategory).toBe('mock_failure');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toBe('Mock assertion failed');
    });
  });

  describe('Dependency/Import Error Classification', () => {
    it('should classify module not found errors', () => {
      const entry = createMockLogEntry("Module not found: Error: Can't resolve 'lodash'");
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('import_error');
      expect(result?.subcategory).toBe('missing_module');
      expect(result?.severity).toBe('high');
      expect(result?.extracted_message).toBe('Module not found: lodash');
    });

    it('should classify cannot find module errors', () => {
      const entry = createMockLogEntry("Cannot find module 'react'");
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('import_error');
      expect(result?.subcategory).toBe('missing_module');
      expect(result?.severity).toBe('high');
      expect(result?.extracted_message).toBe('Cannot find module: react');
    });

    it('should classify file not found errors', () => {
      const entry = createMockLogEntry("ENOENT: no such file or directory './nonexistent.js'");
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('import_error');
      expect(result?.subcategory).toBe('invalid_import_path');
      expect(result?.severity).toBe('high');
      expect(result?.extracted_message).toContain('File not found');
    });

    it('should classify circular dependency errors', () => {
      const entry = createMockLogEntry('Circular dependency detected between modules');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('dependency_error');
      expect(result?.subcategory).toBe('circular_dependency');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toBe('Circular dependency detected');
    });

    it('should classify version conflict errors', () => {
      const entry = createMockLogEntry('version conflict: package requires ^2.0.0 but 1.5.0 is installed');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('dependency_error');
      expect(result?.subcategory).toBe('version_conflict');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toContain('Version conflict');
    });
  });

  describe('Linting and Formatting Classification', () => {
    it('should classify linting errors with location', () => {
      const entry = createMockLogEntry('src/utils.ts:25:10: error no-unused-vars (eslint)');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('linting_error');
      expect(result?.subcategory).toBe('style_violation');
      expect(result?.severity).toBe('low');
      expect(result?.location).toEqual({
        file_path: 'src/utils.ts',
        line_number: 25,
        column_number: 10
      });
    });

    it('should classify unused variable warnings', () => {
      const entry = createMockLogEntry('myVariable is defined but never used');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('linting_error');
      expect(result?.subcategory).toBe('unused_code');
      expect(result?.severity).toBe('low');
      expect(result?.extracted_message).toContain('Unused variable');
    });

    it('should classify deprecated API usage', () => {
      const entry = createMockLogEntry('React.createClass is deprecated');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('linting_error');
      expect(result?.subcategory).toBe('deprecated_usage');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toContain('Deprecated usage');
    });

    it('should classify formatting errors', () => {
      const entry = createMockLogEntry('Prettier formatting violations detected');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('formatting_error');
      expect(result?.severity).toBe('low');
      expect(result?.extracted_message).toBe('Code formatting issues detected');
    });

    it('should classify security rule violations', () => {
      const entry = createMockLogEntry('Security vulnerability detected in dependency');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('linting_error');
      expect(result?.subcategory).toBe('security_rule_violation');
      expect(result?.severity).toBe('high');
      expect(result?.extracted_message).toBe('Security vulnerability detected');
    });
  });

  describe('Type Error Classification', () => {
    it('should classify TypeScript errors', () => {
      const entry = createMockLogEntry('TS2345: Argument of type string is not assignable');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('type_error');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toContain('TypeScript Error TS2345');
    });

    it('should classify type assignment errors', () => {
      const entry = createMockLogEntry("Type 'string' is not assignable to type 'number'");
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('type_error');
      expect(result?.subcategory).toBe('type_mismatch');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toContain('Type mismatch');
    });

    it('should classify property existence errors', () => {
      const entry = createMockLogEntry("Property 'foo' does not exist on type 'Bar'");
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('type_error');
      expect(result?.subcategory).toBe('type_mismatch');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toContain("Property 'foo' does not exist");
    });

    it('should classify missing name errors', () => {
      const entry = createMockLogEntry("Cannot find name 'undefinedVariable'");
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('type_error');
      expect(result?.subcategory).toBe('missing_type_annotation');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toContain('Cannot find name');
    });

    it('should classify null/undefined errors', () => {
      const entry = createMockLogEntry("Object is possibly 'null'");
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('type_error');
      expect(result?.subcategory).toBe('null_undefined_error');
      expect(result?.severity).toBe('medium');
      expect(result?.extracted_message).toBe('Possible null or undefined access');
    });
  });

  describe('Confidence Scoring', () => {
    it('should calculate classification factors correctly', () => {
      const entry = createMockLogEntry('TS2345: Type string is not assignable to type number');
      const result = classifier.classify(entry);

      expect(result?.classification_factors).toBeDefined();
      expect(result?.classification_factors.pattern_match_strength).toBeGreaterThan(0.5);
      expect(result?.classification_factors.error_message_clarity).toBeGreaterThan(0.2);
      expect(result?.classification_factors.location_specificity).toBeDefined();
      expect(result?.classification_factors.context_relevance).toBeDefined();
      expect(result?.classification_factors.stack_trace_quality).toBeDefined();
    });

    it('should calculate overall confidence correctly', () => {
      const entry = createMockLogEntry('TypeError: Cannot read property of undefined');
      const result = classifier.classify(entry);

      if (result) {
        const overallConfidence = classifier.calculateOverallConfidence(result.classification_factors);
        expect(overallConfidence).toBeGreaterThan(0);
        expect(overallConfidence).toBeLessThanOrEqual(1);
      }
    });

    it('should provide higher confidence for more specific patterns', () => {
      const specificEntry = createMockLogEntry('TS2345: Argument of type string is not assignable to parameter of type number');
      const genericEntry = createMockLogEntry('Error occurred');

      const specificResult = classifier.classify(specificEntry);
      const genericResult = classifier.classify(genericEntry);

      if (specificResult && genericResult) {
        const specificConfidence = classifier.calculateOverallConfidence(specificResult.classification_factors);
        const genericConfidence = classifier.calculateOverallConfidence(genericResult.classification_factors);
        
        expect(specificConfidence).toBeGreaterThan(genericConfidence);
      }
    });
  });

  describe('Context Awareness', () => {
    it('should use context to improve classification', () => {
      const entry = createMockLogEntry('SyntaxError: Unexpected token');
      const context = [
        createMockLogEntry('Processing file: utils.js'),
        createMockLogEntry('Running JavaScript compilation')
      ];

      const result = classifier.classify(entry, context);

      expect(result).toBeDefined();
      expect(result?.type).toBe('syntax_error');
      expect(result?.subcategory).toBe('javascript_syntax_error');
    });

    it('should handle entries without matching patterns', () => {
      const entry = createMockLogEntry('Some random log message that does not match any pattern');
      const result = classifier.classify(entry);

      expect(result).toBeUndefined();
    });

    it('should prioritize higher-weight patterns', () => {
      const entry = createMockLogEntry('expect(result).toBe(5) AssertionError: Expected 5 but got 3');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('test_failure');
      expect(result?.subcategory).toBe('assertion_failure');
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty log entries', () => {
      const entry = createMockLogEntry('');
      const result = classifier.classify(entry);

      expect(result).toBeUndefined();
    });

    it('should handle entries with only whitespace', () => {
      const entry = createMockLogEntry('   \n\t  ');
      const result = classifier.classify(entry);

      expect(result).toBeUndefined();
    });

    it('should handle entries with special characters', () => {
      const entry = createMockLogEntry('SyntaxError: Unexpected token @#$%^&*()');
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('syntax_error');
    });

    it('should handle very long error messages', () => {
      const longMessage = 'SyntaxError: ' + 'Very long error message '.repeat(50);
      const entry = createMockLogEntry(longMessage);
      const result = classifier.classify(entry);

      expect(result).toBeDefined();
      expect(result?.type).toBe('syntax_error');
      expect(result?.extracted_message).toBeDefined();
    });
  });
});