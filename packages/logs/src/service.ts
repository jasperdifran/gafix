import { Readable } from 'stream';
import { GitHubClient } from '@gafix/github';
import {
  LogDownloadOptions,
  LogDownloadOptionsSchema,
  LogParserOptions,
  ParsedLog,
  LogCacheEntry,
  FailureAnalysisResult,
  ErrorCode
} from '@gafix/core';
import { LogCache, LogCacheOptions } from './cache.js';
import { LogParser } from './parser.js';
import { FailureAnalyzer } from './failure-analyzer.js';

export class LogServiceError extends Error {
  constructor(
    message: string,
    public readonly code: ErrorCode,
    public readonly context?: unknown
  ) {
    super(message);
    this.name = 'LogServiceError';
  }
}

export interface LogServiceOptions {
  cache?: LogCacheOptions;
  parser?: Partial<LogParserOptions>;
}

export interface LogDownloadResult {
  logs: string;
  parsed?: ParsedLog | undefined;
  analysis?: FailureAnalysisResult | undefined;
  cached: boolean;
  size: number;
  downloadTime: number;
}

export class LogService {
  private readonly cache: LogCache;
  private readonly parser: LogParser;
  private readonly analyzer: FailureAnalyzer;

  constructor(
    private readonly githubClient: GitHubClient,
    options: LogServiceOptions = {}
  ) {
    this.cache = new LogCache(options.cache);
    this.parser = new LogParser(options.parser);
    this.analyzer = new FailureAnalyzer();
  }

  async downloadLogs(
    owner: string,
    repo: string,
    runId: number,
    options: Partial<LogDownloadOptions> = {}
  ): Promise<LogDownloadResult> {
    const validatedOptions = LogDownloadOptionsSchema.parse(options);
    const startTime = Date.now();

    if (validatedOptions.cache) {
      const cached = this.cache.get(runId);
      if (cached) {
        let analysis: FailureAnalysisResult | undefined;
        if (cached.parsed_logs) {
          analysis = this.analyzer.analyze(cached.parsed_logs);
        }
        
        return {
          logs: cached.raw_logs,
          parsed: cached.parsed_logs,
          analysis,
          cached: true,
          size: cached.file_size,
          downloadTime: 0
        };
      }
    }

    try {
      const logs = validatedOptions.stream
        ? await this.downloadLogsWithStream(owner, repo, runId, validatedOptions)
        : await this.downloadLogsDirectly(owner, repo, runId, validatedOptions);

      const downloadTime = Date.now() - startTime;
      const size = Buffer.byteLength(logs, 'utf8');

      this.validateLogSize(size, validatedOptions.max_size_mb);

      let parsed: ParsedLog | undefined;
      let analysis: FailureAnalysisResult | undefined;
      
      if (validatedOptions.parse) {
        parsed = await this.parser.parse(runId, logs);
        if (parsed) {
          analysis = this.analyzer.analyze(parsed);
        }
      }

      if (validatedOptions.cache) {
        await this.cacheResult(runId, logs, parsed, size);
      }

      return {
        logs,
        parsed,
        analysis,
        cached: false,
        size,
        downloadTime
      };

    } catch (error) {
      throw this.handleError(error);
    }
  }

  async downloadLogsStream(
    owner: string,
    repo: string,
    runId: number,
    options: Partial<LogDownloadOptions> = {}
  ): Promise<Readable> {
    const validatedOptions = LogDownloadOptionsSchema.parse(options);

    if (validatedOptions.cache) {
      const cached = this.cache.get(runId);
      if (cached) {
        return Readable.from([cached.raw_logs]);
      }
    }

    try {
      // For streaming, we need to use the GitHub client's raw response
      // This is a simplified approach since Octokit doesn't directly support streaming
      const logs = await this.githubClient.getWorkflowRunLogs(owner, repo, runId);
      const stream = Readable.from([logs]);
      
      // Cache the result for future use
      if (validatedOptions.cache) {
        const size = Buffer.byteLength(logs, 'utf8');
        this.validateLogSize(size, validatedOptions.max_size_mb);
        
        let parsed: ParsedLog | undefined;
        if (validatedOptions.parse) {
          parsed = await this.parser.parse(runId, logs);
        }
        
        await this.cacheResult(runId, logs, parsed, size);
      }
      
      return stream;

    } catch (error) {
      throw this.handleError(error);
    }
  }

  async parseLogs(
    runId: number,
    rawLogs: string,
    options?: Partial<LogParserOptions>
  ): Promise<ParsedLog> {
    try {
      const parser = options ? new LogParser(options) : this.parser;
      return await parser.parse(runId, rawLogs);
    } catch (error) {
      throw this.handleError(error);
    }
  }

  async analyzeFailures(parsedLog: ParsedLog): Promise<FailureAnalysisResult> {
    try {
      return this.analyzer.analyze(parsedLog);
    } catch (error) {
      throw this.handleError(error);
    }
  }

  async downloadAndAnalyze(
    owner: string,
    repo: string,
    runId: number,
    options: Partial<LogDownloadOptions> = {}
  ): Promise<{ parsed: ParsedLog; analysis: FailureAnalysisResult }> {
    const result = await this.downloadLogs(owner, repo, runId, { 
      ...options, 
      parse: true 
    });

    if (!result.parsed) {
      throw new LogServiceError(
        'Failed to parse logs for analysis',
        'LOG_PARSE_FAILED'
      );
    }

    const analysis = result.analysis || this.analyzer.analyze(result.parsed);

    return {
      parsed: result.parsed,
      analysis
    };
  }

  getCachedLogs(runId: number): LogCacheEntry | undefined {
    return this.cache.get(runId);
  }

  clearCache(): void {
    this.cache.clear();
  }

  getCacheStats() {
    return this.cache.getStats();
  }

  private async downloadLogsDirectly(
    owner: string,
    repo: string,
    runId: number,
    options: LogDownloadOptions
  ): Promise<string> {
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new LogServiceError(
          'Log download timeout',
          'LOG_TIMEOUT',
          { timeout_ms: options.timeout_ms, run_id: runId }
        ));
      }, options.timeout_ms);
    });

    const downloadPromise = this.githubClient.getWorkflowRunLogs(owner, repo, runId);

    return Promise.race([downloadPromise, timeoutPromise]);
  }

  private async downloadLogsWithStream(
    owner: string,
    repo: string,
    runId: number,
    options: LogDownloadOptions
  ): Promise<string> {
    // For now, we'll use the direct method since GitHub's API returns the full log
    // In a production environment, you might want to implement chunk-by-chunk processing
    return this.downloadLogsDirectly(owner, repo, runId, options);
  }

  private validateLogSize(sizeBytes: number, maxSizeMB: number): void {
    const sizeMB = sizeBytes / (1024 * 1024);
    if (sizeMB > maxSizeMB) {
      throw new LogServiceError(
        `Log file too large: ${sizeMB.toFixed(2)}MB (max: ${maxSizeMB}MB)`,
        'LOG_TOO_LARGE',
        { size_mb: sizeMB, max_size_mb: maxSizeMB }
      );
    }
  }

  private async cacheResult(
    runId: number,
    rawLogs: string,
    parsedLogs: ParsedLog | undefined,
    size: number
  ): Promise<void> {
    try {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 3600000); // 1 hour TTL

      const cacheEntry: LogCacheEntry = {
        workflow_run_id: runId,
        cache_key: `workflow_run_${runId}`,
        raw_logs: rawLogs,
        parsed_logs: parsedLogs,
        file_size: size,
        created_at: now.toISOString(),
        expires_at: expiresAt.toISOString(),
        access_count: 1
      };

      this.cache.set(cacheEntry);
    } catch (error) {
      // Don't fail the main operation if caching fails
      console.warn('Failed to cache log result:', error);
    }
  }

  private handleError(error: unknown): LogServiceError {
    if (error instanceof LogServiceError) {
      return error;
    }

    if (error && typeof error === 'object' && 'code' in error) {
      const errorCode = (error as { code: string }).code;
      if (errorCode === 'GITHUB_API_ERROR') {
        return new LogServiceError(
          'Failed to download logs from GitHub',
          'LOG_DOWNLOAD_FAILED',
          error
        );
      }
    }

    if (error instanceof Error) {
      if (error.message.includes('timeout') || error.message.includes('TIMEOUT')) {
        return new LogServiceError(error.message, 'LOG_TIMEOUT', error);
      }
      
      if (error.message.includes('too large') || error.message.includes('TOO_LARGE')) {
        return new LogServiceError(error.message, 'LOG_TOO_LARGE', error);
      }
      
      if (error.message.includes('parse') || error.message.includes('PARSE_FAILED')) {
        return new LogServiceError(error.message, 'LOG_PARSE_FAILED', error);
      }
    }

    return new LogServiceError(
      error instanceof Error ? error.message : 'Unknown log service error',
      'LOG_DOWNLOAD_FAILED',
      error
    );
  }
}