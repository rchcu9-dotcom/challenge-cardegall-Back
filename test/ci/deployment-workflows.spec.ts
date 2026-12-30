import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const backRoot = join(__dirname, '../..');
const workflowsDir = join(backRoot, '.github/workflows');

function readWorkflow(name: string): string {
  return readFileSync(join(workflowsDir, name), 'utf-8');
}

describe('back/.github/workflows/ci.yml', () => {
  const workflow = readWorkflow('ci.yml');

  it('triggers on pull_request targeting staging and main', () => {
    expect(workflow).toMatch(
      /on:\s*\n\s*pull_request:\s*\n\s*branches:\s*\[staging, main\]/,
    );
  });

  it('runs pnpm audit --prod --audit-level=high after install and before lint/test/build', () => {
    const installIndex = workflow.indexOf('name: Install dependencies');
    const auditIndex = workflow.indexOf('pnpm audit --prod --audit-level=high');
    const lintIndex = workflow.indexOf('name: Lint');
    const testIndex = workflow.indexOf('name: Test');
    const buildIndex = workflow.indexOf('name: Build');

    [installIndex, auditIndex, lintIndex, testIndex, buildIndex].forEach((index) =>
      expect(index).toBeGreaterThan(-1),
    );

    expect(auditIndex).toBeGreaterThan(installIndex);
    expect(auditIndex).toBeLessThan(lintIndex);
    expect(auditIndex).toBeLessThan(testIndex);
    expect(auditIndex).toBeLessThan(buildIndex);
  });

  it('does not deploy anything', () => {
    expect(workflow).not.toMatch(/gcloud run deploy|containerapp/i);
  });
});

describe('back/.github/workflows/deploy-staging.yml', () => {
  const workflow = readWorkflow('deploy-staging.yml');

  it('triggers on push to staging', () => {
    expect(workflow).toMatch(/on:\s*\n\s*push:\s*\n\s*branches:\s*\[staging\]/);
  });

  it('runs pnpm audit --prod --audit-level=high after install and before lint/test/deploy', () => {
    const installIndex = workflow.indexOf('name: Install dependencies');
    const auditIndex = workflow.indexOf('pnpm audit --prod --audit-level=high');
    const lintIndex = workflow.indexOf('name: Lint');
    const testIndex = workflow.indexOf('name: Test');
    const deployIndex = workflow.indexOf('name: Deploy to Azure Container Apps');

    [installIndex, auditIndex, lintIndex, testIndex, deployIndex].forEach((index) =>
      expect(index).toBeGreaterThan(-1),
    );

    expect(auditIndex).toBeGreaterThan(installIndex);
    expect(auditIndex).toBeLessThan(lintIndex);
    expect(auditIndex).toBeLessThan(testIndex);
    expect(auditIndex).toBeLessThan(deployIndex);
  });

  function readStep(name: string): string {
    const start = workflow.indexOf(`- name: ${name}`);
    if (start === -1) return '';
    const next = workflow.indexOf('- name: ', start + 1);
    return workflow.slice(start, next === -1 ? undefined : next);
  }

  it('builds and pushes the Docker image to GHCR before deploying to Container Apps', () => {
    const loginIndex = workflow.indexOf('name: Login to GHCR');
    const buildIndex = workflow.indexOf('name: Build Docker image');
    const pushIndex = workflow.indexOf('name: Push Docker image');
    const deployIndex = workflow.indexOf('name: Deploy to Azure Container Apps');
    const verifyIndex = workflow.indexOf('name: Verify deployed revision');
    const readyIndex = workflow.indexOf('name: Wait for container readiness');

    expect(loginIndex).toBeGreaterThan(-1);
    expect(buildIndex).toBeGreaterThan(loginIndex);
    expect(pushIndex).toBeGreaterThan(buildIndex);
    expect(deployIndex).toBeGreaterThan(pushIndex);
    expect(verifyIndex).toBeGreaterThan(deployIndex);
    expect(readyIndex).toBeGreaterThan(verifyIndex);

    const push = readStep('Push Docker image');
    expect(push.match(/docker push/g)).toHaveLength(1);
    expect(push).toContain('docker push $GHCR_IMAGE:$TAG');
  });

  it('no longer references the Azure Container Registry', () => {
    expect(workflow).not.toContain('azurecr.io');
    expect(workflow).not.toContain('az acr');
    expect(workflow).not.toContain('ACR_');
    expect(workflow).toMatch(/name: Azure Login/);
  });

  it('targets a lowercase GHCR image and logs in with the run token', () => {
    expect(workflow).toMatch(
      /^ {2}GHCR_IMAGE: ghcr\.io\/rchcu9-dotcom\/challenge-cardegall-back\r?$/m,
    );
    expect(workflow).toMatch(
      /build-and-deploy:[\s\S]*?permissions:\s*\n\s*contents: read\s*\n\s*packages: write/,
    );

    const login = readStep('Login to GHCR');
    expect(login).toContain('uses: docker/login-action@v3');
    expect(login).toContain('registry: ghcr.io');
    expect(login).toContain('password: ${{ secrets.GITHUB_TOKEN }}');
  });

  it('builds a single image without attestation, linked to its repository', () => {
    const build = readStep('Build Docker image');

    expect(build.match(/docker build/g)).toHaveLength(1);
    expect(build).toContain('--provenance=false');
    expect(build).toContain(
      '--label org.opencontainers.image.source=https://github.com/${{ github.repository }}',
    );
    expect(build.match(/ -t /g)).toHaveLength(1);
    expect(build).toContain('-t $GHCR_IMAGE:$TAG');
    expect(build).toContain('--secret id=node_auth_token,env=NODE_AUTH_TOKEN');
  });

  it('deploys the GHCR image and expects it on the revision', () => {
    expect(readStep('Deploy to Azure Container Apps')).toContain(
      '--image $GHCR_IMAGE:$TAG',
    );
    expect(readStep('Verify deployed revision')).toContain(
      'DEPLOY_IMAGE: ${{ env.GHCR_IMAGE }}:${{ env.TAG }}',
    );
  });

  it('fails the run unless the latest revision is healthy with the deployed image', () => {
    const verify = readStep('Verify deployed revision');

    expect(verify).toContain('--query properties.latestRevisionName');
    expect(verify).not.toContain('latestReadyRevisionName');
    expect(verify).toContain(
      'if [ "$IMAGE" = "$DEPLOY_IMAGE" ] && [ "$PROVISIONING" = "Provisioned" ] && [ "$HEALTH" = "Healthy" ] && [ "$ACTIVE" = "true" ]; then',
    );
    expect(verify.match(/exit 0/g)).toHaveLength(1);
    expect(verify.trimEnd().endsWith('exit 1')).toBe(true);
  });

  it('checks the /health endpoint after deployment', () => {
    expect(workflow).toMatch(/name: Wait for container readiness/);
    expect(workflow).toMatch(/\/health/);
  });

  it('keeps only the last 3 GHCR versions, as the very last step', () => {
    const purge = readStep('Purge old GHCR versions (keep last 3)');
    const readyIndex = workflow.indexOf('name: Wait for container readiness');
    const purgeIndex = workflow.indexOf('name: Purge old GHCR versions');

    expect(purge).toContain('uses: actions/delete-package-versions@v5');
    expect(purge).toContain('package-name: ${{ env.IMAGE_NAME }}');
    expect(purge).toContain('package-type: container');
    expect(purge).toMatch(/min-versions-to-keep: 3\s*$/);
    expect(workflow).toMatch(/^ {2}IMAGE_NAME: challenge-cardegall-back\r?$/m);
    expect(purgeIndex).toBeGreaterThan(readyIndex);
    expect(workflow.indexOf('- name: ', purgeIndex)).toBe(-1);
    expect(workflow).not.toContain('keep last 5');
  });
});

describe('back/.github/workflows/deploy-prod.yml', () => {
  const workflow = readWorkflow('deploy-prod.yml');

  it('triggers on push to main', () => {
    expect(workflow).toMatch(/on:\s*\n\s*push:\s*\n\s*branches:\s*\[main\]/);
  });

  it('runs pnpm audit --prod --audit-level=high after install and before lint/test/deploy', () => {
    const installIndex = workflow.indexOf('name: Install dependencies');
    const auditIndex = workflow.indexOf('pnpm audit --prod --audit-level=high');
    const lintIndex = workflow.indexOf('name: Lint');
    const testIndex = workflow.indexOf('name: Test');
    const deployIndex = workflow.indexOf('name: Deploy to Cloud Run');

    [installIndex, auditIndex, lintIndex, testIndex, deployIndex].forEach((index) =>
      expect(index).toBeGreaterThan(-1),
    );

    expect(auditIndex).toBeGreaterThan(installIndex);
    expect(auditIndex).toBeLessThan(lintIndex);
    expect(auditIndex).toBeLessThan(testIndex);
    expect(auditIndex).toBeLessThan(deployIndex);
  });

  it('authenticates to GCP and pushes the image to Artifact Registry before deploying to Cloud Run', () => {
    const authIndex = workflow.indexOf('name: Authenticate to Google Cloud');
    const pushIndex = workflow.indexOf('name: Build & push Docker image');
    const deployIndex = workflow.indexOf('name: Deploy to Cloud Run');

    expect(authIndex).toBeGreaterThan(-1);
    expect(pushIndex).toBeGreaterThan(authIndex);
    expect(deployIndex).toBeGreaterThan(pushIndex);
  });
});

describe('back/Dockerfile', () => {
  const dockerfile = readFileSync(join(backRoot, 'Dockerfile'), 'utf-8');

  it('uses a multi-stage build (builder + runner) on node:20-alpine', () => {
    expect(dockerfile).toMatch(/FROM node:20-alpine AS builder/);
    expect(dockerfile).toMatch(/FROM node:20-alpine AS runner/);
  });

  it('runs a Prisma generate step before building', () => {
    expect(dockerfile).toMatch(/prisma generate/i);
  });

  it('defines a HEALTHCHECK against the /health endpoint', () => {
    expect(dockerfile).toMatch(/HEALTHCHECK/);
    expect(dockerfile).toMatch(/\/health/);
  });

  it('starts the compiled server', () => {
    expect(dockerfile).toMatch(/CMD \["node", "dist\/main\.js"\]/);
  });
});

describe('back/.dockerignore', () => {
  const dockerignore = readFileSync(join(backRoot, '.dockerignore'), 'utf-8');

  it.each(['node_modules', 'dist', 'coverage', '.env'])(
    'excludes %s',
    (entry) => {
      expect(dockerignore.split('\n').map((l) => l.trim())).toContain(entry);
    },
  );
});

describe.each(['.env.staging.example', '.env.production.example'])(
  'back/%s',
  (filename) => {
    const content = readFileSync(join(backRoot, filename), 'utf-8');

    it('defines PORT and a CORS_ORIGINS pointing to an https URL', () => {
      expect(content).toMatch(/^PORT=\d+$/m);
      expect(content).toMatch(/^CORS_ORIGINS=https:\/\//m);
    });
  },
);
