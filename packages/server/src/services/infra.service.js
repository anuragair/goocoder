/**
 * Infrastructure file parser — extracts structured information from
 * Dockerfiles, Kubernetes manifests, and Nginx configs.
 */

class InfraService {
  /**
   * Parse any infrastructure file based on its path/name
   */
  static parse(content, filePath) {
    const filename = filePath.split('/').pop().toLowerCase();

    if (filename === 'dockerfile' || filename.startsWith('dockerfile.')) {
      return this.parseDockerfile(content, filePath);
    }

    if (filename.endsWith('.yaml') || filename.endsWith('.yml')) {
      // Check if it's a K8s manifest
      if (this.isKubernetesManifest(content)) {
        return this.parseKubernetes(content, filePath);
      }
    }

    if (filename.includes('nginx') || filename.endsWith('.conf')) {
      return this.parseNginxConfig(content, filePath);
    }

    if (filename === 'docker-compose.yml' || filename === 'docker-compose.yaml' || filename === 'compose.yml') {
      return this.parseDockerCompose(content, filePath);
    }

    return null;
  }

  /**
   * Parse a Dockerfile into structured chunks
   */
  static parseDockerfile(content, filePath) {
    const lines = content.split('\n');
    const info = {
      baseImages: [],
      exposedPorts: [],
      envVars: [],
      buildStages: [],
      commands: [],
      entrypoint: null,
      workdir: null,
    };

    let currentStage = 'default';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const fromMatch = trimmed.match(/^FROM\s+(\S+)(?:\s+AS\s+(\S+))?/i);
      if (fromMatch) {
        info.baseImages.push(fromMatch[1]);
        if (fromMatch[2]) {
          currentStage = fromMatch[2];
          info.buildStages.push(fromMatch[2]);
        }
      }

      const exposeMatch = trimmed.match(/^EXPOSE\s+(.+)/i);
      if (exposeMatch) {
        info.exposedPorts.push(...exposeMatch[1].split(/\s+/));
      }

      const envMatch = trimmed.match(/^ENV\s+(\S+)\s*=?\s*(.*)/i);
      if (envMatch) {
        info.envVars.push({ key: envMatch[1], value: envMatch[2] });
      }

      const cmdMatch = trimmed.match(/^(CMD|ENTRYPOINT)\s+(.+)/i);
      if (cmdMatch) {
        info.entrypoint = cmdMatch[2];
      }

      const workdirMatch = trimmed.match(/^WORKDIR\s+(.+)/i);
      if (workdirMatch) {
        info.workdir = workdirMatch[1];
      }
    }

    // Generate a human-readable summary
    const summary = [
      `Dockerfile: ${filePath}`,
      `Base image(s): ${info.baseImages.join(', ')}`,
      info.buildStages.length > 0 ? `Build stages: ${info.buildStages.join(', ')}` : null,
      info.exposedPorts.length > 0 ? `Exposed ports: ${info.exposedPorts.join(', ')}` : null,
      info.workdir ? `Working directory: ${info.workdir}` : null,
      info.entrypoint ? `Entrypoint: ${info.entrypoint}` : null,
      info.envVars.length > 0 ? `Environment variables: ${info.envVars.map((e) => e.key).join(', ')}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      chunkType: 'infra',
      name: `Dockerfile (${filePath})`,
      content,
      summary,
      metadata: info,
    };
  }

  /**
   * Parse Docker Compose file
   */
  static parseDockerCompose(content, filePath) {
    const services = [];
    const serviceRegex = /^\s{2}(\w[\w-]*)\s*:/gm;
    let match;

    while ((match = serviceRegex.exec(content)) !== null) {
      services.push(match[1]);
    }

    // Extract ports
    const ports = [];
    const portRegex = /["']?(\d+:\d+)["']?/g;
    while ((match = portRegex.exec(content)) !== null) {
      ports.push(match[1]);
    }

    const summary = [
      `Docker Compose: ${filePath}`,
      `Services: ${services.join(', ')}`,
      ports.length > 0 ? `Port mappings: ${ports.join(', ')}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      chunkType: 'infra',
      name: `Docker Compose (${filePath})`,
      content,
      summary,
      metadata: { services, ports },
    };
  }

  /**
   * Check if YAML is a Kubernetes manifest
   */
  static isKubernetesManifest(content) {
    return /apiVersion:/i.test(content) && /kind:/i.test(content);
  }

  /**
   * Parse Kubernetes manifests
   */
  static parseKubernetes(content, filePath) {
    const kindMatch = content.match(/kind:\s*(\S+)/i);
    const nameMatch = content.match(/name:\s*(\S+)/);
    const namespaceMatch = content.match(/namespace:\s*(\S+)/);

    const kind = kindMatch?.[1] || 'Unknown';
    const name = nameMatch?.[1] || 'unnamed';
    const namespace = namespaceMatch?.[1] || 'default';

    // Extract container images
    const images = [];
    const imageRegex = /image:\s*(\S+)/g;
    let match;
    while ((match = imageRegex.exec(content)) !== null) {
      images.push(match[1]);
    }

    // Extract ports
    const ports = [];
    const portRegex = /(?:containerPort|port|targetPort):\s*(\d+)/g;
    while ((match = portRegex.exec(content)) !== null) {
      ports.push(match[1]);
    }

    // Extract replicas
    const replicasMatch = content.match(/replicas:\s*(\d+)/);
    const replicas = replicasMatch?.[1];

    const summary = [
      `Kubernetes ${kind}: ${name}`,
      `Namespace: ${namespace}`,
      images.length > 0 ? `Images: ${images.join(', ')}` : null,
      ports.length > 0 ? `Ports: ${ports.join(', ')}` : null,
      replicas ? `Replicas: ${replicas}` : null,
      `File: ${filePath}`,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      chunkType: 'infra',
      name: `K8s ${kind}: ${name}`,
      content,
      summary,
      metadata: { kind, name, namespace, images, ports, replicas },
    };
  }

  /**
   * Parse Nginx configuration
   */
  static parseNginxConfig(content, filePath) {
    // Extract server blocks
    const serverBlocks = content.match(/server\s*\{[\s\S]*?\n\}/g) || [];

    // Extract upstream blocks
    const upstreamRegex = /upstream\s+(\S+)/g;
    const upstreams = [];
    let match;
    while ((match = upstreamRegex.exec(content)) !== null) {
      upstreams.push(match[1]);
    }

    // Extract listen ports
    const listenRegex = /listen\s+([\d.:]+)/g;
    const listeners = [];
    while ((match = listenRegex.exec(content)) !== null) {
      listeners.push(match[1]);
    }

    // Extract server names
    const serverNameRegex = /server_name\s+(.+);/g;
    const serverNames = [];
    while ((match = serverNameRegex.exec(content)) !== null) {
      serverNames.push(match[1].trim());
    }

    // Extract location blocks
    const locationRegex = /location\s+(\S+)/g;
    const locations = [];
    while ((match = locationRegex.exec(content)) !== null) {
      locations.push(match[1]);
    }

    // Extract proxy_pass directives
    const proxyRegex = /proxy_pass\s+(\S+);/g;
    const proxies = [];
    while ((match = proxyRegex.exec(content)) !== null) {
      proxies.push(match[1]);
    }

    const summary = [
      `Nginx Config: ${filePath}`,
      listeners.length > 0 ? `Listens on: ${listeners.join(', ')}` : null,
      serverNames.length > 0 ? `Server names: ${serverNames.join(', ')}` : null,
      locations.length > 0 ? `Location blocks: ${locations.join(', ')}` : null,
      proxies.length > 0 ? `Proxy targets: ${proxies.join(', ')}` : null,
      upstreams.length > 0 ? `Upstreams: ${upstreams.join(', ')}` : null,
      `Server blocks: ${serverBlocks.length}`,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      chunkType: 'infra',
      name: `Nginx Config (${filePath})`,
      content,
      summary,
      metadata: { listeners, serverNames, locations, proxies, upstreams },
    };
  }
}

export default InfraService;
