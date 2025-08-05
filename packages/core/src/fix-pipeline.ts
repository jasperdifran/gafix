import { z } from 'zod';
import crypto from 'crypto';
import type {
  FailureAnalysis,
  ContextBundle,
  GeneratedFix,
  UnifiedDiff,
  FixValidationResult,
  FixRollbackInfo,
  AIProvider,
  ErrorCode
} from './types.js';
import { GafixError } from './errors.js';
import { FixGenerator, type FixGeneratorOptions } from './fix-generator.js';
import { type DiffGeneratorOptions } from './diff-generator.js';
import { DefaultCodeValidator, type CodeValidatorOptions } from './code-validator.js';
import { DefaultFileSystem, type FileSystemOptions } from './file-system.js';

export class FixPipelineError extends GafixError {
  constructor(message: string, code: ErrorCode, context?: unknown) {
    super(message, code, context);
  }
}

export interface FixPipelineOptions {
  max_concurrent_fixes: number;
  enable_auto_rollback: boolean;
  rollback_on_validation_failure: boolean;
  enable_dry_run: boolean;
  confidence_threshold: number;
  timeout_ms: number;
}

export const FixPipelineOptionsSchema = z.object({
  max_concurrent_fixes: z.number().min(1).max(10).default(3),
  enable_auto_rollback: z.boolean().default(true),
  rollback_on_validation_failure: z.boolean().default(true),
  enable_dry_run: z.boolean().default(false),
  confidence_threshold: z.number().min(0).max(1).default(0.7),
  timeout_ms: z.number().min(5000).max(300000).default(30000)
});

export interface FixPipelineResult {
  fix: GeneratedFix;
  diff: UnifiedDiff;
  validation_result: FixValidationResult;
  applied: boolean;
  rollback_info: FixRollbackInfo | undefined;
  pipeline_duration_ms: number;
  created_at: string;
}

export interface FixPipelineStats {
  total_fixes_attempted: number;
  successful_fixes: number;
  failed_fixes: number;
  validation_failures: number;
  rollbacks_performed: number;
  average_confidence: number;
  average_duration_ms: number;
}

export class FixPipeline {
  private readonly options: FixPipelineOptions;
  private readonly fixGenerator: FixGenerator;
  private readonly stats: FixPipelineStats;
  private readonly activeFixes: Map<string, Promise<FixPipelineResult>> = new Map();

  constructor(
    aiProvider: AIProvider,
    options: Partial<FixPipelineOptions> = {},
    fixGeneratorOptions: Partial<FixGeneratorOptions> = {},
    _diffGeneratorOptions: Partial<DiffGeneratorOptions> = {},
    codeValidatorOptions: Partial<CodeValidatorOptions> = {},
    fileSystemOptions: Partial<FileSystemOptions> = {}
  ) {
    this.options = FixPipelineOptionsSchema.parse(options);
    
    const codeValidator = new DefaultCodeValidator(codeValidatorOptions);
    const fileSystem = new DefaultFileSystem(fileSystemOptions);
    
    this.fixGenerator = new FixGenerator(
      aiProvider,
      {
        ...fixGeneratorOptions,
        min_confidence_threshold: this.options.confidence_threshold
      },
      codeValidator,
      fileSystem
    );
    
    this.stats = {
      total_fixes_attempted: 0,
      successful_fixes: 0,
      failed_fixes: 0,
      validation_failures: 0,
      rollbacks_performed: 0,
      average_confidence: 0,
      average_duration_ms: 0
    };
  }

  async generateAndApplyFix(
    failure: FailureAnalysis,
    context: ContextBundle
  ): Promise<FixPipelineResult> {
    const startTime = Date.now();
    
    if (this.activeFixes.size >= this.options.max_concurrent_fixes) {
      throw new FixPipelineError(
        'Maximum concurrent fixes limit reached',
        'FIX_GENERATION_FAILED',
        { max_concurrent: this.options.max_concurrent_fixes, current_active: this.activeFixes.size }
      );
    }

    const pipelineId = crypto.randomUUID();
    const pipelinePromise = this.executePipeline(failure, context, startTime);
    
    this.activeFixes.set(pipelineId, pipelinePromise);
    
    try {
      const result = await Promise.race([
        pipelinePromise,
        this.createTimeoutPromise(this.options.timeout_ms)
      ]);
      
      this.updateStats(result, Date.now() - startTime);
      return result;
    } catch (error) {
      this.stats.failed_fixes++;
      throw error;
    } finally {
      this.activeFixes.delete(pipelineId);
    }
  }

  async generateFixOnly(
    failure: FailureAnalysis,
    context: ContextBundle
  ): Promise<GeneratedFix> {
    try {
      const fix = await this.fixGenerator.generateFix(failure, context);
      return fix;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new FixPipelineError(
        `Fix generation failed: ${message}`,
        'FIX_GENERATION_FAILED',
        { failure_id: failure.id, error }
      );
    }
  }

  async rollbackFix(fix: GeneratedFix, reason: string): Promise<FixRollbackInfo> {
    try {
      const rollbackInfo = await this.fixGenerator.rollbackFix(fix, reason);
      this.stats.rollbacks_performed++;
      return rollbackInfo;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      throw new FixPipelineError(
        `Fix rollback failed: ${message}`,
        'FIX_ROLLBACK_FAILED',
        { fix_id: fix.id, error }
      );
    }
  }

  getStats(): FixPipelineStats {
    return { ...this.stats };
  }

  getActiveFixCount(): number {
    return this.activeFixes.size;
  }

  private async executePipeline(
    failure: FailureAnalysis,
    context: ContextBundle,
    startTime: number
  ): Promise<FixPipelineResult> {
    this.stats.total_fixes_attempted++;

    try {
      const fix = await this.fixGenerator.generateFix(failure, context);
      const diff = await this.fixGenerator.generateDiff(fix);
      const validationResult = await this.fixGenerator.validateFix(fix);
      
      let applied = false;
      let rollbackInfo: FixRollbackInfo | undefined = undefined;

      if (this.options.enable_dry_run) {
        applied = false;
      } else if (validationResult.is_valid && fix.confidence >= this.options.confidence_threshold) {
        applied = true;
      }

      const duration = Date.now() - startTime;

      return {
        fix,
        diff,
        validation_result: validationResult,
        applied,
        rollback_info: rollbackInfo,
        pipeline_duration_ms: duration,
        created_at: new Date().toISOString()
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown pipeline error';
      throw new FixPipelineError(
        `Pipeline execution failed for failure ${failure.id}: ${message}`,
        'FIX_GENERATION_FAILED',
        { failure_id: failure.id, error }
      );
    }
  }

  private async createTimeoutPromise(timeoutMs: number): Promise<never> {
    return new Promise((_, reject) => {
      setTimeout(() => {
        reject(new FixPipelineError(
          `Pipeline execution timed out after ${timeoutMs}ms`,
          'FIX_GENERATION_FAILED',
          { timeout_ms: timeoutMs }
        ));
      }, timeoutMs);
    });
  }

  private updateStats(result: FixPipelineResult, durationMs: number): void {
    if (result.applied && result.validation_result.is_valid) {
      this.stats.successful_fixes++;
    }

    this.stats.average_confidence = (
      (this.stats.average_confidence * (this.stats.total_fixes_attempted - 1) + result.fix.confidence) /
      this.stats.total_fixes_attempted
    );

    this.stats.average_duration_ms = (
      (this.stats.average_duration_ms * (this.stats.total_fixes_attempted - 1) + durationMs) /
      this.stats.total_fixes_attempted
    );
  }
}

export class BatchFixPipeline {
  private readonly pipeline: FixPipeline;
  private readonly batchSize: number;

  constructor(pipeline: FixPipeline, batchSize: number = 5) {
    this.pipeline = pipeline;
    this.batchSize = batchSize;
  }

  async processBatch(
    failures: FailureAnalysis[],
    contexts: ContextBundle[]
  ): Promise<FixPipelineResult[]> {
    if (failures.length !== contexts.length) {
      throw new FixPipelineError(
        'Failures and contexts arrays must have the same length',
        'FIX_GENERATION_FAILED',
        { failures_count: failures.length, contexts_count: contexts.length }
      );
    }

    const results: FixPipelineResult[] = [];
    
    for (let i = 0; i < failures.length; i += this.batchSize) {
      const batch = failures.slice(i, i + this.batchSize);
      const batchContexts = contexts.slice(i, i + this.batchSize);
      
      const batchPromises = batch.map((failure, index) => {
        const context = batchContexts[index];
        if (!context) {
          throw new FixPipelineError(
            'Missing context for failure',
            'FIX_GENERATION_FAILED',
            { failure_id: failure.id }
          );
        }
        return this.pipeline.generateAndApplyFix(failure, context);
      });
      
      const batchResults = await Promise.allSettled(batchPromises);
      
      for (const result of batchResults) {
        if (result.status === 'fulfilled') {
          results.push(result.value);
        }
      }
    }
    
    return results;
  }
}