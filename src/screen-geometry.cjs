const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);

// Electron's DIP bounds can round physical dimensions (e.g. 2560 / 1.5).
// Query Win32 in a per-monitor-DPI-aware helper thread so snapshots are never resampled.
// This uses Windows' bundled PowerShell/.NET, with no downloads or system-setting changes.
const command = `$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class DevDeskMonitors {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left, top, right, bottom; }
  public class Bounds { public int x, y, width, height; }
  private delegate bool Callback(IntPtr monitor, IntPtr dc, ref Rect rect, IntPtr data);
  [DllImport("user32.dll")] private static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, Callback callback, IntPtr data);
  [DllImport("user32.dll")] private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  public static Bounds[] Get() {
    IntPtr previous = SetThreadDpiAwarenessContext(new IntPtr(-4));
    try {
      var result = new List<Bounds>();
      Callback callback = delegate(IntPtr monitor, IntPtr dc, ref Rect rect, IntPtr data) {
        result.Add(new Bounds { x = rect.left, y = rect.top, width = rect.right - rect.left, height = rect.bottom - rect.top });
        return true;
      };
      if (!EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, callback, IntPtr.Zero)) throw new Exception("Cannot enumerate monitors");
      return result.ToArray();
    } finally { if (previous != IntPtr.Zero) SetThreadDpiAwarenessContext(previous); }
  }
}
'@
ConvertTo-Json -InputObject @([DevDeskMonitors]::Get()) -Compress
`;

async function getWindowsMonitors() {
  const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  let stdout;
  try {
    ({ stdout } = await execFileAsync(executable, ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true, timeout: 10000, maxBuffer: 64 * 1024, encoding: 'utf8' }));
  } catch (_) { throw new Error('无法读取显示器原生分辨率，请确认系统 PowerShell 可用后重试'); }
  const monitors = JSON.parse(stdout.replace(/^\uFEFF/, '').trim());
  if (!Array.isArray(monitors) || !monitors.length || monitors.some(monitor =>
    !['x', 'y', 'width', 'height'].every(key => Number.isInteger(monitor[key])) || monitor.width <= 0 || monitor.height <= 0 || monitor.width * monitor.height > 64 * 1024 * 1024
  )) throw new Error('显示器原生分辨率无效或超出支持范围');
  return monitors;
}
module.exports = { getWindowsMonitors };
