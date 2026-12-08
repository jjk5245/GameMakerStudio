import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

/** Runs the existing agent command and propagates its failure to ECS. */
async function runAgent(command, args, env) {
  await new Promise((resolve, reject) => {
    // Inherit the worker logs and let the child read its prompt and tokens from the environment.
    const child = spawn(command, args, { stdio: 'inherit', env });
    child.once('error', () => reject(new Error('Could not start the agent command.')));
    child.once('exit', code => {
      if (code === 0) resolve();
      else reject(new Error('The agent command failed.'));
    });
  });
}

/** Streams the built executable to the job-specific S3 object. */
async function uploadExecutable(path, url) {
  const file = await stat(path);
  if (!file.isFile() || file.size < 2) throw new Error('The agent did not produce an executable.');
  const response = await fetch(url, {
    method: 'PUT', duplex: 'half', body: createReadStream(path),
    headers: { 'content-length': String(file.size), 'content-type': 'application/octet-stream', 'if-none-match': '*' },
  });
  if (!response.ok) throw new Error(`Artifact upload failed (HTTP ${response.status}).`);
}

/** Bridges an agent entrypoint that writes a local file to the ECS upload contract. */
async function main() {
  const [command, ...args] = process.argv.slice(2);
  // Keep the signed URL in the adapter rather than passing it down to the agent.
  const { ARTIFACT_UPLOAD_URL: url, GAME_EXE_PATH: path, ...env } = process.env;
  if (!command || !url || !path) throw new Error('An agent command, GAME_EXE_PATH, and ARTIFACT_UPLOAD_URL are required.');
  await runAgent(command, args, { ...env, GAME_EXE_PATH: path });
  await uploadExecutable(path, url);
}

try {
  await main();
} catch (error) {
  // Omit request URLs, credentials, and raw network error details from worker logs.
  console.error(error.message.startsWith('Artifact upload failed (HTTP ') ? error.message : 'Agent execution or artifact upload failed.');
  process.exitCode = 1;
}
