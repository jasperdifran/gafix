# DigitalOcean Functions Deployment

This document describes how to deploy the GAFIX webhook handler as a DigitalOcean serverless function.

## Prerequisites

1. Install the DigitalOcean CLI (`doctl`)
2. Enable the serverless functions feature in your DigitalOcean account
3. Authenticate doctl with your DigitalOcean account

```bash
# Install doctl (macOS)
brew install doctl

# Authenticate
doctl auth init

# Install serverless functions support
doctl serverless install
```

## Environment Variables

The function requires the following environment variables:

- `GITHUB_WEBHOOK_SECRET` (required): Secret used to verify GitHub webhook signatures
- `GITHUB_APP_ID` (optional): GitHub App ID for authentication
- `GITHUB_APP_PRIVATE_KEY` (optional): GitHub App private key
- `AI_PROVIDER` (optional): AI provider to use (claude, openai, custom)
- `AI_API_KEY` (optional): API key for the AI provider

## Deployment

### Local Development

```bash
# Build the function
yarn build

# Run tests
yarn test

# Deploy to development
yarn deploy
```

### Production Deployment

```bash
# Deploy to production
yarn deploy:production
```

## Project Structure

- `project.yml`: DigitalOcean Functions configuration
- `src/do-function.ts`: Main function entry point
- `src/do-function.test.ts`: Function tests
- `dist/`: Compiled JavaScript output

## Function Endpoints

- `GET /health`: Health check endpoint
- `POST /webhook`: GitHub webhook receiver

## Configuration

The `project.yml` file configures:

- Function runtime (Node.js 20)
- Memory limit (256MB)
- Timeout (30 seconds)
- Environment variables
- HTTP settings (web-export, raw-http)

## Security

- All webhook requests are verified using HMAC-SHA256 signatures
- Environment variables are encrypted at rest
- Function logs structured JSON for security monitoring
- No sensitive data is logged

## Monitoring

The function outputs structured logs in JSON format:

```json
{
  "timestamp": "2025-01-01T00:00:00.000Z",
  "level": "info",
  "event": "webhook_received",
  "message": "Valid webhook received",
  "repository": "owner/repo",
  "action": "completed"
}
```

## Troubleshooting

1. **Deployment fails**: Check that all dependencies are properly built
2. **Function timeout**: Increase timeout in project.yml if needed
3. **Environment variables not loaded**: Verify they're set in the DigitalOcean dashboard
4. **Webhook validation fails**: Check that GITHUB_WEBHOOK_SECRET matches GitHub settings

## Development Notes

- Function follows DigitalOcean's export requirements (main function)
- Supports both ES modules and CommonJS for compatibility
- Implements proper error handling and logging
- Includes comprehensive test coverage
- Follows GAFIX development principles (minimal, type-safe, secure)