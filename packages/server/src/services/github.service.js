import { Octokit } from 'octokit';
import env from '../config/env.js';

class GitHubService {
  constructor(token = null) {
    this.octokit = new Octokit({
      auth: token || env.GITHUB_PAT,
    });
  }

  /**
   * Fetch the full file tree of a repository recursively
   */
  async getRepoTree(owner, repo, branch = 'main') {
    try {
      // First, get the branch to find the commit SHA
      const { data: branchData } = await this.octokit.rest.repos.getBranch({
        owner,
        repo,
        branch,
      });

      const treeSha = branchData.commit.sha;

      // Get recursive tree
      const { data: treeData } = await this.octokit.rest.git.getTree({
        owner,
        repo,
        tree_sha: treeSha,
        recursive: '1',
      });

      if (treeData.truncated) {
        console.warn(`⚠️  Tree for ${owner}/${repo} was truncated. Large repo handling needed.`);
      }

      // Filter to only files (blobs), exclude directories
      const files = treeData.tree.filter((item) => item.type === 'blob');

      return {
        files,
        totalFiles: files.length,
        truncated: treeData.truncated,
        sha: treeSha,
      };
    } catch (error) {
      if (error.status === 404) {
        // Try 'master' branch as fallback
        if (branch === 'main') {
          return this.getRepoTree(owner, repo, 'master');
        }
        throw new Error(`Repository ${owner}/${repo} not found or branch '${branch}' does not exist.`);
      }
      throw error;
    }
  }

  /**
   * Fetch the content of a single file (blob)
   */
  async getFileContent(owner, repo, fileSha) {
    try {
      const { data } = await this.octokit.rest.git.getBlob({
        owner,
        repo,
        file_sha: fileSha,
      });

      // Decode base64 content
      if (data.encoding === 'base64') {
        return Buffer.from(data.content, 'base64').toString('utf-8');
      }

      return data.content;
    } catch (error) {
      console.error(`Failed to fetch blob ${fileSha}:`, error.message);
      return null;
    }
  }

  /**
   * Fetch repository metadata
   */
  async getRepoInfo(owner, repo) {
    const { data } = await this.octokit.rest.repos.get({ owner, repo });

    return {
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
