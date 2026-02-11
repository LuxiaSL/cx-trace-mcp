import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.js';
import { registerDiscoveryTools } from './tools/discovery.js';
import { registerListingTools } from './tools/listing.js';
import { registerInspectionTools } from './tools/inspection.js';
import { registerLlmBodyTools } from './tools/llm-bodies.js';
import { registerAnalysisTools } from './tools/analysis.js';

function log(message: string): void {
  process.stderr.write(`[trace-mcp] ${message}\n`);
}

async function main(): Promise<void> {
  // Load and validate configuration
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    process.stderr.write(`${err}\n`);
    process.exit(1);
  }

  log(`Connecting to trace-server at ${config.TRACE_SERVER_URL}`);

  // Create MCP server
  const server = new McpServer({
    name: 'trace-mcp',
    version: '1.0.0',
  });

  // Register all tool modules
  registerDiscoveryTools(server);
  registerListingTools(server);
  registerInspectionTools(server);
  registerLlmBodyTools(server);
  registerAnalysisTools(server);

  // Graceful shutdown
  const shutdown = async (): Promise<void> => {
    log('Shutting down...');
    await server.close();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  // Connect MCP transport
  const transport = new StdioServerTransport();
  await server.connect(transport);

  log('MCP server connected and ready.');
}

main().catch((err) => {
  process.stderr.write(`Fatal error: ${err}\n`);
  process.exit(1);
});
