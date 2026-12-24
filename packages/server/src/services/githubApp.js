import { App, Octokit } from 'octokit';
import { fail } from './access.js';
import Installation from '../models/Installation.js';
import GitHubService from './github.service.js';

const config = process.env;
export function configured() {
  return ['GITHUB_APP_ID', 'GITHUB_APP_SLUG', 'GITHUB_PRIVATE_KEY', 'GITHUB_CLIENT_ID',
    'GITHUB_CLIENT_SECRET', 'GITHUB_WEBHOOK_SECRET'].every(key => Boolean(config[key]));
}

function app() {
  if (!configured()) fail(503, 'GitHub App credentials are missing.');
  return new App({
    appId: config.GITHUB_APP_ID,
    privateKey: config.GITHUB_PRIVATE_KEY.replaceAll('\\n', '\n'),
    oauth: { clientId: config.GITHUB_CLIENT_ID, clientSecret: config.GITHUB_CLIENT_SECRET },
  });
}

export const githubApp = {
  async authorize(code, installationId) {
    const client = app();
    const { authentication } = await client.oauth.createToken({ code });
    const user = new Octokit({ auth: authentication.token });
    const { data: account } = await user.rest.users.getAuthenticated();
    const { data: installation } = await client.octokit.rest.apps.getInstallation({
      installation_id: installationId,
    });
    if (installation.suspended_at || installation.repository_selection !== 'selected') {
      fail(403, 'Select specific repositories in an active GitHub installation.');
    }
    if (installation.account.id !== account.id) {
      if (installation.target_type !== 'Organization') fail(403, 'GitHub account mismatch.');
      const { data } = await user.rest.orgs.getMembershipForAuthenticatedUser({
        org: installation.account.login,
      });
      if (data.state !== 'active' || data.role !== 'admin') fail(403, 'GitHub organization owner required.');
    }
    return installation.account.login;
  },

  async repositories(installationId) {
    const client = await app().getInstallationOctokit(installationId);
    return client.paginate(client.rest.apps.listReposAccessibleToInstallation, { per_page: 100 });
  },

  async source(repo) {
    if (!repo.installationId) return new GitHubService();
    if (!await Installation.exists({ _id: repo.installationId, organizationId: repo.organizationId })) {
      fail(403, 'Installation disconnected.');
    }
    const { data } = await app().octokit.rest.apps.createInstallationAccessToken({
      installation_id: repo.installationId, repository_ids: [repo.githubId],
      permissions: { contents: 'read' },
    });
    return new GitHubService(data.token);
  },
};
