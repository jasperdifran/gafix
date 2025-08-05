import {
  LogEntry,
  LogSection,
  ParsedLog,
  LogParserOptions,
  LogParserOptionsSchema,
  LogSeverity,
  ErrorCode
} from '@gafix/core';

export class LogParserError extends Error {
  constructor(
    message: string,
    public readonly code: ErrorCode,
    public readonly context?: unknown
  ) {
    super(message);
    this.name = 'LogParserError';
  }
}

export class LogParser {
  private readonly options: LogParserOptions;

  constructor(options: Partial<LogParserOptions> = {}) {
    try {
      this.options = LogParserOptionsSchema.parse(options);
    } catch (error) {
      throw new LogParserError(
        'Invalid parser options',
        'LOG_PARSE_FAILED',
        error
      );
    }
  }

  async parse(workflowRunId: number, rawLogs: string): Promise<ParsedLog> {
    const startTime = Date.now();
    
    try {
      const lines = rawLogs.split('\n');
      const entries = this.parseLogEntries(lines);
      const sections = this.groupIntoSections(entries);
      
      const failureSections = sections.filter(section => section.status === 'failure');
      const errorSections = sections.filter(section => section.error_count > 0);
      const warningSections = sections.filter(section => section.warning_count > 0);
      
      const summary = this.generateSummary(sections);
      const parseTime = Date.now() - startTime;
      
      return {
        workflow_run_id: workflowRunId,
        total_lines: lines.length,
        total_sections: sections.length,
        failure_sections: failureSections,
        error_sections: errorSections,
        warning_sections: warningSections,
        summary,
        parsed_at: new Date().toISOString(),
        parse_duration_ms: parseTime
      };
    } catch (error) {
      throw new LogParserError(
        'Failed to parse logs',
        'LOG_PARSE_FAILED',
        error
      );
    }
  }

  private parseLogEntries(lines: string[]): LogEntry[] {
    const entries: LogEntry[] = [];
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line || !line.trim()) continue;
      
      const entry = this.parseLogLine(line, i + 1);
      if (entry && this.shouldIncludeEntry(entry)) {
        entries.push(entry);
      }
    }
    
    return entries;
  }

  private parseLogLine(line: string, lineNumber: number): LogEntry | null {
    if (!line || typeof line !== 'string') {
      return null;
    }
    
    // GitHub Actions log format patterns
    const timestampRegex = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)/;
    const errorRegex = /##\[error\]|ERROR|Error:|FAILED|FAILURE/i;
    const warningRegex = /##\[warning\]|WARNING|Warning:|WARN/i;
    const debugRegex = /##\[debug\]|DEBUG|Debug:/i;
    
    let timestamp = new Date().toISOString();
    let cleanLine = line;
    
    // Extract timestamp if present
    const timestampMatch = line.match(timestampRegex);
    if (timestampMatch && timestampMatch[1]) {
      timestamp = timestampMatch[1];
      cleanLine = line.replace(timestampMatch[0], '').trim();
    }
    
    // Determine log level
    let level: LogSeverity;
    if (errorRegex.test(line)) {
      level = 'error';
    } else if (warningRegex.test(line)) {
      level = 'warning';
    } else if (debugRegex.test(line)) {
      level = 'debug';
    } else {
      level = 'info';
    }
    
    // Extract job and step information
    const jobMatch = this.extractJobInfo(line);
    const stepMatch = this.extractStepInfo(line);
    
    return {
      timestamp,
      level,
      message: this.cleanLogMessage(cleanLine),
      job_name: jobMatch,
      step_name: stepMatch,
      line_number: lineNumber,
      raw_line: line
    };
  }

  private shouldIncludeEntry(entry: LogEntry): boolean {
    if (!this.options.include_debug && entry.level === 'debug') {
      return false;
    }
    
    if (!this.options.include_info && entry.level === 'info') {
      return false;
    }
    
    return true;
  }

  private groupIntoSections(entries: LogEntry[]): LogSection[] {
    if (!this.options.group_by_job) {
      return this.createSingleSection(entries);
    }
    
    const jobGroups = new Map<string, LogEntry[]>();
    
    for (const entry of entries) {
      const key = entry.job_name || 'unknown';
      if (!jobGroups.has(key)) {
        jobGroups.set(key, []);
      }
      const group = jobGroups.get(key);
      if (group) {
        group.push(entry);
      }
    }
    
    const sections: LogSection[] = [];
    
    for (const [jobName, jobEntries] of jobGroups) {
      const stepGroups = this.groupByStep(jobEntries);
      
      for (const [stepName, stepEntries] of stepGroups) {
        const section = this.createSection(jobName, stepName, stepEntries);
        sections.push(section);
      }
    }
    
    return sections;
  }

  private groupByStep(entries: LogEntry[]): Map<string, LogEntry[]> {
    const stepGroups = new Map<string, LogEntry[]>();
    
    for (const entry of entries) {
      const key = entry.step_name || 'main';
      if (!stepGroups.has(key)) {
        stepGroups.set(key, []);
      }
      const group = stepGroups.get(key);
      if (group) {
        group.push(entry);
      }
    }
    
    return stepGroups;
  }

  private createSection(jobName: string, stepName: string, entries: LogEntry[]): LogSection {
    if (entries.length === 0) {
      throw new LogParserError(
        'Cannot create section with no entries',
        'LOG_PARSE_FAILED'
      );
    }
    
    const sortedEntries = entries.sort((a, b) => a.line_number - b.line_number);
    const startLine = sortedEntries[0]?.line_number ?? 1;
    const endLine = sortedEntries[sortedEntries.length - 1]?.line_number ?? 1;
    
    const errorCount = entries.filter(e => e.level === 'error' || e.level === 'fatal').length;
    const warningCount = entries.filter(e => e.level === 'warning' || e.level === 'warn').length;
    
    const status = errorCount > 0 ? 'failure' : 'success';
    
    const duration = this.calculateDuration(entries);
    const sectionId = `${jobName}_${stepName}_${startLine}`;
    
    return {
      id: sectionId,
      name: stepName === 'main' ? jobName : `${jobName} - ${stepName}`,
      job_name: jobName,
      step_name: stepName === 'main' ? undefined : stepName,
      start_line: startLine,
      end_line: endLine,
      status,
      entries: sortedEntries,
      error_count: errorCount,
      warning_count: warningCount,
      duration_ms: duration
    };
  }

  private createSingleSection(entries: LogEntry[]): LogSection[] {
    if (entries.length === 0) {
      return [];
    }
    
    return [this.createSection('workflow', 'main', entries)];
  }

  private calculateDuration(entries: LogEntry[]): number | undefined {
    if (entries.length < 2) {
      return undefined;
    }
    
    const sorted = entries.sort((a, b) => 
      new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    
    const firstEntry = sorted[0];
    const lastEntry = sorted[sorted.length - 1];
    
    if (!firstEntry || !lastEntry) {
      return undefined;
    }
    
    const start = new Date(firstEntry.timestamp).getTime();
    const end = new Date(lastEntry.timestamp).getTime();
    
    return end - start;
  }

  private generateSummary(sections: LogSection[]) {
    const totalErrors = sections.reduce((sum, section) => sum + section.error_count, 0);
    const totalWarnings = sections.reduce((sum, section) => sum + section.warning_count, 0);
    
    const failedJobs = Array.from(
      new Set(
        sections
          .filter(section => section.status === 'failure')
          .map(section => section.job_name)
      )
    );
    
    const failedSteps = sections
      .filter(section => section.status === 'failure')
      .map(section => section.step_name || section.job_name);
    
    return {
      total_errors: totalErrors,
      total_warnings: totalWarnings,
      failed_jobs: failedJobs,
      failed_steps: failedSteps
    };
  }

  private extractJobInfo(line: string): string | undefined {
    // GitHub Actions job patterns
    const jobPatterns = [
      /##\[group\]Run (.+)/,
      /##\[section\]Starting: (.+)/,
      /Job: (.+)/,
      /\[(.+)\]/
    ];
    
    for (const pattern of jobPatterns) {
      const match = line.match(pattern);
      if (match && match[1]) {
        return match[1].trim();
      }
    }
    
    return undefined;
  }

  private extractStepInfo(line: string): string | undefined {
    // GitHub Actions step patterns
    const stepPatterns = [
      /##\[section\](.+)/,
      /Step: (.+)/,
      /Run (.+)/
    ];
    
    for (const pattern of stepPatterns) {
      const match = line.match(pattern);
      if (match && match[1]) {
        return match[1].trim();
      }
    }
    
    return undefined;
  }

  private cleanLogMessage(message: string): string {
    return message
      .replace(/##\[(group|endgroup|section|error|warning|debug)\]/g, '')
      .replace(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\s*/, '')
      .trim();
  }
}