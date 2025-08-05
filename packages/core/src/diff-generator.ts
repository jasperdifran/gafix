import type {
  UnifiedDiff,
  DiffLine,
  GeneratedFix,
  CodeChange,
  ErrorCode
} from './types.js';
import { GafixError } from './errors.js';

export class DiffGeneratorError extends GafixError {
  constructor(message: string, code: ErrorCode, context?: unknown) {
    super(message, code, context);
  }
}

export interface DiffGeneratorOptions {
  context_lines: number;
  include_line_numbers: boolean;
  max_file_size_bytes: number;
}

export class DiffGenerator {
  private readonly options: DiffGeneratorOptions;

  constructor(options: Partial<DiffGeneratorOptions> = {}) {
    this.options = {
      context_lines: options.context_lines ?? 3,
      include_line_numbers: options.include_line_numbers ?? true,
      max_file_size_bytes: options.max_file_size_bytes ?? 1024 * 1024 // 1MB
    };
  }

  generateUnifiedDiff(
    originalContent: string,
    modifiedContent: string,
    filePath: string
  ): UnifiedDiff {
    if (originalContent.length > this.options.max_file_size_bytes ||
        modifiedContent.length > this.options.max_file_size_bytes) {
      throw new DiffGeneratorError(
        'File too large for diff generation',
        'DIFF_GENERATION_FAILED',
        { file_path: filePath, original_size: originalContent.length, modified_size: modifiedContent.length }
      );
    }

    const diffLines = this.computeSimpleDiffLines(originalContent, modifiedContent);
    const stats = this.calculateStats(diffLines);

    return {
      file_path: filePath,
      original_content: originalContent,
      modified_content: modifiedContent,
      diff_lines: diffLines,
      stats,
      generated_at: new Date().toISOString()
    };
  }

  generateDiffFromFix(
    originalContent: string,
    fix: GeneratedFix
  ): UnifiedDiff {
    const modifiedContent = this.applyFixToContent(originalContent, fix.changes);
    return this.generateUnifiedDiff(originalContent, modifiedContent, fix.file_path);
  }

  formatAsUnifiedDiffText(diff: UnifiedDiff): string {
    const lines: string[] = [];
    
    lines.push(`--- a/${diff.file_path}`);
    lines.push(`+++ b/${diff.file_path}`);
    lines.push(`@@ -1,${diff.original_content.split('\n').length} +1,${diff.modified_content.split('\n').length} @@`);
    
    for (const line of diff.diff_lines) {
      let prefix = ' ';
      if (line.type === 'deletion') prefix = '-';
      else if (line.type === 'addition') prefix = '+';
      
      lines.push(`${prefix}${line.content}`);
    }
    
    return lines.join('\n');
  }

  private computeSimpleDiffLines(originalContent: string, modifiedContent: string): DiffLine[] {
    const originalLines = originalContent.split('\n');
    const modifiedLines = modifiedContent.split('\n');
    const diffLines: DiffLine[] = [];

    const maxLines = Math.max(originalLines.length, modifiedLines.length);
    
    for (let i = 0; i < maxLines; i++) {
      const originalLine = originalLines[i];
      const modifiedLine = modifiedLines[i];
      
      if (originalLine === modifiedLine) {
        if (originalLine !== undefined) {
          diffLines.push({
            type: 'context',
            content: originalLine,
            line_number_old: i + 1,
            line_number_new: i + 1
          });
        }
      } else {
        if (originalLine !== undefined) {
          diffLines.push({
            type: 'deletion',
            content: originalLine,
            line_number_old: i + 1,
            line_number_new: undefined
          });
        }
        if (modifiedLine !== undefined) {
          diffLines.push({
            type: 'addition',
            content: modifiedLine,
            line_number_old: undefined,
            line_number_new: i + 1
          });
        }
      }
    }

    return diffLines;
  }

  private calculateStats(diffLines: DiffLine[]) {
    const additions = diffLines.filter(line => line.type === 'addition').length;
    const deletions = diffLines.filter(line => line.type === 'deletion').length;
    
    return {
      additions,
      deletions,
      total_changes: additions + deletions
    };
  }

  private applyFixToContent(originalContent: string, changes: CodeChange[]): string {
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
}