import crypto from 'crypto';
import type {
  FailureAnalysis,
  GeneratedFix,
  UnifiedDiff,
  WorkflowRun,
  GitHubRepository,
  PRTemplate,
  PRSection,
  PRLabel,
  PRMetadata,
  GeneratedPRDescription,
  PRGenerationOptions,
  PRConfidenceLevel,
  ErrorCode
} from './types.js';
import { GafixError } from './errors.js';
import {
  PRTemplateSchema,
  PRGenerationOptionsSchema,
  GeneratedPRDescriptionSchema
} from './types.js';

export class PRGeneratorError extends GafixError {
  constructor(message: string, code: ErrorCode, context?: unknown) {
    super(message, code, context);
  }
}

export interface TemplateContext {
  failure: FailureAnalysis;
  fix: GeneratedFix;
  diff: UnifiedDiff;
  workflowRun: WorkflowRun;
  repository: GitHubRepository;
  branchName: string;
}

export class PRGenerator {
  private templates: Map<string, PRTemplate> = new Map();

  constructor() {
    this.initializeDefaultTemplates();
  }

  async generatePRDescription(
    context: TemplateContext,
    options: Partial<PRGenerationOptions> = {}
  ): Promise<GeneratedPRDescription> {
    try {
      const opts = PRGenerationOptionsSchema.parse(options);
      const template = this.selectTemplate(context.failure, opts.template_id);
      
      const title = this.generateTitle(context);
      const body = await this.generateBody(context, template, opts);
      const metadata = this.generateMetadata(context, opts);

      const prDescription: GeneratedPRDescription = {
        id: crypto.randomUUID(),
        failure_id: context.failure.id,
        fix_id: context.fix.id,
        workflow_run_id: context.workflowRun.id,
        title,
        body,
        metadata,
        template_used: template.id,
        generated_at: new Date().toISOString(),
        context: {
          repository: {
            owner: context.repository.owner.login,
            name: context.repository.name,
            branch: context.branchName
          },
          workflow: {
            name: context.workflowRun.name,
            path: context.workflowRun.path,
            run_url: context.workflowRun.html_url
          },
          failure_context: {
            error_message: context.failure.error_message,
            failed_step: context.failure.location?.function_name,
            log_excerpt: this.extractLogExcerpt(context.failure)
          }
        }
      };

      return GeneratedPRDescriptionSchema.parse(prDescription);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error in PR generation';
      throw new PRGeneratorError(
        `Failed to generate PR description: ${message}`,
        'FIX_GENERATION_FAILED',
        { context, error }
      );
    }
  }

  addTemplate(template: PRTemplate): void {
    const validatedTemplate = PRTemplateSchema.parse(template);
    this.templates.set(validatedTemplate.id, validatedTemplate);
  }

  getTemplate(id: string): PRTemplate | undefined {
    return this.templates.get(id);
  }

  listTemplates(): PRTemplate[] {
    return Array.from(this.templates.values());
  }

  private selectTemplate(failure: FailureAnalysis, templateId?: string): PRTemplate {
    if (templateId) {
      const template = this.templates.get(templateId);
      if (template) {
        return template;
      }
    }

    for (const template of this.templates.values()) {
      if (template.failure_types.includes(failure.failure_type)) {
        return template;
      }
    }

    return this.templates.get('default')!;
  }

  private generateTitle(context: TemplateContext): string {
    const { failure, fix } = context;
    const fixTypeMap: Record<string, string> = {
      'test_failure': 'Fix test failure',
      'build_failure': 'Fix build failure',
      'linting_error': 'Fix linting error',
      'type_error': 'Fix type error',
      'runtime_error': 'Fix runtime error',
      'dependency_error': 'Fix dependency error',
      'configuration_error': 'Fix configuration error',
      'security_vulnerability': 'Fix security vulnerability',
      'syntax_error': 'Fix syntax error',
      'import_error': 'Fix import error',
      'formatting_error': 'Fix formatting error'
    };

    const baseTitle = fixTypeMap[failure.failure_type] || 'Fix issue';
    const fileName = fix.file_path.split('/').pop() || fix.file_path;
    
    return `${baseTitle} in ${fileName}`;
  }

  private async generateBody(
    context: TemplateContext,
    template: PRTemplate,
    options: PRGenerationOptions
  ): Promise<string> {
    const sections = template.sections
      .sort((a, b) => a.order - b.order)
      .map(section => this.generateSection(section, context, options))
      .filter(content => content.length > 0);

    let body = sections.join('\n\n');

    if (body.length > options.max_body_length) {
      body = body.substring(0, options.max_body_length - 100) + '\n\n[Content truncated for length]';
    }

    return body;
  }

  private generateSection(
    section: PRSection,
    context: TemplateContext,
    options: PRGenerationOptions
  ): string {
    switch (section.title.toLowerCase()) {
      case 'summary':
        return this.renderSummarySection(context);
      case 'failure analysis':
        return options.include_failure_context ? this.renderFailureAnalysisSection(context) : '';
      case 'fix explanation':
        return this.renderFixExplanationSection(context);
      case 'confidence level':
        return options.include_confidence_section ? this.renderConfidenceLevelSection(context) : '';
      case 'testing notes':
        return options.include_testing_notes ? this.renderTestingNotesSection(context) : '';
      case 'workflow links':
        return options.include_workflow_links ? this.renderWorkflowLinksSection(context) : '';
      case 'changes made':
        return this.renderChangesSection(context);
      default:
        return this.renderCustomSection(section, context);
    }
  }

  private renderSummarySection(context: TemplateContext): string {
    const { failure, fix } = context;
    return `## Summary\n\nThis PR addresses a **${failure.failure_type.replace('_', ' ')}** identified in the workflow run. The automated fix ${fix.confidence >= 0.8 ? 'confidently' : 'attempts to'} resolve${fix.confidence >= 0.8 ? 's' : ''} the issue by ${fix.reasoning.toLowerCase()}.`;
  }

  private renderFailureAnalysisSection(context: TemplateContext): string {
    const { failure } = context;
    let section = `## Failure Analysis\n\n`;
    
    section += `**Type:** ${failure.failure_type.replace('_', ' ')}\n`;
    section += `**Severity:** ${failure.severity}\n`;
    
    if (failure.error_message) {
      section += `**Error Message:**\n\`\`\`\n${failure.error_message}\n\`\`\`\n`;
    }
    
    if (failure.location) {
      section += `**Location:** ${failure.location.file_path}`;
      if (failure.location.line_number) {
        section += `:${failure.location.line_number}`;
      }
      section += '\n';
    }

    if (failure.stack_trace) {
      section += `**Stack Trace:**\n\`\`\`\n${this.truncateStackTrace(failure.stack_trace)}\n\`\`\`\n`;
    }

    return section;
  }

  private renderFixExplanationSection(context: TemplateContext): string {
    const { fix } = context;
    let section = `## Fix Explanation\n\n`;
    
    section += `${fix.reasoning}\n\n`;
    
    if (fix.potential_impacts.length > 0) {
      section += `**Potential Impacts:**\n`;
      fix.potential_impacts.forEach(impact => {
        section += `- ${impact}\n`;
      });
      section += '\n';
    }

    return section;
  }

  private renderConfidenceLevelSection(context: TemplateContext): string {
    const { fix } = context;
    const confidenceLevel = this.getConfidenceLevel(fix.confidence);
    const confidenceEmoji = this.getConfidenceEmoji(confidenceLevel);
    
    let section = `## Confidence Level\n\n`;
    section += `${confidenceEmoji} **${confidenceLevel.toUpperCase()}** (${Math.round(fix.confidence * 100)}%)\n\n`;
    
    if (fix.requires_human_review) {
      section += `⚠️ **Human review recommended** - This fix requires manual verification before merging.\n\n`;
    }

    section += this.getConfidenceExplanation(confidenceLevel);

    return section;
  }

  private renderTestingNotesSection(context: TemplateContext): string {
    const { fix, failure } = context;
    let section = `## Testing Notes\n\n`;
    
    section += `**Recommended Testing:**\n`;
    
    if (failure.failure_type === 'test_failure') {
      section += `- [ ] Re-run the failing test to verify the fix\n`;
      section += `- [ ] Run the full test suite to ensure no regressions\n`;
    } else if (failure.failure_type === 'build_failure') {
      section += `- [ ] Verify the build completes successfully\n`;
      section += `- [ ] Test the built application functionality\n`;
    } else {
      section += `- [ ] Verify the specific issue is resolved\n`;
      section += `- [ ] Run relevant tests for the affected area\n`;
    }

    if (fix.requires_human_review) {
      section += `- [ ] **Manual code review required**\n`;
    }

    section += `- [ ] Verify no unintended side effects\n`;

    return section;
  }

  private renderWorkflowLinksSection(context: TemplateContext): string {
    const { workflowRun } = context;
    return `## Related Workflow\n\n📋 **Failing Run:** [${workflowRun.name} #${workflowRun.run_number}](${workflowRun.html_url})\n\n*This PR was generated automatically by GAFIX in response to the workflow failure.*`;
  }

  private renderChangesSection(context: TemplateContext): string {
    const { fix, diff } = context;
    let section = `## Changes Made\n\n`;
    
    section += `**Files Modified:** ${fix.file_path}\n\n`;
    section += `**Statistics:**\n`;
    section += `- ${diff.stats.additions} additions\n`;
    section += `- ${diff.stats.deletions} deletions\n`;
    section += `- ${diff.stats.total_changes} total changes\n\n`;

    if (fix.changes.length > 0) {
      section += `**Change Summary:**\n`;
      fix.changes.forEach((change, index) => {
        section += `${index + 1}. **${change.type}** at line ${change.start_line}`;
        if (change.end_line && change.end_line !== change.start_line) {
          section += `-${change.end_line}`;
        }
        section += '\n';
      });
    }

    return section;
  }

  private renderCustomSection(section: PRSection, _context: TemplateContext): string {
    return `## ${section.title}\n\n${section.content}`;
  }

  private generateMetadata(context: TemplateContext, options: PRGenerationOptions): PRMetadata {
    const { fix, failure } = context;
    
    const confidenceLevel = this.getConfidenceLevel(fix.confidence);
    const labels = this.generateLabels(failure, fix, options);
    
    return {
      confidence_level: confidenceLevel,
      fix_type: failure.failure_type,
      affected_files: [fix.file_path],
      estimated_impact: this.estimateImpact(fix),
      requires_manual_testing: fix.requires_human_review || fix.confidence < 0.7,
      labels
    };
  }

  private generateLabels(
    failure: FailureAnalysis,
    fix: GeneratedFix,
    options: PRGenerationOptions
  ): PRLabel[] {
    const labels: PRLabel[] = [];
    
    labels.push({
      name: 'gafix-generated',
      color: '1f77b4',
      description: 'Automatically generated by GAFIX',
      category: 'config'
    });

    const failureTypeLabel = this.getFailureTypeLabel(failure.failure_type);
    if (failureTypeLabel) {
      labels.push(failureTypeLabel);
    }

    const confidenceLabel = this.getConfidenceLabel(fix.confidence);
    labels.push(confidenceLabel);

    if (fix.requires_human_review) {
      labels.push({
        name: 'needs-review',
        color: 'fbca04',
        description: 'Requires human review before merging',
        category: 'config'
      });
    }

    if (options.custom_labels) {
      labels.push(...options.custom_labels);
    }

    return labels;
  }

  private getFailureTypeLabel(failureType: string): PRLabel | null {
    const labelMap: Record<string, PRLabel> = {
      'test_failure': {
        name: 'test-fix',
        color: 'd73a49',
        description: 'Fixes a test failure',
        category: 'test'
      },
      'build_failure': {
        name: 'build-fix',
        color: 'f66a0a',
        description: 'Fixes a build failure',
        category: 'build'
      },
      'linting_error': {
        name: 'lint-fix',
        color: '7057ff',
        description: 'Fixes linting errors',
        category: 'improvement'
      },
      'security_vulnerability': {
        name: 'security-fix',
        color: 'd93f0b',
        description: 'Fixes security vulnerability',
        category: 'security'
      },
      'dependency_error': {
        name: 'dependency-fix',
        color: '0366d6',
        description: 'Fixes dependency issues',
        category: 'dependency'
      }
    };

    return labelMap[failureType] || null;
  }

  private getConfidenceLabel(confidence: number): PRLabel {
    const level = this.getConfidenceLevel(confidence);
    
    if (level === 'critical') {
      return {
        name: 'critical-confidence',
        color: '28a745',
        description: 'Critical confidence automated fix',
        category: 'config'
      };
    } else if (level === 'high') {
      return {
        name: 'high-confidence',
        color: '2ea043',
        description: 'High confidence automated fix',
        category: 'config'
      };
    } else if (level === 'medium') {
      return {
        name: 'medium-confidence',
        color: 'ffd33d',
        description: 'Medium confidence automated fix',
        category: 'config'
      };
    } else {
      return {
        name: 'low-confidence',
        color: 'f85149',
        description: 'Low confidence automated fix - requires review',
        category: 'config'
      };
    }
  }

  private getConfidenceLevel(confidence: number): PRConfidenceLevel {
    if (confidence >= 0.9) return 'critical';
    if (confidence >= 0.7) return 'high';
    if (confidence >= 0.5) return 'medium';
    return 'low';
  }

  private getConfidenceEmoji(level: PRConfidenceLevel): string {
    const emojiMap: Record<PRConfidenceLevel, string> = {
      'critical': '🟢',
      'high': '🔵',
      'medium': '🟡',
      'low': '🔴'
    };
    return emojiMap[level];
  }

  private getConfidenceExplanation(level: PRConfidenceLevel): string {
    const explanations: Record<PRConfidenceLevel, string> = {
      'critical': 'This fix has been thoroughly validated and is very likely to resolve the issue without side effects.',
      'high': 'This fix addresses a well-understood issue pattern and should resolve the problem reliably.',
      'medium': 'This fix targets the identified issue but may require additional testing to ensure correctness.',
      'low': 'This fix is experimental and requires careful review and testing before deployment.'
    };
    return explanations[level];
  }

  private estimateImpact(fix: GeneratedFix): 'minimal' | 'moderate' | 'significant' | 'major' {
    const changeCount = fix.changes.length;
    const hasComplexChanges = fix.changes.some(change => 
      change.new_content.split('\n').length > 10
    );

    if (changeCount === 1 && !hasComplexChanges) return 'minimal';
    if (changeCount <= 3 && !hasComplexChanges) return 'moderate';
    if (changeCount <= 5 || hasComplexChanges) return 'significant';
    return 'major';
  }

  private extractLogExcerpt(failure: FailureAnalysis): string | undefined {
    if (!failure.stack_trace && !failure.error_message) return undefined;
    
    const content = failure.stack_trace || failure.error_message || '';
    const lines = content.split('\n');
    
    return lines.slice(0, 5).join('\n');
  }

  private truncateStackTrace(stackTrace: string): string {
    const lines = stackTrace.split('\n');
    if (lines.length <= 20) return stackTrace;
    
    return lines.slice(0, 20).join('\n') + '\n... [truncated]';
  }

  private initializeDefaultTemplates(): void {
    const defaultTemplate: PRTemplate = {
      id: 'default',
      name: 'Default Fix Template',
      description: 'Standard template for automated fixes',
      failure_types: [
        'test_failure',
        'build_failure',
        'linting_error',
        'type_error',
        'runtime_error',
        'dependency_error',
        'configuration_error',
        'security_vulnerability',
        'syntax_error',
        'import_error',
        'formatting_error'
      ],
      sections: [
        { title: 'Summary', content: '', required: true, order: 1 },
        { title: 'Failure Analysis', content: '', required: true, order: 2 },
        { title: 'Fix Explanation', content: '', required: true, order: 3 },
        { title: 'Confidence Level', content: '', required: true, order: 4 },
        { title: 'Changes Made', content: '', required: true, order: 5 },
        { title: 'Testing Notes', content: '', required: false, order: 6 },
        { title: 'Workflow Links', content: '', required: false, order: 7 }
      ],
      default_labels: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    this.addTemplate(defaultTemplate);
  }
}