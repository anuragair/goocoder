import { Octokit } from 'octokit';


class GitHubService {
  constructor(token = null) {
    this.authenticated = Boolean(token);
    this.octokit = new Octokit({
      auth: token || undefined,
    });
  }

  async getRepoTree(owner, repo, branch) {
    const { data } = await this.octokit.rest.repos.getBranch({ owner, repo, branch });
    const sha = data.commit.sha;
    const tree_sha = data.commit.commit.tree.sha;
    const git = this.octokit.rest.git;
    const response = await git.getTree({ owner, repo, tree_sha, recursive: '1' });
    if (!response.data.truncated) {
      return { sha, files: response.data.tree.filter(item => item.type === 'blob') };
    }
    const pending = [{ tree_sha, prefix: '' }];
    const files = [];
    let requests = 0;
    while (pending.length) {
      if (++requests > 200) throw new Error('Tree budget exceeded');
      const dir = pending.pop();
      const { data: tree } = await git.getTree({ owner, repo, tree_sha: dir.tree_sha });
      if (tree.truncated) throw new Error('Incomplete file tree');
      for (const item of tree.tree) {
        const path = dir.prefix + item.path;
        if (item.type === 'tree') pending.push({ tree_sha: item.sha, prefix: path + '/' });
        if (item.type === 'blob') files.push({ ...item, path });
      }
    }
    return { sha, files };
  }

  async getFileContent(owner, repo, file_sha, commit, path) {
    if (process.env.VERCEL === '1' && !this.authenticated && path && /^[a-f0-9]{40}$/.test(commit)) {
      const resource = [owner, repo, commit, ...path.split('/')].map(encodeURIComponent).join('/');
      const response = await fetch('https://raw.githubusercontent.com/' + resource, {
        redirect: 'error', signal: AbortSignal.timeout(12000),
      });
      if (response.ok) return response.text();
    }
    const { data } = await this.octokit.rest.git.getBlob({ owner, repo, file_sha });
    return data.encoding === 'base64' ? Buffer.from(data.content, 'base64').toString('utf8') : data.content;
  }

  /**
   * Fetch repository metadata
   */
  async getRepoInfo(owner, repo, githubId) {
    const { data } = githubId
      ? await this.octokit.request('GET /repositories/{repository_id}', { repository_id: githubId })
      : await this.octokit.rest.repos.get({ owner, repo });

    return {
      id: data.id,
      name: data.name,
      fullName: data.full_name,
      description: data.description,
      defaultBranch: data.default_branch,
      language: data.language,
      url: data.html_url,
      private: data.private,
      size: data.size,
      stars: data.stargazers_count,
    };
  }

  /**
   * Fetch repo languages breakdown
   */
  async getLanguages(owner, repo) {
    const { data } = await this.octokit.rest.repos.listLanguages({ owner, repo });
    return Object.keys(data);
  }

  /**
   * Fetch recent commit messages for context
   */
  async getRecentCommits(owner, repo, count = 50) {
    const { data } = await this.octokit.rest.repos.listCommits({
      owner,
      repo,
      per_page: count,
    });

    return data.map((commit) => ({
      sha: commit.sha.slice(0, 7),
      message: commit.commit.message,
      author: commit.commit.author?.name,
      date: commit.commit.author?.date,
    }));
  }

  /**
   * Fetch PR discussions for context
   */
  async getPullRequests(owner, repo, count = 20) {
    const { data } = await this.octokit.rest.pulls.list({
      owner,
      repo,
      state: 'all',
      per_page: count,
      sort: 'updated',
      direction: 'desc',
    });

    return data.map((pr) => ({
      number: pr.number,
      title: pr.title,
      body: pr.body,
      state: pr.state,
      author: pr.user?.login,
      createdAt: pr.created_at,
      labels: pr.labels.map((l) => l.name),
    }));
  }

  /**
   * Check if a file path should be processed (skip binaries, node_modules, etc.)
   */
  static shouldProcessFile(path) {
    // Skip patterns
    const skipPatterns = [
      /node_modules\//,
      /\.git\//,
      /dist\//,
      /build\//,
      /vendor\//,
      /\.min\.(js|css)$/,
      /package-lock\.json$/,
      /yarn\.lock$/,
      /pnpm-lock\.yaml$/,
      /\.png$/, /\.jpg$/, /\.jpeg$/, /\.gif$/, /\.svg$/, /\.ico$/,
      /\.woff$/, /\.woff2$/, /\.ttf$/, /\.eot$/,
      /\.mp4$/, /\.webm$/, /\.mp3$/,
      /\.zip$/, /\.tar$/, /\.gz$/,
      /\.pyc$/, /\.class$/,
      /\.DS_Store$/,
    ];

    return !skipPatterns.some((pattern) => pattern.test(path));
  }

  /**
   * Detect language from file extension
   */
  static detectLanguage(filePath) {
    const ext = filePath.split('.').pop()?.toLowerCase();
    const langMap = {
      js: 'javascript',
      jsx: 'javascript',
      ts: 'typescript',
      tsx: 'typescript',
      py: 'python',
      go: 'go',
      rs: 'rust',
      java: 'java',
      cs: 'csharp',
      rb: 'ruby',
      php: 'php',
      swift: 'swift',
      kt: 'kotlin',
      c: 'c',
      cpp: 'cpp',
      h: 'c',
      hpp: 'cpp',
      md: 'markdown',
      json: 'json',
      yaml: 'yaml',
      yml: 'yaml',
      toml: 'toml',
      xml: 'xml',
      html: 'html',
      css: 'css',
      scss: 'scss',
      sql: 'sql',
      sh: 'shell',
      bash: 'shell',
      dockerfile: 'dockerfile',
    };

    // Special filenames
    const basename = filePath.split('/').pop()?.toLowerCase();
    if (basename === 'dockerfile') return 'dockerfile';
    if (basename === '.env' || basename === '.env.example') return 'env';
    if (basename === 'makefile') return 'makefile';

    return langMap[ext] || 'unknown';
  }
}

export default GitHubService;
