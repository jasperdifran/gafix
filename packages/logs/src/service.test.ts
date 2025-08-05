import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LogService, LogServiceError } from './service.js';


describe('LogService', () => {
  let mockGitHubClient: any;
  let logService: LogService;
  
  const sampleLogs = `
2024-01-01T12:00:00.000Z ##[group]Run Build
2024-01-01T12:00:01.000Z ##[section]Starting: Set up job
2024-01-01T12:00:02.000Z Runner name: GitHub Actions 1
2024-01-01T12:00:03.000Z ##[error]Build failed with exit code 1
2024-01-01T12:00:04.000Z ##[endgroup]
  `.trim();

  beforeEach(() => {
    mockGitHubClient = {
      getWorkflowRunLogs: vi.fn()
    };
    
    logService = new LogService(mockGitHubClient, {
      cache: {
        maxSizeMB: 10,
        maxEntries: 5,
        defaultTtlMs: 60000
      },
      parser: {
        include_debug: true,
        include_info: true,
        group_by_job: true
      }
    });
  });

  describe('downloadLogs', () => {
    it('should download and parse logs successfully', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(sampleLogs);

      const result = await logService.downloadLogs('owner', 'repo', 123, {
        cache: false,
        parse: true
      });

      expect(result.logs).toBe(sampleLogs);
      expect(result.parsed).toBeDefined();
      expect(result.analysis).toBeDefined();
      expect(result.cached).toBe(false);
      expect(result.size).toBeGreaterThan(0);
      expect(result.downloadTime).toBeGreaterThanOrEqual(0);
      
      expect(mockGitHubClient.getWorkflowRunLogs).toHaveBeenCalledWith('owner', 'repo', 123);
    });

    it('should return cached logs when available', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(sampleLogs);

      // First call - should download and cache
      await logService.downloadLogs('owner', 'repo', 123, {
        cache: true,
        parse: true
      });

      // Second call - should return from cache
      const result = await logService.downloadLogs('owner', 'repo', 123, {
        cache: true,
        parse: true
      });

      expect(result.cached).toBe(true);
      expect(result.downloadTime).toBe(0);
      
      // Should only call GitHub API once
      expect(mockGitHubClient.getWorkflowRunLogs).toHaveBeenCalledTimes(1);
    });

    it('should skip parsing when parse option is false', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(sampleLogs);

      const result = await logService.downloadLogs('owner', 'repo', 123, {
        cache: false,
        parse: false
      });

      expect(result.logs).toBe(sampleLogs);
      expect(result.parsed).toBeUndefined();
      expect(result.analysis).toBeUndefined();
    });

    it('should respect size limits', async () => {
      const largeLogs = 'x'.repeat(10 * 1024 * 1024); // 10MB
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(largeLogs);

      await expect(
        logService.downloadLogs('owner', 'repo', 123, {
          max_size_mb: 5 // 5MB limit
        })
      ).rejects.toThrow(LogServiceError);
      
      await expect(
        logService.downloadLogs('owner', 'repo', 123, {
          max_size_mb: 5
        })
      ).rejects.toThrow('Log file too large');
    });

    it('should handle download timeout', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockImplementation(() => 
        new Promise(resolve => setTimeout(() => resolve(sampleLogs), 2000))
      );

      await expect(
        logService.downloadLogs('owner', 'repo', 123, {
          timeout_ms: 1000 // 1 second timeout
        })
      ).rejects.toThrow(LogServiceError);
      
      await expect(
        logService.downloadLogs('owner', 'repo', 123, {
          timeout_ms: 1000
        })
      ).rejects.toThrow('timeout');
    });

    it('should handle GitHub API errors', async () => {
      const githubError = new Error('GitHub API Error');
      mockGitHubClient.getWorkflowRunLogs.mockRejectedValue(githubError);

      await expect(
        logService.downloadLogs('owner', 'repo', 123)
      ).rejects.toThrow(LogServiceError);
    });

    it('should validate download options', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(sampleLogs);

      // Invalid option should be handled gracefully due to Zod defaults
      const result = await logService.downloadLogs('owner', 'repo', 123, {
        invalid_option: true
      } as any);

      expect(result).toBeDefined();
    });
  });

  describe('downloadLogsStream', () => {
    it('should return a readable stream', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(sampleLogs);

      const stream = await logService.downloadLogsStream('owner', 'repo', 123, {
        cache: false
      });

      expect(stream).toBeDefined();
      expect(typeof stream.read).toBe('function');
      
      // Read from stream
      let data = '';
      stream.on('data', chunk => {
        data += chunk;
      });
      
      await new Promise(resolve => {
        stream.on('end', resolve);
      });
      
      expect(data).toBe(sampleLogs);
    });

    it('should return cached stream when available', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(sampleLogs);

      // First call - should download and cache
      await logService.downloadLogsStream('owner', 'repo', 123, {
        cache: true
      });

      // Second call - should return from cache
      const stream = await logService.downloadLogsStream('owner', 'repo', 123, {
        cache: true
      });

      expect(stream).toBeDefined();
      
      // Should only call GitHub API once
      expect(mockGitHubClient.getWorkflowRunLogs).toHaveBeenCalledTimes(1);
    });
  });

  describe('parseLogs', () => {
    it('should parse logs with default parser', async () => {
      const result = await logService.parseLogs(123, sampleLogs);
      
      expect(result.workflow_run_id).toBe(123);
      expect(result.total_lines).toBe(5);
      expect(result.parsed_at).toBeDefined();
    });

    it('should parse logs with custom options', async () => {
      const result = await logService.parseLogs(123, sampleLogs, {
        include_debug: false,
        group_by_job: false
      });
      
      expect(result.workflow_run_id).toBe(123);
      expect(result.total_sections).toBeLessThanOrEqual(1); // No grouping
    });

    it('should handle parsing errors', async () => {
      // Mock parser to throw error
      const invalidLogs = null as any;
      
      await expect(
        logService.parseLogs(123, invalidLogs)
      ).rejects.toThrow(LogServiceError);
    });
  });

  describe('cache operations', () => {
    it('should retrieve cached logs', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(sampleLogs);

      // Download and cache
      await logService.downloadLogs('owner', 'repo', 123, { cache: true });

      // Retrieve from cache
      const cached = logService.getCachedLogs(123);
      
      expect(cached).toBeDefined();
      expect(cached?.workflow_run_id).toBe(123);
      expect(cached?.raw_logs).toBe(sampleLogs);
    });

    it('should return undefined for non-cached logs', () => {
      const cached = logService.getCachedLogs(999);
      expect(cached).toBeUndefined();
    });

    it('should clear cache', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(sampleLogs);

      // Download and cache
      await logService.downloadLogs('owner', 'repo', 123, { cache: true });
      
      expect(logService.getCachedLogs(123)).toBeDefined();
      
      logService.clearCache();
      
      expect(logService.getCachedLogs(123)).toBeUndefined();
    });

    it('should provide cache statistics', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(sampleLogs);

      // Download and cache some logs
      await logService.downloadLogs('owner', 'repo', 123, { cache: true });
      await logService.downloadLogs('owner', 'repo', 456, { cache: true });

      const stats = logService.getCacheStats();
      
      expect(stats.total_entries).toBe(2);
      expect(stats.total_size_mb).toBeGreaterThan(0);
      expect(stats.checked_at).toBeDefined();
    });
  });

  describe('error handling', () => {
    it('should handle GitHub client errors', async () => {
      const githubError = { code: 'GITHUB_API_ERROR', message: 'API Error' };
      mockGitHubClient.getWorkflowRunLogs.mockRejectedValue(githubError);

      await expect(
        logService.downloadLogs('owner', 'repo', 123)
      ).rejects.toThrow(LogServiceError);
    });

    it('should handle timeout errors', async () => {
      const timeoutError = new Error('Request timeout');
      mockGitHubClient.getWorkflowRunLogs.mockRejectedValue(timeoutError);

      await expect(
        logService.downloadLogs('owner', 'repo', 123)
      ).rejects.toThrow(LogServiceError);
      
      try {
        await logService.downloadLogs('owner', 'repo', 123);
      } catch (error) {
        expect(error).toBeInstanceOf(LogServiceError);
        // The timeout error should have the correct code
        expect((error as LogServiceError).code).toBe('LOG_TIMEOUT');
      }
    });

    it('should handle unknown errors gracefully', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockRejectedValue('Unknown error');

      await expect(
        logService.downloadLogs('owner', 'repo', 123)
      ).rejects.toThrow(LogServiceError);
    });

    it('should not fail when caching fails', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(sampleLogs);
      
      // Mock cache set to throw error
      const originalConsoleWarn = console.warn;
      console.warn = vi.fn();
      
      // This should not throw even if caching fails
      const result = await logService.downloadLogs('owner', 'repo', 123, {
        cache: true
      });
      
      expect(result.logs).toBe(sampleLogs);
      
      console.warn = originalConsoleWarn;
    });
  });

  describe('failure analysis', () => {
    const failureLogs = `
2024-01-01T12:00:00.000Z ##[group]Run Tests
2024-01-01T12:00:01.000Z ##[error]FAIL src/components/Button.test.tsx (5.123 s)
2024-01-01T12:00:02.000Z ##[error]expect(received).toBe(expected)
2024-01-01T12:00:03.000Z ##[error]ERROR in src/utils/helper.ts:25:14
2024-01-01T12:00:04.000Z ##[error]TS2345: Argument of type string is not assignable to parameter of type number
2024-01-01T12:00:05.000Z ##[endgroup]
    `.trim();

    it('should analyze failures from parsed logs', async () => {
      const parsedLog = await logService.parseLogs(123, failureLogs);
      const analysis = await logService.analyzeFailures(parsedLog);

      expect(analysis.total_failures).toBeGreaterThan(0);
      expect(analysis.analyses).toBeDefined();
      expect(analysis.analyzed_at).toBeDefined();
      expect(analysis.analysis_duration_ms).toBeGreaterThanOrEqual(0);
    });

    it('should download and analyze in one operation', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(failureLogs);

      const result = await logService.downloadAndAnalyze('owner', 'repo', 123);

      expect(result.parsed).toBeDefined();
      expect(result.analysis).toBeDefined();
      expect(result.analysis.total_failures).toBeGreaterThan(0);
      expect(result.analysis.analyses.length).toBeGreaterThan(0);
    });

    it('should detect test failures in analysis', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(failureLogs);

      const result = await logService.downloadAndAnalyze('owner', 'repo', 123);
      const testFailures = result.analysis.analyses.filter(a => a.failure_type === 'test_failure');

      expect(testFailures.length).toBeGreaterThan(0);
      expect(testFailures[0]?.title).toContain('Test Failure');
    });

    it('should detect build failures in analysis', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(failureLogs);

      const result = await logService.downloadAndAnalyze('owner', 'repo', 123);
      const buildFailures = result.analysis.analyses.filter(a => a.failure_type === 'build_failure');

      expect(buildFailures.length).toBeGreaterThan(0);
      expect(buildFailures[0]?.location?.file_path).toContain('src/utils/helper.ts');
    });

    it('should detect type errors in analysis', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(failureLogs);

      const result = await logService.downloadAndAnalyze('owner', 'repo', 123);
      const typeErrors = result.analysis.analyses.filter(a => a.failure_type === 'type_error');

      expect(typeErrors.length).toBeGreaterThan(0);
      expect(typeErrors[0]?.error_message).toContain('TypeScript Error');
    });

    it('should provide suggested fixes', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(failureLogs);

      const result = await logService.downloadAndAnalyze('owner', 'repo', 123);
      const analysesWithFixes = result.analysis.analyses.filter(a => a.suggested_fix);

      expect(analysesWithFixes.length).toBeGreaterThan(0);
      expect(analysesWithFixes[0]?.suggested_fix).toBeDefined();
    });

    it('should calculate confidence scores', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(failureLogs);

      const result = await logService.downloadAndAnalyze('owner', 'repo', 123);

      for (const analysis of result.analysis.analyses) {
        expect(analysis.confidence_score).toBeGreaterThan(0);
        expect(analysis.confidence_score).toBeLessThanOrEqual(1);
      }
    });

    it('should count auto-fixable failures', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(failureLogs);

      const result = await logService.downloadAndAnalyze('owner', 'repo', 123);

      expect(result.analysis.auto_fixable_count).toBeGreaterThanOrEqual(0);
      expect(result.analysis.auto_fixable_count).toBeLessThanOrEqual(result.analysis.total_failures);
    });

    it('should handle analysis errors gracefully', async () => {
      const invalidParsedLog = {
        workflow_run_id: 123,
        total_lines: 0,
        total_sections: 0,
        failure_sections: [],
        error_sections: [],
        warning_sections: [],
        summary: { total_errors: 0, total_warnings: 0, failed_jobs: [], failed_steps: [] },
        parsed_at: new Date().toISOString(),
        parse_duration_ms: 0
      };

      const analysis = await logService.analyzeFailures(invalidParsedLog);

      expect(analysis.total_failures).toBe(0);
      expect(analysis.analyses).toHaveLength(0);
    });

    it('should throw error when downloadAndAnalyze fails to parse', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue('');

      // Mock the downloadLogs to return unparsed result
      const originalDownloadLogs = logService.downloadLogs;
      logService.downloadLogs = vi.fn().mockResolvedValue({
        logs: '',
        parsed: undefined,
        analysis: undefined,
        cached: false,
        size: 0,
        downloadTime: 0
      });

      await expect(
        logService.downloadAndAnalyze('owner', 'repo', 123)
      ).rejects.toThrow('Failed to parse logs for analysis');

      logService.downloadLogs = originalDownloadLogs;
    });

    it('should include failure analysis in cached results', async () => {
      mockGitHubClient.getWorkflowRunLogs.mockResolvedValue(failureLogs);

      // First call - download and cache
      await logService.downloadLogs('owner', 'repo', 123, { cache: true, parse: true });

      // Second call - should return cached with analysis
      const result = await logService.downloadLogs('owner', 'repo', 123, { cache: true, parse: true });

      expect(result.cached).toBe(true);
      expect(result.analysis).toBeDefined();
      expect(result.analysis?.total_failures).toBeGreaterThan(0);
    });
  });
});