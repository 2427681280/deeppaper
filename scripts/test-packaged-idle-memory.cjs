const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

if (process.platform !== 'win32') {
  console.log('Packaged idle-memory test skipped on non-Windows platform.');
  process.exit(0);
}

const executable = process.argv[2] || path.join(__dirname, '..', 'release', 'win-unpacked', 'DeepPaper.exe');
const requestedArguments = process.argv.slice(3);
const openWindowTest = requestedArguments.includes('--test-open-window');
const extraArguments = requestedArguments.filter((argument) => argument !== '--test-open-window');
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'deeppaper-memory-test-'));
const app = spawn(executable, [`--user-data-dir=${userData}`, ...extraArguments], {
  detached: false,
  stdio: 'ignore',
  windowsHide: true,
});

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function readProcessTree(rootPid) {
  const script = `
    $all = @(Get-CimInstance Win32_Process)
    $known = @([uint32]$env:DEEPPAPER_MEMORY_ROOT_PID)
    do {
      $children = @($all | Where-Object {
        $known -contains [uint32]$_.ParentProcessId -and
        $known -notcontains [uint32]$_.ProcessId
      } | ForEach-Object { [uint32]$_.ProcessId })
      if ($children.Count -gt 0) { $known += $children }
    } while ($children.Count -gt 0)
    @($all | Where-Object { $known -contains [uint32]$_.ProcessId } |
      Select-Object Name, ProcessId, ParentProcessId, WorkingSetSize, PrivatePageCount, CommandLine) |
      ConvertTo-Json -Compress
  `;
  const result = spawnSync(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
    {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, DEEPPAPER_MEMORY_ROOT_PID: String(rootPid) },
    },
  );
  assert.equal(result.status, 0, result.stderr);
  const parsed = JSON.parse(result.stdout.trim());
  return Array.isArray(parsed) ? parsed : [parsed];
}

(async () => {
  try {
    if (openWindowTest) {
      await delay(2_000);
      spawn(executable, [`--user-data-dir=${userData}`, ...extraArguments], {
        detached: false,
        stdio: 'ignore',
        windowsHide: true,
      });
    }
    await delay(5_000);
    const processes = readProcessTree(app.pid);
    const rendererProcesses = processes.filter((process) => /--type=renderer/.test(process.CommandLine || ''));
    if (openWindowTest) {
      assert.ok(rendererProcesses.length > 0, 'Opening the sidebar did not create a renderer process.');
    } else {
      assert.equal(rendererProcesses.length, 0, 'Hidden startup unexpectedly created a renderer process.');
    }
    assert.ok(
      !processes.some((process) => /clipboard-watcher/i.test(process.Name)),
      'Deprecated clipboard helper is still running.',
    );

    const totalBytes = processes.reduce((total, process) => total + Number(process.WorkingSetSize || 0), 0);
    const totalMb = totalBytes / 1024 / 1024;
    const privateMb = processes.reduce((total, process) => total + Number(process.PrivatePageCount || 0), 0) / 1024 / 1024;
    console.log(`Packaged idle-memory measurement: ${totalMb.toFixed(1)} MB working set / ${privateMb.toFixed(1)} MB private across ${processes.length} processes.`);
    for (const process of processes) {
      const role = (process.CommandLine || '').match(/--type=([^\s"]+)/)?.[1] || 'main/helper';
      console.log(`  ${process.Name} [${role}] (${process.ProcessId}): ${(Number(process.WorkingSetSize) / 1024 / 1024).toFixed(1)} MB working / ${(Number(process.PrivatePageCount) / 1024 / 1024).toFixed(1)} MB private`);
    }
    if (!openWindowTest) {
      assert.ok(totalMb < 200, `Idle process tree used ${totalMb.toFixed(1)} MB working set`);
      assert.ok(privateMb < 110, `Idle process tree used ${privateMb.toFixed(1)} MB private memory`);
    }
    console.log('Packaged idle-memory test passed.');
  } finally {
    spawnSync('taskkill.exe', ['/PID', String(app.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    await delay(750);
    fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
