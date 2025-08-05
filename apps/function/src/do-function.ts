import { z } from 'zod';
import { 
  GitHubWebhookPayloadSchema, 
  WorkflowRunWebhookSchema,
  type GitHubWebhookPayload,
  type WorkflowRunWebhook
} from '@gafix/core';
import { verifyGitHubWebhookSignature } from './webhook-verification.js';

const ConfigSchema = z.object({
  GITHUB_WEBHOOK_SECRET: z.string().min(1),
  GITHUB_APP_ID: z.string().optional(),
  GITHUB_PRIVATE_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production')
});

type Config = z.infer<typeof ConfigSchema>;

interface DOFunctionEvent {
  httpMethod: string;
  path: string;
  headers: Record<string, string>;
  body: string;
  isBase64Encoded: boolean;
}

interface DOFunctionResponse {
  statusCode: number;
  headers?: Record<string, string>;
  body: string;
}

class DigitalOceanFunction {
  private config: Config;

  constructor() {
    this.config = this.loadConfig();
  }

  private loadConfig(): Config {
    const env = {
      GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET,
      GITHUB_APP_ID: process.env.GITHUB_APP_ID,
      GITHUB_PRIVATE_KEY: process.env.GITHUB_PRIVATE_KEY,
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      NODE_ENV: process.env.NODE_ENV
    };

    try {
      return ConfigSchema.parse(env);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Configuration validation failed';
      this.logError('config_validation_failed', message, { error });
      throw new Error(`Configuration validation failed: ${message}`);
    }
  }

  async handleRequest(event: DOFunctionEvent): Promise<DOFunctionResponse> {
    try {
      this.logInfo('function_invoked', 'DigitalOcean function invoked', {
        method: event.httpMethod,
        path: event.path,
        hasBody: !!event.body
      });

      if (event.path === '/health' && event.httpMethod === 'GET') {
        return this.handleHealthCheck();
      }

      if (event.path === '/webhook' && event.httpMethod === 'POST') {
        return await this.handleWebhook(event);
      }

      return this.createResponse(404, {
        error: 'Not Found',
        message: `The requested endpoint does not exist (${event.path})`
      });

    } catch (error) {
      this.logError('function_error', 'Unexpected error in function', { error });
      return this.createResponse(500, {
        error: 'Internal Server Error',
        message: 'An unexpected error occurred'
      });
    }
  }

  private handleHealthCheck(): DOFunctionResponse {
    return this.createResponse(200, {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      version: '1.0.0',
      environment: this.config.NODE_ENV
    });
  }

  private async handleWebhook(event: DOFunctionEvent): Promise<DOFunctionResponse> {
    const signature = event.headers['x-hub-signature-256'] || event.headers['X-Hub-Signature-256'];
    const githubEvent = event.headers['x-github-event'] || event.headers['X-GitHub-Event'];
    const deliveryId = event.headers['x-github-delivery'] || event.headers['X-GitHub-Delivery'];

    if (!signature) {
      this.logError('webhook_validation_failed', 'Missing signature header');
      return this.createResponse(401, {
        error: 'Unauthorized',
        message: 'Missing signature header'
      });
    }

    if (!githubEvent) {
      this.logError('webhook_validation_failed', 'Missing event header');
      return this.createResponse(400, {
        error: 'Bad Request',
        message: 'Missing event header'
      });
    }

    const payload = event.isBase64Encoded ? 
      Buffer.from(event.body, 'base64').toString('utf8') : 
      event.body;

    if (!verifyGitHubWebhookSignature(payload, signature, this.config.GITHUB_WEBHOOK_SECRET)) {
      this.logError('webhook_validation_failed', 'Invalid signature');
      return this.createResponse(401, {
        error: 'Unauthorized',
        message: 'Invalid signature'
      });
    }

    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(payload);
    } catch (error) {
      this.logError('webhook_validation_failed', 'Invalid JSON payload', { error });
      return this.createResponse(400, {
        error: 'Bad Request',
        message: 'Invalid JSON payload'
      });
    }

    const validatedPayload = GitHubWebhookPayloadSchema.safeParse(parsedPayload);
    if (!validatedPayload.success) {
      this.logError('webhook_validation_failed', 'Invalid payload structure', {
        zodError: validatedPayload.error.errors
      });
      return this.createResponse(400, {
        error: 'Bad Request',
        message: 'Invalid payload structure'
      });
    }

    this.logInfo('webhook_received', 'Valid webhook received', {
      event: githubEvent,
      deliveryId,
      repository: validatedPayload.data.repository.full_name,
      action: validatedPayload.data.action
    });

    await this.routeEvent(githubEvent, validatedPayload.data);

    return this.createResponse(200, {
      status: 'processed',
      deliveryId
    });
  }

  private async routeEvent(event: string, payload: GitHubWebhookPayload): Promise<void> {
    if (event === 'workflow_run') {
      const workflowPayload = WorkflowRunWebhookSchema.parse(payload);
      await this.handleWorkflowRunEvent(workflowPayload);
    } else {
      this.logInfo('event_ignored', 'Event type not processed', {
        event,
        repository: payload.repository.full_name
      });
    }
  }

  private async handleWorkflowRunEvent(payload: WorkflowRunWebhook): Promise<void> {
    const { action, workflow_run } = payload;

    if (action === 'completed' && workflow_run.conclusion === 'failure') {
      this.logInfo('workflow_failure_detected', 'Processing workflow failure', {
        workflowRunId: workflow_run.id,
        repository: payload.repository.full_name,
        headSha: workflow_run.head_sha,
        htmlUrl: workflow_run.html_url
      });

      // TODO: In a full implementation, this would:
      // 1. Fetch workflow logs and analyze the failure
      // 2. Generate a fix using AI services
      // 3. Create a PR with the fix
      // 
      // For now, we just log the detection as per GAFIX principles
      // of minimal implementation until full integration is ready

    } else {
      this.logInfo('workflow_event_ignored', 'Workflow event not processed', {
        action,
        conclusion: workflow_run.conclusion,
        status: workflow_run.status,
        repository: payload.repository.full_name
      });
    }
  }

  private createResponse(statusCode: number, body: unknown): DOFunctionResponse {
    return {
      statusCode,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Hub-Signature-256, X-GitHub-Event, X-GitHub-Delivery'
      },
      body: JSON.stringify(body)
    };
  }

  private logInfo(event: string, message: string, context?: Record<string, unknown>): void {
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'info',
      event,
      message,
      ...context
    }));
  }

  private logError(event: string, message: string, context?: Record<string, unknown>): void {
    console.error(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      event,
      message,
      ...context
    }));
  }
}

// DigitalOcean Function entry point
export async function main(event: DOFunctionEvent): Promise<DOFunctionResponse> {
  const functionHandler = new DigitalOceanFunction();
  return await functionHandler.handleRequest(event);
}

// Export for CommonJS compatibility if needed
export default main;