import GitHubService from './github.service.js';
import ChunkerService from './chunker.service.js';
import InfraService from './infra.service.js';
import EmbeddingService from './embedding.service.js';
import Repository from '../models/Repository.js';
import CodeChunk from '../models/CodeChunk.js';
import Organization from '../models/Organization.js';

class IngestionService {
  /**
   * Full ingestion pipeline for a repository
   */
  static async ingestRepository(repositoryId) {
    const repo = await Repository.findById(repositoryId);
    if (!repo) throw new Error('Repository not found');

    // Get org-level GitHub token if available
    const org = await Organization.findById(repo.organizationId).select('+githubToken');
    const github = new GitHubService(org?.githubToken || undefined);

    try {
      // Update status
      repo.ingestionStatus = 'in_progress';
      await repo.save();

      console.log(`🔄 Starting ingestion for ${repo.fullName}...`);

      // 1. Fetch repo metadata
      const repoInfo = await github.getRepoInfo(repo.owner, repo.name);
      repo.description = repoInfo.description || '';
      repo.defaultBranch = repoInfo.defaultBranch;

      // 2. Get languages
      const languages = await github.getLanguages(repo.owner, repo.name);
      repo.languages = languages;

      // 3. Fetch file tree
      const tree = await github.getRepoTree(repo.owner, repo.name, repoInfo.defaultBranch);
      const processableFiles = tree.files.filter((f) =>
        GitHubService.shouldProcessFile(f.path)
      );

      repo.ingestionProgress = {
        totalFiles: processableFiles.length,
        processedFiles: 0,
        totalChunks: 0,
        errors: [],
      };
      repo.fileCount = processableFiles.length;
      await repo.save();

      console.log(`📦 Found ${processableFiles.length} files to process (${tree.totalFiles} total)`);

      // 4. Delete existing chunks for this repo (re-ingest)
      await CodeChunk.deleteMany({ repositoryId: repo._id });

      // 5. Process files in batches
      const BATCH_SIZE = 10;
      let totalChunks = 0;

      for (let i = 0; i < processableFiles.length; i += BATCH_SIZE) {
        const batch = processableFiles.slice(i, i + BATCH_SIZE);

        const batchResults = await Promise.allSettled(
          batch.map(async (file) => {
            try {
              // Fetch file content
              const content = await github.getFileContent(repo.owner, repo.name, file.sha);
              if (!content || content.length === 0) return [];

              const language = GitHubService.detectLanguage(file.path);

              // Check if it's an infrastructure file
              const infraResult = InfraService.parse(content, file.path);
              if (infraResult) {
                return [{
                  ...infraResult,
                  filePath: file.path,
                  language: language,
                }];
              }

              // Chunk the code
              const chunks = ChunkerService.chunkCode(content, file.path, language);
              return chunks;
            } catch (err) {
              console.error(`  Error processing ${file.path}:`, err.message);
              return [];
            }
          })
        );

        // Collect all chunks from this batch
        const batchChunks = batchResults
          .filter((r) => r.status === 'fulfilled')
          .flatMap((r) => r.value);

        if (batchChunks.length > 0) {
          // Generate embeddings for the batch
          const textsToEmbed = batchChunks.map(
            (chunk) => chunk.contentWithContext || chunk.summary || chunk.content
          );

          const embeddings = await EmbeddingService.embedBatch(textsToEmbed);

          // Save chunks to MongoDB
          const chunkDocs = batchChunks.map((chunk, idx) => ({
            repositoryId: repo._id,
            organizationId: repo.organizationId,
            filePath: chunk.filePath,
            language: chunk.language,
            chunkType: chunk.chunkType,
            name: chunk.name || null,
            content: chunk.content,
            summary: chunk.summary || null,
            metadata: chunk.metadata || {},
            embedding: embeddings[idx],
          }));

          await CodeChunk.insertMany(chunkDocs, { ordered: false });
          totalChunks += chunkDocs.length;
        }

        // Update progress
        repo.ingestionProgress.processedFiles = Math.min(
          i + BATCH_SIZE,
          processableFiles.length
        );
        repo.ingestionProgress.totalChunks = totalChunks;
        await repo.save();

        console.log(
          `  📄 Processed ${repo.ingestionProgress.processedFiles}/${processableFiles.length} files (${totalChunks} chunks)`
        );

        // Brief pause to respect rate limits
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      // 6. Also ingest recent commits and PRs as context
      try {
        const commits = await github.getRecentCommits(repo.owner, repo.name, 30);
        if (commits.length > 0) {
          const commitText = commits
            .map((c) => `[${c.sha}] ${c.author}: ${c.message}`)
            .join('\n');

          const commitChunks = [{
            filePath: '__commits__',
            language: 'text',
            chunkType: 'comment',
            name: 'Recent Commits',
            content: commitText,
            summary: `Recent ${commits.length} commit messages for ${repo.fullName}`,
          }];

          const embeddings = await EmbeddingService.embedBatch([
            `Git commit history for ${repo.fullName}:\n${commitText}`,
          ]);

          await CodeChunk.create({
            repositoryId: repo._id,
            organizationId: repo.organizationId,
            filePath: '__commits__',
            language: 'text',
            chunkType: 'comment',
            name: 'Recent Commits',
            content: commitText,
            summary: `Recent ${commits.length} commit messages`,
            embedding: embeddings[0],
          });
          totalChunks++;
        }
      } catch (err) {
        console.warn('  ⚠️  Could not ingest commits:', err.message);
      }

      // Mark as completed
      repo.ingestionStatus = 'completed';
      repo.ingestionProgress.totalChunks = totalChunks;
      repo.lastSyncedAt = new Date();
      await repo.save();

      console.log(`✅ Ingestion complete for ${repo.fullName}: ${totalChunks} chunks indexed`);

      return { totalChunks, processedFiles: processableFiles.length };
    } catch (error) {
      console.error(`❌ Ingestion failed for ${repo.fullName}:`, error.message);
      repo.ingestionStatus = 'failed';
      repo.ingestionProgress.errors.push(error.message);
      await repo.save();
      throw error;
    }
  }
}

export default IngestionService;
