import Anthropic from '@anthropic-ai/sdk';
import type { 
  AIProviderType, 
  AIModel, 
  AIResponse, 
  AIFixSuggestion, 
  FailureAnalysis,
  AIProviderConfig
} from '@gafix/core';
import { BaseAIProvider, type CostEstimation } from './provider.js';

export class ClaudeProvider extends BaseAIProvider {
  readonly type: AIProviderType = 'claude';
  readonly model: AIModel;
  
  private client: Anthropic;
  private readonly defaultModel = 'claude-3-5-sonnet-20241022';
  
  // Token cost per 1M tokens (USD)
  private readonly tokenCosts = {
    'claude-3-5-sonnet-20241022': { input: 3.00, output: 15.00 },
    'claude-3-5-haiku-20241022': { input: 0.25, output: 1.25 },
    'claude-3-opus-20240229': { input: 15.00, output: 75.00 }
  } as const;
  
  constructor(config: AIProviderConfig) {
    super(config);
    
    if (!config.api_key) {
      throw new Error('Claude provider requires api_key in configuration');
    }
    
    this.client = new Anthropic({
      apiKey: config.api_key,
      baseURL: config.endpoint_url
    });
    
    const modelName = config.model || this.defaultModel;
    this.model = {
      provider: 'claude',
      model_name: modelName,
      max_tokens: config.max_tokens || 4096,
      temperature: config.temperature || 0.7,
      capabilities: ['code_analysis', 'code_generation', 'fix_suggestion', 'explanation']
    };
  }
  
  async analyzeFailure(failure: FailureAnalysis): Promise<AIResponse> {
    const startTime = Date.now();
    
    const systemPrompt = `You are a code analysis expert. Analyze the provided failure information and provide insights about the root cause, potential fixes, and impact assessment.

Focus on:
1. Root cause analysis
2. Fix complexity assessment
3. Potential side effects
4. Confidence in the analysis

Provide your response in a clear, structured format.`;

    const userPrompt = `Analyze this failure:

**Failure Type**: ${failure.failure_type}
**Severity**: ${failure.severity}
**Title**: ${failure.title}
**Description**: ${failure.description}

${failure.error_message ? `**Error Message**: ${failure.error_message}` : ''}
${failure.stack_trace ? `**Stack Trace**: ${failure.stack_trace}` : ''}
${failure.location ? `**Location**: ${failure.location.file_path}:${failure.location.line_number}` : ''}
${failure.suggested_fix ? `**Initial Suggested Fix**: ${failure.suggested_fix}` : ''}`;

    try {
      const response = await this.client.messages.create({
        model: this.model.model_name,
        max_tokens: this.model.max_tokens || 4096,
        temperature: this.model.temperature || 0.7,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      });
      
      const responseTime = Date.now() - startTime;
      const content = response.content?.[0];
      
      if (!content || content.type !== 'text') {
        throw new Error('Unexpected response type from Claude API');
      }
      
      return {
        content: content.text,
        confidence: 0.85,
        model_used: this.model.model_name,
        tokens_used: response.usage.input_tokens + response.usage.output_tokens,
        response_time_ms: responseTime,
        generated_at: new Date().toISOString()
      };
    } catch (error) {
      throw new Error(`Claude analysis failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  
  async generateFix(failure: FailureAnalysis, context?: Record<string, unknown>): Promise<AIFixSuggestion> {
    const systemPrompt = `You are an expert software engineer specializing in automated code fixes. Generate precise, minimal fixes for the provided failure.

Requirements:
1. Provide exact code changes
2. Explain the reasoning
3. Assess the confidence level
4. Identify if human review is needed
5. Estimate the impact of the change

Format your response as a structured fix suggestion.`;

    const userPrompt = `Generate a fix for this failure:

**Failure Type**: ${failure.failure_type}
**Title**: ${failure.title}
**Description**: ${failure.description}
**Error**: ${failure.error_message || 'No error message'}
**Location**: ${failure.location?.file_path}:${failure.location?.line_number}

${context ? `**Additional Context**: ${JSON.stringify(context, null, 2)}` : ''}

Provide:
1. The exact code change needed
2. Explanation of why this fixes the issue
3. Your confidence level (0.0-1.0)
4. Whether human review is required`;

    try {
      const response = await this.client.messages.create({
        model: this.model.model_name,
        max_tokens: this.model.max_tokens || 4096,
        temperature: this.model.temperature || 0.7,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      });
      
      const content = response.content?.[0];
      
      if (!content || content.type !== 'text') {
        throw new Error('Unexpected response type from Claude API');
      }
      
      // Parse the response to extract structured information
      // In a real implementation, you might want more sophisticated parsing
      const fixContent = content.text;
      const confidence = this.extractConfidenceFromResponse(fixContent);
      const requiresReview = this.determineIfReviewRequired(fixContent, confidence);
      
      return {
        id: `fix_${failure.id}_${Date.now()}`,
        failure_id: failure.id,
        fix_type: this.inferFixType(failure.failure_type),
        file_path: failure.location?.file_path || 'unknown',
        suggested_content: fixContent,
        explanation: `Generated fix for ${failure.failure_type}: ${failure.title}`,
        confidence: confidence,
        estimated_impact: this.estimateImpact(failure.severity),
        requires_human_review: requiresReview,
        generated_by: `claude-${this.model.model_name}`,
        generated_at: new Date().toISOString()
      };
    } catch (error) {
      throw new Error(`Claude fix generation failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  
  async validateConfiguration(): Promise<boolean> {
    try {
      // Make a simple API call to validate the configuration
      await this.client.messages.create({
        model: this.model.model_name,
        max_tokens: 10,
        messages: [{ role: 'user', content: 'Hello' }]
      });
      return true;
    } catch {
      return false;
    }
  }
  
  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.client.messages.create({
        model: this.model.model_name,
        max_tokens: 10,
        messages: [{ role: 'user', content: 'test' }]
      });
      return response.content.length > 0;
    } catch {
      return false;
    }
  }
  
  async countTokens(text: string): Promise<number> {
    // Claude doesn't provide a direct token counting API
    // This is an approximation: roughly 4 characters per token
    return Math.ceil(text.length / 4);
  }
  
  estimateCost(inputTokens: number, outputTokens: number): CostEstimation {
    const modelName = this.model.model_name as keyof typeof this.tokenCosts;
    const costs = this.tokenCosts[modelName] || this.tokenCosts['claude-3-5-sonnet-20241022'];
    
    const inputCost = (inputTokens / 1_000_000) * costs.input;
    const outputCost = (outputTokens / 1_000_000) * costs.output;
    
    return {
      input_cost_usd: inputCost,
      output_cost_usd: outputCost,
      total_cost_usd: inputCost + outputCost,
      model: this.model.model_name,
      calculated_at: new Date().toISOString()
    };
  }
  
  private extractConfidenceFromResponse(response: string): number {
    // Look for confidence indicators in the response
    const confidenceMatch = response.match(/confidence[:\s]+([0-9.]+)/i);
    if (confidenceMatch && confidenceMatch[1]) {
      const value = parseFloat(confidenceMatch[1]);
      return Math.min(Math.max(value, 0), 1);
    }
    
    // Default confidence based on response characteristics
    if (response.includes('certain') || response.includes('confident')) {
      return 0.9;
    } else if (response.includes('likely') || response.includes('probable')) {
      return 0.7;
    } else if (response.includes('possible') || response.includes('might')) {
      return 0.5;
    }
    
    return 0.6; // Default moderate confidence
  }
  
  private determineIfReviewRequired(response: string, confidence: number): boolean {
    // Require review for low confidence fixes
    if (confidence < 0.7) {
      return true;
    }
    
    // Require review if the response mentions it
    if (response.toLowerCase().includes('review') || response.toLowerCase().includes('careful')) {
      return true;
    }
    
    return false;
  }
  
  private inferFixType(failureType: string): 'code_change' | 'config_change' | 'dependency_update' | 'documentation' {
    switch (failureType) {
      case 'dependency_error':
        return 'dependency_update';
      case 'configuration_error':
        return 'config_change';
      case 'test_failure':
      case 'build_failure':
      case 'type_error':
      case 'syntax_error':
        return 'code_change';
      default:
        return 'code_change';
    }
  }
  
  private estimateImpact(severity: string): 'low' | 'medium' | 'high' {
    switch (severity) {
      case 'critical':
      case 'high':
        return 'high';
      case 'medium':
        return 'medium';
      case 'low':
      default:
        return 'low';
    }
  }
}