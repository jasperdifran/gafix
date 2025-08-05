import type { PromptTemplate } from './provider.js';

export const PromptTemplateRegistry = {
  FAILURE_ANALYSIS: {
    name: 'failure_analysis',
    system_prompt: `You are a code analysis expert. Analyze the provided failure information and provide insights about the root cause, potential fixes, and impact assessment.

Focus on:
1. Root cause analysis
2. Fix complexity assessment  
3. Potential side effects
4. Confidence in the analysis

Provide your response in a clear, structured format.`,
    user_prompt_template: `Analyze this failure:

**Failure Type**: {{failure_type}}
**Severity**: {{severity}}
**Title**: {{title}}
**Description**: {{description}}

{{#error_message}}**Error Message**: {{error_message}}{{/error_message}}
{{#stack_trace}}**Stack Trace**: {{stack_trace}}{{/stack_trace}}
{{#location}}**Location**: {{location}}{{/location}}
{{#suggested_fix}}**Initial Suggested Fix**: {{suggested_fix}}{{/suggested_fix}}`,
    variables: ['failure_type', 'severity', 'title', 'description', 'error_message', 'stack_trace', 'location', 'suggested_fix'],
    description: 'Template for analyzing code failures and identifying root causes'
  },
  
  FIX_GENERATION: {
    name: 'fix_generation',
    system_prompt: `You are an expert software engineer specializing in automated code fixes. Generate precise, minimal fixes for the provided failure.

Requirements:
1. Provide exact code changes
2. Explain the reasoning
3. Assess the confidence level
4. Identify if human review is needed
5. Estimate the impact of the change
6. Follow best practices and coding standards

Format your response as a structured fix suggestion with clear code blocks.`,
    user_prompt_template: `Generate a fix for this failure:

**Failure Type**: {{failure_type}}
**Title**: {{title}}
**Description**: {{description}}
**Error**: {{error_message}}
**Location**: {{file_path}}:{{line_number}}

{{#context}}**Additional Context**: {{context}}{{/context}}

Please provide:
1. The exact code change needed (use code blocks)
2. Explanation of why this fixes the issue
3. Your confidence level (0.0-1.0)
4. Whether human review is required
5. Potential side effects or considerations`,
    variables: ['failure_type', 'title', 'description', 'error_message', 'file_path', 'line_number', 'context'],
    description: 'Template for generating automated code fixes'
  },
  
  CODE_REVIEW: {
    name: 'code_review',
    system_prompt: `You are a senior code reviewer. Review the provided code fix and assess its quality, correctness, and potential impact.

Focus on:
1. Correctness of the fix
2. Code quality and style
3. Potential unintended consequences
4. Test coverage considerations
5. Documentation needs

Provide constructive feedback with specific recommendations.`,
    user_prompt_template: `Review this proposed fix:

**Original Issue**: {{issue_description}}
**Proposed Fix**:
\`\`\`{{language}}
{{proposed_fix}}
\`\`\`

**File**: {{file_path}}
**Context**: {{context}}

Please assess:
1. Is the fix correct?
2. Are there any issues with the implementation?
3. What are the potential risks?
4. What additional testing might be needed?
5. Overall recommendation (approve/request changes/reject)`,
    variables: ['issue_description', 'proposed_fix', 'language', 'file_path', 'context'],
    description: 'Template for reviewing generated code fixes'
  },
  
  SECURITY_ANALYSIS: {
    name: 'security_analysis',
    system_prompt: `You are a security-focused code analyst. Analyze the provided code or fix for potential security vulnerabilities and risks.

Focus on:
1. Common security vulnerabilities (OWASP Top 10)
2. Input validation issues
3. Authentication and authorization problems
4. Data exposure risks
5. Injection vulnerabilities

Provide specific, actionable security recommendations.`,
    user_prompt_template: `Analyze this code for security issues:

**Code**:
\`\`\`{{language}}
{{code}}
\`\`\`

**Context**: {{context}}
**File**: {{file_path}}

Please identify:
1. Any security vulnerabilities
2. Potential attack vectors
3. Data exposure risks
4. Recommended security improvements
5. Risk level (low/medium/high/critical)`,
    variables: ['code', 'language', 'context', 'file_path'],
    description: 'Template for security analysis of code changes'
  },
  
  TEST_GENERATION: {
    name: 'test_generation', 
    system_prompt: `You are a test automation expert. Generate comprehensive tests for the provided code or fix.

Focus on:
1. Unit test coverage
2. Edge cases and boundary conditions
3. Error handling scenarios
4. Integration test considerations
5. Mock and stub requirements

Generate tests that follow best practices and provide good coverage.`,
    user_prompt_template: `Generate tests for this code:

**Code to Test**:
\`\`\`{{language}}
{{code}}
\`\`\`

**Function/Class**: {{target}}
**File**: {{file_path}}
**Test Framework**: {{test_framework}}

Please generate:
1. Unit tests with good coverage
2. Edge case tests
3. Error handling tests
4. Mock setup if needed
5. Test descriptions explaining what each test validates`,
    variables: ['code', 'language', 'target', 'file_path', 'test_framework'],
    description: 'Template for generating comprehensive test suites'
  }
} as const satisfies Record<string, PromptTemplate>;

export type PromptTemplateKey = keyof typeof PromptTemplateRegistry;

export class PromptTemplateManager {
  private templates: Map<string, PromptTemplate> = new Map();
  
  constructor() {
    // Load default templates
    Object.values(PromptTemplateRegistry).forEach(template => {
      this.templates.set(template.name, template);
    });
  }
  
  getTemplate(name: string): PromptTemplate | undefined {
    return this.templates.get(name);
  }
  
  registerTemplate(template: PromptTemplate): void {
    this.templates.set(template.name, template);
  }
  
  listTemplates(): PromptTemplate[] {
    return Array.from(this.templates.values());
  }
  
  validateTemplate(template: PromptTemplate): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    
    // Check required fields
    if (!template.name) errors.push('Template name is required');
    if (!template.system_prompt) errors.push('System prompt is required');
    if (!template.user_prompt_template) errors.push('User prompt template is required');
    if (!Array.isArray(template.variables)) errors.push('Variables must be an array');
    
    // Check for placeholder consistency
    const templatePlaceholders = this.extractPlaceholders(template.user_prompt_template || '');
    const declaredVariables = new Set(template.variables);
    
    // Find undeclared placeholders
    const undeclaredPlaceholders = templatePlaceholders.filter(p => !declaredVariables.has(p));
    if (undeclaredPlaceholders.length > 0) {
      errors.push(`Undeclared placeholders: ${undeclaredPlaceholders.join(', ')}`);
    }
    
    // Find unused variables
    const unusedVariables = template.variables.filter(v => !templatePlaceholders.includes(v));
    if (unusedVariables.length > 0) {
      errors.push(`Unused variables: ${unusedVariables.join(', ')}`);
    }
    
    return {
      valid: errors.length === 0,
      errors
    };
  }
  
  renderTemplate(templateName: string, variables: Record<string, string>): { system: string; user: string } | null {
    const template = this.getTemplate(templateName);
    if (!template) {
      return null;
    }
    
    // Validate required variables
    const missingVars = template.variables.filter(varName => !(varName in variables));
    if (missingVars.length > 0) {
      throw new Error(`Missing template variables: ${missingVars.join(', ')}`);
    }
    
    // Render user prompt with variable substitution
    let rendered = template.user_prompt_template;
    
    // Handle conditional blocks (basic implementation)
    rendered = this.processConditionalBlocks(rendered, variables);
    
    // Replace simple placeholders
    for (const [key, value] of Object.entries(variables)) {
      const placeholder = `{{${key}}}`;
      rendered = rendered.replace(new RegExp(placeholder, 'g'), value);
    }
    
    return {
      system: template.system_prompt,
      user: rendered
    };
  }
  
  private extractPlaceholders(template: string): string[] {
    const placeholderRegex = /\{\{(\w+)\}\}/g;
    const placeholders: string[] = [];
    let match;
    
    while ((match = placeholderRegex.exec(template)) !== null) {
      if (match[1]) {
        placeholders.push(match[1]);
      }
    }
    
    return [...new Set(placeholders)]; // Remove duplicates
  }
  
  private processConditionalBlocks(template: string, variables: Record<string, string>): string {
    // Handle {{#variable}} ... {{/variable}} blocks
    const conditionalRegex = /\{\{#(\w+)\}\}(.*?)\{\{\/\1\}\}/gs;
    
    return template.replace(conditionalRegex, (_, variable, content) => {
      const value = variables[variable];
      // Include block if variable exists and has a truthy value
      if (value && value.trim()) {
        // Replace variables within the conditional block
        let processedContent = content;
        for (const [key, val] of Object.entries(variables)) {
          const placeholder = `{{${key}}}`;
          processedContent = processedContent.replace(new RegExp(placeholder, 'g'), val);
        }
        return processedContent;
      }
      return '';
    });
  }
}

// Export singleton instance
export const promptTemplateManager = new PromptTemplateManager();