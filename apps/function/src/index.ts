import { WebhookHandler } from './webhook-handler.js';

export { WebhookHandler } from './webhook-handler.js';
export { verifyGitHubWebhookSignature } from './webhook-verification.js';

if (process.env.NODE_ENV !== 'test') {
  const webhookSecret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error('GITHUB_WEBHOOK_SECRET environment variable is required');
    process.exit(1);
  }

  const handler = new WebhookHandler({
    webhookSecret,
    port: process.env.PORT ? parseInt(process.env.PORT, 10) : 3000
  });

  const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

  handler.listen(port).catch((error) => {
    console.error('Failed to start webhook server:', error);
    process.exit(1);
  });
}