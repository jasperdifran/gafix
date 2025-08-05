import { z } from 'zod';
import crypto from 'crypto';
import type {
  FailureAnalysis,
  ContextBundle,
  GeneratedFix,
  UnifiedDiff,
  FixValidationResult,
  ConfidenceFactors,
  FixRollbackInfo,
  CodeChange,
  DiffLine,
  ErrorCode,
  AIProvider,
  AIFixSuggestion
} from './types.js';
import { GafixError } from './errors.js';

export interface FixGeneratorOptions {
  max_fixes_per_failure: number;
  enable_validation: boolean;
  enable_rollback: boolean;
  min_confidence_threshold: number;
  context_lines: number;
}

export const FixGeneratorOptionsSchema = z.object({
  max_fixes_per_failure: z.number().min(1).max(10).default(3),
  enable_validation: z.boolean().default(true),
  enable_rollback: z.boolean().default(true),
  min_confidence_threshold: z.number().min(0).max(1).default(0.6),
  context_lines: z.number().min(0).max(20).default(3)
});

export interface CodeValidator {
  validateSyntax(content: string, language: string): Promise<boolean>;
  validateTypes(content: string, filePath: string): Promise<boolean>;
  validateLinting(content: string, filePath: string): Promise<boolean>;
  validateSecurity(content: string, filePath: string): Promise<boolean>;
}

export interface FileSystemInterface {
  readFile(filePath: string): Promise<string>;
  writeFile(filePath: string, content: string): Promise<void>;
  backupFile(filePath: string): Promise<string>;
  restoreFile(filePath: string, backupPath: string): Promise<void>;
}

export class FixGeneratorError extends GafixError {
  constructor(message: string, code: ErrorCode, context?: unknown) {
    super(message, code, context);
  }
}

export class FixGenerator {
  private readonly options: FixGeneratorOptions;
  private readonly aiProvider: AIProvider;
  private readonly validator: CodeValidator | undefined;
  private readonly fileSystem: FileSystemInterface | undefined;
  
  constructor(
    aiProvider: AIProvider,
    options: Partial<FixGeneratorOptions> = {},
    validator?: CodeValidator,
    fileSystem?: FileSystemInterface
  ) {
    this.options = FixGeneratorOptionsSchema.parse(options);
    this.aiProvider = aiProvider;
    this.validator = validator;
    this.fileSystem = fileSystem;
  }

  async generateFix(
    failure: FailureAnalysis,
    context: ContextBundle
  ): Promise<GeneratedFix> {
    try {
      const aiSuggestion = await this.aiProvider.generateFix(failure, {
        context_bundle: context,
        max_changes: this.options.max_fixes_per_failure
      });

      const parsedFix = this.parseAIResponse(aiSuggestion, failure.id);
      
      if (parsedFix.confidence < this.options.min_confidence_threshold) {
        parsedFix.requires_human_review = true;
      }

      if (this.options.enable_validation && this.validator) {
        const validationResult = await this.validateFix(parsedFix);
        parsedFix.validation_status = validationResult.is_valid ? 'passed' : 'failed';
        
        if (!validationResult.is_valid) {
          parsedFix.requires_human_review = true;
        }
      }

      const confidenceFactors = this.calculateConfidenceFactors(parsedFix, context);
      parsedFix.confidence = this.adjustConfidenceWithFactors(parsedFix.confidence, confidenceFactors);

      return parsedFix;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error in fix generation';
      throw new FixGeneratorError(
        `Failed to generate fix for failure ${failure.id}: ${message}`,
        'FIX_GENERATION_FAILED',
        { failure_id: failure.id, error }
      );
    }
  }

  async generateDiff(fix: GeneratedFix): Promise<UnifiedDiff> {
    try {
      if (!this.fileSystem) {
        throw new FixGeneratorError(
          'File system interface not provided',
          'DIFF_GENERATION_FAILED'
        );
      }

      const originalContent = await this.fileSystem.readFile(fix.file_path);
      const modifiedContent = this.applyChangesToContent(originalContent, fix.changes);
      
      const diffLines = this.generateDiffLines(originalContent, modifiedContent);
      const stats = this.calculateDiffStats(diffLines);

      return {
        file_path: fix.file_path,
        original_content: originalContent,
        modified_content: modifiedContent,
        diff_lines: diffLines,
        stats,
        generated_at: new Date().toISOString()
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error in diff generation';
      throw new FixGeneratorError(
        `Failed to generate diff for fix ${fix.id}: ${message}`,
        'DIFF_GENERATION_FAILED',
        { fix_id: fix.id, error }
      );
    }
  }

  async validateFix(fix: GeneratedFix): Promise<FixValidationResult> {
    if (!this.validator) {
      throw new FixGeneratorError(
        'Code validator not provided',
        'CODE_VALIDATION_FAILED'
      );
    }

    try {
      if (!this.fileSystem) {
        throw new FixGeneratorError(
          'File system interface not provided',
          'CODE_VALIDATION_FAILED'
        );
      }

      const originalContent = await this.fileSystem.readFile(fix.file_path);
      const modifiedContent = this.applyChangesToContent(originalContent, fix.changes);
      
      const language = this.detectLanguage(fix.file_path);
      
      const [syntaxValid, typeCheckPassed, lintPassed, securityCheckPassed] = await Promise.all([
        this.validator.validateSyntax(modifiedContent, language),
        this.validator.validateTypes(modifiedContent, fix.file_path),
        this.validator.validateLinting(modifiedContent, fix.file_path),
        this.validator.validateSecurity(modifiedContent, fix.file_path)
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
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error in fix validation';
      throw new FixGeneratorError(
        `Failed to validate fix ${fix.id}: ${message}`,
        'CODE_VALIDATION_FAILED',
        { fix_id: fix.id, error }
      );
    }
  }

  async rollbackFix(fix: GeneratedFix, reason: string): Promise<FixRollbackInfo> {
    if (!this.options.enable_rollback) {
      throw new FixGeneratorError(
        'Rollback is disabled',
        'FIX_ROLLBACK_FAILED'
      );
    }

    if (!this.fileSystem) {
      throw new FixGeneratorError(
        'File system interface not provided',
        'FIX_ROLLBACK_FAILED'
      );
    }

    try {
      const originalContent = await this.fileSystem.readFile(fix.file_path);
      const backupPath = await this.fileSystem.backupFile(fix.file_path);
      
      let rollbackSuccessful = false;
      
      try {
        await this.fileSystem.restoreFile(fix.file_path, backupPath);
        rollbackSuccessful = true;
      } catch {
        rollbackSuccessful = false;
      }

      return {
        fix_id: fix.id,
        original_content: originalContent,
        rollback_reason: reason,
        rolled_back_at: new Date().toISOString(),
        rollback_successful: rollbackSuccessful
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error in rollback';
      throw new FixGeneratorError(
        `Failed to rollback fix ${fix.id}: ${message}`,
        'FIX_ROLLBACK_FAILED',
        { fix_id: fix.id, error }
      );
    }
  }

  private parseAIResponse(aiSuggestion: AIFixSuggestion, failureId: string): GeneratedFix {
    try {
      const content = aiSuggestion.suggested_content;
      
      let parsedResponse: any;
      try {
        const jsonMatch = content.match(/```json\s*([\s\S]*?)\s*```/);
        if (jsonMatch && jsonMatch[1]) {
          parsedResponse = JSON.parse(jsonMatch[1]);
        } else {
          parsedResponse = JSON.parse(content);
        }
      } catch {
        throw new Error('AI response is not valid JSON');
      }

      if (!parsedResponse.fix || !parsedResponse.fix.file_path || !parsedResponse.fix.changes) {
        throw new Error('AI response missing required fix structure');
      }

      const changes: CodeChange[] = parsedResponse.fix.changes.map((change: any) => ({
        type: change.type,
        start_line: change.start_line,
        end_line: change.end_line,
        new_content: change.new_content,
        original_content: change.original_content
      }));

      return {
        id: crypto.randomUUID(),
        failure_id: failureId,
        file_path: parsedResponse.fix.file_path,
        changes,
        reasoning: parsedResponse.reasoning || 'No reasoning provided',
        confidence: Math.min(Math.max(parsedResponse.confidence || 0.5, 0), 1),
        requires_human_review: parsedResponse.requires_human_review || false,
        potential_impacts: parsedResponse.potential_impacts || [],
        generated_by: `${this.aiProvider.type}:${this.aiProvider.model.model_name}`,
        generated_at: new Date().toISOString(),
        validation_status: 'pending'
      };
    } catch (error) {
      throw new FixGeneratorError(
        'Failed to parse AI response',
        'FIX_GENERATION_FAILED',
        { error, ai_response: aiSuggestion.suggested_content }
      );
    }
  }

  private applyChangesToContent(originalContent: string, changes: CodeChange[]): string {
    const lines = originalContent.split('\n');
    const sortedChanges = [...changes].sort((a, b) => b.start_line - a.start_line);

    for (const change of sortedChanges) {
      switch (change.type) {
        case 'replace':
          const endLine = change.end_line || change.start_line;
          const newLines = change.new_content.split('\n');
          lines.splice(change.start_line - 1, endLine - change.start_line + 1, ...newLines);
          break;
        case 'insert':
          const insertLines = change.new_content.split('\n');
          lines.splice(change.start_line - 1, 0, ...insertLines);
          break;
        case 'delete':
          const deleteEndLine = change.end_line || change.start_line;
          lines.splice(change.start_line - 1, deleteEndLine - change.start_line + 1);
          break;
      }
    }

    return lines.join('\n');
  }

  private generateDiffLines(originalContent: string, modifiedContent: string): DiffLine[] {
    const originalLines = originalContent.split('\n');
    const modifiedLines = modifiedContent.split('\n');
    const diffLines: DiffLine[] = [];

    let oldLineNum = 1;
    let newLineNum = 1;
    let i = 0, j = 0;

    while (i < originalLines.length || j < modifiedLines.length) {
      if (i < originalLines.length && j < modifiedLines.length) {
        if (originalLines[i] === modifiedLines[j]) {
          diffLines.push({
            type: 'context',
            content: originalLines[i] || '',
            line_number_old: oldLineNum,
            line_number_new: newLineNum
          });
          i++;
          j++;
          oldLineNum++;
          newLineNum++;
        } else {
          diffLines.push({
            type: 'deletion',
            content: originalLines[i] || '',
            line_number_old: oldLineNum,
            line_number_new: undefined
          });
          i++;
          oldLineNum++;
        }
      } else if (i < originalLines.length) {
        diffLines.push({
          type: 'deletion',
          content: originalLines[i] || '',
          line_number_old: oldLineNum,
          line_number_new: undefined
        });
        i++;
        oldLineNum++;
      } else {
        diffLines.push({
          type: 'addition',
          content: modifiedLines[j] || '',
          line_number_old: undefined,
          line_number_new: newLineNum
        });
        j++;
        newLineNum++;
      }
    }

    return diffLines;
  }

  private calculateDiffStats(diffLines: DiffLine[]) {
    const additions = diffLines.filter(line => line.type === 'addition').length;
    const deletions = diffLines.filter(line => line.type === 'deletion').length;
    
    return {
      additions,
      deletions,
      total_changes: additions + deletions
    };
  }

  private calculateConfidenceFactors(fix: GeneratedFix, context: ContextBundle): ConfidenceFactors {
    const patternMatchStrength = this.calculatePatternMatchStrength(fix);
    const contextCompleteness = this.calculateContextCompleteness(context);
    const changeComplexity = this.calculateChangeComplexity(fix.changes);
    const validationScore = fix.validation_status === 'passed' ? 1.0 : 
                           fix.validation_status === 'failed' ? 0.0 : 0.5;
    const aiModelConfidence = fix.confidence;

    return {
      pattern_match_strength: patternMatchStrength,
      context_completeness: contextCompleteness,
      change_complexity: changeComplexity,
      validation_score: validationScore,
      ai_model_confidence: aiModelConfidence
    };
  }

  private adjustConfidenceWithFactors(_baseConfidence: number, factors: ConfidenceFactors): number {
    const weights = {
      pattern_match_strength: 0.2,
      context_completeness: 0.15,
      change_complexity: 0.25,
      validation_score: 0.3,
      ai_model_confidence: 0.1
    };

    const weightedScore = 
      factors.pattern_match_strength * weights.pattern_match_strength +
      factors.context_completeness * weights.context_completeness +
      factors.change_complexity * weights.change_complexity +
      factors.validation_score * weights.validation_score +
      factors.ai_model_confidence * weights.ai_model_confidence;

    return Math.min(Math.max(weightedScore, 0), 1);
  }

  private calculatePatternMatchStrength(fix: GeneratedFix): number {
    const hasSpecificLineNumbers = fix.changes.every(change => 
      change.start_line > 0 && (change.end_line === undefined || change.end_line >= change.start_line)
    );
    
    const hasOriginalContent = fix.changes.some(change => change.original_content);
    
    return (hasSpecificLineNumbers ? 0.6 : 0.3) + (hasOriginalContent ? 0.4 : 0.0);
  }

  private calculateContextCompleteness(context: ContextBundle): number {
    const hasPrimaryContext = context.primary_context.content.length > 0;
    const hasRelatedContexts = context.related_contexts.length > 0;
    const hasRelatedFiles = context.related_files.length > 0;
    
    let score = 0;
    if (hasPrimaryContext) score += 0.5;
    if (hasRelatedContexts) score += 0.3;
    if (hasRelatedFiles) score += 0.2;
    
    return score;
  }

  private calculateChangeComplexity(changes: CodeChange[]): number {
    const totalChanges = changes.length;
    const complexChanges = changes.filter(change => 
      change.type === 'replace' && change.new_content.split('\n').length > 5
    ).length;
    
    if (totalChanges === 0) return 1.0;
    
    const complexityRatio = complexChanges / totalChanges;
    return Math.max(1.0 - complexityRatio, 0.1);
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
      'rs': 'rust',
      'cpp': 'cpp',
      'c': 'c',
      'cs': 'csharp',
      'php': 'php',
      'rb': 'ruby',
      'swift': 'swift',
      'kt': 'kotlin'
    };
    
    return languageMap[extension] || 'text';
  }
}