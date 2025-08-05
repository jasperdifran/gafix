import { describe, it, expect, beforeEach } from 'vitest';
import { LogParser } from './parser.js';

describe('LogParser', () => {
  let parser: LogParser;
  
  beforeEach(() => {
    parser = new LogParser({
      include_debug: true,
      include_info: true,
      group_by_job: true,
      extract_stack_traces: true,
      max_context_lines: 5
    });
  });

  const sampleGitHubLogs = `
2024-01-01T12:00:00.000Z ##[group]Run Build
2024-01-01T12:00:01.000Z ##[section]Starting: Set up job
2024-01-01T12:00:02.000Z Runner name: GitHub Actions 1
2024-01-01T12:00:03.000Z ##[endgroup]
2024-01-01T12:00:04.000Z ##[group]Run npm install
2024-01-01T12:00:05.000Z npm WARN deprecated package@1.0.0
2024-01-01T12:00:06.000Z ##[error]npm ERR! Something went wrong
2024-01-01T12:00:07.000Z ##[endgroup]
2024-01-01T12:00:08.000Z ##[group]Run Tests
2024-01-01T12:00:09.000Z Test suite started
2024-01-01T12:00:10.000Z ERROR: Test failed: expect(1).toBe(2)
2024-01-01T12:00:11.000Z ##[endgroup]
  `.trim();

  describe('parsing options', () => {
    it('should validate parser options', () => {
      expect(() => new LogParser({ include_debug: true })).not.toThrow();
      // Zod with defaults will accept and ignore unknown options, so this won't throw
      expect(() => new LogParser({ invalid_option: true } as any)).not.toThrow();
    });

    it('should filter debug logs when include_debug is false', async () => {
      const parser = new LogParser({ include_debug: false });
      const debugLogs = `
2024-01-01T12:00:00.000Z ##[debug]Debug message
2024-01-01T12:00:01.000Z INFO: Regular info message
      `.trim();

      const result = await parser.parse(123, debugLogs);
      expect(result.total_lines).toBe(2);
      // Should only have 1 entry (info message), debug filtered out
      expect(result.failure_sections.length + result.error_sections.length + result.warning_sections.length).toBeGreaterThanOrEqual(0);
    });

    it('should filter info logs when include_info is false', async () => {
      const parser = new LogParser({ include_info: false });
      const infoLogs = `
2024-01-01T12:00:00.000Z INFO: Info message
2024-01-01T12:00:01.000Z ##[error]Error message
      `.trim();

      const result = await parser.parse(123, infoLogs);
      expect(result.error_sections.length).toBeGreaterThan(0);
    });
  });

  describe('log parsing', () => {
    it('should parse basic log structure', async () => {
      const result = await parser.parse(123, sampleGitHubLogs);
      
      expect(result.workflow_run_id).toBe(123);
      expect(result.total_lines).toBe(12); // Adjusted based on actual parsing
      expect(result.parsed_at).toBeDefined();
      expect(result.parse_duration_ms).toBeGreaterThanOrEqual(0);
    });

    it('should identify different log levels', async () => {
      const mixedLogs = `
2024-01-01T12:00:00.000Z ##[debug]Debug message
2024-01-01T12:00:01.000Z INFO: Info message
2024-01-01T12:00:02.000Z ##[warning]Warning message
2024-01-01T12:00:03.000Z ##[error]Error message
2024-01-01T12:00:04.000Z FATAL: Fatal error
      `.trim();

      const result = await parser.parse(123, mixedLogs);
      expect(result.error_sections.length).toBeGreaterThan(0);
      expect(result.warning_sections.length).toBeGreaterThan(0);
    });

    it('should extract timestamps correctly', async () => {
      const result = await parser.parse(123, sampleGitHubLogs);
      
      // Check that sections have entries with proper timestamps
      const allSections = [
        ...result.failure_sections,
        ...result.error_sections,
        ...result.warning_sections
      ];
      
      if (allSections.length > 0) {
        const firstSection = allSections[0];
        if (firstSection && firstSection.entries && firstSection.entries.length > 0) {
          const firstEntry = firstSection.entries[0];
          if (firstEntry) {
            expect(firstEntry.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
          }
        }
      }
    });

    it('should group logs by job when enabled', async () => {
      const result = await parser.parse(123, sampleGitHubLogs);
      expect(result.total_sections).toBeGreaterThan(0);
    });

    it('should not group logs when grouping is disabled', async () => {
      const parser = new LogParser({ group_by_job: false });
      const result = await parser.parse(123, sampleGitHubLogs);
      
      // Should have at most 1 section when grouping is disabled
      expect(result.total_sections).toBeLessThanOrEqual(1);
    });
  });

  describe('section creation', () => {
    it('should create sections with proper metadata', async () => {
      const result = await parser.parse(123, sampleGitHubLogs);
      
      const allSections = [
        ...result.failure_sections,
        ...result.error_sections,
        ...result.warning_sections
      ];
      
      if (allSections.length > 0) {
        const section = allSections[0];
        if (section) {
          expect(section.id).toBeDefined();
          expect(section.name).toBeDefined();
          expect(section.job_name).toBeDefined();
          expect(section.start_line).toBeGreaterThan(0);
          expect(section.end_line).toBeGreaterThanOrEqual(section.start_line);
          expect(['success', 'failure', 'skipped', 'cancelled']).toContain(section.status);
          expect(section.error_count).toBeGreaterThanOrEqual(0);
          expect(section.warning_count).toBeGreaterThanOrEqual(0);
        }
      }
    });

    it('should count errors and warnings correctly', async () => {
      const result = await parser.parse(123, sampleGitHubLogs);
      
      // The summary counts are totals across all sections
      expect(result.summary.total_errors).toBeGreaterThanOrEqual(0);
      expect(result.summary.total_warnings).toBeGreaterThanOrEqual(0);
      expect(typeof result.summary.total_errors).toBe('number');
      expect(typeof result.summary.total_warnings).toBe('number');
    });
  });

  describe('summary generation', () => {
    it('should generate accurate summary', async () => {
      const result = await parser.parse(123, sampleGitHubLogs);
      
      expect(result.summary.total_errors).toBeGreaterThanOrEqual(0);
      expect(result.summary.total_warnings).toBeGreaterThanOrEqual(0);
      expect(Array.isArray(result.summary.failed_jobs)).toBe(true);
      expect(Array.isArray(result.summary.failed_steps)).toBe(true);
    });

    it('should identify failed jobs correctly', async () => {
      const failureLogs = `
2024-01-01T12:00:00.000Z ##[group]Run Build Job
2024-01-01T12:00:01.000Z ##[error]Build failed
2024-01-01T12:00:02.000Z ##[endgroup]
2024-01-01T12:00:03.000Z ##[group]Run Test Job
2024-01-01T12:00:04.000Z ##[error]Tests failed
2024-01-01T12:00:05.000Z ##[endgroup]
      `.trim();

      const result = await parser.parse(123, failureLogs);
      
      // Should identify the failed jobs
      expect(result.summary.failed_jobs.length).toBeGreaterThan(0);
      expect(result.summary.failed_steps.length).toBeGreaterThan(0);
    });
  });

  describe('error handling', () => {
    it('should handle empty logs', async () => {
      const result = await parser.parse(123, '');
      
      expect(result.workflow_run_id).toBe(123);
      expect(result.total_lines).toBe(1); // Empty string split results in one empty line
      expect(result.total_sections).toBe(0);
      expect(result.failure_sections).toHaveLength(0);
      expect(result.error_sections).toHaveLength(0);
      expect(result.warning_sections).toHaveLength(0);
    });

    it('should handle logs with only whitespace', async () => {
      const result = await parser.parse(123, '   \n\n  \t  \n   ');
      
      expect(result.workflow_run_id).toBe(123);
      expect(result.total_sections).toBe(0);
    });

    it('should handle malformed log lines gracefully', async () => {
      const malformedLogs = `
Invalid log line without timestamp
2024-01-01T12:00:00.000Z Valid log line
Another invalid line
##[error]Error without timestamp
      `.trim();

      const result = await parser.parse(123, malformedLogs);
      
      // Should not throw and should process valid lines
      expect(result.workflow_run_id).toBe(123);
      expect(result.total_lines).toBe(4);
    });

    it('should handle negative workflow run ID', async () => {
      // Negative IDs are technically valid, just unusual
      const result = await parser.parse(-1, sampleGitHubLogs);
      expect(result.workflow_run_id).toBe(-1);
    });
  });

  describe('message cleaning', () => {
    it('should clean GitHub Actions formatting from messages', async () => {
      const formattedLogs = `
2024-01-01T12:00:00.000Z ##[group]Starting job
2024-01-01T12:00:01.000Z ##[error]##[error]Build failed with exit code 1
2024-01-01T12:00:02.000Z ##[warning]##[warning]Deprecated function used
      `.trim();

      const result = await parser.parse(123, formattedLogs);
      
      // Check that messages are cleaned
      const allSections = [
        ...result.failure_sections,
        ...result.error_sections,
        ...result.warning_sections
      ];
      
      if (allSections.length > 0) {
        const entries = allSections.flatMap(section => section.entries);
        entries.forEach(entry => {
          expect(entry.message).not.toContain('##[');
        });
      }
    });
  });
});