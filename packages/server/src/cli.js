import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import readline from 'readline/promises';
import { stdin as input, stdout as output } from 'process';
import mongoose from 'mongoose';

import env from './config/env.js';
import connectDB from './config/db.js';
import EmbeddingService from './services/embedding.service.js';
import QueryService from './services/query.service.js';
import IngestionService from './services/ingestion.service.js';
import Organization from './models/Organization.js';
import User from './models/User.js';
import Repository from './models/Repository.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../../..');
const envPath = path.join(rootDir, '.env');

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  bgBlue: '\x1b[44m',
};

// UI Spinner Helper
function startSpinner(message) {
  const chars = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let i = 0;
  const timer = setInterval(() => {
    process.stdout.write(`\r${colors.cyan}${chars[i]}${colors.reset} ${message}`);
    i = (i + 1) % chars.length;
  }, 80);
  return () => {
    clearInterval(timer);
    process.stdout.write('\r\x1b[K'); // Clear line
  };
}

// UI Markdown Parser for premium terminal response rendering
function formatMarkdown(text) {
  if (!text) return '';
  const lines = text.split('\n');
  let inCodeBlock = false;

  const formattedLines = lines.map((line) => {
    // Code block toggle
    if (line.trim().startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      return `${colors.dim}${colors.blue}├───────────────────────────────────────────────────────────────────────────────${colors.reset}`;
    }

    if (inCodeBlock) {
      return `${colors.green}│  ${line}${colors.reset}`;
    }

    // Headers
    if (line.startsWith('#')) {
      const cleanText = line.replace(/^#+\s*/, '');
      return `\n${colors.bright}${colors.cyan}◈ ${cleanText.toUpperCase()} ◈${colors.reset}`;
    }

    // Bullet points
    if (line.trim().startsWith('- ') || line.trim().startsWith('* ')) {
      const cleanText = line.replace(/^\s*[-*]\s+/, '');
      return `  ${colors.cyan}▸${colors.reset} ${cleanText}`;
    }

    // Inline code formatting: `code`
    let formattedLine = line;
    const codeRegex = /`([^`]+)`/g;
    formattedLine = formattedLine.replace(codeRegex, `${colors.yellow}$1${colors.reset}`);

    return formattedLine;
  });

  return formattedLines.join('\n');
}

// Helper: safe update .env and live process/config state
function updateEnv(updates) {
  let content = '';
  if (fs.existsSync(envPath)) {
    content = fs.readFileSync(envPath, 'utf8');
  } else {
    const examplePath = path.join(rootDir, '.env.example');
    if (fs.existsSync(examplePath)) {
      content = fs.readFileSync(examplePath, 'utf8');
    }
  }

  let lines = content.split('\n');

  for (const [key, value] of Object.entries(updates)) {
    let found = false;
    lines = lines.map((line) => {
      if (line.trim().startsWith(`${key}=`)) {
        found = true;
        return `${key}=${value}`;
      }
      return line;
    });
    if (!found) {
      lines.push(`${key}=${value}`);
    }
  }

  fs.writeFileSync(envPath, lines.join('\n'), 'utf8');

  // Dynamically update process.env and config module
  for (const [key, value] of Object.entries(updates)) {
    process.env[key] = value;
    env[key] = value;
  }
}

// Helper: Ensure we have at least one User & Organization to link ingested repositories
async function bootstrapAdmin() {
  let org = await Organization.findOne();
  let user = await User.findOne();

  if (!org || !user) {
    const stopSpinner = startSpinner('Bootstrapping default admin account...');
    if (!org) {
      org = await Organization.create({
        name: 'Default CLI Organization',
        ownerId: new mongoose.Types.ObjectId(),
        plan: 'enterprise',
      });
    }

    if (!user) {
      user = await User.create({
        name: 'CLI Admin',
        email: 'cli-admin@repobrain.local',
        passwordHash: '$2a$10$cliadminplaceholderhashedpasswordhash12',
        role: 'admin',
        organizationId: org._id,
      });
    }

    org.ownerId = user._id;
    await org.save();
    stopSpinner();
    console.log(`${colors.green}✔ Admin account initialized (cli-admin@repobrain.local).${colors.reset}`);
  }

  return { org, user };
}

// Main CLI loop
async function main() {
  const rl = readline.createInterface({ input, output });

  try {
    console.clear();
    console.log(`${colors.magenta}${colors.bright}`);
    console.log('    ______                 ____            _      ');
    console.log('   |  ____|               |  _ \\          (_)     ');
    console.log('   | |__  _ __ __ _ _ __  | |_) |_ __ __ _ _ _ __ ');
    console.log('   |  __|| \'__/ _` | \'_ \\ |  _ <| \'__/ _` | | \'_ \\');
    console.log('   | |___| | | (_| | | | || |_) | | | (_| | | | | |');
    console.log('   |______|_|  \\__,_|_| |_||____/|_|  \\__,_|_|_| |_|');
    console.log(`\n            🧠  R E P O B R A I N  C L I${colors.reset}\n`);

    const stopConnect = startSpinner('Connecting to Database...');
    await connectDB();
    stopConnect();
    console.log(`${colors.green}✔ Connected to Database successfully.${colors.reset}\n`);

    while (true) {
      console.log(`${colors.bright}┌──────────────────────────────────────────────┐`);
      console.log(`│                  ${colors.cyan}MAIN MENU${colors.reset}${colors.bright}                   │`);
      console.log(`├──────────────────────────────────────────────┤`);
      console.log(`│  1. ⚙️  Configure AI Provider & Keys           │`);
      console.log(`│  2. 🔌 Test Current AI Configuration          │`);
      console.log(`│  3. 📂 Connect a GitHub Repository            │`);
      console.log(`│  4. 🔎 Query Codebase (RAG)                  │`);
      console.log(`│  5. 📋 List Connected Repositories           │`);
      console.log(`│  6. 🚪 Exit                                   │`);
      console.log(`└──────────────────────────────────────────────┘${colors.reset}`);

      const choice = (await rl.question('\nSelect an option (1-6): ')).trim();

      if (choice === '1') {
        console.log(`\n┌──────────────────────────────────────────────┐`);
        console.log(`│       Configure AI Provider & Keys           │`);
        console.log(`└──────────────────────────────────────────────┘`);
        console.log(`Current Provider: ${colors.bright}${colors.green}${env.AI_PROVIDER || 'gemini'}${colors.reset}\n`);
        
        console.log('  1. Google Gemini (Google AI Studio)');
        console.log('  2. OpenAI');
        const provChoice = (await rl.question('\nSelect Provider (1 or 2): ')).trim();
        
        let provider = 'gemini';
        if (provChoice === '2') {
          provider = 'openai';
        }

        const updates = { AI_PROVIDER: provider };

        if (provider === 'gemini') {
          const defaultKey = env.GEMINI_API_KEY ? ` [current: ${env.GEMINI_API_KEY.slice(0, 5)}...]` : '';
          const key = (await rl.question(`Enter Gemini API Key${defaultKey}: `)).trim();
          if (key) {
            updates.GEMINI_API_KEY = key;
          }
        } else {
          const defaultKey = env.OPENAI_API_KEY ? ` [current: ${env.OPENAI_API_KEY.slice(0, 5)}...]` : '';
          const key = (await rl.question(`Enter OpenAI API Key${defaultKey}: `)).trim();
          if (key) {
            updates.OPENAI_API_KEY = key;
          }
        }

        const custom = (await rl.question('\nDo you want to configure custom model names? (y/N): ')).trim().toLowerCase();
        if (custom === 'y') {
          const llm = (await rl.question(`LLM Model (leave empty for default): `)).trim();
          if (llm) updates.LLM_MODEL = llm;
          
          const embed = (await rl.question(`Embedding Model (leave empty for default): `)).trim();
          if (embed) updates.EMBEDDING_MODEL = embed;
        }

        const mongoChoice = (await rl.question('\nDo you want to configure MONGODB_URI (e.g. MongoDB Atlas connection)? (y/N): ')).trim().toLowerCase();
        if (mongoChoice === 'y') {
          const defaultUri = env.MONGODB_URI ? ` [current: ${env.MONGODB_URI.slice(0, 25)}...]` : '';
          const uriInput = (await rl.question(`Enter MONGODB_URI${defaultUri}: `)).trim();
          if (uriInput) {
            updates.MONGODB_URI = uriInput;
          }
        }

        updateEnv(updates);
        console.log(`\n${colors.green}✔ Configuration updated and saved to .env successfully!${colors.reset}\n`);

      } else if (choice === '2') {
        console.log(`\n┌──────────────────────────────────────────────┐`);
        console.log(`│          Testing AI Configuration            │`);
        console.log(`└──────────────────────────────────────────────┘`);
        console.log(`Active Provider: ${colors.bright}${colors.yellow}${env.AI_PROVIDER || 'gemini'}${colors.reset}\n`);

        EmbeddingService.client = null;
        EmbeddingService.openaiClient = null;

        const stopEmbed = startSpinner('Testing Embeddings...');
        try {
          const startEmbedTime = Date.now();
          const embed = await EmbeddingService.embedText('Test query to verify model configurations');
          const elapsedEmbed = Date.now() - startEmbedTime;
          stopEmbed();
          console.log(`${colors.green}✔ Embedding Succeeded! Generated ${embed.length}-dim vector in ${elapsedEmbed}ms.${colors.reset}`);
          
          const stopLlm = startSpinner('Testing LLM Completion...');
          const startLlmTime = Date.now();
          const response = await QueryService.generateAnswer(
            'Respond with exactly: Configuration OK',
            'No additional context needed'
          );
          const elapsedLlm = Date.now() - startLlmTime;
          stopLlm();
          console.log(`${colors.green}✔ LLM Succeeded! Response received in ${elapsedLlm}ms:${colors.reset}`);
          console.log(`   "${colors.cyan}${response.trim()}${colors.reset}"`);
          console.log(`\n${colors.bright}${colors.green}🎉 All systems operational!${colors.reset}\n`);
        } catch (err) {
          stopEmbed();
          console.error(`\n${colors.red}❌ Test failed: ${err.message}${colors.reset}\n`);
        }

      } else if (choice === '3') {
        console.log(`\n┌──────────────────────────────────────────────┐`);
        console.log(`│         Connect GitHub Repository            │`);
        console.log(`└──────────────────────────────────────────────┘`);
        
        try {
          const { org } = await bootstrapAdmin();
          const repoUrl = (await rl.question('\nEnter GitHub Repo URL: ')).trim();

          if (!repoUrl) {
            console.log(`${colors.red}❌ Repository URL is required.${colors.reset}`);
            continue;
          }

          const urlMatch = repoUrl.match(/(?:https?:\/\/)(?:www\.)?github\.com\/([^/]+)\/([^/\s.]+)/);
          if (!urlMatch) {
            console.log(`${colors.red}❌ Invalid GitHub URL format.${colors.reset}`);
            continue;
          }

          const [, owner, name] = urlMatch;
          const cleanName = name.replace(/\.git$/, '');

          let repo = await Repository.findOne({
            organizationId: org._id,
            fullName: `${owner}/${cleanName}`,
          });

          if (repo) {
            console.log(`\n${colors.yellow}⚠️ Repository already registered. Re-syncing repo now...${colors.reset}`);
            repo.ingestionStatus = 'pending';
            await repo.save();
          } else {
            repo = await Repository.create({
              organizationId: org._id,
              name: cleanName,
              fullName: `${owner}/${cleanName}`,
              owner,
              url: repoUrl,
              ingestionStatus: 'pending',
            });
            console.log(`${colors.green}✔ Registered Repository: ${repo.fullName}${colors.reset}`);
          }

          console.log(`\n${colors.cyan}🔄 Starting Ingestion Pipeline...${colors.reset}`);
          const result = await IngestionService.ingestRepository(repo._id);
          console.log(`\n${colors.bright}${colors.green}🎉 Ingestion completed! Indexed ${result.totalChunks} chunks.${colors.reset}\n`);
        } catch (err) {
          console.error(`\n${colors.red}❌ Ingestion failed: ${err.message}${colors.reset}\n`);
        }

      } else if (choice === '4') {
        console.log(`\n┌──────────────────────────────────────────────┐`);
        console.log(`│             Query Codebase                   │`);
        console.log(`└──────────────────────────────────────────────┘`);

        try {
          const { org, user } = await bootstrapAdmin();
          const repos = await Repository.find({ organizationId: org._id });

          if (repos.length === 0) {
            console.log(`${colors.yellow}⚠️ No repositories connected. Connect a repository first.${colors.reset}`);
            continue;
          }

          console.log(`Select repository target:\n`);
          console.log(`  [0] Ask all repositories`);
          repos.forEach((r, idx) => {
            console.log(`  [${idx + 1}] ${r.fullName} (${r.ingestionProgress?.totalChunks || 0} chunks)`);
          });

          const repoIdxStr = (await rl.question(`\nSelect option (0-${repos.length}): `)).trim();
          const repoIdx = parseInt(repoIdxStr, 10);
          
          let repositoryIds = [];
          if (!isNaN(repoIdx) && repoIdx > 0 && repoIdx <= repos.length) {
            repositoryIds = [repos[repoIdx - 1]._id];
            console.log(`Target: ${colors.green}${repos[repoIdx - 1].fullName}${colors.reset}`);
          } else {
            console.log(`Target: ${colors.green}All Repositories${colors.reset}`);
          }

          const query = (await rl.question(`\nAsk your question: `)).trim();
          if (!query) {
            console.log(`${colors.red}❌ Question cannot be empty.${colors.reset}`);
            continue;
          }

          console.log('');
          const stopRag = startSpinner('Retrieving context & generating answer...');
          const startAsk = Date.now();
          const result = await QueryService.ask({
            query,
            userId: user._id,
            organizationId: org._id,
            repositoryIds,
          });
          const elapsedAsk = Date.now() - startAsk;
          stopRag();

          console.log(`\n${colors.bright}${colors.bgBlue}                    ANSWER                    ${colors.reset}\n`);
          console.log(formatMarkdown(result.response));
          console.log(`\n${colors.dim}────────────────────────────────────────────────────────────────────────────────`);
          console.log(`Latency: ${elapsedAsk}ms | Vector search retrieved ${result.sources?.length || 0} relevant chunks${colors.reset}`);
          if (result.sources && result.sources.length > 0) {
            console.log(`${colors.bright}Citations:${colors.reset}`);
            const uniquePaths = [...new Set(result.sources.map(s => s.filePath))];
            uniquePaths.forEach(p => console.log(`  ${colors.yellow}📁 ${p}${colors.reset}`));
          }
          console.log(`${colors.dim}────────────────────────────────────────────────────────────────────────────────${colors.reset}\n`);
        } catch (err) {
          console.error(`\n${colors.red}❌ Query failed: ${err.message}${colors.reset}\n`);
        }

      } else if (choice === '5') {
        console.log(`\n┌──────────────────────────────────────────────┐`);
        console.log(`│             Connected Repositories           │`);
        console.log(`└──────────────────────────────────────────────┘\n`);
        try {
          const { org } = await bootstrapAdmin();
          const repos = await Repository.find({ organizationId: org._id }).sort({ createdAt: -1 });

          if (repos.length === 0) {
            console.log(`${colors.yellow}No connected repositories found.${colors.reset}\n`);
          } else {
            repos.forEach((r, idx) => {
              console.log(`${colors.bright}${idx + 1}. ${r.fullName}${colors.reset}`);
              const statusColor = r.ingestionStatus === 'completed' ? colors.green : colors.yellow;
              console.log(`   Status:      ${statusColor}${r.ingestionStatus}${colors.reset}`);
              console.log(`   Files:       ${r.ingestionProgress?.processedFiles || 0}/${r.ingestionProgress?.totalFiles || 0}`);
              console.log(`   Chunks:      ${r.ingestionProgress?.totalChunks || 0}`);
              console.log(`   URL:         ${r.url}`);
              if (r.lastSyncedAt) {
                console.log(`   Last Synced: ${new Date(r.lastSyncedAt).toLocaleString()}`);
              }
              console.log('');
            });
          }
        } catch (err) {
          console.error(`\n${colors.red}❌ Failed to retrieve repositories: ${err.message}${colors.reset}\n`);
        }

      } else if (choice === '6') {
        console.log(`\n${colors.magenta}${colors.bright}`);
        console.log('   ★ Thank you for using RepoBrain CLI ★');
        console.log(`   Goodbye!${colors.reset}\n`);
        break;
      } else {
        console.log(`\n${colors.red}❌ Invalid option. Please select 1-6.${colors.reset}\n`);
      }
    }
  } catch (err) {
    console.error('Fatal CLI error:', err);
  } finally {
    rl.close();
    await mongoose.disconnect();
    process.exit(0);
  }
}

// Run CLI if called directly
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1].endsWith('cli.js')) {
  main();
}

export default main;
