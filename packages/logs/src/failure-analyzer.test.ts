import { describe, it, expect } from 'vitest';
import { FailureAnalyzer } from './failure-analyzer.js';
import { ParsedLog, LogSection, LogEntry } from '@gafix/core';

describe('FailureAnalyzer', () => {
  const analyzer = new FailureAnalyzer();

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

  const createMockSection = (
    entries: LogEntry[],
    name = 'test-section',
    jobName = 'test-job'
  ): LogSection => ({
    id: `${jobName}_${name}_1`,
    name,
    job_name: jobName,
    start_line: 1,
    end_line: entries.length,
    status: 'failure',
    entries,
    error_count: entries.filter(e => e.level === 'error').length,
    warning_count: entries.filter(e => e.level === 'warning').length
  });

  const createMockParsedLog = (sections: LogSection[]): ParsedLog => ({
    workflow_run_id: 123,
    total_lines: 100,
    total_sections: sections.length,
    failure_sections: sections.filter(s => s.status === 'failure'),
    error_sections: sections.filter(s => s.error_count > 0),
    warning_sections: sections.filter(s => s.warning_count > 0),
    summary: {
      total_errors: sections.reduce((sum, s) => sum + s.error_count, 0),
      total_warnings: sections.reduce((sum, s) => sum + s.warning_count, 0),
      failed_jobs: sections.map(s => s.job_name),
      failed_steps: sections.map(s => s.name)
    },
    parsed_at: new Date().toISOString(),
    parse_duration_ms: 100
  });

  describe('Test Failure Analysis', () => {
    it('should detect Jest test failures', () => {
      const entry = createMockLogEntry('FAIL src/components/__tests__/Button.test.tsx (5.123 s)');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.failure_type).toBe('test_failure');
      expect(result.analyses[0]?.severity).toBe('medium');
      expect(result.analyses[0]?.location?.file_path).toBe('src/components/__tests__/Button.test.tsx');
    });

    it('should detect assertion failures', () => {
      const entry = createMockLogEntry('expect(received).toBe(expected)');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.failure_type).toBe('test_failure');
      expect(result.analyses[0]?.error_message).toContain('Assertion failed');
    });

    it('should detect AssertionError messages', () => {
      const entry = createMockLogEntry('AssertionError: Expected value to be truthy');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.failure_type).toBe('test_failure');
      expect(result.analyses[0]?.error_message).toBe('Expected value to be truthy');
    });
  });

  describe('Build Failure Analysis', () => {
    it('should detect TypeScript build errors', () => {
      const entry = createMockLogEntry('ERROR in src/utils/helper.ts:25:14');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.failure_type).toBe('build_failure');
      expect(result.analyses[0]?.severity).toBe('high');
      expect(result.analyses[0]?.location).toEqual({
        file_path: 'src/utils/helper.ts',
        line_number: 25,
        column_number: 14
      });
    });

    it('should detect module not found errors', () => {
      const entry = createMockLogEntry("Module not found: Error: Can't resolve 'lodash'");
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.failure_type).toBe('import_error');
      expect(result.analyses[0]?.error_message).toBe("Module not found: lodash");
    });

    it('should detect compilation failures', () => {
      const entry = createMockLogEntry('Compilation failed');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.failure_type).toBe('build_failure');
      expect(result.analyses[0]?.severity).toBe('high');
    });
  });

  describe('Type Error Analysis', () => {
    it('should detect TypeScript errors', () => {
      const entry = createMockLogEntry('TS2345: Argument of type string is not assignable to parameter of type number');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.failure_type).toBe('type_error');
      expect(result.analyses[0]?.error_message).toContain('TypeScript Error TS2345');
    });

    it('should detect type assignment errors', () => {
      const entry = createMockLogEntry("Type 'string' is not assignable to type 'number'");
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.failure_type).toBe('type_error');
      expect(result.analyses[0]?.error_message).toContain('Type mismatch');
    });
  });

  describe('Runtime Error Analysis', () => {
    it('should detect ReferenceError', () => {
      const entry = createMockLogEntry('ReferenceError: someVariable is not defined');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.failure_type).toBe('runtime_error');
      expect(result.analyses[0]?.severity).toBe('high');
      expect(result.analyses[0]?.error_message).toBe('Reference Error: someVariable is not defined');
    });

    it('should detect TypeError', () => {
      const entry = createMockLogEntry('TypeError: Cannot read property of undefined');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.failure_type).toBe('runtime_error');
      expect(result.analyses[0]?.error_message).toBe('Type Error: Cannot read property of undefined');
    });
  });

  describe('Linting Error Analysis', () => {
    it('should detect linting errors', () => {
      const entry = createMockLogEntry('src/components/Button.tsx:10:5: error no-unused-vars');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.failure_type).toBe('linting_error');
      expect(result.analyses[0]?.severity).toBe('low');
      expect(result.analyses[0]?.location).toEqual({
        file_path: 'src/components/Button.tsx',
        line_number: 10,
        column_number: 5
      });
    });
  });

  describe('Stack Trace Extraction', () => {
    it('should extract stack traces from log entries', () => {
      const entries = [
        createMockLogEntry('TypeError: Cannot read property of undefined', 'error', 1),
        createMockLogEntry('    at Object.handler (/app/src/handler.js:25:10)', 'error', 2),
        createMockLogEntry('    at processRequest (/app/src/server.js:45:3)', 'error', 3)
      ];
      const section = createMockSection(entries);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.stack_trace).toContain('TypeError: Cannot read property of undefined');
      expect(result.analyses[0]?.stack_trace).toContain('at Object.handler');
      expect(result.analyses[0]?.stack_trace).toContain('at processRequest');
    });

    it('should extract location from stack trace', () => {
      const entries = [
        createMockLogEntry('Error: Something went wrong', 'error', 1),
        createMockLogEntry('    at myFunction (/app/src/utils.js:42:15)', 'error', 2)
      ];
      const section = createMockSection(entries);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(1);
      expect(result.analyses[0]?.location?.file_path).toBe('/app/src/utils.js');
      expect(result.analyses[0]?.location?.line_number).toBe(1); // Entry line number
      expect(result.analyses[0]?.location?.function_name).toBe('myFunction');
    });
  });

  describe('Suggested Fixes', () => {
    it('should suggest fixes for test failures', () => {
      const entry = createMockLogEntry('expect(result).toBe(expected)');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses[0]?.suggested_fix).toContain('Review the test assertion');
    });

    it('should suggest fixes for dependency errors', () => {
      const entry = createMockLogEntry("Module not found: Error: Can't resolve 'react'");
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses[0]?.suggested_fix).toContain('Install the missing dependency');
    });

    it('should suggest fixes for type errors', () => {
      const entry = createMockLogEntry('TS2345: Type error occurred');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses[0]?.suggested_fix).toContain('Add proper type annotations');
    });

    it('should suggest fixes for runtime errors', () => {
      const entry = createMockLogEntry('ReferenceError: myVar is not defined');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses[0]?.suggested_fix).toContain('Define the missing variable');
    });
  });

  describe('Analysis Result', () => {
    it('should return proper analysis result structure', () => {
      const entries = [
        createMockLogEntry('FAIL test.js'),
        createMockLogEntry('ERROR in build.js:10:5')
      ];
      const section = createMockSection(entries);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.total_failures).toBe(2);
      expect(result.analyses).toHaveLength(2);
      expect(result.auto_fixable_count).toBeGreaterThanOrEqual(0);
      expect(result.analysis_duration_ms).toBeGreaterThan(0);
      expect(result.analyzed_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('should calculate confidence scores correctly', () => {
      const entry = createMockLogEntry('FAIL src/test.js with detailed information');
      const section = createMockSection([entry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses[0]?.confidence_score).toBeGreaterThan(0.5);
      expect(result.analyses[0]?.confidence_score).toBeLessThanOrEqual(1.0);
    });

    it('should count auto-fixable failures based on confidence', () => {
      const highConfidenceEntry = createMockLogEntry('ERROR in src/file.ts:10:5');
      const lowConfidenceEntry = createMockLogEntry('Some generic error');
      
      const section = createMockSection([highConfidenceEntry, lowConfidenceEntry]);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      // At least the high confidence error should be auto-fixable
      expect(result.auto_fixable_count).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Edge Cases', () => {
    it('should handle empty parsed logs', () => {
      const parsedLog = createMockParsedLog([]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(0);
      expect(result.total_failures).toBe(0);
      expect(result.auto_fixable_count).toBe(0);
    });

    it('should handle sections with no error entries', () => {
      const entries = [
        createMockLogEntry('Info message', 'info'),
        createMockLogEntry('Warning message', 'warning')
      ];
      const section = createMockSection(entries);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(0);
    });

    it('should handle malformed log entries gracefully', () => {
      const entries = [
        createMockLogEntry(''), // Empty message
        createMockLogEntry('Just some text without patterns')
      ];
      const section = createMockSection(entries);
      const parsedLog = createMockParsedLog([section]);

      const result = analyzer.analyze(parsedLog);

      expect(result.analyses).toHaveLength(0);
      expect(result.total_failures).toBe(0);
    });
  });
});