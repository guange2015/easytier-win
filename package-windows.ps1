#requires -Version 7.0
# Build the portable release and add UAC to the app, not the shared NSH host.
param([string]$RuntimeDir = "$HOME\scoop\apps\easytier\current")
$ErrorActionPreference = 'Stop'
$tool = Join-Path $PSScriptRoot '.tools\nsh\bin\nsh.exe'
if (!(Test-Path -LiteralPath $tool)) { $tool = (Get-Command nsh.exe).Source }
$config = Get-Content -LiteralPath "$PSScriptRoot\nsh.json" -Raw | ConvertFrom-Json
$out = Join-Path $PSScriptRoot ".nsh\v$($config.version)"
$dir = Join-Path $out $config.name
$exe = Join-Path $dir "$($config.name).exe"

# Only include verified files from the upstream 2.7.2 Windows x64 archive.
# Stage a clean project so no local configuration can enter the release.
$hashes = @{
    'easytier-cli.exe'  = '2FE5D84768FA6E9942715310306F6759FC108A8F7715A446AC9E75EB6D3AC611'
    'easytier-core.exe' = 'E0B4C1FDB1041E179235451AD6433D691E4B2978E87E8C762DB48CB7BAA747A9'
    'wintun.dll'        = 'E5DA8447DC2C320EDC0FC52FA01885C103DE8C118481F683643CACC3220DAFCE'
}
if (Test-Path -LiteralPath "$dir\nsh\config") {
    throw "Refusing to package over a used portable folder. Move $dir before rebuilding."
}
$stage = Join-Path $PSScriptRoot '.nsh\portable-build'
$runtime = New-Item -ItemType Directory -Force -Path "$stage\runtime"
foreach ($file in $hashes.Keys) {
    $source = Join-Path $RuntimeDir $file
    if ((Get-FileHash -LiteralPath $source).Hash -ne $hashes[$file]) {
        throw "Expected EasyTier 2.7.2 Windows x64. Check -RuntimeDir and $file."
    }
    Copy-Item -LiteralPath $source -Destination $runtime.FullName -Force
}
foreach ($item in 'App.tsx','tsconfig.json','assets','src') {
    Copy-Item -LiteralPath "$PSScriptRoot\$item" -Destination $stage -Recurse -Force
}
$config | Add-Member -NotePropertyName windows -NotePropertyValue @{
    assets = @($hashes.Keys | ForEach-Object { "runtime/$_" })
}
# Development uses PATH. Release builds may only execute packaged programs.
$config.capabilities.process.execute = @()
$config.capabilities.fs.read = @('${pluginDir}/config')
$config.capabilities.fs.write = @('${pluginDir}/config')
$config | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath "$stage\nsh.json" -Encoding utf8NoBOM
& $tool package --target windows --out $out $stage
if ($LASTEXITCODE) { throw 'NSH packaging failed' }
foreach ($file in $hashes.Keys) {
    if ((Get-FileHash -LiteralPath "$dir\nsh\assets\runtime\$file").Hash -ne $hashes[$file]) {
        throw "Packaged runtime mismatch: $file"
    }
}
Copy-Item -LiteralPath "$PSScriptRoot\licenses" -Destination $dir -Recurse -Force
Copy-Item -LiteralPath "$PSScriptRoot\README.md" -Destination $dir -Force

# The Windows loader uses RT_MANIFEST (24), ID 1. Preserve its resource language.
if (-not ('EasyTierBuild.Manifest' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

namespace EasyTierBuild {
    public static class Manifest {
        delegate bool LanguageCallback(IntPtr module, IntPtr type, IntPtr id, ushort lang, IntPtr param);
        [DllImport("kernel32", SetLastError=true, CharSet=CharSet.Unicode)]
        static extern IntPtr LoadLibraryEx(string path, IntPtr file, uint flags);
        [DllImport("kernel32")] static extern bool FreeLibrary(IntPtr module);
        [DllImport("kernel32", SetLastError=true)]
        static extern bool EnumResourceLanguagesW(IntPtr module, IntPtr type, IntPtr id, LanguageCallback callback, IntPtr param);
        [DllImport("kernel32", SetLastError=true)]
        static extern IntPtr FindResourceExW(IntPtr module, IntPtr type, IntPtr id, ushort lang);
        [DllImport("kernel32", SetLastError=true)] static extern uint SizeofResource(IntPtr module, IntPtr resource);
        [DllImport("kernel32", SetLastError=true)] static extern IntPtr LoadResource(IntPtr module, IntPtr resource);
        [DllImport("kernel32")] static extern IntPtr LockResource(IntPtr data);
        [DllImport("kernel32", SetLastError=true, CharSet=CharSet.Unicode)]
        static extern IntPtr BeginUpdateResource(string path, bool deleteExisting);
        [DllImport("kernel32", SetLastError=true)]
        static extern bool UpdateResourceW(IntPtr update, IntPtr type, IntPtr id, ushort lang, byte[] data, uint length);
        [DllImport("kernel32", SetLastError=true)]
        static extern bool EndUpdateResourceW(IntPtr update, bool discard);

        static readonly IntPtr Type = new IntPtr(24), Id = new IntPtr(1);
        static void Check(bool ok) { if (!ok) throw new Win32Exception(Marshal.GetLastWin32Error()); }

        public static byte[] Read(string path, out ushort language) {
            var module = LoadLibraryEx(path, IntPtr.Zero, 2); // LOAD_LIBRARY_AS_DATAFILE
            Check(module != IntPtr.Zero);
            try {
                ushort found = 0;
                int count = 0;
                Check(EnumResourceLanguagesW(module, Type, Id, (m,t,i,l,p) => {
                    found = l; count++; return true;
                }, IntPtr.Zero));
                if (count != 1) throw new InvalidOperationException("Expected one NSH manifest");
                language = found;
                var resource = FindResourceExW(module, Type, Id, language);
                Check(resource != IntPtr.Zero);
                var bytes = new byte[SizeofResource(module, resource)];
                var data = LockResource(LoadResource(module, resource));
                Check(data != IntPtr.Zero && bytes.Length > 0);
                Marshal.Copy(data, bytes, 0, bytes.Length);
                return bytes;
            } finally { FreeLibrary(module); }
        }

        public static void Write(string path, ushort language, byte[] data) {
            var handle = BeginUpdateResource(path, false);
            Check(handle != IntPtr.Zero);
            bool commit = false;
            try {
                Check(UpdateResourceW(handle, Type, Id, language, data, (uint)data.Length));
                commit = true;
            } finally { Check(EndUpdateResourceW(handle, !commit)); }
        }
    }
}
'@
}

[uint16]$language = 0
$xml = [xml]::new()
$xml.Load([IO.MemoryStream]::new([EasyTierBuild.Manifest]::Read($exe, [ref]$language)))
$node = $xml.DocumentElement
foreach ($name in 'trustInfo','security','requestedPrivileges','requestedExecutionLevel') {
    $child = $node.SelectSingleNode("./*[local-name()='$name']")
    if (!$child) {
        $child = $node.AppendChild($xml.CreateElement($name, 'urn:schemas-microsoft-com:asm.v3'))
    }
    $node = $child
}
$node.SetAttribute('level', 'requireAdministrator')
$node.SetAttribute('uiAccess', 'false')
$bytes = [Text.Encoding]::UTF8.GetBytes($xml.OuterXml)
[EasyTierBuild.Manifest]::Write($exe, $language, $bytes)
[uint16]$savedLanguage = 0
$saved = [EasyTierBuild.Manifest]::Read($exe, [ref]$savedLanguage)
if ($savedLanguage -ne $language -or [Text.Encoding]::UTF8.GetString($saved) -cne $xml.OuterXml) {
    throw 'Manifest verification failed'
}

# NSH created the ZIP before the resource update. Rebuild it from the verified folder.
$archive = "$dir.zip"
$temp = "$archive.tmp"
try {
    [IO.Compression.ZipFile]::CreateFromDirectory($dir, $temp, 'Optimal', $true)
    [IO.File]::Move($temp, $archive, $true)
} finally {
    [IO.File]::Delete($temp)
}
Write-Host "Verified requireAdministrator in $exe"
Write-Host "Portable package: $archive"
