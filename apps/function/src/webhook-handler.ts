import express from 'express';
import { 
  GitHubWebhookPayloadSchema, 
  WorkflowRunWebhookSchema,
  type GitHubWebhookPayload,
  type WorkflowRunWebhook
} from '@gafix/core';
import { verifyGitHubWebhookSignature } from './webhook-verification.js';

export interface WebhookHandlerConfig {
  webhookSecret: string;
  port?: number;
}

export class WebhookHandler {
  private app: express.Application;
  private config: WebhookHandlerConfig;

  constructor(config: WebhookHandlerConfig) {
    this.config = config;
    this.app = express();
    this.setupMiddleware();
    this.setupRoutes();
  }

  private setupMiddleware(): void {
    this.app.use(express.raw({ type: 'application/json', limit: '10mb' }));
    
    this.app.use((req, _res, next) => {
      const timestamp = new Date().toISOString();
      const method = req.method;
      const url = req.url;
      const userAgent = req.get('User-Agent') || 'unknown';
      
      console.log(JSON.stringify({
        timestamp,
        level: 'info',
        event: 'webhook_request',
        method,
        url,
        userAgent: userAgent.startsWith('GitHub-Hookshot') ? userAgent : 'other'
      }));
      
      next();
    });
  }

  private setupRoutes(): void {
    this.app.post('/webhook', this.handleWebhook.bind(this));
    
    this.app.get('/health', (_req, res) => {
      res.status(200).json({ 
        status: 'healthy', 
        timestamp: new Date().toISOString() 
      });
    });

    this.app.use('*', (req, res) => {
      this.logError('route_not_found', `Route not found: ${req.method} ${req.path}`, {
        method: req.method,
        path: req.path
      });
      
      res.status(404).json({ 
        error: 'Not Found',
        message: 'The requested endpoint does not exist' 
      });
    });
  }

  private async handleWebhook(req: express.Request, res: express.Response): Promise<void> {
    try {
      const signature = req.get('X-Hub-Signature-256');
      const event = req.get('X-GitHub-Event');
      const deliveryId = req.get('X-GitHub-Delivery');

      if (!signature) {
        this.logError('webhook_validation_failed', 'Missing signature header');
        res.status(401).json({ 
          error: 'Unauthorized',
          message: 'Missing signature header' 
        });
        return;
      }

      if (!event) {
        this.logError('webhook_validation_failed', 'Missing event header');
        res.status(400).json({ 
          error: 'Bad Request',
          message: 'Missing event header' 
        });
        return;
      }

      const payload = req.body.toString('utf8');
      
      if (!verifyGitHubWebhookSignature(payload, signature, this.config.webhookSecret)) {
        this.logError('webhook_validation_failed', 'Invalid signature');
        res.status(401).json({ 
          error: 'Unauthorized',
          message: 'Invalid signature' 
        });
        return;
      }

      let parsedPayload: unknown;
      try {
        parsedPayload = JSON.parse(payload);
      } catch (error) {
        this.logError('webhook_validation_failed', 'Invalid JSON payload', { error });
        res.status(400).json({ 
          error: 'Bad Request',
          message: 'Invalid JSON payload' 
        });
        return;
      }

      const validatedPayload = GitHubWebhookPayloadSchema.safeParse(parsedPayload);
      if (!validatedPayload.success) {
        this.logError('webhook_validation_failed', 'Invalid payload structure', { 
          zodError: validatedPayload.error.errors 
        });
        res.status(400).json({ 
          error: 'Bad Request',
          message: 'Invalid payload structure' 
        });
        return;
      }

      this.logInfo('webhook_received', 'Valid webhook received', {
        event,
        deliveryId,
        repository: validatedPayload.data.repository.full_name,
        action: validatedPayload.data.action
      });

      await this.routeEvent(event, validatedPayload.data);

      res.status(200).json({ 
        status: 'processed',
        deliveryId 
      });

    } catch (error) {
      this.logError('webhook_processing_error', 'Unexpected error processing webhook', { error });
      res.status(500).json({ 
        error: 'Internal Server Error',
        message: 'An unexpected error occurred' 
      });
    }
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
      
      // Here we would call the analysis service in the future
      // For now, just log that we detected a failure
      
    } else {
      this.logInfo('workflow_event_ignored', 'Workflow event not processed', {
        action,
        conclusion: workflow_run.conclusion,
        status: workflow_run.status,
        repository: payload.repository.full_name
      });
    }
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

  public listen(port?: number): Promise<void> {
    const serverPort = port || this.config.port || 3000;
    
    return new Promise((resolve) => {
      this.app.listen(serverPort, () => {
        this.logInfo('server_started', `Webhook server listening on port ${serverPort}`);
        resolve();
      });
    });
  }

  public getApp(): express.Application {
    return this.app;
  }
}