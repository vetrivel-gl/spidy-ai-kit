/**
 * The computer's own file / folder dialog, opened by the local dashboard server (the browser cannot hand a web page
 * the full path of a file it picks). Windows: PowerShell + WinForms; macOS: osascript; Linux: zenity when installed.
 * Returns { path } | { cancelled: true } | { error, unsupported? }. One dialog at a time.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

let open = false;

const WIN_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; StartPosition = 'CenterScreen'; Width = 1; Height = 1; Opacity = 0 }
$owner.Show(); $owner.Activate()
$modern = $null
if ($env:AIKIT_PICK_KIND -eq 'folder') {
  # The current Explorer-style folder dialog (IFileOpenDialog). WinForms' FolderBrowserDialog in Windows PowerShell is
  # the old tree view, so it is only the fallback.
  try {
    Add-Type -Language CSharp -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AiKitFolderPicker {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialogRCW {}
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint c, IntPtr f); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint i);
    void Advise(IntPtr p, out uint c); void Unadvise(uint c); void SetOptions(uint fos); void GetOptions(out uint fos);
    void SetDefaultFolder(IShellItem psi); void SetFolder(IShellItem psi); void GetFolder(out IShellItem psi);
    void GetCurrentSelection(out IShellItem psi); void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string n);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string n); void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string t);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string t); void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string l);
    void GetResult(out IShellItem psi);
  }
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv); void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdn, [MarshalAs(UnmanagedType.LPWStr)] out string name); void GetAttributes(uint mask, out uint attrs);
    void Compare(IShellItem psi, uint hint, out int order);
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, out IShellItem item);
  public static string Pick(IntPtr owner, string title, string start) {
    var d = (IFileDialog)new FileOpenDialogRCW();
    d.SetOptions(0x20 | 0x40 | 0x800); // pick folders, file system only, path must exist
    if (!String.IsNullOrEmpty(title)) d.SetTitle(title);
    if (!String.IsNullOrEmpty(start)) {
      try { Guid g = typeof(IShellItem).GUID; IShellItem it; SHCreateItemFromParsingName(start, IntPtr.Zero, ref g, out it); d.SetFolder(it); } catch {}
    }
    if (d.Show(owner) != 0) return null;
    IShellItem res; d.GetResult(out res); string p; res.GetDisplayName(0x80058000, out p); return p;
  }
}
'@
    $modern = [AiKitFolderPicker]::Pick($owner.Handle, $env:AIKIT_PICK_TITLE, $env:AIKIT_PICK_START)
    if ($modern) { [Console]::Out.Write($modern) }
    $owner.Close()
    exit 0
  } catch { }
  $d = New-Object System.Windows.Forms.FolderBrowserDialog
  $d.Description = $env:AIKIT_PICK_TITLE
  $d.ShowNewFolderButton = $false
  if ($env:AIKIT_PICK_START -and (Test-Path -LiteralPath $env:AIKIT_PICK_START)) { $d.SelectedPath = $env:AIKIT_PICK_START }
  if ($d.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($d.SelectedPath) }
} else {
  $d = New-Object System.Windows.Forms.OpenFileDialog
  $d.Title = $env:AIKIT_PICK_TITLE
  $d.Filter = $env:AIKIT_PICK_FILTER
  if ($env:AIKIT_PICK_START -and (Test-Path -LiteralPath $env:AIKIT_PICK_START)) { $d.InitialDirectory = $env:AIKIT_PICK_START }
  if ($d.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($d.FileName) }
}
$owner.Close()
`;

function hasCmd(name) {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8' });
  return r.status === 0;
}

/** Can this machine show a native dialog? (Windows and macOS always; Linux with zenity and a display.) */
export function nativePickerAvailable() {
  if (process.platform === 'win32' || process.platform === 'darwin') return true;
  return !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY) && hasCmd('zenity');
}

const asText = (v) =>
  String(v || '')
    // eslint-disable-next-line no-control-regex -- strips control characters on purpose
    .replace(/[\u0000-\u001f"\\]/g, ' ')
    .slice(0, 200);

function command(kind, { title, start, md }) {
  const s = start && fs.existsSync(start) ? start : '';
  if (process.platform === 'win32') {
    return {
      cmd: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', WIN_SCRIPT],
      env: {
        AIKIT_PICK_KIND: kind,
        AIKIT_PICK_TITLE: asText(title),
        AIKIT_PICK_START: s,
        AIKIT_PICK_FILTER: md ? 'Markdown (*.md)|*.md|All files (*.*)|*.*' : 'All files (*.*)|*.*'
      }
    };
  }
  if (process.platform === 'darwin') {
    const what = kind === 'folder' ? 'choose folder' : 'choose file';
    const loc = s ? ` default location (POSIX file "${s.replace(/"/g, '')}")` : '';
    return { cmd: 'osascript', args: ['-e', `POSIX path of (${what} with prompt "${asText(title)}"${loc})`], env: {} };
  }
  const args = ['--file-selection', `--title=${asText(title)}`];
  if (kind === 'folder') args.push('--directory');
  if (s) args.push(`--filename=${s.replace(/\/?$/, '/')}`);
  if (md && kind !== 'folder') args.push('--file-filter=Markdown | *.md', '--file-filter=All files | *');
  return { cmd: 'zenity', args, env: {} };
}

export function pickNative({ kind = 'folder', title = 'Pick', start = '', md = false } = {}) {
  if (!nativePickerAvailable()) {
    return Promise.resolve({ error: 'this computer has no file dialog the dashboard can open', unsupported: true });
  }
  if (open) return Promise.resolve({ error: 'a file dialog is already open: look for it behind the browser window' });
  open = true;
  const c = command(kind === 'file' ? 'file' : 'folder', { title, start, md });
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    const p = spawn(c.cmd, c.args, {
      env: { ...process.env, ...c.env },
      windowsHide: false,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const timer = setTimeout(() => p.kill(), 10 * 60_000);
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    const done = (r) => {
      clearTimeout(timer);
      open = false;
      resolve(r);
    };
    p.on('error', (e) => done({ error: `could not open the file dialog: ${e.message}`, unsupported: true }));
    p.on('close', () => {
      const picked = out.trim().replace(/\/$/, (m) => (out.trim() === '/' ? m : ''));
      if (picked) return done({ path: picked });
      // osascript says "User canceled" on stderr; zenity exits 1; PowerShell prints nothing.
      return done(
        err && !/cancel/i.test(err) && process.platform === 'win32'
          ? { error: err.trim().split(/\r?\n/)[0].slice(0, 200) }
          : { cancelled: true }
      );
    });
  });
}
