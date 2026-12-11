import WebSocket from 'ws';
import { LabClient } from './src/lab/client.js';
import { createLabShell } from './src/lab/shell.js';
import { installScenarioCommands } from './src/lab/scenario-commands.js';
const client = new LabClient({ url: 'ws://127.0.0.1:8787/lab', WebSocketImpl: WebSocket });
const shell = installScenarioCommands(createLabShell({ client, setPrompt: (p) => console.log('   prompt', p) }), client);
const run = async (cmd) => { const lines = await shell.handle(cmd); console.log('> ' + cmd); for (const l of lines) console.log('  ' + (l.tone ? '[' + l.tone + '] ' : '') + l.text); };
for (const cmd of [
  'lab connect', 'lab list', 'lab start vlan-pelanggan',
  '/interface bridge', 'add name=bridge-pelanggan vlan-filtering=yes', 'port', 'add bridge=bridge-pelanggan interface=ether2 pvid=20',
  '..', 'vlan', 'print',
  'lab hint', 'lab submit',
  '/system reset-configuration', '/interface set ether1 disabled=yes',
  'lab exit',
]) await run(cmd);
client.close();
